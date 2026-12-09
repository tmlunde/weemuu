// Hand-over, part 1 (plan "Hand-over: Weemuu pushes approved work, agents never do"): when an
// agent closes a task with a commit, Weemuu takes that commit out of the agent's folder into a
// repo of its own, the way plan steps are taken in (copygit.ts importCopy: Weemuu never runs git
// in the agent's folder), checks it builds on the repo's main, and lists the files it changes.
// The kept repo is what part 2 pushes to a weemuu/ branch once the owner approves the result.
//
// Refused: a commit that isn't the folder's HEAD, history that doesn't build on main, a symlink
// or submodule, git's own folder, and anything under .github/, whose workflows would run with
// the repo's secrets as soon as the branch is pushed.
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { crewRepo, gitEnv, gitIn, importCopy, runGit } from "./copygit.ts";
import { MAX_STEP_BYTES } from "./integrate.ts";

export const MAX_FILES = 200;

export type HandInFile = { path: string; added: number | null; removed: number | null };
export type HandIn = {
  /** The branch the agent named, as a label for the weemuu/ branch; the commit is what counts. */
  branch: string;
  commit: string;
  /** Main's commit the work builds on. */
  base: string;
  files: HandInFile[];
  moreFiles: boolean;
  /** Weemuu's own repo holding the commit, for the hand-over. */
  repo: string;
};
export type HandInResult = { ok: true; handIn: HandIn } | { ok: false; reason: string };

const SHA = /^[0-9a-f]{40}$/;
const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/;

export function badBranch(b: string): boolean {
  return !BRANCH.test(b) || b.includes("..") || b.includes("//") || b.endsWith("/") || b.endsWith(".lock") || b.endsWith(".");
}

/** Why a file may not be handed over to GitHub, or null. */
export function notHandedOver(path: string, mode: string): string | null {
  if (mode === "120000") return "a symlink";
  if (mode === "160000") return "a submodule";
  const parts = path.normalize("NFC").toLowerCase().split("/");
  if (parts.includes(".git")) return "git's own folder";
  if (parts[0] === ".github") return "in .github/, where workflows would run with the repo's secrets on push";
  if (parts.at(-1) === ".gitmodules") return "a submodule list";
  return null;
}

/** Reads the numstat of base..commit in Weemuu's repo: path, lines added and removed (null for binary). */
export function parseNumstat(out: string): HandInFile[] {
  const files: HandInFile[] = [];
  const parts = out.split("\0");
  for (let i = 0; i < parts.length; i++) {
    const head = parts[i]!;
    if (!head) continue;
    const [a, r, path] = head.split("\t");
    if (path === undefined) continue;
    files.push({ path, added: a === "-" ? null : Number(a), removed: r === "-" ? null : Number(r) });
  }
  return files;
}

/**
 * Takes the agent's commit into `keepDir` (a bare repo Weemuu owns, borrowing the shared clone's
 * objects) and checks it. `main` is the shared clone's main commit.
 */
export async function handIn(o: { shared: string; copyDir: string; keepDir: string; branch: string; commit: string; maxBytes?: number; /** How the agent brings today's main in (wire/lean.ts mainBundle). */ mainHint?: string }): Promise<HandInResult> {
  const no = (reason: string): HandInResult => ({ ok: false, reason });
  if (badBranch(o.branch)) return no(`"${o.branch.slice(0, 100)}" isn't a branch name Weemuu can use.`);
  if (!SHA.test(o.commit)) return no("The commit must be the full 40-character id (git rev-parse HEAD).");
  const sharedGit = (args: string[]) => runGit(["-C", o.shared, ...args], { cwd: o.shared, env: gitEnv() });
  const mainRef = (await sharedGit(["rev-parse", "--verify", "--quiet", "refs/remotes/origin/HEAD^{commit}"])).out.trim() || (await sharedGit(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"])).out.trim();
  if (!SHA.test(mainRef)) return no("Weemuu can't read the repo's main branch in its own clone.");
  const objects = (await sharedGit(["rev-parse", "--path-format=absolute", "--git-path", "objects"])).out.trim();
  await rm(o.keepDir, { recursive: true, force: true });
  await mkdir(o.keepDir, { recursive: true, mode: 0o700 });
  const repo = await crewRepo(o.keepDir, { borrowFrom: objects });
  const imported = await importCopy(o.copyDir, repo, { haves: [mainRef], maxBytes: o.maxBytes ?? MAX_STEP_BYTES });
  if (!imported.ok) return no(`Weemuu can't take your work in: ${imported.reason}.`);
  if (imported.head !== o.commit) return no(`Your folder's HEAD is ${imported.head.slice(0, 12)}, not ${o.commit.slice(0, 12)}. Check out the branch with your work, then close the task again.`);
  const mb = await gitIn(repo, ["merge-base", mainRef, o.commit]);
  const base = mb.out.trim();
  if (mb.code !== 0 || !SHA.test(base)) return no("Your commit doesn't share history with the repo's main branch.");
  if (base === o.commit) return no("Your commit has no changes beyond main. Commit your work on your branch, then close the task again.");
  // Main moved on since the work started (9 Dec: EGW-4 and EGW-6 reached Ship and GitHub couldn't
  // merge them): it must still merge cleanly, or it goes back to its maker now, not to the owner.
  // merge-tree in Weemuu's own repo, which borrows the shared clone's objects; nothing is written.
  if (base !== mainRef) {
    const m = await gitIn(repo, ["merge-tree", "--write-tree", "--name-only", "--no-messages", mainRef, o.commit]);
    if (m.code === 1) {
      const clash = m.out.split("\n").filter(Boolean).slice(1).sort();
      const shown = clash.slice(0, 8).join(", ") + (clash.length > 8 ? ` and ${clash.length - 8} more` : "");
      return no(`Main moved on since you started (it is at ${mainRef.slice(0, 7)} now), and your work conflicts with it in ${shown || "some files"}. ${o.mainHint ?? "Bring today's main into your folder"}, rebase your commits onto it, fix those files so both changes still work, check it, commit, then hand in again.`);
    }
    if (m.code !== 0) return no("Weemuu can't check your work against today's main.");
  }
  const tree = await gitIn(repo, ["diff-tree", "-r", "-z", "--no-renames", base, o.commit]);
  if (tree.code !== 0) return no("Weemuu can't read your commit's changes.");
  const raw = tree.out.split("\0").filter((x) => x !== "");
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const why = notHandedOver(raw[i + 1]!, raw[i]!.split(" ")[1] ?? "");
    if (why) return no(`${raw[i + 1]} can't be handed over: it's ${why}. Take it out of your commit, then close the task again.`);
  }
  const stat = await gitIn(repo, ["diff", "--numstat", "-z", "--no-renames", base, o.commit]);
  if (stat.code !== 0) return no("Weemuu can't count your commit's changes.");
  const files = parseNumstat(stat.out);
  // Marked in Weemuu's repo, so the commit stays when the scratch objects are tidied.
  await gitIn(repo, ["update-ref", "refs/weemuu/hand-in", o.commit]);
  return { ok: true, handIn: { branch: o.branch, commit: o.commit, base, files: files.slice(0, MAX_FILES), moreFiles: files.length > MAX_FILES, repo } };
}

/** Where a task's hand-in is kept: one bare repo per task, under Weemuu's data folder. */
export const handInDir = (dataDir: string, issueId: string) => join(dataDir, "handover", issueId.replace(/[^A-Za-z0-9-]/g, "_"));

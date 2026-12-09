// Today's main, in a task's own folder (9 Dec: EGW-4 and EGW-6 reached Ship on a main that had
// moved, and Kiko had no way to see the new one: a copy is made once, and an agent never reaches
// GitHub). Each turn Weemuu writes the repo's default branch, from its own clone, as a git bundle
// into the copy's .git; the agent fetches from that file itself.
//
// Weemuu never runs git in the agent's folder (copygit.ts): the bundle is made in Weemuu's own
// clone, written to a scratch file, copied in under a fresh name (never through a link the agent
// left) and renamed into place.
import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { chmod, copyFile, lstat, mkdtemp, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { gitEnv, runGit } from "./copygit.ts";
import { badBranch } from "./handover.ts";

export const MAIN_BUNDLE = "weemuu-main.bundle";

/** The command an agent runs in its folder to bring today's main in. */
export const mainFetch = (branch: string): string => `git fetch .git/${MAIN_BUNDLE} ${branch}:refs/remotes/origin/${branch}`;

/** The words a hand-in and a run's brief use. */
export const mainHint = (branch: string): string => `Run ${mainFetch(branch)} in your folder (Weemuu puts today's ${branch} there every turn)`;

export type MainBundle = { ok: true; commit: string; fresh: boolean } | { ok: false; reason: string };

/** The commit each copy's bundle holds, so an unchanged main isn't written again. */
const written = new Map<string, string>();

export async function putMainBundle(o: { shared: string; copyDir: string; branch: string; scratch: string }): Promise<MainBundle> {
  if (badBranch(o.branch)) return { ok: false, reason: `${o.branch} isn't a branch name` };
  const gitDir = join(o.copyDir, ".git");
  const top = await lstat(gitDir).catch(() => null);
  if (!top || top.isSymbolicLink() || !top.isDirectory()) return { ok: false, reason: "the folder's .git isn't a plain folder" };
  const shared = (args: string[]) => runGit(["-C", o.shared, ...args], { cwd: o.shared, env: gitEnv(), timeout: 120_000 });
  const commit = (await shared(["rev-parse", "--verify", "--quiet", `refs/heads/${o.branch}^{commit}`])).out.trim();
  if (!/^[0-9a-f]{40}$/.test(commit)) return { ok: false, reason: `Weemuu's clone has no ${o.branch}` };
  const target = join(gitDir, MAIN_BUNDLE);
  const there = await lstat(target).catch(() => null);
  if (written.get(target) === commit && there?.isFile()) return { ok: true, commit, fresh: false };
  const tmp = await mkdtemp(join(o.scratch, "main-bundle-"));
  try {
    const file = join(tmp, MAIN_BUNDLE);
    const b = await shared(["bundle", "create", "--quiet", file, `refs/heads/${o.branch}`]);
    if (b.code !== 0) return { ok: false, reason: `the bundle failed: ${b.err.trim().slice(0, 160)}` };
    // A fresh name the agent can't have left a link at (EXCL), then renamed over whatever is there.
    const side = join(gitDir, `.${MAIN_BUNDLE}-${randomBytes(6).toString("hex")}`);
    await copyFile(file, side, constants.COPYFILE_EXCL);
    await chmod(side, 0o640);
    await rename(side, target);
    written.set(target, commit);
    return { ok: true, commit, fresh: true };
  } catch (e) {
    return { ok: false, reason: (e as Error).message.slice(0, 160) };
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

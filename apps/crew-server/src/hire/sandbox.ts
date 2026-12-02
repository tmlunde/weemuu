// The folder hired agents work in: a clone of crew-sandbox (rules in @workforce/shared).
// A claude_local agent runs in its adapterConfig.cwd, and Paperclip falls back to its own
// server folder when none is set, so Crew always sets one, and only to a folder this check
// has passed: the top of a git clone whose only remote is origin, every fetch and push URL
// of which is crew-sandbox, and which is neither inside Crew's repo (its .env holds the
// board token) nor holds it. The SandboxDir type can only come from here. Crew checks
// again before every hire and every start, since a folder can change after it's checked.
// `pnpm sandbox` makes the clone; by default it's in the user's data folder.
import { execFile } from "node:child_process";
import { lstat, mkdir, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { isInside, remoteProblem, SANDBOX_REPO } from "@workforce/shared/sandbox";
import { copyConfigProblems } from "./copygit.ts";

export { isAllowedOrigin, isSandboxOrigin, SANDBOX_REPO, sandboxPath } from "@workforce/shared/sandbox";

/** The model a hire starts on: Opus, by the owner's choice (18 Nov); changeable per agent later. */
export const HIRE_MODEL = "claude-opus-5-5";

declare const sandbox: unique symbol;
/** A folder checkSandbox passed. */
export type SandboxDir = string & { readonly [sandbox]: true };

export type SandboxCheck = { ok: true; dir: SandboxDir } | { ok: false; reason: string };

function git(dir: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    execFile("git", ["-C", dir, ...args], { timeout: 10_000 }, (err, out) => resolve(err ? null : out.trim()));
  });
}
const lines = (s: string | null) => (s ? s.split("\n").map((l) => l.trim()).filter(Boolean) : []);

/**
 * Checks `dir` is a crew-sandbox clone an agent may work in. `forbidden` are folders the
 * sandbox may be neither inside nor around: Crew's repo, and the folder of any .env it reads.
 * With `repo`, it is Weemuu's work clone of that repo instead (hire/work-clone.ts): its only
 * remote is that repo on GitHub. The caller checks the owner's work yes for it first.
 */
export async function checkSandbox(dir: string | undefined, opts: { forbidden: string[]; repo?: string }): Promise<SandboxCheck> {
  if (!dir?.trim()) return { ok: false, reason: `No sandbox folder. Run \`pnpm sandbox\` to clone ${SANDBOX_REPO}.` };
  if (!isAbsolute(dir)) return { ok: false, reason: `The sandbox folder must be a full path (use sandboxPath), not ${dir}.` };
  const real = await realpath(dir).catch(() => null);
  if (!real) return { ok: false, reason: `The sandbox folder ${dir} doesn't exist. Run \`pnpm sandbox\` to clone ${SANDBOX_REPO} there.` };
  if (!(await stat(real)).isDirectory()) return { ok: false, reason: `The sandbox folder ${dir} isn't a folder.` };
  for (const f of opts.forbidden) {
    const other = await realpath(f).catch(() => f);
    if (isInside(real, other) || isInside(other, real)) {
      return { ok: false, reason: `${real} is inside Weemuu's own folder ${other} (or holds it), where an agent could read Weemuu's .env. Put the sandbox somewhere else, such as the default the README names.` };
    }
  }
  const top = await git(real, ["rev-parse", "--show-toplevel"]);
  if (top === null) return { ok: false, reason: `${real} isn't a git repo. Run \`pnpm sandbox\`, or point CREW_SANDBOX_DIR at a clone of ${SANDBOX_REPO}.` };
  if ((await realpath(top).catch(() => top)) !== real) return { ok: false, reason: `${real} is inside a repo; point CREW_SANDBOX_DIR at the clone's top folder.` };
  // git applies url.*.insteadOf and pushInsteadOf in get-url, so rewritten URLs are checked as rewritten.
  const problem = remoteProblem(
    {
      remotes: lines(await git(real, ["remote"])),
      fetchUrls: lines(await git(real, ["remote", "get-url", "--all", "origin"])),
      pushUrls: lines(await git(real, ["remote", "get-url", "--push", "--all", "origin"])),
    },
    opts.repo ?? SANDBOX_REPO,
  );
  if (problem && opts.repo) return { ok: false, reason: `${real} can't be Weemuu's clone of ${opts.repo}: ${problem}.` };
  if (problem) return { ok: false, reason: `${real} can't be the sandbox: ${problem}. Agents only work on ${SANDBOX_REPO}.` };
  return { ok: true, dir: real as SandboxDir };
}

/** Where an agent's own working copy of the sandbox lives: one per agent, never shared. */
export function ownCopyPath(dataDir: string, agentId: string): string {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(agentId)) throw new Error(`Not an agent id: ${agentId}`);
  return join(dataDir, "sandboxes", agentId);
}

/**
 * Where an agent's read-only copies of project repos live (<data>/reads/<agentId>): beside its
 * own copy, never inside it, so nothing there can be committed or handed in (integrate.ts readsBeside).
 */
export function readsRoot(dataDir: string, agentId: string): string {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(agentId)) throw new Error(`Not an agent id: ${agentId}`);
  return join(dataDir, "reads", agentId);
}

/** Where an agent's run config lives (<data>/agents/<agentId>: settings, MCP file, tmp). */
export function runConfigPath(dataDir: string, agentId: string): string {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(agentId)) throw new Error(`Not an agent id: ${agentId}`);
  return join(dataDir, "agents", agentId);
}

/**
 * Makes an agent's own working copy: a clone of the checked shared sandbox, with origin set
 * back to crew-sandbox's URL and commits signed with the agent's name. One agent can't plant
 * scripts or a CLAUDE.md for another. An existing copy that still passes the check is kept.
 */
export async function makeOwnCopy(o: { source: SandboxDir; dataDir: string; agentId: string; name: string; forbidden: string[] }): Promise<SandboxCheck> {
  const dest = ownCopyPath(o.dataDir, o.agentId);
  if (await lstat(dest).then(() => true, () => false)) return checkOwnCopy(o.dataDir, o.agentId, dest, o.forbidden);
  const origin = await git(o.source, ["remote", "get-url", "origin"]);
  if (!origin) return { ok: false, reason: `The shared sandbox ${o.source} has no origin to copy.` };
  await mkdir(dirname(dest), { recursive: true, mode: 0o700 });
  const cloned = await new Promise<boolean>((resolve) =>
    execFile("git", ["clone", "--quiet", "--no-hardlinks", o.source, dest], { timeout: 120_000 }, (err) => resolve(!err)),
  );
  if (!cloned) return { ok: false, reason: `Weemuu couldn't copy the sandbox to ${dest}.` };
  for (const args of [
    ["remote", "set-url", "origin", origin],
    ["config", "user.name", o.name],
    ["config", "user.email", "agent@crew.invalid"],
  ]) {
    if ((await git(dest, args)) === null) return { ok: false, reason: `Weemuu couldn't set up the copy in ${dest}.` };
  }
  return checkOwnCopy(o.dataDir, o.agentId, dest, o.forbidden);
}

/**
 * The gate's check before each start: the agent's cwd must be ITS OWN copy (ownCopyPath), not
 * the shared clone or another agent's copy, with the git settings Crew gave it. Read as files:
 * the copy's .git is the agent's, so Crew never runs git in it (copygit.ts). `readCopy` is
 * given only for a view refresh of a project the owner let its keepers read (plans/steps.ts
 * readCopyFor): then the copy must be that project's read-only copy, with exactly its origin.
 */
export type ReadCopyCheck = { origin: string };
/**
 * `work`: the start is a step of a plan in a repo the owner opened for work, and the yes still
 * stands (plans/steps.ts workRepoFor reads it at each start). Then the copy's origin may be that
 * repo as well as crew-sandbox; without it, only crew-sandbox passes, as before.
 */
export type WorkRepoCheck = { repo: string };
export function workDirChecker(dataDir: string, forbidden: string[]): (agentId: string, cwd: string, readCopy?: ReadCopyCheck, work?: WorkRepoCheck) => Promise<SandboxCheck> {
  return (agentId, cwd, readCopy, work) => checkOwnCopy(dataDir, agentId, cwd, forbidden, readCopy, work);
}

export async function checkOwnCopy(dataDir: string, agentId: string, cwd: string, forbidden: string[], readCopy?: ReadCopyCheck, work?: WorkRepoCheck): Promise<SandboxCheck> {
  const want = ownCopyPath(dataDir, agentId);
  const s = await lstat(want).catch(() => null);
  if (!s) return { ok: false, reason: `This agent's copy ${want} doesn't exist.` };
  if (s.isSymbolicLink() || !s.isDirectory()) return { ok: false, reason: `This agent's copy ${want} isn't a plain folder.` };
  const real = await realpath(cwd).catch(() => null);
  const own = await realpath(want).catch(() => null);
  if (!real || real !== own) return { ok: false, reason: `${cwd} isn't this agent's own copy of the sandbox` };
  for (const f of forbidden) {
    const other = await realpath(f).catch(() => f);
    if (isInside(real, other) || isInside(other, real)) return { ok: false, reason: `${real} is inside Weemuu's own folder ${other} (or holds it), where an agent could read Weemuu's .env.` };
  }
  const problems = await copyConfigProblems(real, readCopy ? { origin: readCopy.origin } : work ? { workRepo: work.repo } : {}).catch((e: unknown) => [e instanceof Error ? e.message : String(e)]);
  if (problems.length && readCopy) return { ok: false, reason: `${real} isn't the read-only copy of the project Weemuu made: ${problems.join("; ")}.` };
  if (problems.length && work) return { ok: false, reason: `${real} can't be this step's copy: ${problems.join("; ")}. Agents work only on ${SANDBOX_REPO} and on the repos the owner opened for work.` };
  if (problems.length) return { ok: false, reason: `${real} can't be the sandbox: ${problems.join("; ")}. Agents only work on ${SANDBOX_REPO}.` };
  return { ok: true, dir: real as SandboxDir };
}

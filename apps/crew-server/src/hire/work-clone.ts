// Weemuu's work clone of a repo the owner opened for work (plan "Duuni works like Claude Code",
// part 1): <data>/work/github/<owner>/<name>, Weemuu's own, the shared clone of that repo's plans.
// It is to a real repo what the crew-sandbox clone is to crew-sandbox (hire/integrate.ts): plan
// branches come together in it, each step's agent copy is cloned from it, and Weemuu pushes from it
// after the owner's Ship yes (process/push.ts). It is never the read clone in the repos folder
// (connections/github.ts cloneRepo): that one can't push, pullRepo moves its checkout, and it
// belongs to the read yes.
//
// Its only remote is origin, https://github.com/<owner>/<name>.git (checkSandbox with the repo).
// Weemuu fetches with the one-hour token of the repo's GitHub app, given through a 0600 config file
// for that one call (connections/github.ts withGitAuth), never stored: before a new plan branch
// starts, and after a merge. The clone has no checkout (Weemuu's work never touches its files);
// its default branch follows GitHub's by update-ref, and plan branches are Weemuu's own refs.
import { chmod, lstat, mkdir, mkdtemp, readdir, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Secret } from "../secret.ts";
import { parseRepo, withGitAuth } from "../connections/github.ts";
import { gitEnv, runGit } from "./copygit.ts";
import { checkSandbox, type SandboxCheck } from "./sandbox.ts";

/** Where Weemuu's work clone of `repo` lives: <data>/work/github/<owner>/<name>, lower case. */
export function workClonePath(dataDir: string, repo: string): string {
  const p = parseRepo(repo);
  if (!p) throw new Error(`${JSON.stringify(repo)} isn't a GitHub repo`);
  return join(dataDir, "work", "github", p.owner.toLowerCase(), p.name.toLowerCase());
}

/** The only origin a work clone has. */
export const workOrigin = (repo: string) => `https://github.com/${repo.toLowerCase()}.git`;

export interface WorkClonesDeps {
  dataDir: string;
  /** Folders the clone may be neither inside nor around: Weemuu's own repo. */
  forbidden: string[];
  /**
   * The token to read the repo with, from a GitHub app connection that lists it and has the work
   * yes, or null (no such connection: the repo isn't open for work any more).
   */
  token: (repo: string) => Promise<Secret | null>;
  /** Where git fetches from (tests: a local repo). Default: the real https URL. */
  remoteUrl?: (repo: string) => string;
}

/**
 * At start-up: <data>/work/github and each owner folder in it 0750 (see make()). Folders made
 * 0700 before shut the agent user out of clones it may read; this opens only what
 * agent-user.sh's ACL already grants. Plain folders only; a link is left alone.
 */
export async function openWorkFolders(dataDir: string): Promise<void> {
  const top = join(dataDir, "work", "github");
  const st = await lstat(top).catch(() => null);
  if (!st?.isDirectory()) return;
  await chmod(top, 0o750).catch(() => undefined);
  for (const e of await readdir(top, { withFileTypes: true }).catch(() => [])) if (e.isDirectory()) await chmod(join(top, e.name), 0o750).catch(() => undefined);
}

export function createWorkClones(d: WorkClonesDeps) {
  const remoteUrl = d.remoteUrl ?? workOrigin;
  /** One make or fetch per clone at a time in this process. */
  const busy = new Map<string, Promise<unknown>>();
  const one = <T>(key: string, f: () => Promise<T>): Promise<T> => {
    const run = (busy.get(key) ?? Promise.resolve()).catch(() => undefined).then(f);
    busy.set(key, run);
    return run.finally(() => {
      if (busy.get(key) === run) busy.delete(key);
    });
  };
  /** Git with the token for this one call; https only to GitHub (SAFE_GIT allows file:// for tests' local remotes). */
  const authed = async (repo: string, cwd: string, args: string[], timeout = 10 * 60_000) => {
    const token = await d.token(repo);
    if (!token) throw new Error(`${repo} isn't open for work, so Weemuu doesn't fetch it`);
    return withGitAuth(token, gitEnv(), (env) => runGit(["-c", "protocol.https.allow=always", ...args], { cwd, env, timeout }));
  };
  const plain = (cwd: string, args: string[]) => runGit(["-C", cwd, ...args], { cwd, env: gitEnv() });

  async function make(repo: string, dir: string): Promise<void> {
    // <data>/work/github/<owner>: 0750, not 0700. Under agent-user.sh's default ACL a folder's
    // group bits are its ACL mask, and 0700 makes the mask ---, which shuts the agent user out of
    // the clones it is meant to read (Nuvi on Oldbox: EACCES). chmod repairs folders made before.
    await mkdir(dirname(dir), { recursive: true, mode: 0o750 });
    for (const f of [dirname(dirname(dir)), dirname(dir)]) await chmod(f, 0o750).catch(() => undefined);
    const staging = await mkdtemp(`${dir}.cloning-`);
    try {
      const work = join(staging, "repo");
      const cloned = await authed(repo, staging, ["clone", "--quiet", "--no-checkout", "--no-tags", "--", remoteUrl(repo), work]);
      if (cloned.code !== 0) throw new Error(`Weemuu couldn't clone ${repo}: ${cloned.err.trim().slice(0, 300)}`);
      for (const args of [
        ["remote", "set-url", "origin", workOrigin(repo)],
        ["config", "user.name", "Weemuu"],
        ["config", "user.email", "weemuu@crew.invalid"],
      ]) {
        const r = await plain(work, args);
        if (r.code !== 0) throw new Error(`Weemuu couldn't set up its clone of ${repo}: ${r.err.trim().slice(0, 300)}`);
      }
      await rename(work, dir);
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  }

  /** GitHub's branches into refs/remotes/origin, and the default branch moved to GitHub's. */
  async function fetchNow(repo: string, dir: string): Promise<void> {
    const f = await authed(repo, dir, ["-C", dir, "fetch", "--quiet", "--no-tags", "--", remoteUrl(repo), "+refs/heads/*:refs/remotes/origin/*"]);
    if (f.code !== 0) throw new Error(`Weemuu couldn't fetch ${repo}: ${f.err.trim().slice(0, 300)}`);
    const head = (await plain(dir, ["symbolic-ref", "--quiet", "HEAD"])).out.trim();
    if (!/^refs\/heads\/[A-Za-z0-9._/-]+$/.test(head)) return;
    const theirs = `refs/remotes/origin/${head.slice("refs/heads/".length)}`;
    const tip = (await plain(dir, ["rev-parse", "--verify", "--quiet", `${theirs}^{commit}`])).out.trim();
    if (!/^[0-9a-f]{40}$/.test(tip)) return;
    const moved = await plain(dir, ["update-ref", "-m", "Weemuu: GitHub's default branch", head, tip]);
    if (moved.code !== 0) throw new Error(`Weemuu couldn't move its clone of ${repo} to GitHub's ${head}: ${moved.err.trim().slice(0, 300)}`);
  }

  return {
    path: (repo: string) => workClonePath(d.dataDir, repo),
    /** The clone as it is, checked (origin that repo only, nowhere near Weemuu's own folder). */
    check: (repo: string): Promise<SandboxCheck> => checkSandbox(workClonePath(d.dataDir, repo), { forbidden: d.forbidden, repo: repo.toLowerCase() }),
    /**
     * Made when missing, and fetched when `fetch` (before a new plan branch starts): then checked.
     * A failed fetch of a clone that is there is no failure: the plan starts from what it has.
     */
    async ready(repo: string, o: { fetch?: boolean } = {}): Promise<SandboxCheck> {
      const dir = workClonePath(d.dataDir, repo);
      return one(dir, async () => {
        const there = await lstat(dir).catch(() => null);
        if (there && (there.isSymbolicLink() || !there.isDirectory())) return { ok: false as const, reason: `Weemuu's clone of ${repo} isn't a plain folder.` };
        try {
          if (!there) await make(repo, dir);
          else if (o.fetch) await fetchNow(repo, dir).catch((e: unknown) => console.error(`work clone: ${e instanceof Error ? e.message : String(e)}`));
        } catch (e) {
          return { ok: false as const, reason: e instanceof Error ? e.message : String(e) };
        }
        return checkSandbox(dir, { forbidden: d.forbidden, repo: repo.toLowerCase() });
      });
    },
    /** After a merge: GitHub's branches again, when the clone is there. Never makes one. */
    async fetchAfterMerge(repo: string): Promise<void> {
      const dir = workClonePath(d.dataDir, repo);
      if (!(await lstat(dir).catch(() => null))) return;
      await one(dir, () => fetchNow(repo, dir));
    },
  };
}

export type WorkClones = ReturnType<typeof createWorkClones>;

// GitHub for Connections with a pasted token (the fallback; Connect GitHub makes an app,
// github-app.ts). Then pick a repo, and Weemuu makes a read-only clone of it in the repos
// folder for a new project.
//
// The token goes to GitHub in an Authorization header and nowhere else: never in a URL, a
// command line, the environment, an error, a log line, or the clone's .git/config. For git it
// is in a 0600 config file for the length of one call.
import { spawn } from "node:child_process";
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Secret } from "../secret.ts";
import { withPrivateTemp } from "./temp.ts";

const API = "https://api.github.com";

export type Fetch = (
  url: string,
  init: { method?: string; headers: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ status: number; json: () => Promise<unknown>; headers?: { get(name: string): string | null } }>;

/** Scopes that let a classic token write to, delete or administer every repo the owner has. */
const BROAD = (s: string) => s === "repo" || s === "public_repo" || s === "delete_repo" || s.startsWith("admin:");

/**
 * What a pasted token is, from GitHub's own answer: a classic token names its scopes in
 * X-OAuth-Scopes; a fine-grained one sends no such header. The token is accepted either way;
 * a broad one is flagged on its card.
 */
export function tokenFlags(scopesHeader: string | null): { tokenKind: "classic" | "fine_grained"; scopes?: string[]; broadScope: boolean } {
  if (scopesHeader === null) return { tokenKind: "fine_grained", broadScope: false };
  const scopes = scopesHeader
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^[a-z:_]{1,40}$/.test(s))
    .slice(0, 50);
  return { tokenKind: "classic", scopes, broadScope: scopes.some(BROAD) };
}

/**
 * no_permission: the app's install may not do this (it was made read only); invalid: GitHub
 * refused the request as it stands (422), e.g. a pull request with nothing to merge.
 */
export type GitHubErrorCode = "expired" | "rejected" | "unreachable" | "not_found" | "bad_repo" | "clone_failed" | "exists" | "no_permission" | "invalid" | "conflict" | "not_mergeable";

export class GitHubError extends Error {
  readonly code: GitHubErrorCode;
  constructor(code: GitHubErrorCode) {
    super(code);
    this.name = "GitHubError";
    this.code = code;
  }
}

/** owner/name as GitHub allows them, lower-cased for folder names. */
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const NAME = /^[A-Za-z0-9._-]{1,100}$/;

export function parseRepo(raw: unknown): { owner: string; name: string; fullName: string } | null {
  if (typeof raw !== "string") return null;
  const m = /^([^/]+)\/([^/]+)$/.exec(raw.trim());
  if (!m || !OWNER.test(m[1]!) || !NAME.test(m[2]!) || m[2] === "." || m[2] === ".." || m[2]!.endsWith(".git")) return null;
  return { owner: m[1]!, name: m[2]!, fullName: `${m[1]}/${m[2]}` };
}

export interface Repo {
  fullName: string;
  private: boolean;
  defaultBranch: string;
  description: string | null;
  /** GitHub's size of the repo in KB (its `size`), when GitHub gave one: Connect shows it and refuses over 1 GB. */
  size?: number;
}

/** GitHub's `size` (KB), kept only when it is a whole number. */
export const sizeOf = (v: unknown): { size?: number } => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? { size: v } : {});

const asRepo = (r: unknown): Repo | null => {
  const o = r as { full_name?: unknown; private?: unknown; default_branch?: unknown; description?: unknown; size?: unknown } | null;
  if (!o || typeof o.full_name !== "string" || !parseRepo(o.full_name) || typeof o.default_branch !== "string" || !/^[A-Za-z0-9._/-]{1,200}$/.test(o.default_branch)) return null;
  return { fullName: o.full_name, private: o.private === true, defaultBranch: o.default_branch, description: typeof o.description === "string" ? o.description.slice(0, 300) : null, ...sizeOf(o.size) };
};

export function createGitHub(o: { fetch?: Fetch; timeoutMs?: number } = {}) {
  const doFetch: Fetch = o.fetch ?? ((url, init) => fetch(url, init));
  const timeoutMs = o.timeoutMs ?? 15_000;

  /** A call to GitHub's API with the token in the header. Throws codes, never text from GitHub. */
  async function api(token: Secret, path: string): Promise<{ status: number; body: unknown; scopes: string | null }> {
    let res: Awaited<ReturnType<Fetch>>;
    try {
      res = await doFetch(API + path, {
        headers: {
          authorization: `Bearer ${token.reveal()}`,
          accept: "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          "user-agent": "weemuu",
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new GitHubError("unreachable");
    }
    if (res.status === 401) throw new GitHubError("expired");
    if (res.status === 403 || res.status === 429) throw new GitHubError("rejected");
    if (res.status === 404) throw new GitHubError("not_found");
    if (res.status !== 200) throw new GitHubError("unreachable");
    return { status: res.status, body: await res.json().catch(() => null), scopes: res.headers?.get("x-oauth-scopes") ?? null };
  }

  return {
    /** Test: who the token belongs to, and what kind of token it is. A real call, not a cached "signed in". */
    async user(token: Secret): Promise<{ login: string; flags: ReturnType<typeof tokenFlags> }> {
      const { body, scopes } = await api(token, "/user");
      const login = (body as { login?: unknown } | null)?.login;
      if (typeof login !== "string" || !OWNER.test(login)) throw new GitHubError("unreachable");
      return { login, flags: tokenFlags(scopes) };
    },

    /** The repos this token can read, most recently pushed first (up to 300). */
    async repos(token: Secret): Promise<Repo[]> {
      const out: Repo[] = [];
      for (let page = 1; page <= 3; page++) {
        const { body } = await api(token, `/user/repos?per_page=100&sort=pushed&page=${page}`);
        if (!Array.isArray(body)) break;
        for (const r of body) {
          const repo = asRepo(r);
          if (repo) out.push(repo);
        }
        if (body.length < 100) break;
      }
      return out;
    },

    async repo(token: Secret, fullName: string): Promise<Repo> {
      const p = parseRepo(fullName);
      if (!p) throw new GitHubError("bad_repo");
      const repo = asRepo((await api(token, `/repos/${encodeURIComponent(p.owner)}/${encodeURIComponent(p.name)}`)).body);
      if (!repo) throw new GitHubError("unreachable");
      return repo;
    },
  };
}

export type GitHub = ReturnType<typeof createGitHub>;

/**
 * Git's config for one call with the token: the Authorization header for github.com, no
 * credential helper, no hooks. It goes in a 0600 file that GIT_CONFIG_GLOBAL names, not in
 * the environment, because `ps eww` shows a process's environment to the same user.
 */
export function gitAuthConfig(token: Secret): string {
  const basic = Buffer.from(`x-access-token:${token.reveal()}`).toString("base64");
  return ['[http "https://github.com/"]', `\textraheader = "Authorization: Basic ${basic}"`, "[credential]", '\thelper = ""', "[core]", "\thooksPath = /dev/null", ""].join("\n");
}

/** Git's environment around that file: no system config, no prompts, nothing else read. */
export function gitAuthEnv(configPath: string, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base, GIT_CONFIG_GLOBAL: configPath, GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "/bin/false" };
  // Config given by environment would sit beside the file; none is wanted.
  for (const k of Object.keys(env)) if (k === "GIT_CONFIG_COUNT" || k.startsWith("GIT_CONFIG_KEY_") || k.startsWith("GIT_CONFIG_VALUE_") || k === "GIT_CONFIG_PARAMETERS") delete env[k];
  return env;
}

/** Runs f with git's environment for the token; the config file is removed after (temp.ts sweeps what a kill left). */
export function withGitAuth<T>(token: Secret, base: NodeJS.ProcessEnv | undefined, f: (env: NodeJS.ProcessEnv) => Promise<T>): Promise<T> {
  return withPrivateTemp("weemuu-git-", async (dir) => {
    const path = join(dir, "gitconfig");
    await writeFile(path, gitAuthConfig(token), { mode: 0o600 });
    return f(gitAuthEnv(path, base));
  });
}

const runGit = (args: string[], env: NodeJS.ProcessEnv, cwd: string | undefined, timeoutMs: number) =>
  new Promise<number | null>((resolve) => {
    const child = spawn("git", args, { env, cwd, stdio: "ignore" });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on("error", () => (clearTimeout(timer), resolve(null)));
    child.on("exit", (c) => (clearTimeout(timer), resolve(c)));
  });

/** Where a repo's clone goes: <reposDir>/github/<owner>/<name>, lower case. */
export function clonePath(reposDir: string, fullName: string): string {
  const p = parseRepo(fullName);
  if (!p) throw new GitHubError("bad_repo");
  return join(reposDir, "github", p.owner.toLowerCase(), p.name.toLowerCase());
}

/** One clone per folder at a time in this process; a second call waits for the first. */
const cloning = new Map<string, Promise<unknown>>();

async function earlierClone(dir: string, url: string): Promise<boolean> {
  const st = await lstat(dir).catch(() => null);
  if (!st) return false;
  if (!st.isDirectory() || st.isSymbolicLink()) throw new GitHubError("exists");
  const cfg = await readFile(join(dir, ".git", "config"), "utf8").catch(() => "");
  if (!cfg.includes(`url = ${url}`)) throw new GitHubError("exists");
  return true;
}

/**
 * A read-only clone of the default branch: no push URL, no hooks, nothing of the token left
 * behind. A folder already there is refused unless it is this repo's earlier clone. The clone
 * is made in a temp folder beside it and renamed into place, so a half-made clone is never
 * seen there, and a failed one never removes someone else's.
 */
export async function cloneRepo(o: { token: Secret; repo: Repo; reposDir: string; git?: typeof runGit; timeoutMs?: number; env?: NodeJS.ProcessEnv }): Promise<{ dir: string; reused: boolean }> {
  const dir = clonePath(o.reposDir, o.repo.fullName);
  const before = cloning.get(dir);
  const run = (before ?? Promise.resolve()).catch(() => undefined).then(() => cloneOnce(o, dir));
  cloning.set(dir, run);
  try {
    return await run;
  } finally {
    if (cloning.get(dir) === run) cloning.delete(dir);
  }
}

async function cloneOnce(o: { token: Secret; repo: Repo; git?: typeof runGit; timeoutMs?: number; env?: NodeJS.ProcessEnv }, dir: string): Promise<{ dir: string; reused: boolean }> {
  const git = o.git ?? runGit;
  const url = `https://github.com/${o.repo.fullName}.git`;
  if (await earlierClone(dir, url)) return { dir, reused: true };
  await mkdir(dirname(dir), { recursive: true, mode: 0o700 });
  const staging = await mkdtemp(`${dir}.cloning-`);
  const work = join(staging, "repo");
  try {
    const ok = await withGitAuth(o.token, o.env, async (env) => {
      if ((await git(["clone", "--single-branch", "--branch", o.repo.defaultBranch, "--no-tags", "--", url, work], env, undefined, o.timeoutMs ?? 10 * 60_000)) !== 0) return false;
      // Read-only: Weemuu never pushes from this folder; writes go through the approval gate.
      return (await git(["config", "remote.origin.pushurl", "no-push://read-only"], env, work, 30_000)) === 0;
    });
    if (!ok) throw new GitHubError("clone_failed");
    try {
      await rename(work, dir);
    } catch {
      // Another Weemuu made it first: use that one if it is this repo.
      if (await earlierClone(dir, url)) return { dir, reused: true };
      throw new GitHubError("clone_failed");
    }
    return { dir, reused: false };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

/** Brings the clone up to date: fast-forward only. */
export async function pullRepo(o: { token: Secret; dir: string; git?: typeof runGit; timeoutMs?: number; env?: NodeJS.ProcessEnv }): Promise<void> {
  const git = o.git ?? runGit;
  const code = await withGitAuth(o.token, o.env, (env) => git(["pull", "--ff-only", "--no-tags"], env, o.dir, o.timeoutMs ?? 5 * 60_000));
  if (code !== 0) throw new GitHubError("clone_failed");
}

/** The repo in a GitHub https origin (https://github.com/owner/name[.git]), lower case, or null. */
export function githubRepoOf(origin: string): string | null {
  const m = /^https:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(origin.trim());
  const p = m ? parseRepo(`${m[1]}/${m[2]}`) : null;
  return p ? p.fullName.toLowerCase() : null;
}

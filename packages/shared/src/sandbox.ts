// Where hired agents may work: crew-sandbox always (hires, trials, tasks outside a project), and
// a repo the owner opened for work (CLAUDE.md "Code"; crew-server reads that yes at each check).
// Shared by crew-server (which checks the clone before every hire and every start) and
// `pnpm sandbox` (which makes the crew-sandbox clone), so both use the same rules.
import { isAbsolute, join, relative, resolve, sep } from "node:path";

export const SANDBOX_REPO = "tmlunde/crew-sandbox";
export const DEFAULT_SANDBOX_URL = `https://github.com/${SANDBOX_REPO}.git`;

// github.com only; owner/repo exactly, with or without .git, over https or ssh.
const ORIGIN = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/;

/** owner/name (lower case) of a github.com URL, over https or ssh; null for anything else. */
export function githubRepoOfUrl(url: string): string | null {
  const m = ORIGIN.exec(url.trim());
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : null;
}

/** True only for a URL of tmlunde/crew-sandbox on GitHub. */
export function isSandboxOrigin(url: string): boolean {
  return githubRepoOfUrl(url) === SANDBOX_REPO;
}

/**
 * True only for a URL of one of `allowed` (owner/name) on GitHub: where a Weemuu may work. That
 * is crew-sandbox, and a repo the owner opened for work ("Let the team work here"), named by the
 * caller, which reads the owner's yes from the database at each check.
 */
export function isAllowedOrigin(url: string, allowed: readonly string[]): boolean {
  const repo = githubRepoOfUrl(url);
  return !!repo && allowed.some((a) => a.toLowerCase() === repo);
}

/**
 * Where the sandbox goes when CREW_SANDBOX_DIR isn't set: the user's data folder, never
 * inside Crew's repo (whose .env holds the board token). $XDG_DATA_HOME/crew/crew-sandbox,
 * else ~/.local/share/crew/crew-sandbox. The same on Linux and Mac; nothing is committed.
 */
export function defaultSandboxDir(env: Record<string, string | undefined>, home: string): string {
  return join(crewDataDir(env, home), "crew-sandbox");
}

/** Crew's per-user data folder: $XDG_DATA_HOME/crew, else ~/.local/share/crew. Never inside the repo. */
export function crewDataDir(env: Record<string, string | undefined>, home: string): string {
  const xdg = env.XDG_DATA_HOME?.trim();
  return join(xdg && isAbsolute(xdg) ? xdg : join(home, ".local", "share"), "crew");
}

/** CREW_SANDBOX_DIR as a full path: relative values are taken from the repo root. */
export function sandboxPath(value: string | undefined, repoRoot: string, env: Record<string, string | undefined>, home: string): string {
  return value?.trim() ? resolve(repoRoot, value.trim()) : defaultSandboxDir(env, home);
}

/** True when `child` is `parent` or inside it. Both should be real (resolved) paths. */
export function isInside(child: string, parent: string): boolean {
  const r = relative(parent, child);
  return r === "" || (!r.startsWith(`..${sep}`) && r !== ".." && !isAbsolute(r));
}

/**
 * Why the clone's remotes aren't only the one repo it is for, or null when they are. `repo` is
 * crew-sandbox unless given: Weemuu's work clone of a repo the owner opened for work.
 */
export function remoteProblem(r: { remotes: string[]; fetchUrls: string[]; pushUrls: string[] }, repo: string = SANDBOX_REPO): string | null {
  const others = r.remotes.filter((name) => name !== "origin");
  if (others.length) return `it has other remotes (${others.join(", ")}); the sandbox may only have origin`;
  if (!r.remotes.includes("origin") || !r.fetchUrls.length) return "it has no origin remote";
  const wrong = [...new Set([...r.fetchUrls, ...r.pushUrls])].filter((u) => !isAllowedOrigin(u, [repo]));
  if (wrong.length) return `its origin points at ${wrong.join(", ")}, not ${repo.toLowerCase()}`;
  return null;
}

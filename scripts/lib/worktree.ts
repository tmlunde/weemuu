// Pure parts of `pnpm wt`, `pnpm vt` and `pnpm check:fast`: names, ports, .env text and file lists.
import { setEnvValue, type EnvMap } from "./env.ts";
import { testDatabaseUrl } from "./db.ts";

/** A branch name as a folder and database suffix: `feat/agent-speed` → `agent_speed`. */
export function slugFor(branch: string): string {
  const last = branch.replace(/^(feat|fix|chore|local)\//, "");
  const slug = last.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30);
  if (!slug) throw new Error(`can't make a name from branch "${branch}"`);
  return slug;
}

/** Databases `pnpm wt` makes for a slug. `--remove` drops only names of exactly this shape. */
export function databasesFor(slug: string): { crew: string; crewTest: string } {
  return { crew: `crew_wt_${slug}`, crewTest: `crew_wt_${slug}_test` };
}

/**
 * True when a database name is one `pnpm wt` made for this slug (so it may be dropped), or the
 * Paperclip one it made for a worktree from before Paperclip went (paperclip_wt_<slug>).
 */
export function isWorktreeDatabase(name: string, slug: string): boolean {
  return [...Object.values(databasesFor(slug)), `paperclip_wt_${slug}`].includes(name) && /^[a-z0-9_]+$/.test(name);
}

/** A start port per slug, so two worktrees rarely probe the same ports. */
export function portOffset(slug: string): number {
  let h = 0;
  for (const c of slug) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (h % 40) * 5;
}

/** Ports already written in other worktrees' .env files (they may start later). */
export function portsInEnv(env: EnvMap): number[] {
  return ["CREW_PORT", "CREW_WEB_PORT"].map((k) => Number(env[k])).filter((n) => Number.isInteger(n) && n > 0);
}

export interface WorktreePorts {
  crew: number;
  web: number;
}

/** The worktree's .env: .env.example with its own ports and databases, on the same Postgres server. */
export function worktreeEnv(example: string, slug: string, ports: WorktreePorts, pgBase = "postgres://localhost:5432"): string {
  const db = databasesFor(slug);
  const values: EnvMap = {
    CREW_PORT: String(ports.crew),
    CREW_DATABASE_URL: `${pgBase}/${db.crew}`,
    CREW_TEST_DATABASE_URL: `${pgBase}/${db.crewTest}`,
    CREW_WEB_PORT: String(ports.web),
    CREW_ALLOWED_ORIGINS: `http://127.0.0.1:${ports.web},http://localhost:${ports.web}`,
  };
  let text = example;
  for (const [k, v] of Object.entries(values)) text = setEnvValue(text, k, v);
  return text;
}

/** The Postgres server part of a database URL (`postgres://u@host:5432`), so new databases sit beside it. */
export function pgBaseOf(url: string): string {
  const u = new URL(url);
  u.pathname = "";
  u.search = "";
  return u.toString().replace(/\/+$/, "");
}

/** Env for tests: CREW_TEST_DATABASE_URL from .env, else CREW_DATABASE_URL + "_test". */
export function testEnv(dotEnv: EnvMap, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out = { ...env };
  const set = out.CREW_TEST_DATABASE_URL || dotEnv.CREW_TEST_DATABASE_URL;
  const base = out.CREW_DATABASE_URL || dotEnv.CREW_DATABASE_URL;
  if (set) out.CREW_TEST_DATABASE_URL = set;
  else if (base) out.CREW_TEST_DATABASE_URL = testDatabaseUrl(base);
  if (!out.PGHOST && dotEnv.PGHOST) out.PGHOST = dotEnv.PGHOST;
  return out;
}

/** Changed files worth linting and testing: TypeScript/JavaScript sources that still exist. */
export function lintable(files: string[]): string[] {
  return files.filter((f) => /\.(ts|tsx|js|mjs)$/.test(f) && !f.startsWith("vendor/") && !f.includes("node_modules/"));
}

/** Parses `git worktree list --porcelain` into path and branch pairs. */
export function parseWorktrees(porcelain: string): { path: string; branch: string | null }[] {
  return porcelain
    .split("\n\n")
    .map((block) => {
      const path = /^worktree (.+)$/m.exec(block)?.[1];
      const branch = /^branch refs\/heads\/(.+)$/m.exec(block)?.[1] ?? null;
      return path ? { path, branch } : null;
    })
    .filter((w): w is { path: string; branch: string | null } => w !== null);
}


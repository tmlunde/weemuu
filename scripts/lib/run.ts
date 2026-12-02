import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { parseEnv, type EnvMap } from "./env.ts";

export const ROOT = resolve(dirname(import.meta.dirname), "..");

export function run(cmd: string, args: string[], cwd = ROOT, env: NodeJS.ProcessEnv = process.env): void {
  console.log(`$ ${cmd} ${args.join(" ")}${cwd === ROOT ? "" : `   (in ${cwd})`}`);
  const r = spawnSync(cmd, args, { cwd, env, stdio: "inherit" });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed (exit ${r.status ?? r.signal})`);
}

export function output(cmd: string, args: string[], cwd = ROOT): string {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout.trim();
}

/**
 * Reads .env from the repo root. A server install's PGHOST (the Postgres socket folder) is
 * also put in process.env unless it's already set: node-pg, postgres.js and the processes
 * these scripts start read it from there, and `postgres:///name` URLs need it.
 */
export function readDotEnv(): EnvMap {
  const env = parseEnv(readFileSync(join(ROOT, ".env"), "utf8"));
  if (env.PGHOST && !process.env.PGHOST) process.env.PGHOST = env.PGHOST;
  return env;
}

/** Resolves a path from .env against the repo root, so relative paths work on any machine. */
export const fromRoot = (p: string): string => (isAbsolute(p) ? p : join(ROOT, p));

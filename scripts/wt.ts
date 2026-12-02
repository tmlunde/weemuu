// pnpm wt <branch>           a worktree beside the main checkout, ready to work in:
//                            from origin/<branch> if it exists, else a new branch from origin/main;
//                            installed; its own .env (ports and databases no other checkout uses);
//                            its test database made, so `pnpm vt` and `pnpm check:fast` work at once.
//                            For the full stack (smoke, safety) run `pnpm bootstrap` in it.
// pnpm wt --remove <branch>  removes that worktree (git refuses if it has uncommitted changes)
//                            and drops only the databases `pnpm wt` made for it.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import pg from "pg";
import { ensureDatabase } from "./lib/db.ts";
import { parseEnv } from "./lib/env.ts";
import { freePort } from "./lib/ports.ts";
import { ROOT, output, run } from "./lib/run.ts";
import { databasesFor, isWorktreeDatabase, parseWorktrees, pgBaseOf, portOffset, portsInEnv, slugFor, worktreeEnv } from "./lib/worktree.ts";

const args = process.argv.slice(2);
const remove = args[0] === "--remove";
const branch = (remove ? args[1] : args[0]) ?? "";
if (!branch || branch.startsWith("-")) {
  console.log("Usage: pnpm wt <branch>   |   pnpm wt --remove <branch>");
  process.exit(1);
}
const slug = slugFor(branch);
const worktrees = parseWorktrees(output("git", ["worktree", "list", "--porcelain"]));
const main = worktrees[0]!.path;

if (remove) await removeWorktree();
else await addWorktree();

async function addWorktree(): Promise<void> {
  const path = join(dirname(main), `${basename(main)}-${slug}`);
  if (existsSync(path)) throw new Error(`${path} already exists`);
  if (worktrees.some((w) => w.branch === branch)) throw new Error(`${branch} is already checked out in another worktree`);
  fetchOrigin();
  const remoteHas = spawnSync("git", ["rev-parse", "--verify", "-q", `origin/${branch}`], { cwd: ROOT }).status === 0;
  const localHas = spawnSync("git", ["rev-parse", "--verify", "-q", `refs/heads/${branch}`], { cwd: ROOT }).status === 0;
  if (localHas) run("git", ["worktree", "add", path, branch]);
  else if (remoteHas) run("git", ["worktree", "add", "--track", "-b", branch, path, `origin/${branch}`]);
  else run("git", ["worktree", "add", "--no-track", "-b", branch, path, "origin/main"]);
  run("pnpm", ["install", "--frozen-lockfile"], path);

  // Ports: start from a per-branch offset and skip any port another worktree's .env names.
  const taken = worktrees.flatMap((w) => {
    const f = join(w.path, ".env");
    return existsSync(f) ? portsInEnv(parseEnv(readFileSync(f, "utf8"))) : [];
  });
  const o = portOffset(slug);
  const crew = await freePort(4400 + o, taken);
  const web = await freePort(5400 + o, taken);
  if (!crew || !web) throw new Error("no free ports near 4400/5400");

  const mainEnv = existsSync(join(main, ".env")) ? parseEnv(readFileSync(join(main, ".env"), "utf8")) : {};
  const pgBase = mainEnv.CREW_DATABASE_URL ? pgBaseOf(mainEnv.CREW_DATABASE_URL) : "postgres://localhost:5432";
  const env = worktreeEnv(readFileSync(join(path, ".env.example"), "utf8"), slug, { crew, web }, pgBase);
  writeFileSync(join(path, ".env"), env, { mode: 0o600 });
  const db = databasesFor(slug);
  console.log(`${db.crewTest}: ${await ensureDatabase(`${pgBase}/${db.crewTest}`)}`);

  console.log(`
Ready: ${path}
  branch ${branch} · crew-server ${crew} · web ${web}
  databases ${db.crew}, ${db.crewTest} (only the test one exists yet)
Next: cd into it; pnpm vt <file> and pnpm check:fast work now.
Full stack for smoke/safety: pnpm bootstrap there (fills secrets, makes the other database).
When merged: pnpm wt --remove ${branch}`);
}

async function removeWorktree(): Promise<void> {
  const wt = worktrees.find((w) => w.branch === branch);
  if (!wt) throw new Error(`no worktree has ${branch} checked out`);
  if (wt.path === main) throw new Error("that is the main checkout; it is never removed");
  const envFile = join(wt.path, ".env");
  const env = existsSync(envFile) ? parseEnv(readFileSync(envFile, "utf8")) : {};
  run("git", ["worktree", "remove", wt.path]); // refuses on uncommitted changes
  // PAPERCLIP_DATABASE_URL: a worktree made before Paperclip went has one too.
  for (const key of ["CREW_DATABASE_URL", "CREW_TEST_DATABASE_URL", "PAPERCLIP_DATABASE_URL"]) {
    const url = env[key];
    if (!url) continue;
    const name = decodeURIComponent(new URL(url).pathname.slice(1));
    if (!isWorktreeDatabase(name, slug)) {
      console.log(`kept ${name}: not a database pnpm wt made for ${branch}`);
      continue;
    }
    const admin = new URL(url);
    admin.pathname = "/postgres";
    const client = new pg.Client({ connectionString: admin.toString() });
    await client.connect();
    try {
      await client.query(`DROP DATABASE IF EXISTS "${name}"`);
      console.log(`dropped ${name}`);
    } finally {
      await client.end();
    }
  }
  console.log(`Removed ${wt.path}. The branch ${branch} is kept.`);
}

function fetchOrigin(): void {
  // Another session fetching at the same time holds a ref lock: retry instead of going on.
  for (let i = 0; i < 3; i++) {
    if (spawnSync("git", ["fetch", "-q", "origin"], { cwd: ROOT, stdio: "inherit" }).status === 0) return;
    spawnSync("sleep", ["2"]);
  }
  throw new Error("git fetch origin failed three times");
}

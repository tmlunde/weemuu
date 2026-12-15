// What scripts/install.sh does in Node, from the app folder:
//   node scripts/install-helper.ts env --crew-port N --data-dir D [--db-host H --db-name N]
//   node scripts/install-helper.ts units --out D --node-bin D --crew-port N --crew-memory S
//   node scripts/install-helper.ts drop-databases   Crew's database from .env, only if this user owns it
//   node scripts/install-helper.ts launchd --out D --node-bin D --data-dir D --crew-port N   (macOS)
//   node scripts/install-helper.ts cli --out FILE --node-bin D                the `weemuu` command
//   node scripts/install-helper.ts free-port --from N [--not M]                the first free port from N on
//   node scripts/install-helper.ts env-port KEY                                a port the existing .env names
//   node scripts/install-helper.ts backup --dir D --label V [--keep N]          Crew's database before an update; the newest N stay
//   node scripts/install-helper.ts prune-releases --dir D [--keep N] [--current V]   old release files beside the one installed
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { ROOT, readDotEnv } from "./lib/run.ts";
import { serverEnv } from "./lib/server-env.ts";
import { units } from "./lib/units.ts";
import { agents } from "./lib/launchd.ts";
import { cliScript } from "./lib/cli.ts";
import { freePort } from "./lib/ports.ts";
import { backupName, oldBackups, oldReleases } from "./lib/releases.ts";

const [cmd, ...rest] = process.argv.slice(2);
const arg = (name: string): string | undefined => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const need = (name: string): string => {
  const v = arg(name);
  if (!v) throw new Error(`--${name} is needed`);
  return v;
};
const port = (name: string) => Number(need(name));
const envPath = join(ROOT, ".env");

if (cmd === "env") {
  const existing = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
  const host = arg("db-host");
  const name = arg("db-name");
  const databases = !existing || host || name ? { host: host ?? (process.platform === "linux" ? "/var/run/postgresql" : "localhost"), crew: name ?? "crew" } : null;
  const text = serverEnv(readFileSync(join(ROOT, ".env.example"), "utf8"), existing, () => randomBytes(32).toString("hex"), {
    crewPort: port("crew-port"),
    dataDir: need("data-dir"),
    databases,
  });
  writeFileSync(envPath, text, { mode: 0o600 });
  chmodSync(envPath, 0o600);
  console.log(existing ? "Updated .env (server settings)" : "Created .env (server settings, fresh secrets)");
} else if (cmd === "units") {
  const out = need("out");
  mkdirSync(out, { recursive: true });
  for (const u of units({
    home: homedir(),
    appDir: ROOT,
    nodeBin: need("node-bin"),
    crewPort: port("crew-port"),
    crewMemory: need("crew-memory"),
  })) {
    writeFileSync(join(out, u.name), u.text);
    console.log(`Wrote ${join(out, u.name)}`);
  }
} else if (cmd === "launchd") {
  const out = need("out");
  mkdirSync(out, { recursive: true });
  mkdirSync(join(need("data-dir"), "logs"), { recursive: true });
  for (const a of agents({ home: homedir(), appDir: ROOT, nodeBin: need("node-bin"), dataDir: need("data-dir"), crewPort: port("crew-port") })) {
    writeFileSync(join(out, a.file), a.text);
    console.log(`Wrote ${join(out, a.file)}`);
  }
} else if (cmd === "cli") {
  const out = need("out");
  writeFileSync(out, cliScript({ appDir: ROOT, nodeBin: need("node-bin") }), { mode: 0o755 });
  chmodSync(out, 0o755);
  console.log(`Wrote ${out}`);
} else if (cmd === "free-port") {
  const not = arg("not");
  const p = await freePort(port("from"), not ? [Number(not)] : []);
  if (p === null) process.exit(1);
  console.log(p);
} else if (cmd === "env-port") {
  // On an update, the ports the last install chose (maybe after a busy port) stay.
  const v = existsSync(envPath) ? readDotEnv()[need("key")] : undefined;
  if (v && /^\d+$/.test(v)) console.log(v);
} else if (cmd === "drop-databases") {
  const env = readDotEnv();
  const me = userInfo().username;
  // Only Weemuu's own database (CREW_DATABASE_URL), and only one this user owns.
  const url = new URL(env.CREW_DATABASE_URL ?? "");
  const name = decodeURIComponent(url.pathname.slice(1));
  if (!/^[a-z_][a-z0-9_]*$/.test(name) || name === "postgres") throw new Error(`CREW_DATABASE_URL: won't drop "${name}"`);
  url.pathname = "/postgres";
  const c = new pg.Client({ connectionString: url.toString() });
  await c.connect();
  try {
    const r = await c.query<{ owner: string }>("SELECT r.rolname AS owner FROM pg_database d JOIN pg_roles r ON r.oid = d.datdba WHERE d.datname = $1", [name]);
    const owner = r.rows[0]?.owner;
    if (!owner) console.log(`${name}: not there`);
    else if (owner !== me && owner !== (url.username || me)) console.log(`${name}: belongs to ${owner}, kept`);
    else {
      await c.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      console.log(`${name}: dropped`);
    }
  } finally {
    await c.end();
  }
} else if (cmd === "backup") {
  // Before an update starts the new code (and its migrations): one pg_dump of Crew's own
  // database, private to this user. A failed one says so and the update goes on, as before.
  const dir = need("dir");
  const url = existsSync(envPath) ? readDotEnv().CREW_DATABASE_URL : undefined;
  if (!url) {
    console.log("No database in .env yet: no backup.");
  } else {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, backupName(need("label")));
    const part = `${file}.part`;
    const r = spawnSync("pg_dump", ["--format=custom", "--no-owner", `--file=${part}`, url], { stdio: ["ignore", "ignore", "pipe"], timeout: 30 * 60_000 });
    if (r.status === 0) {
      chmodSync(part, 0o600);
      renameSync(part, file);
      console.log(`Backed up the database to ${file}`);
    } else {
      rmSync(part, { force: true });
      console.log(`The database wasn't backed up (${r.error ? r.error.message : (r.stderr?.toString().trim().split("\n")[0] ?? `exit ${r.status}`)}); going on.`);
    }
    const files = readdirSync(dir).map((name) => ({ name, mtimeMs: statSync(join(dir, name)).mtimeMs }));
    for (const name of oldBackups(files, Number(arg("keep") ?? 2))) {
      rmSync(join(dir, name), { force: true });
      console.log(`Removed the older backup ${name}`);
    }
  }
} else if (cmd === "prune-releases") {
  const dir = need("dir");
  // Never the app folder itself, whatever it is called.
  const gone = oldReleases(existsSync(dir) ? readdirSync(dir) : [], Number(arg("keep") ?? 3), arg("current") ?? null).filter((name) => join(dir, name) !== ROOT);
  for (const name of gone) rmSync(join(dir, name), { recursive: true, force: true });
  if (gone.length) console.log(`Removed ${gone.length} older release file${gone.length === 1 ? "" : "s"} in ${dir}`);
} else {
  console.error("Usage: node scripts/install-helper.ts env|units|drop-databases …");
  process.exit(64);
}

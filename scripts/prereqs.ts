// Checks this machine without changing anything.
// Usage: pnpm prereqs                                 tools for local development
//        pnpm prereqs --server [--ports 3290]         a server install (scripts/install.sh):
//          tools, memory, disk, ports, Postgres (from .env's CREW_DATABASE_URL), systemd user
//          mode, linger and the memory controller. Exit 2: an admin must run something first.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { PREREQS_USAGE, checkTools, formatReport, parsePrereqsArgs, probe } from "./lib/prereqs.ts";
import { ROOT, readDotEnv } from "./lib/run.ts";
import { formatVerdict, gather, judge, postgresFacts } from "./lib/server-checks.ts";

let args;
try {
  args = parsePrereqsArgs(process.argv.slice(2));
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}

if (args.help) {
  console.log(PREREQS_USAGE);
  process.exit(0);
}

const { server, ports } = args;
const report = checkTools(probe, undefined, process.platform, server ? "server" : "local");
const text = formatReport(report, process.platform);

if (!server) {
  console.log(text || "All tools found.");
  if (report.missing.length) process.exitCode = 1;
} else {
  if (text) console.log(`${text}\n`);
  if (!existsSync(join(ROOT, ".env"))) throw new Error("No .env yet: scripts/install.sh writes it before this check.");
  const env = readDotEnv();
  if (!env.CREW_DATABASE_URL) throw new Error("CREW_DATABASE_URL is missing in .env");
  const crew = new URL(env.CREW_DATABASE_URL);
  const names = [decodeURIComponent(crew.pathname.slice(1))];
  const admin = new URL(crew.toString());
  admin.pathname = "/postgres";
  const postgres = await postgresFacts(admin.toString(), names, async (url) => {
    const c = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
    await c.connect();
    return c;
  });
  const verdict = judge(await gather({ ports, home: homedir(), postgres }));
  const out = formatVerdict(verdict);
  console.log(out || "This machine has what Weemuu needs.");
  if (report.missing.length || verdict.stop.length) process.exitCode = 1;
  if (verdict.admin.length) process.exitCode = 2;
}

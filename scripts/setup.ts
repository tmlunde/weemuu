// One-time local setup. Safe to run again.
// Usage: pnpm bootstrap [--no-sandbox] [--server]
//   --no-sandbox  skips the crew-sandbox clone (hiring needs it; `pnpm sandbox` gets it later)
//   --server      for scripts/install.sh: server tool checks, no sandbox, no test database
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ensureDatabase, serverVersion, testDatabaseUrl } from "./lib/db.ts";
import { fillEnv } from "./lib/env.ts";
import { checkTools, formatReport, postgresProblem, probe } from "./lib/prereqs.ts";
import { ROOT, readDotEnv, run } from "./lib/run.ts";

const major = Number(process.versions.node.split(".")[0]);
if (major !== 24) throw new Error(`Node 24 is required, found ${process.versions.node}`);

const server = process.argv.includes("--server");
const noSandbox = server || process.argv.includes("--no-sandbox");

// 0. Tools: stop before changing anything if a required one is missing.
const tools = checkTools(probe, undefined, process.platform, server ? "server" : "local");
const toolReport = formatReport(tools);
if (toolReport) console.log(`${toolReport}\n`);
if (tools.missing.length) {
  console.error("Setup stopped before changing anything. Install the missing tools and run again.");
  process.exit(1);
}

// 1. .env: keep what's there, fill in what's missing.
const envPath = join(ROOT, ".env");
const existing = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
const example = readFileSync(join(ROOT, ".env.example"), "utf8");
writeFileSync(envPath, fillEnv(example, existing, () => randomBytes(32).toString("hex")));
chmodSync(envPath, 0o600);
const env = readDotEnv();
console.log(existing ? "Updated .env" : "Created .env");

// 2. Databases: Weemuu's, and its test database (schemas made and dropped by tests).
const url = env.CREW_DATABASE_URL;
if (!url) throw new Error("CREW_DATABASE_URL is missing in .env");
const problem = postgresProblem(await serverVersion(url).catch((e: unknown) => (e instanceof Error ? e : new Error(String(e)))));
if (problem) throw new Error(`CREW_DATABASE_URL: ${problem}`);
console.log(`CREW_DATABASE_URL: database ${await ensureDatabase(url)}`);
if (!server) console.log(`Weemuu test database: ${await ensureDatabase(testDatabaseUrl(url))}`);

// 3. crew-sandbox, the only repo hired agents work in. Plain git; a failure (offline, say)
//    doesn't stop setup: `pnpm sandbox` can be run again later.
if (noSandbox) console.log("Skipped crew-sandbox (--no-sandbox). Hiring needs it: run `pnpm sandbox` first.");
else {
  try {
    run("node", ["--env-file-if-exists=.env", "scripts/sandbox.ts"]);
  } catch {
    console.warn("Couldn't get crew-sandbox. Run `pnpm sandbox` once you're online; hiring needs it.");
  }
}
if (server) process.exit(0);

console.log(`
Setup done. Next:
  pnpm dev          # crew-server and web; open the link pnpm setup-link prints to claim it
Or, without Vite and dev mode: pnpm build, then pnpm start.`);

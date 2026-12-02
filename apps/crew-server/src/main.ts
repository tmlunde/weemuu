// crew-server's start and stop: config, the pool, migrations, the wiring in wire/*.ts in the
// order the services are built, createServer(createApp(...)) and the signals. One server, no
// Paperclip: the routes are src/lean/'s over the lean schema (migrations 088 on).
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import pg from "pg";
import { createApp } from "./app.ts";
import { createClaim } from "./claim.ts";
import { loadConfig } from "./config.ts";
import { migrate } from "./db/migrate.ts";
import { readInstance } from "./instance.ts";
import { leanPublicUrl } from "./lean/owner.ts";
import { leanSchema } from "./runs/schema.ts";
import { createDbSessionStore } from "./sessions.ts";
import { defaultAddressDeps, enableHttpsCommand } from "./setup/address.ts";
import { RESTART_EXIT_CODE, type Restart } from "./setup/restart.ts";
import { wireLean } from "./wire/lean.ts";
import { wireSandbox } from "./wire/sandbox.ts";
import { wireClaudeSetup } from "./wire/setup.ts";

// .env first; once the database is open, the settings setup saved there fill what .env leaves empty.
let config = loadConfig(process.env);

// This run's id in /api/health: the Address step checks that a domain answers as this server.
const instanceId = randomBytes(12).toString("hex");

// Settings saved in setup that need a fresh start (the public address) restart crew-server:
// under scripts/serve.ts (pnpm start, the services) by itself, else by hand.
const restart: Restart = {
  mode: process.env.CREW_SUPERVISED === "1" ? "supervised" : "manual",
  request: () => {
    console.log("crew-server: restarting to apply the new settings");
    stop(RESTART_EXIT_CODE);
  },
};

if (!config.databaseUrl) {
  console.error("crew-server: CREW_DATABASE_URL is not set. Weemuu keeps everything in its database; set it in .env.");
  process.exit(1);
}
const pool = new pg.Pool({ connectionString: config.databaseUrl });
const applied = await migrate(pool);
if (applied.length) console.log(`Applied migrations: ${applied.join(", ")}`);
const claim = await createClaim({ pool });
// The address setup saved (lean.owner), else one saved before the lean schema (settings.instance).
const saved = (await leanPublicUrl(pool, await leanSchema(pool))) ?? (await readInstance(pool)).publicUrl;
config = loadConfig(process.env, { instance: { publicUrl: saved } });
const repoRoot = resolve(import.meta.dirname, "../../..");
const sandbox = await wireSandbox({ pool, repoRoot });
const lean = await wireLean({ pool, config, dataDir: sandbox.dataDir, restart, readiness: sandbox.readiness });
const claude = wireClaudeSetup({ config, setup: lean });
// Weemuu's example project, once per claimed install (lean/example.ts); before the claim it waits for it.
await lean.ensureExample();

const server = createServer(
  createApp({
    ownerPasswordHash: config.ownerPasswordHash,
    claim,
    firstRun: lean.firstRun,
    restart,
    instanceId,
    handoff: lean.handoff,
    claudeSetup: claude.claudeSetup,
    claudeTeam: claude.claudeTeam,
    readiness: sandbox.readiness,
    prepareServer: sandbox.prepareServer,
    address: { deps: defaultAddressDeps(instanceId, enableHttpsCommand(process.env.CREW_CLI, repoRoot)), publicUrl: config.publicUrl, setInEnv: config.setInEnv.publicUrl, platform: process.platform },
    // In the database, so a restart doesn't sign anyone out.
    sessions: createDbSessionStore(pool),
    cookieSecure: config.cookieSecure,
    allowedOrigins: config.allowedOrigins,
    webDir: config.webDir,
    lean,
  }),
);
server.listen(config.port, config.host, () => {
  console.log(`crew-server listening on http://${config.host}:${config.port}`);
  console.log(config.webDir ? `crew-server: serving the web app from ${config.webDir}` : "crew-server: no built web app; pages come from Vite (pnpm dev)");
});

// Stop cleanly so a restart never cuts a write in half (each write is one transaction anyway).
let stopping = false;
function stop(code: number): void {
  if (stopping) return;
  stopping = true;
  server.close();
  server.closeIdleConnections();
  void (async () => {
    await pool.end();
    process.exit(code);
  })();
}
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop(0));

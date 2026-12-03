// A check that found something hands it to the lead once (docs/plans/servers.md §3:
// "we need Weemuus to actually evaluate the error messages", and no issue, no run).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openVault } from "../connections/vault.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { FIXED, type Exec } from "../servermap/checks.ts";
import type { Issue } from "../servermap/issues.ts";
import { createLeanConnections } from "./connections.ts";
import { createLeanServers } from "./servers.ts";

const ok = (stdout: string) => ({ code: 0, stdout, stderr: "", tooBig: false, timedOut: false });

describe.skipIf(!testDatabaseUrl)("after a check, the lead reads what it found", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let dir: string;
  let units: string;
  let servers: ReturnType<typeof createLeanServers>;
  const looked: { label: string; keys: string[] }[] = [];
  const exec: Exec = async (_cmd, args) => {
    const line = args.at(-1)!;
    if (line === FIXED.systemctl) return ok(units);
    if (line === FIXED.timers) return ok("n/a n/a certbot.timer certbot.service\n");
    if (line === FIXED.loadavg) return ok("0.50 0.40 0.30 1/200 999\n");
    if (line === FIXED.meminfo) return ok("MemTotal: 1000 kB\nMemAvailable: 800 kB\n");
    if (line === FIXED.df) return ok("Filesystem 1-blocks Used Available Capacity Mounted on\n/dev/sda1 100 30 70 30% /\n");
    return { code: 1, stdout: "", stderr: "No such file or directory", tooBig: false, timedOut: false };
  };

  beforeEach(async () => {
    db = await freshSchema();
    const s = await leanSchema(db.pool);
    dir = mkdtempSync(join(tmpdir(), "servers-look-"));
    looked.length = 0;
    units = ["ufw.service loaded active exited Firewall", "certbot.service loaded inactive dead Certbot", "fleet-watchdog.service loaded failed failed Fleet watchdog"].join("\n");
    const connections = createLeanConnections({ pool: db.pool, schema: s, vault: openVault(join(dir, "vault")), roles: ["tech_lead", "ops"] });
    servers = createLeanServers({ pool: db.pool, schema: s, connections, exec, hostname: () => "web-1" });
    servers.setLook(async (c, issues: Issue[]) => {
      looked.push({ label: c.label, keys: issues.map((i) => i.key) });
      return `chat-${looked.length}`;
    });
  });
  afterEach(async () => {
    await db.drop();
    rmSync(dir, { recursive: true, force: true });
  });

  async function checkNow(id: string): Promise<void> {
    await servers.check(id);
    await servers.idle(id);
  }

  it("hands over only what isn't fine by design, once; a new problem is handed over on its own", async () => {
    const { server } = await servers.addThis();
    const id = server.connection.id;
    await servers.idle(id);
    expect(looked).toEqual([{ label: server.connection.label, keys: ["stopped:fleet-watchdog"] }]);
    // The same problem at the next check: no second run.
    await checkNow(id);
    expect(looked).toHaveLength(1);
    // A new one: only it.
    units += "\nforestage-api.service loaded failed failed Forestage";
    await checkNow(id);
    expect(looked.at(-1)!.keys).toEqual(["stopped:forestage-api"]);
    // The page links to the latest thread, and knows which problems were handed over.
    const entry = (await servers.list()).find((x) => x.connection.id === id)!;
    expect(entry.connection.config.lookChat).toBe("chat-2");
    expect(entry.connection.config.looked).toEqual(["stopped:fleet-watchdog", "stopped:forestage-api"]);
  });

  it("a quiet server starts no run", async () => {
    units = "ufw.service loaded active exited Firewall\ncertbot.service loaded inactive dead Certbot";
    const { server } = await servers.addThis();
    await servers.idle(server.connection.id);
    await checkNow(server.connection.id);
    expect(looked).toEqual([]);
  });
});

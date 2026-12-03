// server_fine: a Weemuu marks one problem fine; it changes
// nothing on the server, only Weemuu's count, and it is never handed over again. The owner's PATCH
// does the same, and undoes it.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { openVault } from "../connections/vault.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { mintToken, runIdentity } from "../runs/identify.ts";
import { leanSchema } from "../runs/schema.ts";
import { runStore } from "../runs/store.ts";
import { FIXED, type Exec } from "../servermap/checks.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, type Running } from "../test-helpers.ts";
import { createLeanConnections } from "./connections.ts";
import { createItems } from "./items.ts";
import { createLeanServers } from "./servers.ts";
import { taskToolRoutes } from "./task-tools.ts";
import { createWork } from "./work.ts";

const ok = (stdout: string) => ({ code: 0, stdout, stderr: "", tooBig: false, timedOut: false });
const exec: Exec = async (_cmd, args) => {
  const line = args.at(-1)!;
  if (line === FIXED.systemctl) return ok("hc-net-scan.service loaded failed failed Net scan\napi.service loaded active running API");
  if (line === FIXED.meminfo) return ok("MemTotal: 1000 kB\nMemAvailable: 800 kB\n");
  if (line === FIXED.df) return ok("Filesystem 1-blocks Used Available Capacity Mounted on\n/dev/sda1 100 30 70 30% /\n");
  return { code: 1, stdout: "", stderr: "No such file or directory", tooBig: false, timedOut: false };
};

describe.skipIf(!testDatabaseUrl)("server_fine", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let dir: string;
  let app: Running;
  let token: string;
  let servers: ReturnType<typeof createLeanServers>;
  let id: string;
  let label: string;
  const looked: string[][] = [];

  beforeEach(async () => {
    db = await freshSchema();
    const s = await leanSchema(db.pool);
    dir = mkdtempSync(join(tmpdir(), "server-fine-"));
    looked.length = 0;
    const agent = (await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tech_lead', 'Duuni', 'live') RETURNING id`)).rows[0].id as string;
    const connections = createLeanConnections({ pool: db.pool, schema: s, vault: openVault(join(dir, "vault")), roles: ["tech_lead"] });
    servers = createLeanServers({ pool: db.pool, schema: s, connections, exec, hostname: () => "earnest01" });
    servers.setLook(async (_c, issues) => (looked.push(issues.map((i) => i.key)), "chat-1"));
    const added = await servers.addThis();
    id = added.server.connection.id;
    label = added.server.connection.label;
    await servers.idle(id);
    const store = await runStore(db.pool, s);
    const t = mintToken();
    token = t.token;
    await store.open({ agentId: agent, kind: "chat", cwd: "/x", model: "m", sessionId: "s1", tokenHash: t.hash });
    const serverFine = async (name: string, keys: string[], fine: boolean) => {
      const one = (await servers.list()).find((x) => x.connection.label.toLowerCase() === name.toLowerCase());
      if (!one) return null;
      for (const k of keys) await servers.settle(one.connection.id, k, fine);
      return { label: one.connection.label, keys };
    };
    app = await listen(
      createApp({
        ownerPasswordHash: null,
        claim: null,
        sessions: createSessionStore(),
        cookieSecure: false,
        allowedOrigins: [],
        lean: {
          routes: [],
          agentRoutes: taskToolRoutes({
            identify: runIdentity(store),
            work: createWork({ pool: db.pool, schema: s }),
            ship: { handIn: async () => Promise.reject(new Error("no")), close: async () => Promise.reject(new Error("no")) },
            items: createItems({ pool: db.pool, schema: s }),
            runContext: async () => ({ chatId: null, taskRef: null, projectId: null }),
            agentName: async () => "Duuni",
            serverFine,
          }),
          ownerPasswordHash: async () => "claimed",
        },
      }),
    );
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
    rmSync(dir, { recursive: true, force: true });
  });
  const call = async (body: unknown) => {
    const r = await fetch(`${app.base}/api/agent/tools/server_fine`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json()) as Record<string, unknown> };
  };
  const config = async () => (await servers.list()).find((x) => x.connection.id === id)!.connection.config;

  it("marks a stopped service fine; the next check doesn't hand it over; fine false counts it again", async () => {
    expect(looked).toEqual([["stopped:hc-net-scan"]]);
    const got = await call({ server: label, service: "hc-net-scan.service", why: "It runs from a cron job; failed only once, on a reboot." });
    expect(got.status).toBe(200);
    expect(got.body.shown).toBe(`hc-net-scan on ${label}: fine`);
    expect(await config()).toMatchObject({ settled: ["stopped:hc-net-scan", "restarting:hc-net-scan", "restarts:hc-net-scan"] });
    await servers.check(id);
    await servers.idle(id);
    expect(looked).toHaveLength(1);
    expect((await config()).looked).toEqual([]);
    expect((await call({ server: label, service: "hc-net-scan", fine: false, why: "It failed again." })).status).toBe(200);
    expect((await config()).settled).toBeUndefined();
  });

  it("says plainly when there's no such server, or the input is wrong; nothing changes", async () => {
    expect((await call({ server: "nowhere", service: "x", why: "y" })).status).toBe(404);
    expect((await call({ server: label, what: "cpu", why: "y" })).status).toBe(400);
    expect((await call({ server: label, why: "y" })).status).toBe(400);
    expect((await config()).settled).toBeUndefined();
  });

  it("the owner's PATCH does the same, and only for a problem's key", async () => {
    await servers.patch(id, { settle: "disk", fine: true });
    expect((await config()).settled).toEqual(["disk"]);
    await servers.patch(id, { settle: "disk", fine: false });
    expect((await config()).settled).toBeUndefined();
    await expect(servers.patch(id, { settle: "rm -rf /", fine: true })).rejects.toThrow();
    await expect(servers.patch(id, { settle: "disk" })).rejects.toThrow();
  });
});

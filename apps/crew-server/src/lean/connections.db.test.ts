// Migration 090 and lean/connections.ts against a real database: a secret is only stored sealed
// and never comes back through a view or the log; roles and agents are granted apart; a server's
// key goes only to an agent with a grant; every change, use and refusal is in the task log.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConnectionError } from "../connections/store.ts";
import { openVault } from "../connections/vault.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { verifyChain } from "../tasklog/hash.ts";
import { TaskLog } from "../tasklog/store.ts";
import { createLeanConnections } from "./connections.ts";

const SECRET = "test-key-test-key-test-key";
const PEM = "-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n-----END OPENSSH PRIVATE KEY-----";
const code = async (p: Promise<unknown>) => p.then(() => "none", (e: unknown) => (e instanceof ConnectionError ? (e.field ? `${e.code}:${e.field}` : e.code) : String(e)));

describe.skipIf(!testDatabaseUrl)("lean connections (migration 090)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let dir: string;
  let store: ReturnType<typeof createLeanConnections>;
  let agent: string;
  let other: string;
  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    dir = mkdtempSync(join(tmpdir(), "lean-conn-"));
    store = createLeanConnections({ pool: db.pool, schema: s, vault: openVault(dir), roles: ["designer", "tech_lead", "ops"] });
    agent = (await db.pool.query(`INSERT INTO ${s}.agent (role, name) VALUES ('ops', 'Olli') RETURNING id`)).rows[0].id;
    other = (await db.pool.query(`INSERT INTO ${s}.agent (role, name, mode) VALUES ('builder', 'Bea', 'auto') RETURNING id`)).rows[0].id;
  });
  afterEach(async () => {
    await db.drop();
    rmSync(dir, { recursive: true, force: true });
  });
  const allText = async () => JSON.stringify((await db.pool.query(`SELECT * FROM ${s}.connection`)).rows) + JSON.stringify((await db.pool.query("SELECT * FROM audit_event")).rows);
  const addServer = () => store.add({ kind: "server", provider: "ssh", label: "earnest03", secret: PEM, config: { host: "203.0.113.7", port: 22, user: "weemuu", knownHosts: "203.0.113.7 ssh-ed25519 AAAA" } });

  it("090: a grant is for an agent or a role, never both; one telegram bot; a repo is in one project", async () => {
    const c = await addServer();
    await expect(db.pool.query(`INSERT INTO ${s}."grant" (connection_id, level) VALUES ($1, 'read')`, [c.id])).rejects.toThrow(/grant_who/);
    await expect(db.pool.query(`INSERT INTO ${s}."grant" (connection_id, agent_id, role, level) VALUES ($1, $2, 'ops', 'read')`, [c.id, agent])).rejects.toThrow(/grant_who/);
    await expect(db.pool.query(`INSERT INTO ${s}."grant" (connection_id, agent_id, level) VALUES ($1, $2, 'admin')`, [c.id, agent])).rejects.toThrow(/check/);
    await store.addTelegram("Telegram @a_bot", `123456:${"A".repeat(35)}`, { bot: "a_bot" });
    await expect(store.addTelegram("Telegram @b_bot", `123457:${"B".repeat(35)}`, { bot: "b_bot" })).rejects.toThrow(/connection_one_telegram/);
    const p = (await db.pool.query(`INSERT INTO ${s}.project (name) VALUES ('Scan') RETURNING id`)).rows[0].id;
    await db.pool.query(`INSERT INTO ${s}.repo (project_id, position, full_name) VALUES ($1, 0, 'Photon/scan')`, [p]);
    await expect(db.pool.query(`INSERT INTO ${s}.repo (project_id, position, full_name) VALUES ($1, 1, 'photon/SCAN')`, [p])).rejects.toThrow(/repo_once/);
    await db.pool.query(`INSERT INTO ${s}.server_check (server_id, at, kind, ok, trigger, snapshot) VALUES ($1, now(), 'survey', true, 'map', '{}')`, [c.id]);
    await expect(db.pool.query(`INSERT INTO ${s}.server_check (server_id, at, kind, ok, trigger, snapshot) VALUES ($1, now(), 'other', true, 'map', '{}')`, [c.id])).rejects.toThrow(/check/);
    await db.pool.query(`UPDATE ${s}.owner SET plan = 'normal'`);
    await expect(db.pool.query(`INSERT INTO ${s}.owner (id, plan) VALUES (true, 'huge')`)).rejects.toThrow(/check/);
  });

  it("keeps the secret sealed: no view, row or log line has it; the kinds the page knows stay", async () => {
    const key = await store.add({ kind: "api_key", provider: "gemini", label: "Gemini", secret: `  ${SECRET}\n`, roles: ["designer"] });
    const app = await store.add({ kind: "github", provider: "github_app", label: "GitHub App", secret: SECRET, roles: [{ role: "tech_lead", level: "write" }] });
    expect(key).toMatchObject({ kind: "api_key", provider: "gemini", roles: ["designer"], roleLevels: { designer: "read" }, secretHint: "-key", status: "untested", merging: {}, noCi: {}, grants: [] });
    expect(app).toMatchObject({ kind: "github", provider: "github_app", roleLevels: { tech_lead: "write" } });
    expect((await db.pool.query(`SELECT kind FROM ${s}.connection WHERE id = $1`, [app.id])).rows[0].kind).toBe("github_app");
    expect(JSON.stringify(await store.list())).not.toContain(SECRET);
    expect(await allText()).not.toContain(SECRET);
    // Write is for a GitHub app only, as before.
    expect(await code(store.setRoles(key.id, [{ role: "designer", level: "write" }]))).toBe("bad_input:roles");
    expect(await code(store.add({ kind: "server", provider: "ssh", label: "x", secret: PEM, roles: ["ops"] }))).toBe("bad_input:roles");
    // Merging and no-CI aren't a connection's any more.
    expect(await code(store.setMerge())).toBe("bad_input:merge");
  });

  it("a role's use: only with a grant; refusals and uses logged; the log chain verifies", async () => {
    const key = await store.add({ kind: "api_key", provider: "gemini", label: "Gemini", secret: SECRET, roles: ["designer"] });
    expect((await store.use(key.id, { role: "designer", agentId: agent, purpose: "image call" })).secret.reveal()).toBe(SECRET);
    expect(await code(store.use(key.id, { role: "ops", agentId: agent, purpose: "image call" }))).toBe("no_access");
    await store.setRoles(key.id, ["ops"]);
    expect(await code(store.use(key.id, { role: "designer", agentId: agent, purpose: "x" }))).toBe("no_access");
    expect(await code(store.usePaid(key.id, { role: "ops", agentId: agent, purpose: "x" }, 1))).toBe("no_cap");
    await store.setCap(key.id, 2);
    const paid = await store.usePaid(key.id, { role: "ops", agentId: agent, purpose: "x" }, 1.5);
    await paid.settle(1.25);
    expect(await store.spentThisMonth()).toEqual({ [key.id]: 1.25 });
    expect(await code(store.usePaid(key.id, { role: "ops", agentId: agent, purpose: "x" }, 1))).toBe("over_cap");
    const actions = (await db.pool.query<{ action: string }>("SELECT action FROM audit_event ORDER BY seq")).rows.map((r) => r.action);
    expect(actions).toEqual(["connection.added", "connection.used", "connection.refused", "connection.roles", "connection.refused", "connection.refused", "connection.cap", "connection.used", "connection.refused"]);
    expect(verifyChain(await new TaskLog(db.pool).rowsAfter(0)).ok).toBe(true);
  });

  it("servers: read is every agent's by default; a grant per agent makes it write", async () => {
    const c = await addServer();
    const exists = async (id: string) => id === agent || id === other;
    expect((await store.serverKey(c.id, agent))?.level).toBe("read");
    expect(await store.serverKey("00000000-0000-4000-8000-000000000000", agent)).toBeNull();
    const after = await store.setGrants(c.id, [{ agentId: agent, level: "read" }, { agentId: other, level: "write" }], exists);
    expect(after.grants).toEqual([{ agentId: agent, level: "read" }, { agentId: other, level: "write" }].sort((a, b) => (a.agentId < b.agentId ? -1 : 1)));
    expect((await store.serverKey(c.id, agent))?.level).toBe("read");
    expect((await store.serverKey(c.id, other))?.secret?.reveal()).toBe(PEM);
    // A server never goes to a role, and use() never hands out a server's key.
    expect(await code(store.setRoles(c.id, ["ops"]))).toBe("bad_input:roles");
    expect(await code(store.use(c.id, { role: "ops", agentId: agent, purpose: "x" }))).toBe("no_access");
    // Bad lists are refused whole: an unknown agent, a level that isn't read or write, a twice.
    for (const bad of [[{ agentId: "00000000-0000-4000-8000-000000000000", level: "read" }], [{ agentId: agent, level: "admin" }], [{ agentId: agent, level: "read" }, { agentId: agent, level: "write" }], "x"]) {
      expect(await code(store.setGrants(c.id, bad, exists))).toBe("bad_input:grants");
    }
    await store.setGrants(c.id, [{ agentId: other, level: "read" }], exists);
    expect((await store.serverKey(c.id, agent))?.level).toBe("read");
    expect((await store.serverKey(c.id, other))?.level).toBe("read");
    const grantsLog = (await db.pool.query("SELECT details FROM audit_event WHERE action = 'connection.grants' ORDER BY seq")).rows;
    expect(grantsLog).toHaveLength(2);
    expect(grantsLog[1].details).toMatchObject({ before: { [agent]: "read", [other]: "write" }, after: { [other]: "read" } });
    // Removing the server takes its grants with it.
    await store.remove(c.id);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}."grant"`)).rows[0].n).toBe(0);
  });

  it("the picked repos live in config.repos, out of the page's config; updateConfig keeps them", async () => {
    const gh = await store.add({ kind: "github", provider: "github", label: "GitHub (me)", secret: SECRET, config: { login: "me" } });
    const after = await store.setRepos(gh.id, ["Photon/Scan", "photon/scan", "photon/map"]);
    expect(after.repos).toEqual(["photon/map", "photon/scan"]);
    expect(after.config).toEqual({ login: "me" });
    expect((await store.updateConfig(gh.id, { login: "you" })).repos).toEqual(["photon/map", "photon/scan"]);
    expect(await code(store.setRepos((await addServer()).id, []))).toBe("bad_input:kind");
  });

  it("112: this server (provider local) has no secret, is the only one without, is one per install, and takes no grant", async () => {
    const insertLocal = () => db.pool.query<{ id: string }>(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret, status) VALUES (gen_random_uuid(), 'server', 'local', 'This server', NULL, 'ok') RETURNING id`);
    const local = (await insertLocal()).rows[0]!.id;
    await expect(insertLocal()).rejects.toThrow(/connection_one_local/);
    await expect(db.pool.query(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES (gen_random_uuid(), 'server', 'ssh', 'x', NULL)`)).rejects.toThrow(/connection_local_no_secret/);
    await expect(db.pool.query(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES (gen_random_uuid(), 'api_key', 'local', 'x', NULL)`)).rejects.toThrow(/connection_one_local|connection_local_no_secret/);
    // The last wall: no grant row of any kind on it, whoever writes it (a role, an agent, a task's Allow).
    await expect(db.pool.query(`INSERT INTO ${s}."grant" (connection_id, agent_id, level) VALUES ($1, $2, 'read')`, [local, agent])).rejects.toThrow(/no grant on the local server/);
    await expect(db.pool.query(`INSERT INTO ${s}."grant" (connection_id, role, level) VALUES ($1, 'ops', 'read')`, [local])).rejects.toThrow(/no grant on the local server/);
    await expect(db.pool.query(`INSERT INTO ${s}."grant" (connection_id, agent_id, level, scope, granted_at) VALUES ($1, $2, 'write', 'task:PHO-1', now())`, [local, agent])).rejects.toThrow(/no grant on the local server/);
    const ssh = await addServer();
    const g = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}."grant" (connection_id, agent_id, level) VALUES ($1, $2, 'read') RETURNING id`, [ssh.id, agent])).rows[0]!.id;
    await expect(db.pool.query(`UPDATE ${s}."grant" SET connection_id = $2 WHERE id = $1`, [g, local])).rejects.toThrow(/no grant on the local server/);
  });

  it("this server, off (the default): no key, no grant, no secret, no owner key use; it shows as a server", async () => {
    const local = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret, status) VALUES (gen_random_uuid(), 'server', 'local', 'This server', NULL, 'ok') RETURNING id`)).rows[0]!.id;
    expect(await store.serverKey(local, agent)).toBeNull();
    expect(await store.serverKey(local, other)).toBeNull();
    expect(await code(store.setGrants(local, [{ agentId: agent, level: "read" }], async () => true))).toBe("bad_input:grants");
    expect(await code(store.setGrants(local, [], async () => true))).toBe("bad_input:grants");
    expect(await code(store.setRoles(local, ["ops"]))).toBe("bad_input:roles");
    expect(await code(store.replaceSecret(local, PEM))).toBe("bad_input:secret");
    expect(await code(store.forOwner(local, "check what runs"))).toBe("no_access");
    expect(await code(store.use(local, { role: "ops", agentId: agent, purpose: "x" }))).toBe("no_access");
    const v = await store.get(local);
    expect(v).toMatchObject({ kind: "server", provider: "local", label: "This server", grants: [], roles: [], secretHint: null });
    expect((await store.list()).map((c) => c.id)).toContain(local);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}."grant" WHERE connection_id = $1`, [local])).rows[0].n).toBe(0);
  });

  it("113: a grant on this server only while the owner lets Weemuus use it; turning that off takes every grant on it away", async () => {
    const local = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret, status) VALUES (gen_random_uuid(), 'server', 'local', 'This server', NULL, 'ok') RETURNING id`)).rows[0]!.id;
    const set = (v: unknown) => db.pool.query(`UPDATE ${s}.connection SET config = jsonb_set(config, '{agentsMayUse}', $2::jsonb) WHERE id = $1`, [local, JSON.stringify(v)]);
    const count = async () => (await db.pool.query(`SELECT count(*)::int AS n FROM ${s}."grant" WHERE connection_id = $1`, [local])).rows[0].n as number;
    // Only a real true opens it: "true", 1 or false don't.
    for (const v of ["true", 1, false]) {
      await set(v);
      await expect(db.pool.query(`INSERT INTO ${s}."grant" (connection_id, agent_id, level) VALUES ($1, $2, 'read')`, [local, agent])).rejects.toThrow(/no grant on the local server/);
    }
    await set(true);
    await db.pool.query(`INSERT INTO ${s}."grant" (connection_id, agent_id, level) VALUES ($1, $2, 'write')`, [local, agent]);
    await db.pool.query(`INSERT INTO ${s}."grant" (connection_id, agent_id, level, scope, granted_at) VALUES ($1, $2, 'write', 'PHO-1', now())`, [local, other]);
    expect(await count()).toBe(2);
    // Off by any write to its config (not only setAgentsMayUse): its grants go in the same statement.
    await set(false);
    expect(await count()).toBe(0);
    await set(true);
    await db.pool.query(`INSERT INTO ${s}."grant" (connection_id, agent_id, level) VALUES ($1, $2, 'read')`, [local, agent]);
    await db.pool.query(`UPDATE ${s}.connection SET config = config - 'agentsMayUse' WHERE id = $1`, [local]);
    expect(await count()).toBe(0);
    // A server with a key is untouched by any of it.
    const ssh = await addServer();
    await db.pool.query(`INSERT INTO ${s}."grant" (connection_id, agent_id, level) VALUES ($1, $2, 'read')`, [ssh.id, agent]);
    await store.updateConfig(ssh.id, { checkEveryHours: 6 });
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}."grant" WHERE connection_id = $1`, [ssh.id])).rows[0].n).toBe(1);
  });

  it("setAgentsMayUse: the owner's switch on this server only, logged with who and when; off takes its grants; nothing else sets it", async () => {
    const local = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret, status) VALUES (gen_random_uuid(), 'server', 'local', 'This server', NULL, 'ok') RETURNING id`)).rows[0]!.id;
    expect(await code(store.setGrants(local, [{ agentId: agent, level: "write" }], async () => true))).toBe("bad_input:grants");
    const on = await store.setAgentsMayUse(local, true);
    expect(on.config.agentsMayUse).toBe(true);
    await store.setGrants(local, [{ agentId: agent, level: "write" }], async () => true);
    expect((await store.serverKey(local, agent))).toMatchObject({ secret: null, level: "write", connection: { id: local, provider: "local" } });
    expect((await store.serverKey(local, other))).toMatchObject({ secret: null, level: "read" });
    // Still no key, no secret, no owner key use, no roles.
    expect(await code(store.replaceSecret(local, PEM))).toBe("bad_input:secret");
    expect(await code(store.forOwner(local, "check what runs"))).toBe("no_access");
    expect(await code(store.setRoles(local, ["ops"]))).toBe("bad_input:roles");
    // Nothing else changes the switch: a config patch keeps it as it is.
    await store.updateConfig(local, { agentsMayUse: false, checkEveryHours: 6 });
    expect((await store.get(local)).config).toMatchObject({ agentsMayUse: true, checkEveryHours: 6 });
    // The same again is no change, and not logged twice.
    await store.setAgentsMayUse(local, true);
    const off = await store.setAgentsMayUse(local, false);
    expect(off.config.agentsMayUse).toBe(false);
    expect(off.grants).toEqual([]);
    expect(await store.serverKey(local, agent)).toBeNull();
    const log = (await db.pool.query<{ action: string; actor_type: string; at: Date; details: Record<string, unknown> }>(`SELECT action, actor_type, at, details FROM audit_event WHERE action LIKE 'connection.agents_%' ORDER BY seq`)).rows;
    expect(log.map((e) => [e.action, e.actor_type])).toEqual([["connection.agents_allowed", "owner"], ["connection.agents_blocked", "owner"]]);
    expect(log[1]!.details).toMatchObject({ provider: "local", grantsRemoved: 1 });
    expect(log.every((e) => e.at instanceof Date)).toBe(true);
    // Only this server has the switch.
    const ssh = await addServer();
    expect(await code(store.setAgentsMayUse(ssh.id, true))).toBe("bad_input:agentsMayUse");
    expect(await code(store.setAgentsMayUse(local, "yes" as unknown as boolean))).toBe("bad_input:agentsMayUse");
  });

  it("the telegram bot is a connection, but not one the Connections list shows", async () => {
    const id = await store.addTelegram("Telegram @a_bot", `123456:${"A".repeat(35)}`, { bot: "a_bot" });
    expect(await store.list()).toEqual([]);
    expect(await code(store.get(id))).toBe("not_found");
    await store.telegramConfig(id, { pairCode: "abc", ownerName: null });
    expect((await store.telegram())?.config).toEqual({ bot: "a_bot", pairCode: "abc" });
    expect((await store.telegram())?.token.reveal()).toBe(`123456:${"A".repeat(35)}`);
    await store.removeTelegram();
    expect(await store.telegram()).toBeNull();
  });
  it("an AWS key (provider amplify) is Weemuu's own: no role gets it, no run uses it, its parts kept as one checked secret with no hint", async () => {
    const parts = { accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" };
    expect(await code(store.add({ kind: "api_key", provider: "amplify", label: "AWS Amplify", secret: JSON.stringify(parts), roles: ["designer"] }))).toBe("bad_input:roles");
    expect(await code(store.add({ kind: "api_key", provider: "amplify", label: "AWS Amplify", secret: JSON.stringify({ ...parts, accessKeyId: "nope" }) }))).toBe("bad_input:secret");
    expect(await code(store.add({ kind: "server", provider: "amplify", label: "AWS Amplify", secret: JSON.stringify(parts) }))).toBe("bad_input:kind");
    expect(() => store.checkRoles(["designer"], "api_key", "amplify")).toThrow(ConnectionError);
    const c = await store.add({ kind: "api_key", provider: "amplify", label: "AWS Amplify", secret: { ...parts, extra: "x" } as unknown as string, config: { region: "eu-north-1", accessKeyId: parts.accessKeyId } });
    expect(c.secretHint).toBeNull();
    expect(c.roles).toEqual([]);
    expect(JSON.parse((await store.forOwner(c.id, "test")).secret.reveal())).toEqual(parts);
    expect(await code(store.setRoles(c.id, ["designer"]))).toBe("bad_input:roles");
    // Even a grant written past the store's checks reaches no run.
    await db.pool.query(`INSERT INTO ${s}."grant" (connection_id, role, level, granted_at) VALUES ($1, 'designer', 'read', now())`, [c.id]);
    expect(await code(store.use(c.id, { role: "designer", agentId: agent, purpose: "deploy" }))).toBe("no_access");
    expect(await code(store.usePaid(c.id, { role: "designer", agentId: agent, purpose: "deploy" }, 0))).toBe("no_access");
    expect(await code(store.replaceSecret(c.id, "plain-text-not-a-key-at-all"))).toBe("bad_input:secret");
    await store.replaceSecret(c.id, JSON.stringify({ ...parts, secretAccessKey: "x".repeat(40) }));
    expect(await allText()).not.toContain(parts.secretAccessKey);
    expect(await allText()).not.toContain("x".repeat(40));
  });
});

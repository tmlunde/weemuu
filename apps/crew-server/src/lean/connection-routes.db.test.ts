// Part 2's routes over the lean tables through createApp (lean/connection-routes.ts and
// setup-routes.ts's Telegram): Connections with the one PATCH, a server's grants per agent, the
// Servers page, Map my servers' state, and Telegram as a connection. Fakes for ssh and Telegram:
// nothing leaves this machine (ssh-keygen runs locally).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { createConnectionActions } from "../connections/actions.ts";
import { createGemini } from "../connections/gemini.ts";
import { createGitHub } from "../connections/github.ts";
import { runCommand, type Run } from "../connections/servers.ts";
import { FIXED, type Exec } from "../servermap/checks.ts";
import { openVault } from "../connections/vault.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashPassword } from "../password.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { connectionRoutes } from "./connection-routes.ts";
import { createLeanConnections } from "./connections.ts";
import { createLeanMap } from "./map.ts";
import { leanOwnerHash } from "./owner.ts";
import { createLeanServers, NO_AGENT_USER } from "./servers.ts";
import { createLeanSetup } from "./setup.ts";
import { setupRoutes } from "./setup-routes.ts";
import { createLeanTelegram } from "./telegram.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
// Loose on purpose: each test reads the fields it checks.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;
const BOT = `123456789:${"A".repeat(35)}`;

describe.skipIf(!testDatabaseUrl)("connections, servers, map and Telegram routes (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let dir: string;
  let app: Running;
  let cookie: string;
  let agent: string;
  let servers: ReturnType<typeof createLeanServers>;
  let agentUser: { name: string | null; ready: boolean };
  const sent: { method: string; body: Record<string, unknown> }[] = [];
  let updates: unknown[] = [];
  // Every line a check ran, and how: this server's run with /bin/sh here, never ssh.
  const ran: { cmd: string; args: string[] }[] = [];
  const exec: Exec = async (cmd, args) => {
    ran.push({ cmd, args });
    const line = args.at(-1)!;
    if (line === FIXED.loadavg) return { code: 0, stdout: "0.50 0.40 0.30 1/200 999\n", stderr: "", tooBig: false, timedOut: false };
    if (line === FIXED.systemctl) return { code: 127, stdout: "", stderr: "/bin/sh: systemctl: command not found", tooBig: false, timedOut: false };
    return { code: 1, stdout: "", stderr: "No such file or directory", tooBig: false, timedOut: false };
  };

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    dir = mkdtempSync(join(tmpdir(), "lean-routes-"));
    sent.length = 0;
    ran.length = 0;
    updates = [];
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    agent = (await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('ops', 'Olli', 'live') RETURNING id`)).rows[0].id;
    const connections = createLeanConnections({ pool: db.pool, schema: s, vault: openVault(join(dir, "vault")), roles: ["designer", "tech_lead", "ops"] });
    agentUser = { name: null, ready: false };
    servers = createLeanServers({ pool: db.pool, schema: s, connections, exec, hostname: () => "web-1.example\n(test)", agentUser: () => agentUser });
    // ssh-keygen runs here; ssh itself never: every login "can't reach" the server.
    const run: Run = (cmd, args, ms) => (cmd === "ssh" ? Promise.resolve({ code: 255, stderr: "ssh: connect to host: Network is unreachable" }) : runCommand(cmd, args, ms));
    const noFetch = () => Promise.reject(new Error("no network in tests"));
    const actions = createConnectionActions({ pool: db.pool, connections, github: createGitHub({ fetch: noFetch }), gemini: createGemini({ fetch: noFetch }), run, reposDir: join(dir, "repos"), companyId: () => null, saveProject: () => Promise.reject(new Error("part 3")), afterServerTest: (id) => servers.afterTest(id) });
    const telegram = createLeanTelegram({
      connections,
      fetch: (async (url: string, init: { body: string }) => {
        const method = url.split("/").pop()!;
        sent.push({ method, body: JSON.parse(init.body) as Record<string, unknown> });
        const result = method === "getMe" ? { is_bot: true, username: "weemuu_test_bot" } : method === "getUpdates" ? updates : true;
        return new Response(JSON.stringify({ ok: true, result }), { status: 200 });
      }) as unknown as typeof fetch,
    });
    const map = createLeanMap({ pool: db.pool, schema: s, servers, repos: async () => [], propose: () => Promise.reject(new Error("unreadable")) });
    const setup = createLeanSetup({ pool: db.pool, schema: s, config: { publicUrl: null, setInEnv: { publicUrl: false, ownerPassword: false } }, restart: { mode: "manual" }, checkClaude: async () => ({ installed: true, signedIn: true }), plans: [] });
    const agents = async () => (await db.pool.query(`SELECT id, name, role FROM ${s}.agent WHERE stage <> 'gone'`)).rows;
    const routes = [
      ...connectionRoutes({ connections, actions, githubApp: null, servers, map, roles: [{ id: "designer", label: "Designer" }], agents, repoProjects: async () => new Map(), allowedOrigins: [ORIGIN] }),
      ...setupRoutes({ setup, telegram, allowedOrigins: [ORIGIN] }),
    ];
    app = await listen(createApp({ ownerPasswordHash: null, claim: null, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], lean: { routes, ownerPasswordHash: leanOwnerHash(db.pool, s) } }));
    cookie = sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
    rmSync(dir, { recursive: true, force: true });
  });
  const get = async (path: string) => {
    const r = await fetch(`${app.base}${path}`, { headers: { cookie } });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };
  const send = async (path: string, method: string, body?: unknown) => {
    const r = await fetch(`${app.base}${path}`, { method, headers: { "content-type": "application/json", cookie, origin: ORIGIN }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };

  it("an API key: added, then one PATCH for roles and cap; unknown and merge fields are refused; deleted", async () => {
    expect((await get("/api/connections")).body).toMatchObject({ connections: [], spentThisMonthUsd: {}, roles: [{ id: "designer", label: "Designer" }], agents: [{ id: agent, name: "Olli", role: "ops" }] });
    const added = await send("/api/connections", "POST", { kind: "api_key", provider: "openai", label: "OpenAI", secret: "sk-test-test-test-test-1234" });
    expect(added.status).toBe(201);
    const id = added.body.connection.id as string;
    expect(added.body.connection).toMatchObject({ kind: "api_key", provider: "openai", secretHint: "1234", roles: [] });
    expect(JSON.stringify(added.body)).not.toContain("sk-test");
    const patched = await send(`/api/connections/${id}`, "PATCH", { roles: ["designer"], monthlyCapUsd: 5 });
    expect(patched.status).toBe(200);
    expect(patched.body.connection).toMatchObject({ roles: ["designer"], config: { monthlyCapUsd: 5 } });
    expect((await send(`/api/connections/${id}`, "PATCH", { merge: true })).body).toEqual({ error: "bad_input", field: "merge" });
    expect((await send(`/api/connections/${id}`, "PATCH", {})).status).toBe(400);
    expect((await send(`/api/connections/${id}`, "PUT", { roles: [] })).status).toBe(405);
    expect((await send(`/api/connections/${id}/roles`, "PUT", { roles: [] })).status).toBe(404);
    expect((await send(`/api/connections/${id}`, "DELETE")).status).toBe(204);
    expect((await get(`/api/connections/${id}`)).status).toBe(404);
  });

  it("a server: its setup block, a Test that can't reach it, each agent's grant, and the Servers page", async () => {
    const added = await send("/api/connections", "POST", { kind: "server", label: "earnest03", host: "203.0.113.7" });
    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({ connection: { kind: "server", label: "earnest03", config: { host: "203.0.113.7", user: "weemuu", mode: "setup" }, grants: [] }, setupScript: expect.stringContaining("weemuu") });
    const id = added.body.connection.id as string;
    expect((await get(`/api/connections/${id}/server-setup`)).body).toMatchObject({ authorizedKeysLine: expect.stringContaining("ssh-ed25519") });
    const tested = await send(`/api/connections/${id}/test`, "POST");
    expect(tested.body.connection).toMatchObject({ status: "failed", statusReason: expect.any(String) });
    const granted = await send(`/api/connections/${id}`, "PATCH", { grants: [{ agentId: agent, level: "write" }] });
    expect(granted.body.connection.grants).toEqual([{ agentId: agent, level: "write" }]);
    expect((await send(`/api/connections/${id}`, "PATCH", { grants: [{ agentId: "00000000-0000-4000-8000-000000000000", level: "read" }] })).status).toBe(400);
    const list = (await get("/api/servers")).body.servers as Body[];
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ connection: { id }, checkedAt: null, checking: false, grants: [{ agentId: agent, level: "write" }], schedule: { everyHours: null }, projects: [] });
    expect((await send(`/api/servers/${id}`, "PATCH", { everyHours: 6 })).body).toMatchObject({ schedule: { everyHours: 6 } });
    expect((await send(`/api/servers/${id}`, "PATCH", { everyHours: 5 })).status).toBe(400);
    // Check now with no pinned host key: 202, and the card then says why it couldn't.
    expect((await send(`/api/servers/${id}/check`, "POST")).status).toBe(202);
    await servers.idle(id);
    expect((await get(`/api/servers/${id}`)).body).toMatchObject({ error: expect.any(String), history: [] });
    expect((await send(`/api/servers/${id}/schedule`, "PUT", { everyHours: 1 })).status).toBe(404);
  });

  it("this server: one press adds it (owner, from an allowed origin), once; it checks and maps here, without ssh or a key; no Test, setup or grants", async () => {
    expect((await send("/api/servers/this", "GET")).status).toBe(405);
    const r = await fetch(`${app.base}/api/servers/this`, { method: "POST", headers: { cookie, origin: "http://evil.example" } });
    expect(r.status).toBe(403);
    expect((await fetch(`${app.base}/api/servers/this`, { method: "POST", headers: { origin: ORIGIN } })).status).toBe(401);
    const added = await send("/api/servers/this", "POST");
    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({ created: true, server: { connection: { kind: "server", provider: "local", label: "This server · web-1.exampletest", status: "ok", secretHint: null, grants: [] } } });
    const id = added.body.server.connection.id as string;
    await servers.idle(id);
    // The same one again: 200, not a second row.
    const again = await send("/api/servers/this", "POST");
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ created: false, server: { connection: { id } } });
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.connection WHERE provider = 'local'`)).rows[0].n).toBe(1);
    // The first check ran here, with /bin/sh -c, only lines on the list, and no probe (no key to judge).
    expect(ran.length).toBeGreaterThan(0);
    expect(ran.every((x) => x.cmd === "/bin/sh" && x.args[0] === "-c")).toBe(true);
    expect(ran.some((x) => x.args[1] === "id -un" || x.args[1] === "sudo -n true" || x.args[1]!.includes("sshd"))).toBe(false);
    const one = (await get(`/api/servers/${id}`)).body;
    expect(one).toMatchObject({ connection: { id }, checkedAt: expect.any(String), load: { one: 0.5 }, flags: null, access: null, history: [{ ok: true }] });
    expect(one.checks.systemctl).toEqual({ ok: false, reason: "systemctl isn't on this server." });
    // Check now again, and Map my servers' survey: here as well.
    ran.length = 0;
    expect((await send(`/api/servers/${id}/check`, "POST")).status).toBe(202);
    await servers.idle(id);
    expect(ran.length).toBeGreaterThan(0);
    ran.length = 0;
    await servers.surveyAll();
    await servers.surveysIdle();
    expect(ran.length).toBeGreaterThan(0);
    expect(ran.every((x) => x.cmd === "/bin/sh")).toBe(true);
    expect((await servers.surveys()).find((x) => x.id === id)).toMatchObject({ error: null, survey: { at: expect.any(String) } });
    // Nothing ssh-only: no Test, no setup block, no grants, no new secret.
    expect((await send(`/api/connections/${id}/test`, "POST")).status).toBe(409);
    expect((await get(`/api/connections/${id}/server-setup`)).status).toBe(409);
    expect((await send(`/api/connections/${id}`, "PATCH", { grants: [{ agentId: agent, level: "read" }] })).body).toEqual({ error: "bad_input", field: "grants" });
    expect((await send(`/api/connections/${id}`, "PATCH", { secret: "x".repeat(40) })).body).toEqual({ error: "bad_input", field: "secret" });
    // The schedule works for it as for any server.
    expect((await send(`/api/servers/${id}`, "PATCH", { everyHours: 24 })).body).toMatchObject({ schedule: { everyHours: 24 } });
    // Removed like any connection; a press adds it again.
    expect((await send(`/api/connections/${id}`, "DELETE")).status).toBe(204);
    expect((await get("/api/servers")).body.servers).toEqual([]);
    expect((await send("/api/servers/this", "POST")).status).toBe(201);
  });

  it("Let Weemuus use this server: the owner's PATCH {agentsMayUse}, from an allowed origin, only with a ready agent user; off takes its grants; logged", async () => {
    const id = (await send("/api/servers/this", "POST")).body.server.connection.id as string;
    await servers.idle(id);
    expect((await get(`/api/servers/${id}`)).body.agents).toEqual({ mayUse: false, name: null, ready: false });
    // No agent user, or one the start-up self-check refused: 409 and the plain reason; nothing changes.
    const noUser = await send(`/api/servers/${id}`, "PATCH", { agentsMayUse: true });
    expect(noUser).toEqual({ status: 409, body: { error: "no_agent_user", message: NO_AGENT_USER } });
    agentUser = { name: "weemuu-agent", ready: false };
    expect((await send(`/api/servers/${id}`, "PATCH", { agentsMayUse: true })).status).toBe(409);
    expect((await get(`/api/servers/${id}`)).body.agents).toEqual({ mayUse: false, name: "weemuu-agent", ready: false });
    // Ready: on, from an allowed origin only, and with a session only.
    agentUser = { name: "weemuu-agent", ready: true };
    const evil = await fetch(`${app.base}/api/servers/${id}`, { method: "PATCH", headers: { "content-type": "application/json", cookie, origin: "http://evil.example" }, body: JSON.stringify({ agentsMayUse: true }) });
    expect(evil.status).toBe(403);
    expect((await fetch(`${app.base}/api/servers/${id}`, { method: "PATCH", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ agentsMayUse: true }) })).status).toBe(401);
    const on = await send(`/api/servers/${id}`, "PATCH", { agentsMayUse: true });
    expect(on.status).toBe(200);
    expect(on.body).toMatchObject({ connection: { id, config: { agentsMayUse: true } }, agents: { mayUse: true, name: "weemuu-agent", ready: true } });
    // Now it takes grants like any server.
    expect((await send(`/api/connections/${id}`, "PATCH", { grants: [{ agentId: agent, level: "write" }] })).status).toBe(200);
    // Bad bodies.
    expect((await send(`/api/servers/${id}`, "PATCH", { agentsMayUse: "yes" })).body).toEqual({ error: "bad_input", field: "agentsMayUse" });
    expect((await send(`/api/servers/${id}`, "PATCH", { agentsMayUse: true, also: 1 })).status).toBe(400);
    expect((await send(`/api/servers/${id}`, "PATCH", {})).status).toBe(400);
    // Off: its grants go, and the schedule can ride along.
    const off = await send(`/api/servers/${id}`, "PATCH", { agentsMayUse: false, everyHours: 6 });
    expect(off.body).toMatchObject({ connection: { config: { agentsMayUse: false } }, grants: [], schedule: { everyHours: 6 }, agents: { mayUse: false } });
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}."grant" WHERE connection_id = $1`, [id])).rows[0].n).toBe(0);
    const log = (await db.pool.query(`SELECT action, actor_type FROM audit_event WHERE action LIKE 'connection.agents_%' ORDER BY seq`)).rows;
    expect(log).toEqual([{ action: "connection.agents_allowed", actor_type: "owner" }, { action: "connection.agents_blocked", actor_type: "owner" }]);
  });

  it("Map my servers: the state reads the lean tables; no Tech Lead, no start", async () => {
    expect((await get("/api/map-servers")).body).toEqual({ phase: "idle", error: null, lead: null, servers: [], proposal: null });
    expect((await send("/api/map-servers", "POST", { brands: ["Photon"], note: null })).body).toMatchObject({ error: "no_lead" });
    expect((await send("/api/map-servers/create", "POST", { proposalId: "x", keys: [] })).status).toBe(404);
  });

  it("Telegram is a connection of kind telegram: connect, pair, test, disconnect", async () => {
    expect((await get("/api/telegram")).body).toEqual({ connected: false, bot: null, paired: null, pairLink: null, pairExpires: null });
    expect((await send("/api/telegram", "POST", { token: "nope" })).status).toBe(400);
    const c = await send("/api/telegram", "POST", { token: BOT });
    expect(c.body).toMatchObject({ connected: true, bot: "weemuu_test_bot", paired: null, pairLink: expect.stringMatching(/^https:\/\/t\.me\/weemuu_test_bot\?start=[0-9a-f]{24}$/) });
    expect((await db.pool.query(`SELECT kind, label FROM ${s}.connection`)).rows).toEqual([{ kind: "telegram", label: "Telegram @weemuu_test_bot" }]);
    expect(JSON.stringify((await db.pool.query(`SELECT * FROM ${s}.connection`)).rows)).not.toContain(BOT);
    // Not on the Connections list: it has its own card.
    expect((await get("/api/connections")).body.connections).toEqual([]);
    expect((await send("/api/telegram/test", "POST")).status).toBe(409);
    const code = (c.body.pairLink as string).split("start=")[1];
    updates = [{ update_id: 7, message: { from: { id: 42, first_name: "Tor" }, chat: { id: 42, type: "private" }, text: `/start ${code}` } }];
    expect((await get("/api/telegram")).body).toMatchObject({ connected: true, paired: { name: "Tor" }, pairLink: null });
    expect((await send("/api/telegram/test", "POST")).body).toEqual({ sent: true });
    expect(sent.filter((x) => x.method === "sendMessage").map((x) => x.body.chat_id)).toEqual([42, 42]);
    expect((await send("/api/telegram", "DELETE")).body).toEqual({ done: true });
    expect((await get("/api/telegram")).body.connected).toBe(false);
  });
});

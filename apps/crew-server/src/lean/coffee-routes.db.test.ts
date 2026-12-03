// What they may bring up (C2) over HTTP and the lean tables: GET gives the defaults and industries
// suggested from the projects, PUT saves only what is sent and names a bad field, a strange origin
// is refused, and the settings reach the machine (off: no run and nothing on Home).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashPassword } from "../password.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { createCoffee, readCoffee, readRoom } from "./coffee.ts";
import { coffeeRoutes } from "./coffee-routes.ts";
import { createCoffeeSettings } from "./coffee-settings.ts";
import { leanOwnerHash } from "./owner.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
// Thursday 3 December 2026, 08:00 in Oslo.
const NOW = Date.parse("2026-12-03T07:00:00Z");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

describe.skipIf(!testDatabaseUrl)("coffee settings (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  let cookie: string;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash, time_zone) VALUES (true, 'T', $1, 'Europe/Oslo')`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    await db.pool.query(`INSERT INTO ${s}.project (name, key, about) VALUES ('Photon', 'PHO', 'Sea-lens counts for coral farms'), ('earnest.io Weather', 'EGW', null)`);
    const routes = coffeeRoutes({ settings: createCoffeeSettings({ pool: db.pool, schema: s }), room: () => readRoom({ pool: db.pool, schema: s, now: () => NOW }), allowedOrigins: [ORIGIN] });
    app = await listen(createApp({ ownerPasswordHash: null, claim: null, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], lean: { routes, ownerPasswordHash: leanOwnerHash(db.pool, s) } }));
    cookie = sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });
  const get = async () => {
    const r = await fetch(`${app.base}/api/coffee/settings`, { headers: { cookie } });
    return { status: r.status, body: (await r.json()) as Body };
  };
  const put = async (body: unknown, origin = ORIGIN) => {
    const r = await fetch(`${app.base}/api/coffee/settings`, { method: "PUT", headers: { cookie, origin, "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };

  it("GET: the defaults, and industries suggested from the projects", async () => {
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ settings: { topics: { done: true, outside: true, city: true, starter: true }, city: null, industries: [], sources: [], chattiness: "morning" }, suggested: ["Aquaculture", "Weather and maps", "Photography"], weather: { connected: false } });
  });

  it("PUT saves only what is sent; a bad field is named; a strange origin is refused", async () => {
    expect((await put({ chattiness: "few", city: { name: "Bergen", lat: 60.39299, lon: 5.32415 } })).body.settings).toMatchObject({ chattiness: "few", city: { name: "Bergen", lat: 60.39, lon: 5.32 }, topics: { done: true } });
    expect((await put({ sources: ["fishfarmingexpert.com"] })).body.settings).toMatchObject({ chattiness: "few", sources: [{ url: "https://fishfarmingexpert.com/", host: "fishfarmingexpert.com" }] });
    expect(await put({ chattiness: "always" })).toEqual({ status: 400, body: { error: "bad_input", field: "chattiness", message: "How chatty is morning, few or off." } });
    expect((await put({ chattiness: "off" }, "https://evil.example")).status).toBe(403);
    expect((await get()).body.settings.chattiness).toBe("few");
  });

  it("GET /api/coffee/room: who is in, by way, when each came in today; Bob asleep in the corner", async () => {
    const ids = (await db.pool.query<{ id: string; name: string }>(
      `INSERT INTO ${s}.agent (role, name, stage, way) VALUES ('tech_lead', 'Duuni', 'live', 'finisher'), ('designer', 'Nuvi', 'live', 'explorer'), ('engineer', 'Bob', 'live', 'maker'), ('tester', 'Kooti', 'hired', 'skeptic') RETURNING id, name`,
    )).rows;
    const duuni = ids.find((r) => r.name === "Duuni")!.id;
    // Duuni's first run today (06:40 in Oslo), and one yesterday that doesn't count.
    await db.pool.query(`INSERT INTO ${s}.run (agent_id, kind, cwd, started_at) VALUES ($1, 'chat', '/tmp', '2026-12-03T05:40:00Z'), ($1, 'chat', '/tmp', '2026-12-02T15:00:00Z')`, [duuni]);
    const r = await fetch(`${app.base}/api/coffee/room`, { headers: { cookie } });
    expect(r.status).toBe(200);
    const body = (await r.json()) as Body;
    expect(body).toMatchObject({ day: "2026-12-03", open: true, coffee: null });
    expect([...body.team].sort((a: Body, b: Body) => a.name.localeCompare(b.name))).toEqual([
      { id: expect.any(String), name: "Bob", role: "Engineer", way: "maker", asleep: true, arrivedAt: null },
      { id: duuni, name: "Duuni", role: "Tech Lead", way: "finisher", asleep: false, arrivedAt: "2026-12-03T05:40:00.000Z" },
      { id: expect.any(String), name: "Nuvi", role: "Designer", way: "explorer", asleep: false, arrivedAt: null },
    ]);
    expect((await fetch(`${app.base}/api/coffee/room`, { method: "POST", headers: { cookie, origin: ORIGIN } })).status).toBe(405);
  });

  it("off: no run, no row, nothing on Home", async () => {
    const agent = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('designer', 'Nuvi', 'live') RETURNING id`)).rows[0]!.id;
    const project = (await db.pool.query<{ id: string }>(`SELECT id FROM ${s}.project WHERE key = 'PHO'`)).rows[0]!.id;
    await db.pool.query(`INSERT INTO ${s}.task (ref, project_id, n, title, agent_id, state, ended_at) VALUES ('PHO-1', $1, 1, 'Lens chart', $2, 'done', '2026-12-02T14:00:00Z')`, [project, agent]);
    await put({ chattiness: "off" });
    const runs: unknown[] = [];
    const coffee = createCoffee({ pool: db.pool, schema: s, model: "m", timeoutMs: 1000, now: () => NOW, runClaude: async (spec) => (runs.push(spec), Promise.reject(new Error("no run"))), runs: { log: async () => [] } });
    expect(await coffee.morning()).toBe("off");
    expect(runs).toEqual([]);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.coffee_day`)).rows[0].n).toBe(0);
    // Lines made before it was turned off don't show either.
    await db.pool.query(`INSERT INTO ${s}.coffee_day (day, lines) VALUES ('2026-12-03', $1)`, [JSON.stringify([{ agentId: agent, text: "I finished PHO-1.", at: "2026-12-02T14:00:00Z", ref: "PHO-1", projectId: project, plain: true }])]);
    expect(await readCoffee({ pool: db.pool, schema: s, now: () => NOW })).toBeNull();
    await put({ chattiness: "morning" });
    expect((await readCoffee({ pool: db.pool, schema: s, now: () => NOW }))?.lines).toHaveLength(1);
  });
});

// The release party (lean/party.ts, party-routes.ts) through createApp: a live task's party says
// its title, project, the Weemuus who worked on it (runs, hand-ins, holders of it and its parts,
// first in first), the owner's touches, its parts and its places (the web live, the stores not
// yet); a task that isn't live has none; Needs you's list holds it until the owner watched it,
// once. Another method, another origin or no session is refused. Members and admins: who-may.test.ts.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashPassword } from "../password.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { createItems } from "./items.ts";
import { leanOwnerHash } from "./owner.ts";
import { createParty, isLive } from "./party.ts";
import { partyRoutes } from "./party-routes.ts";
import { createWork } from "./work.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
const SETUP = { brief: "The light page, live.", project: null, repo: null, reads: [], site: { url: "https://app.earnest.io/", host: "AWS Amplify" }, servers: [] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

describe.skipIf(!testDatabaseUrl)("the release party", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  let cookie: string;
  let project: string;
  const one = async (sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as Record<string, string>;
  const agent = async (name: string, role: string, stage = "live") => (await one(`INSERT INTO ${s}.agent (role, name, stage, left_at, face) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [role, name, stage, stage === "gone" ? new Date() : null, name === "Nuvi" ? { colour: "#8E3A86", ears: "long" } : null])).id!;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io web', 'EAR', 'ship') RETURNING id`)).id!;
    const work = createWork({ pool: db.pool, schema: s, items: createItems({ pool: db.pool, schema: s }) });
    app = await listen(createApp({ ownerPasswordHash: null, claim: null, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], lean: { routes: partyRoutes({ party: createParty({ pool: db.pool, schema: s, work }), allowedOrigins: [ORIGIN] }), ownerPasswordHash: leanOwnerHash(db.pool, s) } }));
    cookie = sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });
  const call = async (path: string, o: { method?: string; c?: string; origin?: string } = {}) => {
    const r = await fetch(`${app.base}${path}`, { method: o.method ?? "GET", headers: { cookie: o.c ?? cookie, origin: o.origin ?? ORIGIN } });
    return { status: r.status, body: (await r.json().catch(() => ({}))) as Body };
  };

  /** EAR-1, live: Duuni held it, Nuvi designed a part, Pemi built one, Kiko checked it live, Bob (let go since) handed one in. */
  async function liveTask(o: { state?: string; site?: boolean } = {}) {
    const duuni = await agent("Duuni", "tech_lead");
    const nuvi = await agent("Nuvi", "designer");
    const pemi = await agent("Pemi", "engineer");
    const kiko = await agent("Kiko", "tester");
    const bob = await agent("Bob", "engineer", "gone");
    await agent("Lumo", "writer"); // on the team, never on it
    const state = o.state ?? "done";
    const chat = (await one(`INSERT INTO ${s}.chat (task_ref, project_id, title) VALUES ('EAR-1', $1, 'EAR-1') RETURNING id`, [project])).id!;
    const t = (await one(
      `INSERT INTO ${s}.task (ref, project_id, n, title, agent_id, state, step, chat_id, setup, created_at, ended_at) VALUES ('EAR-1', $1, 1, 'Tonight''s light', $2, $3, 'ship', $4, $5, now() - interval '3 days', $6) RETURNING id`,
      [project, kiko, state, chat, o.site === false ? { ...SETUP, site: null } : SETUP, state === "done" || state === "dropped" ? new Date() : null],
    )).id!;
    const part = async (n: number, who: string, st: string) =>
      (await one(`INSERT INTO ${s}.task (ref, project_id, n, title, agent_id, state, created_by, parent_id, part_n, ended_at) VALUES ($1, $2, $3, $4, $5, $6, 'agent', $7, $8, $9) RETURNING id`, [`EAR-1.${n}`, project, 100 + n, `Part ${n}`, who, st, t, n, st === "done" || st === "dropped" ? new Date() : null])).id!;
    const p1 = await part(1, nuvi, "done");
    const p2 = await part(2, pemi, "done");
    await part(3, pemi, "dropped");
    const run = (who: string, task: string | null, minutes: number, chatId: string | null = null) =>
      db.pool.query(`INSERT INTO ${s}.run (agent_id, kind, task_id, chat_id, status, started_at, ended_at) VALUES ($1, 'task', $2, $3, 'done', now() - interval '3 days' + make_interval(mins => $4), now())`, [who, task, chatId, minutes]);
    await run(duuni, null, 1, chat); // the brief, a turn in its thread
    await run(nuvi, p1, 10);
    await run(pemi, p2, 20);
    await run(kiko, t, 40);
    await db.pool.query(`INSERT INTO ${s}.hand_in (task_id, agent_id, report, created_at) VALUES ($1, $2, '{}', now() - interval '3 days' + interval '30 minutes')`, [p2, bob]);
    // The owner said Ship on Pemi's card; the brief's OK; a question the lead answered (not a touch).
    const card = (kind: string, who: string, by: string, minutes: number) =>
      db.pool.query(`INSERT INTO ${s}.item (kind, agent_id, task_ref, title, payload, state, answer, answered_at, answered_by) VALUES ($1, $2, 'EAR-1', 't', '{}', 'yes', '{"choice":"yes"}', now() - interval '3 days' + make_interval(mins => $3), $4)`, [kind, who, minutes, by]);
    await card("plan", duuni, "owner", 2);
    await card("question", duuni, "lead", 3);
    await card("ship", pemi, "owner", 35);
    return { t, duuni, nuvi, pemi, kiko, bob };
  }

  it("is only for a whole task done with a site: not a part, a trial, an open one or one without a site", () => {
    const t = { parent: null, trial: false, state: "done" as const, setup: { ...SETUP, project: null } as never };
    expect(isLive(t)).toBe(true);
    expect(isLive({ ...t, parent: { ref: "EAR-1", title: "x", state: "done" } })).toBe(false);
    expect(isLive({ ...t, trial: true })).toBe(false);
    expect(isLive({ ...t, state: "doing" })).toBe(false);
    expect(isLive({ ...t, setup: null })).toBe(false);
  });

  it("says a live task's party from what is recorded: its team first in first, the owner's touches, its parts, the web live and the stores not yet", async () => {
    const w = await liveTask();
    const r = await call("/api/party/EAR-1");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ref: "EAR-1", title: "Tonight's light", project: { id: project, name: "earnest.io web" }, askedBy: "Pemi", touches: 2, parts: 2, more: 0, seenAt: null });
    expect(r.body.team).toEqual([
      { id: w.duuni, name: "Duuni", role: "Tech Lead", face: null, gone: false },
      { id: w.nuvi, name: "Nuvi", role: "Designer", face: { colour: "#8E3A86", ears: "long" }, gone: false },
      { id: w.pemi, name: "Pemi", role: "Engineer", face: null, gone: false },
      { id: w.bob, name: "Bob", role: "Engineer", face: null, gone: true },
      { id: w.kiko, name: "Kiko", role: "Tester", face: null, gone: false },
    ]);
    expect(r.body.places).toEqual([
      { id: "web", name: "Web", state: "live", url: "https://app.earnest.io/", host: "AWS Amplify" },
      { id: "app_store", name: "App Store", state: "not_yet", url: null, host: null },
      { id: "google_play", name: "Google Play", state: "not_yet", url: null, host: null },
    ]);
    expect(Date.parse(r.body.liveAt)).toBeGreaterThan(Date.now() - 60_000);
    // A lower-case ref finds it too.
    expect((await call("/api/party/ear-1")).body.ref).toBe("EAR-1");
  });

  it("has no party for a task that isn't live, or isn't there", async () => {
    await liveTask({ state: "doing" });
    expect(await call("/api/party/EAR-1")).toEqual({ status: 409, body: { error: "not_live" } });
    expect((await call("/api/party/EAR-1/seen", { method: "POST" })).status).toBe(409);
    expect(await call("/api/party/EAR-9")).toEqual({ status: 404, body: { error: "not_found" } });
    expect((await call("/api/party")).body).toEqual({ waiting: [] });
  });

  it("has no party for a task done without a site", async () => {
    await liveTask({ site: false });
    expect((await call("/api/party/EAR-1")).status).toBe(409);
    expect((await call("/api/party")).body.waiting).toEqual([]);
  });

  it("waits in Needs you until the owner watched it, once; watching again keeps the first time", async () => {
    await liveTask();
    const list = await call("/api/party");
    expect(list.status).toBe(200);
    expect(list.body.waiting).toEqual([{ ref: "EAR-1", title: "Tonight's light", project: "earnest.io web", liveAt: expect.any(String), url: "https://app.earnest.io/" }]);
    const seen = await call("/api/party/EAR-1/seen", { method: "POST" });
    expect(seen.status).toBe(200);
    expect((await call("/api/party")).body.waiting).toEqual([]);
    expect((await call("/api/party/EAR-1")).body.seenAt).toBe(seen.body.seenAt);
    expect((await call("/api/party/EAR-1/seen", { method: "POST" })).body.seenAt).toBe(seen.body.seenAt);
    // The party is still there to watch again.
    expect((await call("/api/party/EAR-1")).status).toBe(200);
  });

  it("leaves a party older than two weeks out of Needs you", async () => {
    await liveTask();
    await db.pool.query(`UPDATE ${s}.task SET ended_at = now() - interval '15 days' WHERE ref = 'EAR-1'`);
    expect((await call("/api/party")).body.waiting).toEqual([]);
    expect((await call("/api/party/EAR-1")).status).toBe(200);
  });

  it("refuses another method, another origin, and no session", async () => {
    await liveTask();
    expect((await call("/api/party/EAR-1", { method: "DELETE" })).status).toBe(405);
    expect((await call("/api/party", { method: "POST" })).status).toBe(405);
    expect((await call("/api/party/EAR-1/seen")).status).toBe(405);
    expect((await call("/api/party/EAR-1/seen", { method: "POST", origin: "https://evil.example" })).status).toBe(403);
    expect((await call("/api/party/EAR-1", { c: "" })).status).toBe(401);
  });
});

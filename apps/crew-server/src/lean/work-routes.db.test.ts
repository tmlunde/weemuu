// GET /api/work's facts for the alive Work page (8 Dec): each face's state is read from these on the
// web (alive-view.ts), so each must be what the database and the live state say, nothing more:
// running and what the open run does (chat/live.ts), the latest run and why it stopped (never its
// exit reason), the gate's nudges and stall clock, the holder paused, the kind of each open ask,
// and per part whether a run of it is open and who holds it. The record sends the same rows.
import type { RequestListener } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import type { LiveActivity } from "../now/live-activity.ts";
import { hashPassword } from "../password.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import type { Gate } from "./gate.ts";
import { createItems } from "./items.ts";
import { leanOwnerHash } from "./owner.ts";
import type { Ship } from "./ship.ts";
import { createWork } from "./work.ts";
import { workRoutes } from "./work-routes.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

describe.skipIf(!testDatabaseUrl)("GET /api/work: the facts each face's state is read from", { timeout: 30_000 }, () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  let cookie: string;
  let kiko: string;
  let vakki: string;
  let project: string;
  let work: ReturnType<typeof createWork>;
  let items: ReturnType<typeof createItems>;
  const liveBy = new Map<string, LiveActivity>();

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    kiko = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage, mode) VALUES ('engineer', 'Kiko', 'live', 'manual') RETURNING id`)).rows[0]!.id;
    vakki = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage, mode, paused_at, paused_by) VALUES ('ops', 'Vakki', 'live', 'manual', now(), 'owner') RETURNING id`)).rows[0]!.id;
    project = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io', 'EAR', 'work') RETURNING id`)).rows[0]!.id;
    work = createWork({ pool: db.pool, schema: s });
    items = createItems({ pool: db.pool, schema: s });
    liveBy.clear();
    const team = async () => (await db.pool.query<{ id: string; name: string; role: string; paused: boolean }>(`SELECT id, name, role, paused_at IS NOT NULL AS paused FROM ${s}.agent ORDER BY created_at, id`)).rows.map((a) => ({ ...a, roleWord: a.role }));
    let handler: RequestListener = () => undefined;
    app = await listen((req, res) => handler(req, res));
    handler = createApp({
      ownerPasswordHash: null,
      claim: null,
      sessions: createSessionStore(),
      cookieSecure: false,
      allowedOrigins: [ORIGIN],
      lean: {
        routes: workRoutes({
          work,
          gate: { start: async () => { throw new Error("no"); }, startProblems: async () => [], move: async () => ({ moved: [], left: [] }) } as unknown as Pick<Gate, "start" | "startProblems" | "move">,
          ship: {} as Pick<Ship, "pushAgain" | "merge" | "finish">,
          items,
          itemsOf: async () => [],
          openAsks: async () => new Map((await db.pool.query<{ ref: string; n: number }>(`SELECT task_ref AS ref, count(*)::int AS n FROM ${s}.item WHERE state IN ('open', 'undone') AND task_ref IS NOT NULL GROUP BY task_ref`)).rows.map((r) => [r.ref, r.n])),
          askKinds: () => work.askKinds(),
          live: (chatId) => liveBy.get(chatId) ?? null,
          team,
          projects: async () => [{ id: project, name: "earnest.io", access: "work" }],
          month: async () => ({ runs: 0, usd: 0 }),
          allowedOrigins: [ORIGIN],
        }),
        ownerPasswordHash: leanOwnerHash(db.pool, s),
      },
    });
    cookie = sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });

  const get = async (path: string) => {
    const r = await fetch(`${app.base}${path}`, { headers: { cookie } });
    return { status: r.status, body: (await r.json()) as Body };
  };
  const rowOf = async (ref: string) => (await get("/api/work")).body.inProgress.find((t: Body) => t.name === ref) as Body;
  const task = (title: string, agentId: string | null = kiko) => work.create({ projectId: project, title, agentId });
  const doing = async (ref: string) => db.pool.query(`UPDATE ${s}.task SET state = 'doing' WHERE ref = $1`, [ref]);
  const run = async (taskId: string, agentId: string, status: string, reason: string | null, endedMinAgo: number | null) =>
    db.pool.query(`INSERT INTO ${s}.run (agent_id, kind, task_id, status, started_at, ended_at, exit_reason) VALUES ($1, 'task', $2, $3, now() - interval '1 hour', $4, $5)`, [agentId, taskId, status, endedMinAgo === null ? null : new Date(Date.now() - endedMinAgo * 60_000), reason]);

  it("a running task: running, and what its open run is doing now from the live state; nothing live once it isn't running", async () => {
    const t = await task("Weather tiles layer");
    await doing(t.ref);
    await run(t.id, kiko, "running", null, null);
    const act: LiveActivity = { phase: "tool", kind: "write", what: "Editing src/tiles.ts", startedAt: new Date().toISOString(), stepAt: new Date().toISOString(), lastAt: new Date().toISOString(), open: false, test: null };
    liveBy.set(t.chatId!, act);
    const r = await rowOf(t.ref);
    expect(r).toMatchObject({ running: true, live: act, stuck: null, paused: false, forOwner: false, nudges: 0, asks: 0, askKinds: [], lastRun: { status: "running", endedAt: null } });
    await db.pool.query(`UPDATE ${s}.run SET status = 'done', ended_at = now(), exit_reason = 'done' WHERE task_id = $1`, [t.id]);
    expect(await rowOf(t.ref)).toMatchObject({ running: false, live: null, stuck: null, lastRun: { status: "done" } });
  });

  it("stopped: why its latest run stopped, in fixed words with a code, never the exit reason; not once a run is open again", async () => {
    const a = await task("Wave height units");
    const b = await task("Share a forecast link");
    const c = await task("Cloud layer");
    for (const x of [a, b, c]) await doing(x.ref);
    await run(a.id, kiko, "stopped", "stopped: watchdog: stuck, no progress for 45 minutes", 2);
    await run(b.id, kiko, "lost", "Weemuu restarted while it ran", 1);
    await run(c.id, kiko, "failed", "didn't start: Claude Code isn't installed for weemuu-agent", 1);
    expect((await rowOf(a.ref)).stuck).toMatchObject({ reason: "Stopped: no progress for 45 min", code: "stuck", note: null });
    expect((await rowOf(b.ref)).stuck).toMatchObject({ reason: "Stopped: the server restarted", code: "lost" });
    expect((await rowOf(c.ref)).stuck).toMatchObject({ reason: "Stopped: its run failed", code: "failed" });
    expect(JSON.stringify((await get("/api/work")).body)).not.toContain("weemuu-agent");
    // The owner's own stop is no Stopped; a new run is.
    const d = await task("Moon icons");
    await doing(d.ref);
    await run(d.id, kiko, "stopped", "stopped: the owner paused Kiko", 1);
    expect((await rowOf(d.ref)).stuck).toBeNull();
    await run(a.id, kiko, "running", null, null);
    expect((await rowOf(a.ref))).toMatchObject({ running: true, stuck: null });
  });

  it("the gate's stall clock and nudges: its step's start, its thread's last word or its last run's end, whichever is latest", async () => {
    const t = await task("Offline cache");
    await doing(t.ref);
    await db.pool.query(`UPDATE ${s}.task SET step_at = now() - interval '40 minutes', nudges = 1 WHERE id = $1`, [t.id]);
    await run(t.id, kiko, "done", "done", 16);
    const r = await rowOf(t.ref);
    expect(r.nudges).toBe(1);
    expect(Math.round((Date.now() - Date.parse(r.quietSince)) / 60_000)).toBe(16);
    await db.pool.query(`INSERT INTO ${s}.message (chat_id, author, kind, body, created_at) VALUES ($1, 'owner', 'text', 'Any news?', now() - interval '3 minutes')`, [t.chatId]);
    expect(Math.round((Date.now() - Date.parse((await rowOf(t.ref)).quietSince)) / 60_000)).toBe(3);
  });

  it("shipping: why Weemuu still waits to merge, as its code only (checks running, GitHub down); nothing when it isn't shipping", async () => {
    const t = await task("Weather tiles layer");
    await db.pool.query(`UPDATE ${s}.task SET state = 'review' WHERE ref = $1`, [t.ref]);
    const handIn = (failed: object | null, pr = true) =>
      db.pool.query(`INSERT INTO ${s}.hand_in (task_id, agent_id, report, pr_number, pr_url, failed) VALUES ($1, $2, '{"changed":"x","howToCheck":"y"}', $3, $4, $5)`, [t.id, kiko, pr ? 7 : null, pr ? "https://github.com/acme/app/pull/7" : null, failed ? JSON.stringify(failed) : null]);
    await handIn({ code: "ci_pending", reason: "Waiting for CI on acme/app#7: a11y.", at: new Date().toISOString(), tries: 1 });
    expect(await rowOf(t.ref)).toMatchObject({ shipping: true, shippingWhy: "ci_pending" });
    expect(JSON.stringify(await rowOf(t.ref))).not.toContain("Waiting for CI");
    await handIn({ code: "github_down", reason: "GitHub answered 502.", at: new Date().toISOString(), tries: 2 });
    expect(await rowOf(t.ref)).toMatchObject({ shipping: true, shippingWhy: "github_down" });
    await handIn({ code: "conflict", reason: "It conflicts with main.", at: new Date().toISOString(), tries: 1 });
    expect(await rowOf(t.ref)).toMatchObject({ shipping: false, shippingWhy: null });
  });

  it("the holder paused, and on Now too", async () => {
    const t = await task("Disk alert", vakki);
    expect((await rowOf(t.ref)).paused).toBe(true);
    const now = (await get("/api/work")).body.lanes.now as Body[];
    expect(now.find((x) => x.agentId === vakki)?.paused).toBe(true);
    expect(now.find((x) => x.agentId === kiko)?.paused).toBe(false);
  });

  it("what each open ask is, oldest first: a plan, a brief (a plan with a setup), a stop's question, an Allow", async () => {
    const t = await task("Location search");
    await items.raise({ kind: "plan", title: "Plan", taskRef: t.ref, agentId: kiko, payload: { steps: ["a"] } });
    await items.raise({ kind: "plan", title: "Brief", taskRef: t.ref, agentId: kiko, payload: { setup: {} } });
    await items.raise({ kind: "question", title: "Stopped", taskRef: t.ref, agentId: kiko, payload: { stopped: "stuck", options: ["a", "b"] } });
    await items.raise({ kind: "question", title: "Which?", taskRef: t.ref, agentId: kiko, payload: { options: ["a", "b"] } });
    await items.raise({ kind: "access", title: "Allow", taskRef: t.ref, agentId: kiko, payload: {} });
    await items.raise({ kind: "plan", title: "Answered", taskRef: t.ref, agentId: kiko, payload: {}, answered: true });
    expect(await rowOf(t.ref)).toMatchObject({ asks: 5, askKinds: ["plan", "brief", "stopped", "question", "access"] });
  });

  it("parts: who holds each, by id too, whether a run of it is open, and the owner's part; the record sends the parts' own rows", async () => {
    const whole = await task("New app at app.earnest.io", null);
    await doing(whole.ref);
    const p1 = await work.createPart(whole.ref, { title: "Weather tiles layer", agentId: kiko }, { actorType: "owner" });
    const p2 = await work.createPart(whole.ref, { title: "Point the domain", forOwner: true }, { actorType: "owner" });
    await doing(p1.ref);
    await run(p1.id, kiko, "running", null, null);
    const r = await rowOf(whole.ref);
    expect(r.parts).toEqual([
      { name: p1.ref, title: "Weather tiles layer", step: "build", done: false, agent: "Kiko", agentId: kiko, running: true, forOwner: false },
      { name: p2.ref, title: "Point the domain", step: "build", done: false, agent: null, agentId: null, running: false, forOwner: true },
    ]);
    expect(await rowOf(p2.ref)).toMatchObject({ forOwner: true, agent: "You" });
    const rec = (await get(`/api/names/${whole.ref}`)).body;
    expect(rec.task.parts.map((x: Body) => [x.name, x.running, x.forOwner])).toEqual([[p1.ref, true, false], [p2.ref, false, true]]);
    expect(rec.task.task).toMatchObject({ name: whole.ref, asks: 0, askKinds: [] });
  });
});

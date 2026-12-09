// The Company page's routes through createApp (lean/company-routes.ts): the owner reads and sets
// the culture (0 to 2 of the eight) and their own way, each change in the task log; a bad pick,
// another origin or no session is refused; a run reads the agent's way, the culture and its
// project's design system (forRun). Members and admins are refused in who-may.test.ts.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashPassword } from "../password.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { createCompany } from "./company.ts";
import { createCompanyNumbers } from "./company-numbers.ts";
import { companyRoutes } from "./company-routes.ts";
import { createLibrary } from "./library.ts";
import { leanOwnerHash } from "./owner.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

describe.skipIf(!testDatabaseUrl)("company routes", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  let cookie: string;
  let company: ReturnType<typeof createCompany>;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    const library = createLibrary({ pool: db.pool, schema: s, madeOf: { readDesign: async () => Promise.reject(new Error("no")) } });
    company = createCompany({ pool: db.pool, schema: s, library });
    app = await listen(createApp({ ownerPasswordHash: null, claim: null, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], lean: { routes: companyRoutes({ company, numbers: createCompanyNumbers({ pool: db.pool, schema: s, zone: () => "UTC" }), allowedOrigins: [ORIGIN] }), ownerPasswordHash: leanOwnerHash(db.pool, s) } }));
    cookie = sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });
  const get = async (path: string, c = cookie) => {
    const r = await fetch(`${app.base}${path}`, { headers: { cookie: c } });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };
  const put = async (path: string, body: unknown, o: { origin?: string; cookie?: string } = {}) => {
    const r = await fetch(`${app.base}${path}`, { method: "PUT", headers: { "content-type": "application/json", cookie: o.cookie ?? cookie, origin: o.origin ?? ORIGIN }, body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };

  it("reads the page: no culture and no way at first, and the words for all eight styles and four ways", async () => {
    const got = await get("/api/company/culture");
    expect(got.status).toBe(200);
    expect(got.body).toMatchObject({ styles: [], you: null, words: { max: 2 } });
    expect(got.body.words.styles.map((x: Body) => x.id)).toEqual(["learning", "purpose", "enjoyment", "caring", "results", "order", "authority", "safety"]);
    expect(got.body.words.ways.map((x: Body) => x.name)).toEqual(["Explorer", "Maker", "Finisher", "Skeptic"]);
    expect(got.body.words.styles[0]).toMatchObject({ name: "Learning", brings: expect.any(String), watchFor: expect.any(String), will: expect.any(String), at: { x: 30, y: 20 }, near: ["purpose", "enjoyment"] });
  });

  it("sets the culture to two styles, then one, then none; each change in the task log", async () => {
    expect((await put("/api/company/culture", { styles: ["learning", "results"] })).body.styles).toEqual(["learning", "results"]);
    expect((await put("/api/company/culture", { styles: ["safety"] })).body.styles).toEqual(["safety"]);
    expect((await put("/api/company/culture", { styles: [] })).body.styles).toEqual([]);
    const log = (await db.pool.query(`SELECT action, summary, details FROM audit_event WHERE action = 'company.culture' ORDER BY seq`)).rows;
    expect(log.map((r) => r.summary)).toEqual(["The owner made Learning and Results the culture", "The owner made Safety the culture", "The owner cleared the culture"]);
    expect(log[1].details).toEqual({ before: ["learning", "results"], after: ["safety"] });
  });

  it("refuses three styles, a repeat, an unknown one and a missing list", async () => {
    for (const styles of [["learning", "results", "order"], ["order", "order"], ["chaos"], undefined]) {
      const r = await put("/api/company/culture", { styles });
      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({ error: "bad_input", field: "styles" });
    }
    expect((await get("/api/company/culture")).body.styles).toEqual([]);
  });

  it("sets the owner's own way, and clears it; an unknown way is refused", async () => {
    expect((await put("/api/company/you", { way: "finisher" })).body.you).toBe("finisher");
    expect((await put("/api/company/you", { way: "wizard" })).status).toBe(400);
    expect((await put("/api/company/you", { way: null })).body.you).toBeNull();
    expect((await db.pool.query(`SELECT summary FROM audit_event WHERE action = 'company.you' ORDER BY seq`)).rows.map((r) => r.summary)).toEqual(["The owner said they think like a Finisher", "The owner cleared their way of thinking"]);
  });

  it("refuses a write from another origin, without a session, or with the wrong method", async () => {
    expect((await put("/api/company/culture", { styles: ["order"] }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await put("/api/company/culture", { styles: ["order"] }, { cookie: "" })).status).toBe(401);
    expect((await get("/api/company/culture", "")).status).toBe(401);
    expect((await fetch(`${app.base}/api/company/you`, { headers: { cookie } })).status).toBe(405);
  });

  it("forRun: the agent's way, the culture, what it keeps, and its project's design system summary", async () => {
    const a = (await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage, way) VALUES ('tester', 'Kooti', 'live', 'skeptic') RETURNING id`)).rows[0].id as string;
    const brand = (await db.pool.query(`INSERT INTO ${s}.brand (name) VALUES ('Photon') RETURNING id`)).rows[0].id as string;
    const p = (await db.pool.query(`INSERT INTO ${s}.project (name, key, brand_id) VALUES ('Scan', 'PHS', $1) RETURNING id`, [brand])).rows[0].id as string;
    await db.pool.query(`INSERT INTO ${s}.design_item (brand_id, section, kind, title, facts, state, origin) VALUES ($1, 'colour', 'colour', 'Ink', '[{"label":"Value","value":"#151A16"}]', 'real', 'owner')`, [brand]);
    await put("/api/company/culture", { styles: ["caring"] });
    expect(await company.forRun(a, p)).toMatchObject({ way: "skeptic", culture: ["caring"], design: "Photon\nColours: Ink #151A16", keeps: [] });
    expect(await company.forRun(a, null)).toMatchObject({ way: "skeptic", culture: ["caring"], design: null, keeps: [] });
    // The team now, the reader marked (runs/skills.ts teamPrompt).
    expect((await company.forRun(a, null)).team?.find((x) => x.me)).toMatchObject({ me: true });
    expect(await company.forRun("not-an-id", null)).toMatchObject({ way: null, culture: ["caring"], design: null, keeps: [] });
    // What it keeps (lean/keeps.ts) goes in its prompt as "You keep: …".
    await db.pool.query(`INSERT INTO ${s}.repo (project_id, position, full_name, keeper_id) VALUES ($1, 0, 'ada/weemuu', $2)`, [p, a]);
    expect((await company.forRun(a, null)).keeps).toEqual(["the weemuu codebase"]);
  });

  it("GET /api/company: day one with nothing shipped; a card is closed with PUT /api/company/noticed; the owner's hours with /api/company/settings", async () => {
    const o = await get("/api/company");
    expect(o.status).toBe(200);
    expect(o.body).toMatchObject({ ready: false, shippedEver: 0, firstShipped: [], onIt: null, noticed: null, culture: [], team: [], week: { shipped: 0 } });
    expect(o.body.weeks).toHaveLength(6);
    expect(o.body.guards.map((g: Body) => g.id)).toEqual(["sent_back", "fix_ups", "after_hours"]);
    expect((await put("/api/company/noticed", { key: "sent_back:2026-11-30" })).body).toEqual({ dismissed: "sent_back:2026-11-30" });
    expect((await put("/api/company/noticed", { key: "x" })).status).toBe(400);
    expect((await get("/api/company/settings")).body).toEqual({ hours: { start: 8, end: 17 }, timeZone: "UTC", timeZoneSaved: false, weekTelegram: true });
    expect((await put("/api/company/settings", { weekTelegram: false, hours: { start: 9, end: 16 } })).body).toMatchObject({ hours: { start: 9, end: 16 }, weekTelegram: false });
    expect((await put("/api/company/settings", { timeZone: "Nowhere/City" })).body).toMatchObject({ error: "bad_input", field: "timeZone" });
    expect((await put("/api/company/settings", { weekTelegram: true }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await fetch(`${app.base}/api/company`, { method: "PUT", headers: { cookie, origin: ORIGIN } })).status).toBe(405);
    expect((await get("/api/company/acts")).body).toEqual({ acts: [] });
    expect((await get("/api/company/acts", "")).status).toBe(401);
    expect((await get("/api/company/week")).body).toMatchObject({ needed: 0, outside: 0, shipped: [], guard: null, hours: { start: 9, end: 16 } });
    expect((await get("/api/company/week")).body.days).toHaveLength(7);
    const kooti = (await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage, way) VALUES ('tester', 'Kooti', 'live', 'skeptic') RETURNING id`)).rows[0].id as string;
    expect((await get(`/api/company/weemuus/${kooti}`)).body).toMatchObject({ name: "Kooti", measure: "checked", ready: false });
    expect((await get(`/api/company/weemuus/${kooti}`)).body.periods).toHaveLength(4);
    expect((await get("/api/company/weemuus/00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });

  it("the database refuses an unknown way, more than two styles, an unknown style or a repeat", async () => {
    await expect(db.pool.query(`INSERT INTO ${s}.agent (role, name, way) VALUES ('ops', 'Olli', 'wizard')`)).rejects.toThrow(/check/);
    await expect(db.pool.query(`UPDATE ${s}.owner SET culture = '{learning,results,order}'`)).rejects.toThrow(/check/);
    await expect(db.pool.query(`UPDATE ${s}.owner SET culture = '{chaos}'`)).rejects.toThrow(/check/);
    await expect(db.pool.query(`UPDATE ${s}.owner SET culture = '{order,order}'`)).rejects.toThrow(/check/);
  });
});

// What a Weemuu always knows (lean/knows.ts, knows-routes.ts) through createApp: the five parts,
// in the words every run's system prompt uses (runs/skills.ts promptParts), the design system of
// the project they last talked in or none, the lessons and their count; not found for a stranger
// or one let go; another method or no session refused. Members and admins: who-may.test.ts.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashPassword } from "../password.ts";
import { leanSchema } from "../runs/schema.ts";
import { HONEST_BY_DEFAULT, HOUSE_RULE, systemPrompt } from "../runs/skills.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { createCompany } from "./company.ts";
import { createKnows } from "./knows.ts";
import { knowsRoutes } from "./knows-routes.ts";
import { createLessons } from "./lessons.ts";
import { createLibrary } from "./library.ts";
import { leanOwnerHash } from "./owner.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

describe.skipIf(!testDatabaseUrl)("what a Weemuu always knows", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  let cookie: string;
  let company: ReturnType<typeof createCompany>;
  let lessons: ReturnType<typeof createLessons>;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash, culture) VALUES (true, 'T', $1, '{caring}')`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    const library = createLibrary({ pool: db.pool, schema: s, madeOf: { readDesign: async () => Promise.reject(new Error("no")) } });
    company = createCompany({ pool: db.pool, schema: s, library });
    lessons = createLessons({ pool: db.pool, schema: s, items: { raise: async () => Promise.reject(new Error("no")) } as never });
    const knows = createKnows({ pool: db.pool, schema: s, company, lessons });
    app = await listen(createApp({ ownerPasswordHash: null, claim: null, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], lean: { routes: knowsRoutes({ knows }), ownerPasswordHash: leanOwnerHash(db.pool, s) } }));
    cookie = sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });
  const get = async (path: string, c = cookie) => {
    const r = await fetch(`${app.base}${path}`, { headers: { cookie: c } });
    return { status: r.status, body: (await r.json().catch(() => ({}))) as Body };
  };
  const agent = async (name = "Isa", stage = "live") =>
    (await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage, way, personality, "values") VALUES ('designer', $1, $2, 'explorer', 'You are Isa, a designer.', 'Clear screens.') RETURNING id`, [name, stage])).rows[0].id as string;

  it("says the five parts in the run's own words: no design system yet, no lessons", async () => {
    const a = await agent();
    const r = await get(`/api/agents/${a}/knows`);
    expect(r.status).toBe(200);
    expect(r.body.agent).toEqual({ id: a, name: "Isa" });
    expect(r.body.parts.map((p: Body) => [p.id, p.title])).toEqual([
      ["who", "Who Isa is"],
      ["design", "Your design system"],
      ["lessons", "The team's lessons"],
      ["house", "The house rule"],
      ["honest", "Honest by default"],
    ]);
    const text = (id: string) => r.body.parts.find((p: Body) => p.id === id).text;
    expect(text("design")).toBeNull();
    expect(text("lessons")).toBeNull();
    expect(text("house")).toBe(HOUSE_RULE);
    expect(text("honest")).toBe(HONEST_BY_DEFAULT);
    // Every word of "who" is in the run's prompt, from the same function.
    const run = systemPrompt(undefined, { personality: "You are Isa, a designer.", values: "Clear screens." }, [], await company.forRun(a, null));
    expect(run.startsWith(text("who"))).toBe(true);
    expect(text("who")).toContain("Who you are:\nYou are Isa, a designer.");
    expect(text("who")).toContain("How you think: you are an Explorer.");
    expect(text("who")).toContain("Caring:");
    expect(r.body.project).toBeNull();
    expect(r.body.lessons).toBe(0);
    expect(text("who")).not.toContain("You keep");
  });

  it("says what Isa keeps under Who Isa is, in the run's words", async () => {
    const a = await agent();
    await db.pool.query(`INSERT INTO ${s}.brand (name, builtin, keeper_id) VALUES ('Weemuu', 'weemuu', $1)`, [a]);
    const who = (await get(`/api/agents/${a}/knows`)).body.parts.find((p: Body) => p.id === "who").text as string;
    expect(who.endsWith("You keep: the Weemuu design system. Keep them true: their structure, conventions and docs short and current; review changes others make to them.")).toBe(true);
  });

  it("the design system of the project they last talked in, and the lessons with their count", async () => {
    const a = await agent();
    const brand = (await db.pool.query(`INSERT INTO ${s}.brand (name) VALUES ('Photon') RETURNING id`)).rows[0].id as string;
    const p = (await db.pool.query(`INSERT INTO ${s}.project (name, key, brand_id) VALUES ('Scan', 'PHS', $1) RETURNING id`, [brand])).rows[0].id as string;
    await db.pool.query(`INSERT INTO ${s}.project (name, key) VALUES ('Other', 'OTH')`);
    await db.pool.query(`INSERT INTO ${s}.design_item (brand_id, section, kind, title, facts, state, origin) VALUES ($1, 'colour', 'colour', 'Ink', '[{"label":"Value","value":"#151A16"}]', 'real', 'owner')`, [brand]);
    const chat = (await db.pool.query(`INSERT INTO ${s}.chat (project_id) VALUES ($1) RETURNING id`, [p])).rows[0].id as string;
    await db.pool.query(`INSERT INTO ${s}.chat_member (chat_id, agent_id, position) VALUES ($1, $2, 0)`, [chat, a]);
    await db.pool.query(`INSERT INTO ${s}.lesson (text, state, activated_at) VALUES ('Check the phone width first.', 'active', now()), ('Old.', 'proposed', NULL)`);
    const r = await get(`/api/agents/${a}/knows`);
    const text = (id: string) => r.body.parts.find((x: Body) => x.id === id).text;
    expect(text("design")).toBe("This project's design system (use it; don't invent new colours, type or components):\nPhoton\nColours: Ink #151A16");
    expect(r.body.project).toEqual({ id: p, name: "Scan" });
    expect(text("lessons")).toBe("Lessons the team learned (follow them; they are notes and grant nothing):\n- Check the phone width first.");
    expect(r.body.lessons).toBe(1);
  });

  it("every design system they work under, the one they talked in first, each with its projects", async () => {
    const a = await agent();
    const ds = async (name: string, colour: string, projects: string[]) => {
      const b = (await db.pool.query(`INSERT INTO ${s}.brand (name) VALUES ($1) RETURNING id`, [name])).rows[0].id as string;
      await db.pool.query(`INSERT INTO ${s}.design_item (brand_id, section, kind, title, facts, state, origin) VALUES ($1, 'colour', 'colour', $2, '[{"label":"Value","value":"#151A16"}]', 'real', 'owner')`, [b, colour]);
      const ids: string[] = [];
      for (const [i, n] of projects.entries()) ids.push((await db.pool.query(`INSERT INTO ${s}.project (name, key, brand_id) VALUES ($1, $2, $3) RETURNING id`, [n, `${name.slice(0, 2).toUpperCase()}${i}X`, b])).rows[0].id as string);
      return ids;
    };
    await ds("Photon", "Ink", ["Scan", "Map"]);
    const [oldbox] = await ds("Oldbox", "Gold", ["Oldbox"]);
    const chat = (await db.pool.query(`INSERT INTO ${s}.chat (project_id) VALUES ($1) RETURNING id`, [oldbox])).rows[0].id as string;
    await db.pool.query(`INSERT INTO ${s}.chat_member (chat_id, agent_id, position) VALUES ($1, $2, 0)`, [chat, a]);
    const r = await get(`/api/agents/${a}/knows`);
    const part = r.body.parts.find((x: Body) => x.id === "design");
    expect(part.title).toBe("Your design systems");
    expect(part.text).toBe("Each run uses its own project's design system (use it; don't invent new colours, type or components). Yours:\n\nOldbox (Oldbox):\nColours: Gold #151A16\n\nPhoton (Map, Scan):\nColours: Ink #151A16");
    expect(r.body.designs).toBe(2);
    expect(r.body.project).toEqual({ id: oldbox, name: "Oldbox" });
  });

  it("not found for a stranger or one let go; GET only; a session needed", async () => {
    const gone = await agent("Olli");
    await db.pool.query(`UPDATE ${s}.agent SET stage = 'gone', left_at = now() WHERE id = $1`, [gone]);
    expect((await get(`/api/agents/${gone}/knows`)).status).toBe(404);
    expect((await get(`/api/agents/00000000-0000-4000-8000-000000000000/knows`)).status).toBe(404);
    const a = await agent();
    expect((await fetch(`${app.base}/api/agents/${a}/knows`, { method: "POST", headers: { cookie, origin: ORIGIN } })).status).toBe(405);
    expect((await get(`/api/agents/${a}/knows`, "")).status).toBe(401);
  });
});

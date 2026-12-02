// Who keeps what (lean/keeps.ts, keeps-routes.ts) through createApp: the picker, giving a design
// system and a codebase to a live Weemuu and clearing them, an empty project view filled, Weemuu's
// own library through the builtin brand, a let-go Weemuu's keeps cleared (and said), a Weemuu's
// page listing what it keeps, New project's default keepers, and the refusals. Members: who-may.test.ts.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashPassword } from "../password.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { createKeeps } from "./keeps.ts";
import { keepsRoutes } from "./keeps-routes.ts";
import { createLibrary } from "./library.ts";
import { leanOwnerHash } from "./owner.ts";
import { createLeanTeam } from "./team.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

describe.skipIf(!testDatabaseUrl)("who keeps what", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  let cookie: string;
  let keeps: ReturnType<typeof createKeeps>;
  let brand: string;
  let weemuu: string;
  let project: string;
  let repo: string;
  let other: string;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    brand = (await db.pool.query(`INSERT INTO ${s}.brand (name) VALUES ('Photon') RETURNING id`)).rows[0].id;
    weemuu = (await db.pool.query(`INSERT INTO ${s}.brand (name, builtin) VALUES ('Weemuu', 'weemuu') RETURNING id`)).rows[0].id;
    project = (await db.pool.query(`INSERT INTO ${s}.project (brand_id, name, key) VALUES ($1, 'Scan', 'SCN') RETURNING id`, [brand])).rows[0].id;
    repo = (await db.pool.query(`INSERT INTO ${s}.repo (project_id, position, full_name) VALUES ($1, 0, 'ada/photon-app') RETURNING id`, [project])).rows[0].id;
    other = (await db.pool.query(`INSERT INTO ${s}.repo (project_id, position, full_name) VALUES ($1, 1, 'ada/scan-api') RETURNING id`, [project])).rows[0].id;
    await db.pool.query(`INSERT INTO ${s}.view (project_id, kind) VALUES ($1, 'designs'), ($1, 'architecture')`, [project]);
    keeps = createKeeps({ pool: db.pool, schema: s });
    app = await listen(createApp({ ownerPasswordHash: null, claim: null, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], lean: { routes: keepsRoutes({ keeps, allowedOrigins: [ORIGIN] }), ownerPasswordHash: leanOwnerHash(db.pool, s) } }));
    cookie = sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });
  const call = async (method: string, path: string, body?: unknown, o: { origin?: string; c?: string } = {}) => {
    const r = await fetch(`${app.base}${path}`, { method, headers: { cookie: o.c ?? cookie, "content-type": "application/json", origin: o.origin ?? ORIGIN }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json().catch(() => ({}))) as Body };
  };
  const agent = async (name: string, stage = "live", role = "designer") => (await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage, personality) VALUES ($1, $2, $3, 'You are.') RETURNING id`, [role, name, stage])).rows[0].id as string;
  const viewKeeper = async (kind: string) => (await db.pool.query(`SELECT keeper_id FROM ${s}.view WHERE project_id = $1 AND kind = $2`, [project, kind])).rows[0].keeper_id as string | null;

  it("gives a design system and a codebase to a live Weemuu, fills the empty views, lists it, and clears it", async () => {
    const nuvi = await agent("Nuvi");
    const duuni = await agent("Duuni", "live", "tech_lead");
    expect((await call("GET", "/api/keeps")).body).toEqual({
      designSystems: [{ id: weemuu, name: "Weemuu", keeper: null }, { id: brand, name: "Photon", keeper: null }],
      codebases: [
        { id: repo, fullName: "ada/photon-app", name: "photon-app", project: { id: project, name: "Scan" }, keeper: null },
        { id: other, fullName: "ada/scan-api", name: "scan-api", project: { id: project, name: "Scan" }, keeper: null },
      ],
    });
    // Weemuu's own library by its code id: the builtin brand row.
    expect(await call("PUT", "/api/brands/weemuu/keeper", { agentId: nuvi })).toEqual({ status: 200, body: { designSystem: { id: weemuu, name: "Weemuu", keeper: { id: nuvi, name: "Nuvi" } } } });
    expect((await call("PUT", `/api/brands/${brand}/keeper`, { agentId: nuvi })).status).toBe(200);
    expect(await viewKeeper("designs")).toBe(nuvi);
    // The second repo isn't the main one: the architecture view stays empty.
    expect((await call("PUT", `/api/repos/${other}/keeper`, { agentId: duuni })).body.codebase).toEqual({ id: other, fullName: "ada/scan-api", keeper: { id: duuni, name: "Duuni" } });
    expect(await viewKeeper("architecture")).toBe(null);
    expect((await call("PUT", `/api/repos/${repo}/keeper`, { agentId: duuni })).status).toBe(200);
    expect(await viewKeeper("architecture")).toBe(duuni);
    expect(await keeps.of(nuvi)).toEqual([
      { kind: "design_system", id: brand, name: "the Photon design system" },
      { kind: "design_system", id: weemuu, name: "the Weemuu design system" },
    ]);
    expect((await keeps.of(duuni)).map((k) => k.name)).toEqual(["the photon-app codebase", "the scan-api codebase"]);
    // The library says who keeps it.
    const library = createLibrary({ pool: db.pool, schema: s, madeOf: { readDesign: async () => Promise.reject(new Error("no")) } });
    expect((await library.library(brand)).keeper).toEqual({ id: nuvi, name: "Nuvi" });
    expect((await library.library("weemuu")).keeper).toEqual({ id: nuvi, name: "Nuvi" });
    // Cleared: no one; a filled view keeps its keeper.
    expect((await call("PUT", `/api/brands/${brand}/keeper`, { agentId: null })).body.designSystem.keeper).toBe(null);
    expect(await viewKeeper("designs")).toBe(nuvi);
    const log = (await db.pool.query(`SELECT action, summary FROM audit_event WHERE action IN ('brand.keeper', 'repo.keeper') ORDER BY seq`)).rows.map((r) => r.summary);
    expect(log).toEqual([
      "The owner gave the Weemuu design system to Nuvi",
      "The owner gave the Photon design system to Nuvi",
      "The owner gave the scan-api codebase to Duuni",
      "The owner gave the photon-app codebase to Duuni",
      "The owner cleared who keeps the Photon design system",
    ]);
  });

  it("refuses a Weemuu not live, a stranger, a bad body, another method or origin, and no session", async () => {
    const hired = await agent("Olli", "hired");
    expect(await call("PUT", `/api/brands/${brand}/keeper`, { agentId: hired })).toEqual({ status: 409, body: { error: "not_live", message: "Only a Weemuu on the team keeps something." } });
    expect((await call("PUT", `/api/brands/${brand}/keeper`, { agentId: "00000000-0000-4000-8000-000000000000" })).status).toBe(409);
    expect((await call("PUT", `/api/brands/${brand}/keeper`, { agentId: 4 })).status).toBe(400);
    expect((await call("PUT", `/api/brands/${brand}/keeper`, {})).status).toBe(400);
    expect((await call("PUT", "/api/brands/00000000-0000-4000-8000-000000000000/keeper", { agentId: null })).status).toBe(404);
    expect((await call("PUT", "/api/repos/00000000-0000-4000-8000-000000000000/keeper", { agentId: null })).status).toBe(404);
    expect((await call("POST", `/api/repos/${repo}/keeper`, { agentId: null })).status).toBe(405);
    expect((await call("PUT", "/api/keeps", {})).status).toBe(405);
    expect((await call("PUT", `/api/repos/${repo}/keeper`, { agentId: null }, { origin: "http://evil.example" })).status).toBe(403);
    expect((await call("GET", "/api/keeps", undefined, { c: "" })).status).toBe(401);
  });

  it("Let go clears what the Weemuu kept and says so; its page lists what it keeps", async () => {
    const team = createLeanTeam({ pool: db.pool, schema: s, defaultModel: "claude-opus-5-5" });
    const nuvi = await agent("Nuvi");
    await keeps.setBrand("weemuu", nuvi);
    await keeps.setRepo(repo, nuvi);
    expect((await team.agent(nuvi)).keeps).toEqual([
      { kind: "design_system", id: weemuu, name: "the Weemuu design system" },
      { kind: "codebase", id: repo, name: "the photon-app codebase" },
    ]);
    expect(await team.letGo(nuvi, { by: "owner" })).toEqual({ id: nuvi, name: "Nuvi", stage: "gone", cleared: ["the Weemuu design system", "the photon-app codebase"] });
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.brand WHERE keeper_id IS NOT NULL`)).rows[0].n).toBe(0);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.repo WHERE keeper_id IS NOT NULL`)).rows[0].n).toBe(0);
    expect(await viewKeeper("designs")).toBe(null);
    expect((await db.pool.query(`SELECT summary FROM audit_event WHERE action = 'agent.let_go'`)).rows[0].summary).toBe("The owner let Nuvi go; no one keeps the Weemuu design system or the photon-app codebase now");
  });

  it("suggests New project's keepers: the brand's design system keeper and the main repo's", async () => {
    const nuvi = await agent("Nuvi");
    const duuni = await agent("Duuni", "live", "tech_lead");
    await keeps.setBrand(brand, nuvi);
    await keeps.setRepo(repo, duuni);
    expect(await keeps.suggest(brand, ["Ada/Photon-App"])).toEqual({ designs: { id: nuvi, name: "Nuvi" }, architecture: { id: duuni, name: "Duuni" } });
    expect(await keeps.suggest(null, [])).toEqual({ designs: null, architecture: null });
  });

  it("who reviews a hand-in: the repo's keeper, and the design system's when a design file changed; live and not paused", async () => {
    const nuvi = await agent("Nuvi");
    const duuni = await agent("Duuni", "live", "tech_lead");
    await keeps.setBrand(brand, nuvi);
    await keeps.setRepo(repo, duuni);
    expect(await keeps.reviewers({ repo: "ada/photon-app", projectId: project, designTouched: true })).toEqual([
      { keeper: { id: nuvi, name: "Nuvi" }, what: ["the Photon design system"] },
      { keeper: { id: duuni, name: "Duuni" }, what: ["the photon-app codebase"] },
    ]);
    expect(await keeps.reviewers({ repo: "ada/photon-app", projectId: project, designTouched: false })).toEqual([{ keeper: { id: duuni, name: "Duuni" }, what: ["the photon-app codebase"] }]);
    await keeps.setRepo(repo, nuvi);
    expect(await keeps.reviewers({ repo: "ada/photon-app", projectId: project, designTouched: true })).toEqual([{ keeper: { id: nuvi, name: "Nuvi" }, what: ["the Photon design system", "the photon-app codebase"] }]);
    await db.pool.query(`UPDATE ${s}.agent SET paused_at = now(), paused_by = 'owner' WHERE id = $1`, [nuvi]);
    expect(await keeps.reviewers({ repo: "ada/photon-app", projectId: project, designTouched: true })).toEqual([]);
  });
});

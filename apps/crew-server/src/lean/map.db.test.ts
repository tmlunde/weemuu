// Map my servers over the lean tables (lean/map.ts): the Lead's proposal is kept in
// lean.map_proposal, and Create makes lean projects under their brands with their repos and
// servers, each project all or nothing. The Lead's call is a fake; no server is reached.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import type { Proposal } from "../mapping/propose.ts";
import { leanSchema } from "../runs/schema.ts";
import { createLeanMap } from "./map.ts";

describe.skipIf(!testDatabaseUrl)("Map my servers (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let server: string;
  let conn: string;
  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    server = (await db.pool.query(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES (gen_random_uuid(), 'server', 'ssh', 'earnest03', 'v1.000000000000.x') RETURNING id`)).rows[0].id;
    conn = (await db.pool.query(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES (gen_random_uuid(), 'github_app', 'github_app', 'GitHub', 'v1.000000000000.x') RETURNING id`)).rows[0].id;
  });
  afterEach(() => db.drop());

  const proposal: Proposal = {
    summary: "Two projects",
    projects: [
      { key: "p1", brand: "Photon", name: "Scan", about: "The lens scanner", repos: ["photon/scan"], servers: [{ id: "", label: "earnest03", dirs: ["/srv/scan"] }], sites: [], why: "runs on earnest03", sure: true, evidence: [] },
      { key: "p2", brand: "Photon", name: "Map", about: null, repos: ["photon/map"], servers: [], sites: [], why: "", sure: false, evidence: [] },
    ],
    unplaced: { repos: [], running: [] },
  };

  it("start asks the Lead once after the surveys; create makes projects, repos and servers", async () => {
    const lead = (await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tech_lead', 'Duuni', 'live') RETURNING id`)).rows[0].id;
    let asked = 0;
    const repos = [{ connectionId: conn, repos: [{ fullName: "photon/scan", description: null, private: true }, { fullName: "photon/map", description: null, private: true }] }];
    const p = { ...proposal, projects: proposal.projects.map((x) => ({ ...x, servers: x.servers.map((v) => ({ ...v, id: server })) })) };
    const map = createLeanMap({
      pool: db.pool,
      schema: s,
      servers: { surveyAll: async () => 1, surveysIdle: async () => undefined, surveys: async () => [{ id: server, label: "earnest03", surveying: false, error: null, survey: null }] },
      repos: async () => repos,
      propose: async (input, l) => {
        asked++;
        expect(l).toEqual({ id: lead, name: "Duuni" });
        expect(input.repos.map((r) => r.fullName)).toEqual(["photon/scan", "photon/map"]);
        return p;
      },
    });
    await map.start({ brands: ["Photon"], note: null });
    await map.idle();
    expect(asked).toBe(1);
    const st = await map.state();
    expect(st).toMatchObject({ phase: "ready", lead: { name: "Duuni" }, servers: [{ id: server, folders: 0, surveyedAt: null }], proposal: { brands: ["Photon"], created: null } });
    const after = await map.create({ proposalId: st.proposal!.id, keys: ["p1"], names: { p1: "Photon Scan" } });
    const made = after.proposal!.created!;
    expect(made).toEqual([{ key: "p1", projectId: expect.any(String), error: null }]);
    const row = (await db.pool.query(`SELECT p.name, b.name AS brand FROM ${s}.project p JOIN ${s}.brand b ON b.id = p.brand_id`)).rows;
    expect(row).toEqual([{ name: "Photon Scan", brand: "Photon" }]);
    expect((await db.pool.query(`SELECT full_name, position, connection_id FROM ${s}.repo`)).rows).toEqual([{ full_name: "photon/scan", position: 0, connection_id: conn }]);
    expect((await db.pool.query(`SELECT server_id, deploy_dirs FROM ${s}.project_server`)).rows).toEqual([{ server_id: server, deploy_dirs: ["/srv/scan"] }]);
    // Its two views, as New project makes them.
    expect((await db.pool.query(`SELECT kind FROM ${s}.view ORDER BY kind`)).rows.map((r) => r.kind)).toEqual(["architecture", "designs"]);
    // The second one: its repo is taken now, so it's not made, and says why.
    const again = await map.create({ proposalId: st.proposal!.id, keys: ["p1"] });
    expect(again.proposal!.created).toEqual([{ key: "p1", projectId: null, error: "A project has its repo already." }]);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.project`)).rows[0].n).toBe(1);
  });

  it("no Lead, or only a paused one: no start (there is no budget)", async () => {
    const base = { pool: db.pool, schema: s, servers: { surveyAll: async () => 0, surveysIdle: async () => undefined, surveys: async () => [] }, repos: async () => [], propose: async () => proposal };
    await expect(createLeanMap(base).start({ brands: ["Photon"] })).rejects.toMatchObject({ code: "no_lead" });
    await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage, paused_at, paused_by) VALUES ('tech_lead', 'Duuni', 'live', now(), 'owner')`);
    await expect(createLeanMap(base).start({ brands: ["Photon"] })).rejects.toMatchObject({ code: "no_lead" });
    await db.pool.query(`UPDATE ${s}.agent SET paused_at = NULL, paused_by = NULL`);
    await expect(createLeanMap(base).start({ brands: [] })).rejects.toMatchObject({ code: "bad_input" });
  });
});

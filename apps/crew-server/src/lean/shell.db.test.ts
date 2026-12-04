// Migration 089 (lean brand, project, item) and part 1's reads over it: GET /api/shell, /api/home
// and /api/names, built from a seeded test schema and checked against what the web app's parsers
// take (nav-view.ts, all-view.ts, status-line.ts, names-data.ts) and the e2e fixtures' shapes.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isProjectStatus } from "../../../web/src/status-line.ts";
import { navGroups, teamOf } from "../../../web/src/nav-view.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createShell } from "./shell.ts";

describe.skipIf(!testDatabaseUrl)("part 1: shell, home and names over the lean tables (migration 089)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  const one = async <T = { id: string }>(sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as T;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
  });
  afterEach(() => db.drop());

  it("089: project access defaults to read and is checked; keys are capitals; an item is answered by someone", async () => {
    const b = await one(`INSERT INTO ${s}.brand (name) VALUES ('Photon') RETURNING id`);
    const p = await one<{ id: string; access: string }>(`INSERT INTO ${s}.project (brand_id, name, key) VALUES ($1, 'Scan', 'PHO') RETURNING id, access`, [b.id]);
    expect(p).toMatchObject({ access: "read" });
    await expect(db.pool.query(`UPDATE ${s}.project SET access = 'all' WHERE id = $1`, [p.id])).rejects.toThrow(/check/);
    await expect(db.pool.query(`INSERT INTO ${s}.project (name, key) VALUES ('Two', 'pho')`)).rejects.toThrow(/check/);
    await expect(db.pool.query(`INSERT INTO ${s}.project (name, key) VALUES ('Two', 'PHO')`)).rejects.toThrow(/duplicate/);
    const i = await one(`INSERT INTO ${s}.item (kind, project_id, title) VALUES ('proposal', $1, 'Add CSV') RETURNING id`, [p.id]);
    // 095: state open|yes|no|undone; an answer has its time and who gave it; kinds are known.
    await expect(db.pool.query(`UPDATE ${s}.item SET state = 'yes', answered_at = now() WHERE id = $1`, [i.id])).rejects.toThrow(/item_answered/);
    await expect(db.pool.query(`UPDATE ${s}.item SET state = 'yes' WHERE id = $1`, [i.id])).rejects.toThrow(/item_answered/);
    await expect(db.pool.query(`UPDATE ${s}.item SET state = 'approved' WHERE id = $1`, [i.id])).rejects.toThrow(/item_state/);
    await expect(db.pool.query(`INSERT INTO ${s}.item (kind, title) VALUES ('ask_owner', 'x')`)).rejects.toThrow(/item_kind/);
    await db.pool.query(`UPDATE ${s}.item SET state = 'yes', answered_at = now(), answered_by = 'owner' WHERE id = $1`, [i.id]);
    await expect(db.pool.query(`INSERT INTO ${s}.item (kind, title, project_id) VALUES ('proposal', 'x', gen_random_uuid())`)).rejects.toThrow(/foreign key/);
  });

  describe("reads", () => {
    let ids: { brand: string; scan: string; loose: string; lead: string; ops: string; gone: string; item: string; lesson: string };
    beforeEach(async () => {
      const brand = (await one(`INSERT INTO ${s}.brand (name) VALUES ('Photon') RETURNING id`)).id;
      const scan = (await one(`INSERT INTO ${s}.project (brand_id, name, key) VALUES ($1, 'Photon Scan', 'PHO') RETURNING id`, [brand])).id;
      const loose = (await one(`INSERT INTO ${s}.project (name) VALUES ('Light') RETURNING id`)).id;
      const lead = (await one(`INSERT INTO ${s}.agent (role, name, stage, face, way) VALUES ('tech_lead', 'Duuni', 'live', '{"colour":"#2e4fa3","ears":"flop"}', 'finisher') RETURNING id`)).id;
      const ops = (await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('ops', 'Ola', 'live') RETURNING id`)).id;
      const gone = (await one(`INSERT INTO ${s}.agent (role, name, stage, left_at) VALUES ('writer', 'Gone', 'gone', now()) RETURNING id`)).id;
      // A hire not yet live stays out of the nav (Team and Hire show it); a face the kit can't draw reads as the cast's.
      await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage, face) VALUES ('designer', 'Feeni', 'hired', '{"colour":"teal","ears":"round"}')`);
      const item = (await one(`INSERT INTO ${s}.item (kind, agent_id, project_id, title, why, payload, created_at) VALUES ('question', $1, $2, 'Which bucket?', 'Two exist', '{"options":["a","b"],"recommended":1}', now() - interval '1 hour') RETURNING id`, [lead, scan])).id;
      const lesson = (await one(`INSERT INTO ${s}.item (kind, title) VALUES ('lesson', 'Run the tests first') RETURNING id`)).id;
      await db.pool.query(`INSERT INTO ${s}.item (kind, project_id, title, state, answered_at, answered_by) VALUES ('proposal', $1, 'Old', 'yes', now(), 'owner')`, [loose]);
      await db.pool.query(`INSERT INTO ${s}.run (agent_id, kind) VALUES ($1, 'chat')`, [ops]);
      ids = { brand, scan, loose, lead, ops, gone, item, lesson };
    });

    it("GET /api/shell: brands → projects with state, the loose ones, waiting, lesson, team with faces and ways, lead", async () => {
      const shell = await createShell({ pool: db.pool, schema: s, rulesOff: async () => 2 }).shell();
      expect(shell).toEqual({
        brands: [{ id: ids.brand, name: "Photon", projects: [{ id: ids.scan, name: "Photon Scan", state: "needs" }] }],
        projects: [{ id: ids.loose, name: "Light", state: "resting" }],
        waiting: 2,
        lessonWaits: true,
        team: [
          { id: ids.lead, name: "Duuni", role: "Tech Lead", status: "waiting", face: { colour: "#2E4FA3", ears: "flop" }, way: "finisher", voice: null },
          { id: ids.ops, name: "Ola", role: "Ops", status: "working", face: null, way: null, voice: null },
        ],
        leadId: ids.lead,
        mapWaiting: null,
        rulesOff: 2,
      });
      // What nav-view.ts makes of it.
      expect(navGroups(200, shell)).toEqual({ groups: [{ id: ids.brand, name: "Photon", projects: [{ id: ids.scan, name: "Photon Scan" }] }], loose: [{ id: ids.loose, name: "Light" }] });
      expect(teamOf({ members: shell.team }).map((m) => m.id)).toEqual([ids.lead, ids.ops]);
    });

    it("GET /api/shell: a paused Weemuu sleeps; rules that can't be read count as none off", async () => {
      await db.pool.query(`UPDATE ${s}.agent SET paused_at = now(), paused_by = 'owner' WHERE id = $1`, [ids.ops]);
      const shell = await createShell({ pool: db.pool, schema: s, rulesOff: () => Promise.reject(new Error("down")) }).shell();
      expect(shell.team.find((m) => m.id === ids.ops)?.status).toBe("asleep");
      expect(shell.rulesOff).toBe(0);
    });

    it("a hidden project is out of the nav, Home and names (its key still links), and so is a main project with only hidden ones", async () => {
      await db.pool.query(`UPDATE ${s}.project SET hidden_at = now() WHERE id = $1`, [ids.scan]);
      const r = createShell({ pool: db.pool, schema: s });
      const shell = await r.shell();
      expect(shell.brands).toEqual([]);
      expect(shell.projects.map((p) => p.id)).toEqual([ids.loose]);
      expect((await r.home()).projects.map((p) => p.id)).toEqual([ids.loose]);
      const names = await r.names();
      expect(names.entries.filter((e) => e.kind === "project").map((e) => e.id)).toEqual([`project:${ids.loose}`]);
      expect(names.keys).toEqual(["PHO"]);
      // A main project with no projects yet stays: it was just made.
      await db.pool.query(`INSERT INTO ${s}.brand (name) VALUES ('Fresh')`);
      expect((await r.shell()).brands.map((b) => b.name)).toEqual(["Fresh"]);
    });

    it("GET /api/home: needs as queue items, team, projects with a status line, setup and readiness", async () => {
      const home = await createShell({ pool: db.pool, schema: s, setupState: async () => ({ claimed: true, signedIn: true }), readiness: () => Promise.reject(new Error("no")) }).home();
      expect(home.needs.map((n) => n.id)).toEqual([ids.item, ids.lesson]);
      expect(home.needs[0]).toMatchObject({ id: ids.item, kind: "question", agentId: ids.lead, taskId: null, title: "Which bucket?", why: "Two exist", status: "waiting", options: ["a", "b"], recommended: 1, project: { id: ids.scan, name: "Photon Scan" } });
      expect(home.needs[1]).not.toHaveProperty("project");
      expect(home.team.map((m) => m.name)).toEqual(["Duuni", "Ola"]);
      expect(home.projects.map((p) => [p.name, p.brandId])).toEqual([["Light", null], ["Photon Scan", ids.brand]]);
      const scan = home.projects.find((p) => p.id === ids.scan)!;
      expect(scan.status).toMatchObject({ doing: [], waiting: { count: 1, first: { itemId: ids.item, title: "Which bucket?" } }, lastDone: null, month: null });
      for (const p of home.projects) expect(isProjectStatus(p.status), p.name).toBe(true);
      expect(home.setup).toEqual({ claimed: true, signedIn: true });
      expect(home.readiness).toBeNull();
    });

    it("GET /api/names: projects and Weemuus, and the keys", async () => {
      const names = await createShell({ pool: db.pool, schema: s }).names();
      expect(names.keys).toEqual(["PHO"]);
      expect(names.entries.map((e) => e.id)).toEqual([`project:${ids.loose}`, `project:${ids.scan}`, `weemuu:${ids.lead}`, `weemuu:${ids.ops}`]);
      expect(names.entries[1]).toMatchObject({ kind: "project", name: "Photon Scan", key: "PHO", terms: [], groupTerms: ["Photon"], group: { id: ids.brand, name: "Photon" } });
      expect(names.entries[2]).toMatchObject({ kind: "weemuu", name: "Duuni", role: "Tech Lead", status: "waiting" });
    });

    it("empty lean tables: an empty shell and home, not an error", async () => {
      await db.pool.query(`DELETE FROM ${s}.run; DELETE FROM ${s}.item; DELETE FROM ${s}.project; DELETE FROM ${s}.brand; DELETE FROM ${s}.agent`);
      const r = createShell({ pool: db.pool, schema: s });
      expect(await r.shell()).toEqual({ brands: [], projects: [], waiting: 0, lessonWaits: false, team: [], leadId: null, mapWaiting: null, rulesOff: 0 });
      expect(await r.home()).toEqual({ needs: [], team: [], projects: [], setup: null, readiness: null, coffee: null, weather: null });
    });
  });
});

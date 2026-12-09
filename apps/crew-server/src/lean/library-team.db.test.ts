// add_to_library (EAR-1 part 4): the team writes the picked design into the project's own design
// library, so read_design_system gives it to the builders; the same item again is updated, not
// doubled; logged as the agent's. boardItems is pure.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { boardItems, createLibrary } from "./library.ts";

const BOARD = {
  ref: "EAR-1-B1",
  frames: { sections: [
    { id: "c", title: "Colours", kind: "colours" as const, items: [{ name: "Gold", value: "#F2B705", where: "the light strip" }] },
    { id: "t", title: "Type", kind: "type" as const, items: [{ family: "Inter", role: "Body", where: null }] },
    { id: "n", title: "Never", kind: "list" as const, items: ["No text over the map"] },
  ] },
  flow: { screens: [{ title: "A1 · Map", note: "The map first" }, { title: "A2 · Stand here", note: null }, { title: "B1 · List", note: null }], taps: [] },
};

describe("boardItems", () => {
  it("takes the board's look and, with a direction, only its screens", () => {
    const all = boardItems(BOARD, null);
    expect(all.map((x) => [x.section, x.title])).toEqual([["colour", "Gold"], ["type", "Body: Inter"], ["rules", "Never"], ["screens", "A1 · Map"], ["screens", "A2 · Stand here"], ["screens", "B1 · List"]]);
    expect(boardItems(BOARD, "a").filter((x) => x.section === "screens").map((x) => x.title)).toEqual(["A1 · Map", "A2 · Stand here"]);
    expect(all[0]!.facts).toEqual([{ label: "Value", value: "#F2B705" }, { label: "Where", value: "the light strip" }]);
    expect(all[3]!.facts).toEqual([{ label: "Sketch", value: "EAR-1-B1, screen 1" }]);
  });
});

describe.skipIf(!testDatabaseUrl)("library.fromTeam", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
  });
  afterEach(async () => db.drop());

  it("adds the picked direction as the project's own items, updates them again, and the design system has them", async () => {
    const one = async (sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as Record<string, string>;
    const nuvi = (await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('designer', 'Nuvi', 'live') RETURNING id`)).id!;
    const brand = (await one(`INSERT INTO ${s}.brand (name) VALUES ('earnest.io') RETURNING id`)).id!;
    const project = (await one(`INSERT INTO ${s}.project (name, key, brand_id) VALUES ('earnest.io web', 'EAR', $1) RETURNING id`, [brand])).id!;
    const lib = createLibrary({ pool: db.pool, schema: s, madeOf: { readDesign: async () => ({}) } as never });

    expect(await lib.fromTeam(project, nuvi, { board: BOARD, direction: "A" })).toEqual({ added: 5, updated: 0 });
    expect(await lib.fromTeam(project, nuvi, { board: { ...BOARD, frames: { sections: [{ id: "c", title: "Colours", kind: "colours" as const, items: [{ name: "Gold", value: "#F5C518", where: "the light strip" }] }] } }, direction: "A", items: [{ section: "components", title: "Light strip", about: "Thick, scrolls through the day", facts: [] }] })).toEqual({ added: 1, updated: 3 });
    const ds = (await lib.designSystem(project))!;
    expect(ds.items.map((x) => x.title).sort()).toEqual(["A1 · Map", "A2 · Stand here", "Body: Inter", "Gold", "Light strip", "Never"].sort());
    expect(ds.items.find((x) => x.title === "Gold")!.facts[0]).toEqual({ label: "Value", value: "#F5C518" });
    expect((await one(`SELECT count(*)::int AS n FROM ${s}.design_item WHERE brand_id IS NOT NULL`)).n).toBe(0);
    expect((await one(`SELECT actor_type, agent_id, summary FROM audit_event WHERE action = 'library.team_added' ORDER BY at LIMIT 1`))).toEqual({ actor_type: "agent", agent_id: nuvi, summary: "Nuvi added 5 and updated 0 items in the project's design library from EAR-1-B1 (A)" });
    await expect(lib.fromTeam(project, nuvi, {})).rejects.toThrow(/Nothing to add/);
  });
});

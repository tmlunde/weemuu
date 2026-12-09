// Built screens in Designs: a part built from a picked design that passes verify puts its tester's
// picture into the project's design library, beside its sketch; once per part, kept up to date.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { builtPicture, builtScreen } from "./built-screens.ts";
import { createGate, stepWords } from "./gate.ts";
import { createItems } from "./items.ts";
import { createWork } from "./work.ts";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

describe("the built picture", () => {
  it("takes a phone picture first, never the sketch", () => {
    expect(builtPicture([{ name: "sketch.png", show: "image" }, { name: "a3-big.png", show: "image" }, { name: "a3-phone.png", show: "image" }])).toBe("a3-phone.png");
    expect(builtPicture([{ name: "sketch.png", show: "image" }, { name: "big.webp", show: "image" }])).toBe("big.webp");
    expect(builtPicture([{ name: "screen-1.html", show: "screen" }, { name: "x.svg", show: "image" }])).toBeNull();
  });
});

describe("the step words", () => {
  it("build keeps the stack page true, verify reads it", () => {
    const parent = { ref: "EAR-1", title: "Fresh look" } as never;
    expect(stepWords({ ref: "EAR-1.5", step: "build", parent, spec: { design: "EAR-1-B1 screen 3" } as never })).toMatch(/Keep docs\/README\.md true in the same commit: .*kind: frontend \| api \| machine \| worker \| data.*hand_in refuses it otherwise\. A screen or piece you made that the design library lacks: add_to_library\./);
    expect(stepWords({ ref: "EAR-1.5", step: "verify", parent })).toContain("Read docs/README.md beside what you tried");
  });
});

describe.skipIf(!testDatabaseUrl)("built screens in Designs", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let dir: string;
  let kiko: string;
  let project: string;
  const one = async (sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as Record<string, string>;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    dir = await mkdtemp(join(tmpdir(), "built-screens-"));
    await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tech_lead', 'Duuni', 'live') RETURNING id`);
    kiko = (await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tester', 'Kiko', 'live') RETURNING id`)).id!;
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io web', 'EAR', 'ship') RETURNING id`)).id!;
  });
  afterEach(async () => {
    await db.drop();
    await rm(dir, { recursive: true, force: true });
  });

  it("a part that passes verify puts its picture in the project's Designs, once, and up to date", async () => {
    const work = createWork({ pool: db.pool, schema: s, items: createItems({ pool: db.pool, schema: s }) });
    const gate = createGate({ pool: db.pool, schema: s, work, chats: { turn: async () => undefined }, workspace: async () => ({ cwd: dir, profile: { args: [] }, repo: "x" }), builtScreen: (t) => builtScreen({ pool: db.pool, schema: s, dataDir: dir }, t) });
    const t = await work.create({ projectId: project, title: "Fresh look", agentId: kiko });
    const spec = { story: "As a photographer…", design: "EAR-1-B1 v1, screen 3", api: null, tests: ["Matches the sketch"] };
    const part = await work.createPart(t.ref, { title: "Stand there", goal: "A3", agentId: kiko, step: "verify", spec }, { actorType: "owner" });
    await work.setState(part.ref, "doing", { actorType: "owner" });
    const partId = (await one(`SELECT id FROM ${s}.task WHERE ref = $1`, [part.ref])).id!;
    const boardId = (await one(`INSERT INTO ${s}.board (ref, project_id, kind, title, task_id, version) VALUES ($1, $2, 'images', 'x', $3, 1) RETURNING id`, [`${part.ref}-B1`, project, partId])).id!;
    await db.pool.query(`INSERT INTO ${s}.board_version (board_id, v, files) VALUES ($1, 1, $2)`, [boardId, JSON.stringify([{ name: "sketch.png", show: "image" }, { name: "a3-phone.png", show: "image" }])]);
    await mkdir(join(dir, "boards", boardId, "v1"), { recursive: true });
    await writeFile(join(dir, "boards", boardId, "v1", "a3-phone.png"), PNG);

    await gate.handOver(await work.get(part.ref), { note: "Holds." });
    expect((await work.get(part.ref)).state).toBe("done");
    const item = await one(`SELECT id, section, kind, title, origin, by_agent_id, facts::text AS facts FROM ${s}.design_item WHERE project_id = $1 AND source_key = $2`, [project, `built:${part.ref}`]);
    expect(item).toMatchObject({ section: "screens", kind: "screen", title: "Stand there (built)", origin: "keeper", by_agent_id: kiko });
    expect(JSON.parse(item.facts!)).toEqual([{ label: "Sketch", value: "EAR-1-B1 v1, screen 3" }, { label: "Built in", value: part.ref }, { label: "Picture", value: `${part.ref}-B1 v1, a3-phone.png` }]);
    const pic = (await db.pool.query<{ type: string; bytes: Buffer }>(`SELECT type, bytes FROM ${s}.design_picture WHERE item_id = $1`, [item.id])).rows[0]!;
    expect(pic.type).toBe("image/png");
    expect(pic.bytes.equals(PNG)).toBe(true);
    expect((await one(`SELECT count(*)::text AS n FROM audit_event WHERE action = 'library.built_screen'`)).n).toBe("1");

    // Again: the same item, brought up to date.
    expect(await builtScreen({ pool: db.pool, schema: s, dataDir: dir }, await work.get(part.ref))).toBe("updated");
    expect((await one(`SELECT count(*)::text AS n FROM ${s}.design_item WHERE project_id = $1`, [project])).n).toBe("1");
  });

  it("no design, or no picture, keeps nothing", async () => {
    const work = createWork({ pool: db.pool, schema: s, items: createItems({ pool: db.pool, schema: s }) });
    const t = await work.create({ projectId: project, title: "API", agentId: kiko });
    expect(await builtScreen({ pool: db.pool, schema: s, dataDir: dir }, t)).toBe("none");
    const part = await work.createPart(t.ref, { title: "Sky", goal: "x", agentId: kiko, step: "verify", spec: { story: "x", design: "EAR-1-B1 screen 1", api: null, tests: ["x"] } }, { actorType: "owner" });
    expect(await builtScreen({ pool: db.pool, schema: s, dataDir: dir }, await work.get(part.ref))).toBe("none");
  });
});

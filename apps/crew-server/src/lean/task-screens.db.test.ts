// A task's screens (task-screens.ts): each part's sketch from the picked design beside its newest
// build and every built version; the boards marked building, archived, option or build.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createItems } from "./items.ts";
import { createTaskScreens, designOf, pictureOf } from "./task-screens.ts";
import { createWork } from "./work.ts";

describe("the words of a part's design line", () => {
  it("reads the board, its version and the screen", () => {
    expect(designOf("EAR-1-B1 v3, screens 1–3")).toEqual({ ref: "EAR-1-B1", v: 3, screen: 1 });
    expect(designOf("EAR-1-B2 screen 2")).toEqual({ ref: "EAR-1-B2", v: null, screen: 2 });
    expect(designOf("the dark one")).toBeNull();
    expect(designOf(null)).toBeNull();
  });
  it("shows a prototype's named screen, else its first; else the first picture", () => {
    const proto = [{ name: "screen-1.html", show: "screen" }, { name: "screen-2.html", show: "screen" }];
    expect(pictureOf(proto, 2)).toEqual({ file: "screen-2.html", show: "screen" });
    expect(pictureOf(proto, 7)).toEqual({ file: "screen-1.html", show: "screen" });
    expect(pictureOf([{ name: "notes.pdf", show: "pdf" }, { name: "phone.png", show: "image" }], null)).toEqual({ file: "phone.png", show: "image" });
    expect(pictureOf([], null)).toBeNull();
  });
});

describe.skipIf(!testDatabaseUrl)("a task's screens", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let kiko: string;
  let project: string;
  let work: ReturnType<typeof createWork>;
  const one = async (sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as Record<string, string>;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    kiko = (await one(`INSERT INTO ${s}.agent (role, name, stage, mode) VALUES ('builder', 'Kiko', 'live', 'manual') RETURNING id`)).id!;
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io app', 'EAR', 'read') RETURNING id`)).id!;
    work = createWork({ pool: db.pool, schema: s, items: createItems({ pool: db.pool, schema: s }) });
  });
  afterEach(() => db.drop());

  async function board(ref: string, taskId: string, kind: string, versions: { files: { name: string; show: string }[]; note?: string }[]) {
    const id = (await one(`INSERT INTO ${s}.board (ref, project_id, kind, title, task_id, label, version) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, [ref, project, kind, `${ref} title`, taskId, null, versions.length])).id!;
    for (const [i, v] of versions.entries()) await db.pool.query(`INSERT INTO ${s}.board_version (board_id, v, note, files) VALUES ($1, $2, $3, $4)`, [id, i + 1, v.note ?? null, JSON.stringify(v.files)]);
  }

  it("pairs each part's sketch with its newest build; marks the design being built, the archived one and the build's", async () => {
    const t = await work.create({ projectId: project, title: "Fresh look", agentId: kiko }, { actorType: "owner" });
    const tid = (await one(`SELECT id FROM ${s}.task WHERE ref = $1`, [t.ref])).id!;
    const screen = (n: number) => ({ name: `screen-${n}.html`, show: "screen" });
    await board(`${t.ref}-B1`, tid, "prototype", [{ files: [screen(1)] }, { files: [screen(1), screen(2)] }, { files: [screen(1), screen(2)] }]);
    await board(`${t.ref}-B2`, tid, "prototype", [{ files: [screen(1)] }]);
    // Before the plan nothing is picked: both are options.
    const screens = createTaskScreens({ pool: db.pool, schema: s });
    expect((await screens.of(t.ref)).boards.map((b) => b.mark)).toEqual(["option", "option"]);

    const stand = await work.createPart(t.ref, { title: "Where will you stand?", spec: { story: "As a photographer…", design: "EAR-1-B1 v3, screen 2", api: null, tests: ["It opens"] }, agentId: kiko, step: "build" }, { actorType: "owner" });
    await work.createPart(t.ref, { title: "Wake me", spec: { story: "As a sleeper…", design: "EAR-1-B1 screen 1", api: null, tests: ["It wakes"] }, agentId: kiko, step: "build" }, { actorType: "owner" });
    await work.createPart(t.ref, { title: "Make the repo", forOwner: true, spec: { story: "So we can push", design: null, api: null, tests: [], steps: ["Make it"], check: null } }, { actorType: "owner" });
    const sid = (await one(`SELECT id FROM ${s}.task WHERE ref = $1`, [stand.ref])).id!;
    await board(`${t.ref}.1-B1`, sid, "images", [{ files: [{ name: "phone.png", show: "image" }], note: "First" }, { files: [{ name: "phone.png", show: "image" }], note: "Stand here is gold" }]);

    const got = await screens.of(t.ref);
    expect(got.screens.map((x) => x.part.title)).toEqual(["Where will you stand?", "Wake me"]);
    const [first, second] = got.screens;
    expect(first!.design).toMatchObject({ ref: "EAR-1-B1", v: 3, file: "screen-2.html", show: "screen" });
    expect(first!.built!.versions.map((v) => [v.v, v.file, v.note])).toEqual([
      [1, "phone.png", "First"],
      [2, "phone.png", "Stand here is gold"],
    ]);
    expect(second!.design).toMatchObject({ ref: "EAR-1-B1", v: 3, file: "screen-1.html" });
    expect(second!.built).toBeNull();
    expect(got.boards.map((b) => [b.ref, b.mark, b.picked, b.part])).toEqual([
      ["EAR-1-B1", "building", 3, null],
      ["EAR-1-B2", "archived", null, null],
      ["EAR-1.1-B1", "build", null, "EAR-1.1"],
    ]);
    // A part's page: its own screen only.
    expect((await screens.of(stand.ref)).screens.map((x) => x.part.ref)).toEqual([stand.ref]);
    await expect(screens.of("EAR-99")).rejects.toMatchObject({ code: "not_found" });
  });
});

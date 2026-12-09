// A part built from a picked design shows what it built (8 Dec, EAR-1.5 handed in with "Not built
// yet" beside its sketch): hand_over at build needs a board of its own, at verify a version made at
// verify. And its builder gets the picked board's files beside its folder (design-copy.ts).
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { runConfig, runKeyOf } from "../hire/runconfig.ts";
import { designCopy } from "./design-copy.ts";
import { createGate, stepWords } from "./gate.ts";
import { createItems } from "./items.ts";
import { createWork, WorkError } from "./work.ts";

describe.skipIf(!testDatabaseUrl)("pictures of what a part built", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let pemi: string;
  let project: string;
  let other: string;
  let dir: string;
  const one = async (sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as Record<string, string>;
  const code = (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => (e instanceof WorkError ? `${e.code}: ${e.message}` : String(e)));

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    dir = await mkdtemp(join(tmpdir(), "build-pictures-"));
    await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tech_lead', 'Duuni', 'live') RETURNING id`);
    await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tester', 'Kiko', 'live') RETURNING id`);
    pemi = (await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('engineer', 'Pemi', 'live') RETURNING id`)).id!;
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io web', 'EAR', 'ship') RETURNING id`)).id!;
    other = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io', 'EGL', 'ship') RETURNING id`)).id!;
  });
  afterEach(async () => {
    await db.drop();
    await rm(dir, { recursive: true, force: true });
  });

  const board = async (ref: string, projectId: string, taskId: string, kind: string, files: string[]) => {
    const id = (await one(`INSERT INTO ${s}.board (ref, project_id, kind, title, task_id, version) VALUES ($1, $2, $3, $4, $5, 1) RETURNING id`, [ref, projectId, kind, ref, taskId])).id!;
    await db.pool.query(`INSERT INTO ${s}.board_version (board_id, v, files) VALUES ($1, 1, $2)`, [id, JSON.stringify(files.map((name) => ({ name, show: name.endsWith(".html") ? "screen" : "image" })))]);
    return id;
  };

  it("a design part can't go on from build or verify without its pictures; one without a design can", async () => {
    const work = createWork({ pool: db.pool, schema: s, items: createItems({ pool: db.pool, schema: s }) });
    const gate = createGate({ pool: db.pool, schema: s, work, chats: { turn: async () => undefined }, workspace: async () => ({ cwd: dir, profile: { args: [] }, repo: "x" }) });
    const t = await work.create({ projectId: project, title: "Fresh look", agentId: pemi });
    const spec = { story: "As a photographer…", design: "EAR-1-B1 v1, screen 3", api: null, tests: ["Matches the sketch"] };
    const part = await work.createPart(t.ref, { title: "Stand there", goal: "A3", agentId: pemi, step: "build", spec }, { actorType: "owner" });
    await work.setState(part.ref, "doing", { actorType: "owner" });
    let now = await work.get(part.ref);
    expect(stepWords(now)).toMatch(/show_board kind "images" .*titled for EAR-\d+\.1/);
    expect(await code(gate.handOver(now, { note: "Built." }))).toMatch(/^bad_state: Show what you built first: .*look .*show_board kind "images"/);

    const partId = (await one(`SELECT id FROM ${s}.task WHERE ref = $1`, [part.ref])).id!;
    await board(`${part.ref}-B1`, project, partId, "images", ["phone.png"]);
    await db.pool.query(`UPDATE ${s}.board_version SET created_at = now() - interval '1 hour'`);
    expect(await code(gate.handOver(now, { note: "Built." }))).toBe("ok");

    // At verify, the build's pictures from before verify aren't the tester's.
    now = await work.get(part.ref);
    expect(now.step).toBe("verify");
    expect(stepWords(now)).toMatch(/Show your pictures: a new version of the part's board/);
    expect(await code(gate.handOver(now, { note: "Holds." }))).toMatch(/^bad_state: Show what you tried first/);
    // Sending it back to build needs none.
    await db.pool.query(`INSERT INTO ${s}.board_version (board_id, v, files) SELECT id, 2, '[{"name":"tried.png","show":"image"}]' FROM ${s}.board WHERE task_id = $1`, [partId]);
    expect(await code(gate.handOver(now, { note: "Holds." }))).toBe("ok");
    expect((await work.get(part.ref)).state).toBe("done");

    // A part with no design goes on as before.
    const plain = await work.createPart(t.ref, { title: "API", goal: "x", agentId: pemi, step: "build", spec: { ...spec, design: null } }, { actorType: "owner" });
    await work.setState(plain.ref, "doing", { actorType: "owner" });
    expect(await code(gate.handOver(await work.get(plain.ref), { note: "Built." }))).toBe("ok");
  });

  it("copies the picked board's files beside the part's folder, fresh each turn; a board of the part's own task though another project", async () => {
    const work = createWork({ pool: db.pool, schema: s, items: createItems({ pool: db.pool, schema: s }) });
    const t = await work.create({ projectId: other, title: "Fresh look", agentId: pemi });
    const tid = (await one(`SELECT id FROM ${s}.task WHERE ref = $1`, [t.ref])).id!;
    const bid = await board(`${t.ref}-B1`, other, tid, "prototype", ["screen-1.html", "screen-3.html"]);
    await mkdir(join(dir, "boards", bid, "v1"), { recursive: true });
    await writeFile(join(dir, "boards", bid, "v1", "screen-3.html"), "<p>A3</p>");
    // The task moved to its new project (task-setup.ts), its board stayed.
    await db.pool.query(`UPDATE ${s}.task SET project_id = $2 WHERE id = $1`, [tid, project]);
    const part = await work.createPart(t.ref, { title: "Stand there", goal: "A3", agentId: pemi, step: "build", spec: { story: "s", design: `${t.ref}-B1 v1, screen 3`, api: null, tests: [] } }, { actorType: "owner" });
    const cwd = join(dir, "tasks", "ear-1");
    const got = await designCopy({ pool: db.pool, schema: s, dataDir: dir }, await work.get(part.ref));
    expect(got?.dir).toBe(join(dir, "work", "files", "_designs", part.ref.toLowerCase(), `${t.ref}-B1-v1`));
    // Two parts at once: each its own whole copy.
    const sib = await work.createPart(t.ref, { title: "Blooms", goal: "A2", agentId: pemi, step: "build", spec: { story: "s", design: `${t.ref}-B1 v1, screen 3`, api: null, tests: [] } }, { actorType: "owner" });
    const both = await Promise.all([designCopy({ pool: db.pool, schema: s, dataDir: dir }, await work.get(part.ref)), designCopy({ pool: db.pool, schema: s, dataDir: dir }, await work.get(sib.ref))]);
    for (const x of both) expect(await readFile(join(x!.dir, "screen-3.html"), "utf8")).toBe("<p>A3</p>");
    // Where runconfig allows a run's read copies (hire/runconfig.ts).
    expect(() => runConfig({ agentId: pemi, runKey: runKeyOf("task", pemi), cwd, dataDir: dir, home: dir, repoRoot: "/nowhere", crewUrl: "http://127.0.0.1:1", node: process.execPath, agentToolsMain: "x.js", freedom: "free", tools: [], shared: [got!.dir] })).not.toThrow();
    expect(got?.line).toMatch(new RegExp(`^- The design you build, ${t.ref}-B1 v1, screen-3\\.html: .*, read only`));
    expect(await readFile(join(got!.dir, "screen-3.html"), "utf8")).toBe("<p>A3</p>");
    // A board of another task in another project isn't copied.
    const stranger = await work.create({ projectId: project, title: "Other", agentId: pemi });
    const p2 = await work.createPart(stranger.ref, { title: "x", goal: "x", agentId: pemi, step: "build", spec: { story: "s", design: `${t.ref}-B1 v1`, api: null, tests: [] } }, { actorType: "owner" });
    expect(await designCopy({ pool: db.pool, schema: s, dataDir: dir }, await work.get(p2.ref))).toBeNull();
  });
});

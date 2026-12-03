// Boards (125): an ID in the project's numbers shared with tasks, versions, files on disk written by
// crew-server, the card in the thread, the owner's answers.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { BoardError, createBoards } from "./boards.ts";
import { createItems } from "./items.ts";
import { createWork } from "./work.ts";

describe.skipIf(!testDatabaseUrl)("boards", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let dir: string;
  let nuvi: string;
  let project: string;
  let chat: string;
  const one = async <T = Record<string, string>>(sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as T;
  const code = (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => (e instanceof BoardError ? `${e.code}: ${e.message}` : String(e)));

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    dir = mkdtempSync(join(tmpdir(), "crew-boards-"));
    nuvi = (await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('designer', 'Nuvi', 'live') RETURNING id`)).id!;
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('Oldbox', 'HAR', 'ship') RETURNING id`)).id!;
    chat = (await one(`INSERT INTO ${s}.chat (title, project_id) VALUES ('Oldbox on a phone', $1) RETURNING id`, [project])).id!;
  });
  afterEach(async () => {
    await db.drop();
    rmSync(dir, { recursive: true, force: true });
  });
  const boards = () => createBoards({ pool: db.pool, schema: s, dataDir: dir });
  const LIB = { kind: "library", title: "Oldbox design library", frames: { sections: [{ title: "Colours", kind: "colours", items: [{ name: "Gold", value: "#BFA06A", where: "menu.html:115" }] }] }, asks: [{ text: "Which colours are the standard?", options: ["menu.html", "index.html"] }] };

  it("an ID in the project's numbers, shared with tasks; its card in the thread; logged", async () => {
    const work = createWork({ pool: db.pool, schema: s, items: createItems({ pool: db.pool, schema: s }) });
    await work.create({ projectId: project, title: "A task", agentId: nuvi });
    const b = await boards().create(LIB, { projectId: project, chatId: chat, agentId: nuvi });
    expect(b).toMatchObject({ ref: "HAR-2", kind: "library", version: 1, project: { name: "Oldbox" }, chat: { id: chat }, by: { name: "Nuvi" }, asks: [{ id: "q1" }], answers: {} });
    expect((await work.create({ projectId: project, title: "Next", agentId: nuvi })).ref).toBe("HAR-3");
    expect(await one(`SELECT kind, body FROM ${s}.message WHERE board_id IS NOT NULL`)).toEqual({ kind: "board", body: "HAR-2 · Oldbox design library" });
    expect(await one(`SELECT action, target_id FROM audit_event WHERE action = 'board.created'`)).toEqual({ action: "board.created", target_id: "HAR-2" });
    expect((await boards().list(project)).map((x) => x.ref)).toEqual(["HAR-2"]);
    expect(await boards().isBoard("har-2")).toBe(true);
  });

  it("a board made in a task's thread is named under the task (one task number): EAR-1-B1, \"EAR-1 · design\"", async () => {
    const work = createWork({ pool: db.pool, schema: s, items: createItems({ pool: db.pool, schema: s }) });
    const task = await work.create({ projectId: project, title: "Fresh look", agentId: nuvi });
    await db.pool.query(`UPDATE ${s}.task SET step = 'design' WHERE id = $1`, [task.id]);
    const ctx = { projectId: project, chatId: task.chatId, agentId: nuvi };
    const b = await boards().create(LIB, ctx);
    expect(b).toMatchObject({ ref: "HAR-1-B1", label: "HAR-1 · design", version: 1 });
    const b2 = await boards().create({ ...LIB, title: "Second look" }, ctx);
    expect(b2).toMatchObject({ ref: "HAR-1-B2", label: "HAR-1 · design 2" });
    await db.pool.query(`UPDATE ${s}.task SET step = 'build' WHERE id = $1`, [task.id]);
    expect(await boards().create({ ...LIB, title: "As built" }, ctx)).toMatchObject({ ref: "HAR-1-B3", label: "HAR-1 · build" });
    // No number of its own: the next task is HAR-2. The card line, the routes and versions use the new ref.
    expect((await work.create({ projectId: project, title: "Next", agentId: nuvi })).ref).toBe("HAR-2");
    expect(await one(`SELECT body FROM ${s}.message WHERE board_id = (SELECT id FROM ${s}.board WHERE ref = 'HAR-1-B1')`)).toEqual({ body: "HAR-1-B1 · Oldbox design library" });
    expect((await boards().addVersion("har-1-b1", { frames: LIB.frames }, ctx)).version).toBe(2);
    expect((await boards().cardsIn([task.chatId!])).map((c) => [c.ref, c.label])).toEqual([["HAR-1-B3", "HAR-1 · build"], ["HAR-1-B2", "HAR-1 · design 2"], ["HAR-1-B1", "HAR-1 · design"]]);
    expect(await boards().isBoard("HAR-1-B2")).toBe(true);
  });

  it("migration 133's rename: a board that had its own number opens by it still", async () => {
    const work = createWork({ pool: db.pool, schema: s, items: createItems({ pool: db.pool, schema: s }) });
    const task = await work.create({ projectId: project, title: "Fresh look", agentId: nuvi });
    // Made before 133: its own number, in the task's thread.
    await db.pool.query(`UPDATE ${s}.task SET step = 'design' WHERE id = $1`, [task.id]);
    const b = await boards().create(LIB, { projectId: project, chatId: chat, agentId: nuvi });
    await db.pool.query(`UPDATE ${s}.board SET chat_id = $1 WHERE ref = $2`, [task.chatId, b.ref]);
    await db.pool.query(`UPDATE ${s}.message SET chat_id = $1 WHERE board_id IS NOT NULL`, [task.chatId]);
    expect(b.ref).toBe("HAR-2");
    const sql = readFileSync(new URL("../../migrations/133_lean_board_under_task.sql", import.meta.url), "utf8");
    const rename = sql.slice(sql.indexOf("WITH t AS"), sql.lastIndexOf("SELECT set_config"));
    const c = await db.pool.connect();
    try {
      await c.query("BEGIN");
      await c.query(`SET LOCAL search_path = ${s}`);
      await c.query(rename);
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    expect(await boards().get("HAR-2")).toMatchObject({ ref: "HAR-1-B1", label: "HAR-1 · design" });
    expect(await one(`SELECT body FROM ${s}.message WHERE board_id IS NOT NULL`)).toEqual({ body: "HAR-1-B1 · Oldbox design library" });
    expect((await work.create({ projectId: project, title: "Next", agentId: nuvi })).ref).toBe("HAR-3");
  });

  it("a prototype's screens and files are written by crew-server under the board's folder; versions add up", async () => {
    const b = await boards().create({ kind: "prototype", title: "Menu on a phone", screens: [{ title: "Home", html: "<p>Home</p>" }, { title: "Menu", html: "<p>Menu</p>" }], taps: [{ from: 0, label: "Menu", to: 1 }], files: [{ path: "out/menu.pdf", bytes: Buffer.from("%PDF-1.4"), tool: "PDF" }] }, { projectId: project, chatId: chat, agentId: nuvi });
    expect(b.files.map((f) => [f.name, f.show, f.tool])).toEqual([["screen-1.html", "screen", null], ["screen-2.html", "screen", null], ["menu.pdf", "pdf", "PDF"]]);
    const f = (await boards().file(b.ref, 1, "screen-1.html"))!;
    expect(readFileSync(f.path, "utf8")).toBe("<p>Home</p>");
    expect(await boards().file(b.ref, 1, "../../etc/passwd")).toBeNull();
    // What a task made, for its record: the board's card from its thread, as the thread draws it.
    expect(await boards().cardsIn([chat])).toEqual([{ ref: b.ref, label: null, kind: "prototype", title: "Menu on a phone", version: 1, colours: [], files: expect.arrayContaining([expect.objectContaining({ show: "screen" })]), screens: 2, asks: 0, answered: 0 }]);
    expect(await boards().cardsIn([])).toEqual([]);
    const v2 = await boards().addVersion(b.ref, { screens: [{ title: "Home", html: "<p>Home 2</p>" }], note: "Bigger tabs" }, { projectId: project, chatId: null, agentId: nuvi });
    expect(v2).toMatchObject({ version: 2, versions: [{ v: 2, note: "Bigger tabs" }, { v: 1 }], flow: { screens: [{ title: "Home" }] } });
    expect(readFileSync((await boards().file(b.ref, 2, "screen-1.html"))!.path, "utf8")).toBe("<p>Home 2</p>");
    expect(existsSync((await boards().file(b.ref, 1, "menu.pdf"))!.path)).toBe(true);
    const other = (await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tech_lead', 'Duuni', 'live') RETURNING id`)).id!;
    expect(await code(boards().addVersion(b.ref, { screens: [{ title: "x", html: "<p/>" }] }, { projectId: project, chatId: null, agentId: other }))).toMatch(/^not_yours: HAR-1 is Nuvi's board/);
  });

  it("refuses: no project, a wrong kind, an svg, a pdf board without a pdf; nothing is left on disk", async () => {
    expect(await code(boards().create(LIB, { projectId: null, chatId: null, agentId: nuvi }))).toBe("no_project: Add a project to this conversation first: a board belongs to a project.");
    expect(await code(boards().create({ ...LIB, kind: "html" }, { projectId: project, chatId: null, agentId: nuvi }))).toMatch(/^bad_input: kind is one of/);
    expect(await code(boards().create({ kind: "images", title: "Logo", files: [{ path: "logo.svg", bytes: Buffer.from("<svg/>") }] }, { projectId: project, chatId: null, agentId: nuvi }))).toMatch(/^bad_input: logo.svg isn't a file a board takes/);
    expect(await code(boards().create({ kind: "pdf", title: "Sheet", files: [{ path: "a.png", bytes: Buffer.from("x") }] }, { projectId: project, chatId: null, agentId: nuvi }))).toBe("bad_input: A pdf board takes one PDF.");
    expect(Number((await one(`SELECT count(*) AS n FROM ${s}.board`)).n)).toBe(0);
    expect(existsSync(join(dir, "boards"))).toBe(false);
  });

  it("the owner answers a question with one of its options", async () => {
    const b = await boards().create(LIB, { projectId: project, chatId: chat, agentId: nuvi });
    expect((await boards().answer(b.ref, "q1", "menu.html")).answers).toEqual({ q1: "menu.html" });
    expect(await code(boards().answer(b.ref, "q1", "both"))).toBe("bad_input: bad_input");
  });
});

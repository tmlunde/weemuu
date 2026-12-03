// show_board: a run shows what it made as a board in
// its own project and thread. A thread's run sends inline frames or screens and no files; a task
// run's files are read by crew-server from its own folder only: inside it, plain files, no links.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { mintToken, runIdentity } from "../runs/identify.ts";
import { leanSchema } from "../runs/schema.ts";
import { runStore } from "../runs/store.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, type Running } from "../test-helpers.ts";
import { createBoards } from "./boards.ts";
import { createItems } from "./items.ts";
import { taskToolRoutes } from "./task-tools.ts";
import { createWork } from "./work.ts";

describe.skipIf(!testDatabaseUrl)("show_board", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  let token: string;
  let dir: string;
  let folder: string | null;
  let project: string;
  let chat: string;
  const one = async (sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as Record<string, string>;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    dir = mkdtempSync(join(tmpdir(), "crew-show-board-"));
    const agent = (await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('designer', 'Nuvi', 'live') RETURNING id`)).id!;
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('Oldbox', 'HAR', 'ship') RETURNING id`)).id!;
    chat = (await one(`INSERT INTO ${s}.chat (title, project_id) VALUES ('Oldbox on a phone', $1) RETURNING id`, [project])).id!;
    const store = await runStore(db.pool, s);
    const t = mintToken();
    token = t.token;
    await store.open({ agentId: agent, kind: "chat", cwd: "/x", model: "m", sessionId: "s1", tokenHash: t.hash });
    folder = null;
    app = await listen(
      createApp({
        ownerPasswordHash: null,
        claim: null,
        sessions: createSessionStore(),
        cookieSecure: false,
        allowedOrigins: [],
        lean: {
          routes: [],
          agentRoutes: taskToolRoutes({
            identify: runIdentity(store),
            work: createWork({ pool: db.pool, schema: s }),
            ship: { handIn: async () => Promise.reject(new Error("no")), close: async () => Promise.reject(new Error("no")) },
            items: createItems({ pool: db.pool, schema: s }),
            runContext: async () => ({ chatId: chat, taskRef: null, projectId: project }),
            agentName: async () => "Nuvi",
            boards: createBoards({ pool: db.pool, schema: s, dataDir: join(dir, "data") }),
            runFolder: async () => folder,
          }),
          ownerPasswordHash: async () => "claimed",
        },
      }),
    );
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
    rmSync(dir, { recursive: true, force: true });
  });
  const show = async (body: unknown) => {
    const r = await fetch(`${app.base}/api/agent/tools/show_board`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json()) as Record<string, unknown> };
  };

  it("a thread's run shows a prototype inline: an ID, the card in its thread, words for the Weemuu", async () => {
    const r = await show({ kind: "prototype", title: "Menu on a phone", screens: [{ title: "Home", html: "<p>Home</p>" }, { title: "Menu", html: "<p>Menu</p>" }], taps: [{ from: 0, label: "See the menu", to: 1 }] });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ref: "HAR-1", version: 1, shown: "Showed HAR-1 · Menu on a phone" });
    expect(r.body.message).toMatch(/^Here it is: HAR-1\. The owner sees it as a card in this thread\./);
    expect(await one(`SELECT kind, chat_id FROM ${s}.message WHERE board_id IS NOT NULL`)).toEqual({ kind: "board", chat_id: chat });
    // Again with board set: the next version.
    expect((await show({ kind: "prototype", title: "x", board: "HAR-1", screens: [{ title: "Home", html: "<p>2</p>" }], note: "Bigger" })).body).toMatchObject({ ref: "HAR-1", version: 2 });
  });

  it("a thread's run can't send files; a task run's come from its own folder only", async () => {
    expect((await show({ kind: "pdf", title: "Sheet", files: [{ path: "sheet.pdf" }] })).body).toMatchObject({ error: "bad_input", message: "Files come from a task's own folder. In a conversation, show frames or prototype screens instead." });
    folder = join(dir, "task");
    mkdirSync(join(folder, "out"), { recursive: true });
    writeFileSync(join(folder, "out", "sheet.pdf"), "%PDF-1.4");
    writeFileSync(join(dir, "secret.pdf"), "%PDF secret");
    symlinkSync(join(dir, "secret.pdf"), join(folder, "link.pdf"));
    expect((await show({ kind: "pdf", title: "Sheet", files: [{ path: "../secret.pdf" }] })).body).toMatchObject({ error: "bad_input", message: "../secret.pdf is outside your task's folder." });
    expect((await show({ kind: "pdf", title: "Sheet", files: [{ path: "link.pdf" }] })).body).toMatchObject({ error: "bad_input", message: "link.pdf isn't a file in your task's folder." });
    const ok = await show({ kind: "pdf", title: "Allergen sheet", files: [{ path: "out/sheet.pdf", tool: "pandoc" }] });
    expect(ok.body).toMatchObject({ ref: "HAR-1" });
  });

  it("no project, no board: the owner adds one to the thread first", async () => {
    await db.pool.query(`UPDATE ${s}.chat SET project_id = NULL`);
    project = null as unknown as string;
    expect((await show({ kind: "library", title: "x", frames: { sections: [{ title: "C", kind: "list", items: ["a"] }] } })).body).toMatchObject({ error: "no_project", message: "Add a project to this conversation first: a board belongs to a project." });
  });
});

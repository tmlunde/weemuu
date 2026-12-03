// Boards' routes (board-routes.ts): one board, a project's boards, the owner's answer; owner only,
// writes from an allowed origin.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashPassword } from "../password.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { boardFileRoutes, SCREEN_CSP } from "./board-files.ts";
import { boardRoutes } from "./board-routes.ts";
import { createBoards, type Boards } from "./boards.ts";
import { leanOwnerHash } from "./owner.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

describe.skipIf(!testDatabaseUrl)("board routes", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let dir: string;
  let app: Running;
  let cookie: string;
  let boards: Boards;
  let project: string;
  let nuvi: string;
  let told: { chatId: string; text: string }[];

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    dir = mkdtempSync(join(tmpdir(), "crew-board-routes-"));
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    nuvi = (await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('designer', 'Nuvi', 'live') RETURNING id`)).rows[0].id;
    project = (await db.pool.query(`INSERT INTO ${s}.project (name, key, access) VALUES ('Oldbox', 'HAR', 'ship') RETURNING id`)).rows[0].id;
    boards = createBoards({ pool: db.pool, schema: s, dataDir: dir });
    told = [];
    app = await listen(createApp({ ownerPasswordHash: null, claim: null, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], lean: { routes: [...boardRoutes({ boards, allowedOrigins: [ORIGIN], told: async (chatId, text) => void told.push({ chatId, text }) }), ...boardFileRoutes({ boards })], ownerPasswordHash: leanOwnerHash(db.pool, s) } }));
    cookie = sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
    rmSync(dir, { recursive: true, force: true });
  });
  const get = async (path: string, c = cookie) => {
    const r = await fetch(`${app.base}${path}`, { headers: { cookie: c } });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };
  const post = async (path: string, body: unknown, origin = ORIGIN) => {
    const r = await fetch(`${app.base}${path}`, { method: "POST", headers: { "content-type": "application/json", cookie, origin }, body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };

  it("one board, a project's boards, an answer; 404 for none; owner only", async () => {
    const b = await boards.create({ kind: "library", title: "Oldbox design library", frames: { sections: [{ title: "Colours", kind: "colours", items: [{ name: "Gold", value: "#BFA06A" }] }] }, asks: [{ text: "Which colours?", options: ["menu.html", "index.html"] }] }, { projectId: project, chatId: null, agentId: nuvi });
    expect((await get(`/api/boards/${b.ref.toLowerCase()}`)).body.board).toMatchObject({ ref: "HAR-1", kind: "library", by: { name: "Nuvi" } });
    expect((await get(`/api/projects/${project}/boards`)).body.boards.map((x: Body) => x.ref)).toEqual(["HAR-1"]);
    expect((await post(`/api/boards/HAR-1/answers`, { askId: "q1", answer: "menu.html" })).body.board.answers).toEqual({ q1: "menu.html" });
    expect((await post(`/api/boards/HAR-1/answers`, { askId: "q1", answer: "menu.html" }, "https://evil.example")).status).toBe(403);
    expect((await post(`/api/boards/HAR-1/answers`, { askId: "q9", answer: "x" })).status).toBe(400);
    expect((await get("/api/boards/HAR-99")).status).toBe(404);
    expect((await get("/api/boards/HAR-1", "crew_session=nope")).status).toBe(401);
  });

  it("serves a board's files: a screen sandboxed, an image inline, a pdf as a download; nosniff; nothing else", async () => {
    const b = await boards.create({ kind: "prototype", title: "Menu", screens: [{ title: "Home", html: "<p>Home</p><script>fetch('/api/boards')</script>" }], files: [{ path: "hero.png", bytes: Buffer.from("png") }, { path: "sheet.pdf", bytes: Buffer.from("%PDF") }, { path: "prices.csv", bytes: Buffer.from("a,b") }] }, { projectId: project, chatId: null, agentId: nuvi });
    const at = (name: string, c = cookie) => fetch(`${app.base}/api/boards/${b.ref}/v/1/${name}`, { headers: { cookie: c } });
    const screen = await at("screen-1.html");
    expect(screen.status).toBe(200);
    expect(screen.headers.get("content-security-policy")).toBe(SCREEN_CSP);
    expect(SCREEN_CSP.startsWith("sandbox allow-scripts;")).toBe(true);
    expect(SCREEN_CSP).not.toContain("allow-same-origin");
    // Weemuu's own pages may frame a screen (the app's X-Frame-Options DENY made the browser refuse it, 3 Dec); nobody else.
    expect(screen.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(SCREEN_CSP).toContain("frame-ancestors 'self'");
    expect(screen.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await screen.text()).toContain("<p>Home</p>");
    const img = await at("hero.png");
    expect([img.headers.get("content-type"), img.headers.get("content-disposition")]).toEqual(["image/png", 'inline; filename="hero.png"']);
    expect((await at("sheet.pdf")).headers.get("content-disposition")).toBe('attachment; filename="sheet.pdf"');
    expect((await at("prices.csv")).headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect((await at("other.png")).status).toBe(404);
    expect((await fetch(`${app.base}/api/boards/${b.ref}/v/2/screen-1.html`, { headers: { cookie } })).status).toBe(404);
    expect((await at("screen-1.html", "crew_session=nope")).status).toBe(401);
  });

  it("the last answer sends them all to the maker in the board's thread, once", async () => {
    const chat = (await db.pool.query(`INSERT INTO ${s}.chat (title, project_id) VALUES ('Oldbox', $1) RETURNING id`, [project])).rows[0].id as string;
    const b = await boards.create({ kind: "library", title: "Library", frames: { sections: [{ title: "C", kind: "list", items: ["a"] }] }, asks: [{ text: "Which colours?", options: ["menu.html", "index.html"] }, { text: "Menu in the nav?", options: ["Yes", "No"] }] }, { projectId: project, chatId: chat, agentId: nuvi });
    await post(`/api/boards/${b.ref}/answers`, { askId: "q1", answer: "menu.html" });
    expect(told).toEqual([]);
    await post(`/api/boards/${b.ref}/answers`, { askId: "q2", answer: "Yes" });
    expect(told).toEqual([{ chatId: chat, text: "@Nuvi My answers on HAR-1: Which colours? → menu.html; Menu in the nav? → Yes" }]);
    await post(`/api/boards/${b.ref}/answers`, { askId: "q2", answer: "No" });
    expect(told).toHaveLength(1);
  });
});

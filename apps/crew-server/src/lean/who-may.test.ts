// Who may reach which route (part 8b): walks every path the lean route files name, with every
// method, as a member, an admin and the owner, through createApp. A route that answers for anyone
// answers here (one catch-all route stands in for all of them), so a 403 is app.ts's guard.
// The lists of what a member and an admin may reach are written out twice on purpose: once in
// who-may.ts, once here. A new route file path without a sample below fails the walk.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { sendJson, type PlainRoute } from "../http-core.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, type Running } from "../test-helpers.ts";
import { homeFor, namesFor, shellFor } from "./routes.ts";
import type { Home } from "./shell.ts";
import { createLive } from "../chat/live.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { ChatError, createLeanChats, type LeanChats } from "./chats.ts";
import { createLibrary, LibraryError } from "./library.ts";
import { mayReach, OWNER, peopleWhere, projectWhere, threadWhere, type Role, type Who } from "./who-may.ts";

const U = "0b6d3a8e-1f2c-4c3d-9e8f-123456789abc";
const INV = "abcdefghijklmnopqrstuvwx";

/** One sample path for every route the lean route files name (and the old ones they put out of use). */
const SAMPLES = [
  "/api/shell", "/api/home", "/api/names", "/api/names/PHO-12", "/api/names/records", "/api/session",
  "/api/chats", `/api/chats/${U}`, `/api/chats/${U}/messages`, `/api/chats/${U}/live`, `/api/chats/${U}/files`, `/api/chats/${U}/files/${U}/shot.png`, `/api/projects/${U}/chat`, `/api/projects/${U}/chat/messages`,
  "/api/agent/tools/ask_agent", "/api/agent/tools/ssh", "/api/agent/tools/submit_plan",
  "/api/connections", `/api/connections/${U}`, `/api/connections/${U}/test`, "/api/connections/github/app/start", "/api/connections/github/app/created", "/api/connections/github/app/installed",
  "/api/servers", "/api/servers/this", `/api/servers/${U}`, `/api/servers/${U}/check`, "/api/map-servers", "/api/map-servers/create",
  "/api/items", `/api/items/${U}`, `/api/items/${U}/answer`, `/api/items/${U}/undo`, "/api/queue", "/api/queue/x", "/api/questions", `/api/lessons/${U}/answer`,
  "/api/lessons", `/api/lessons/${U}/retire`,
  "/api/projects", `/api/projects/${U}`, `/api/projects/${U}/architecture-note`, `/api/projects/${U}/access`, `/api/projects/${U}/onboarding`, `/api/projects/${U}/onboarding/retry`, `/api/projects/${U}/servers`, `/api/projects/${U}/made-of`, `/api/projects/${U}/scan`, `/api/projects/${U}/show`, `/api/projects/${U}/description`, `/api/projects/${U}/people`, `/api/projects/${U}/people/${U}`,
  "/api/projects/from-github", "/api/projects/onboard", `/api/projects/${U}/pull`, `/api/projects/${U}/autonomy`, `/api/brands/${U}/views/x`,
  "/api/boards/HAR-1", "/api/boards/HAR-1/answers", "/api/boards/HAR-1/v/1/screen-1.html", `/api/projects/${U}/boards`,
  "/api/organise", "/api/keeps", `/api/brands/${U}/keeper`, `/api/repos/${U}/keeper`, `/api/repos/${U}/checks`, `/api/brands/${U}/library`, `/api/brands/${U}/library/read`, `/api/brands/${U}/library/copy-template`,
  "/api/design-items/d1/picture", "/api/design-items/d1/real", "/api/design-items/d1/comments", `/api/comments/${U}/send-back`, `/api/comments/${U}/task`,
  "/api/setup/company", "/api/setup/plan", "/api/setup/profile", "/api/setup/progress", "/api/setup/lead", "/api/setup/state", "/api/setup/claude",
  "/api/telegram", "/api/telegram/pair", "/api/telegram/test",
  "/api/team", "/api/team/people", "/api/team/you", "/api/agents/faces", `/api/agents/${U}`, `/api/agents/${U}/pause`, `/api/agents/${U}/face`, `/api/agents/${U}/knows`, "/api/hires", "/api/hires/draft", "/api/hires/sample", "/api/hires/try", `/api/hires/${U}/trial`, "/api/memory", `/api/memory/${U}/remove`, "/api/usage", "/api/budgets", "/api/watchdog/rules",
  "/api/tools", `/api/tools/${U}/grants`, `/api/tools/${U}/remove`, "/api/tools/search", "/api/kits", "/api/kits/jq/install", "/api/kits/jq/cancel", "/api/kits/jq/remove", "/api/kits/jq/agents", "/api/kits/solidcraft/view",
  "/api/party", "/api/party/PHO-12", "/api/party/PHO-12/seen",
  "/api/work", "/api/tasks", "/api/tasks/PHO-12/start", "/api/tasks/PHO-12/merge", "/api/next-up", "/api/work-items", "/api/plans",
  "/api/company/culture", "/api/company/you", "/api/company", "/api/company/noticed", "/api/company/settings", "/api/company/acts", "/api/company/week", `/api/company/weemuus/${U}`, "/api/coffee/settings", "/api/coffee/room", "/api/coffee/chats", `/api/chats/${U}/keep`, `/api/agents/${U}/notes`, `/api/agents/${U}/notes/${U}`,
  "/api/members", "/api/members/invites", `/api/members/invites/${INV}`, `/api/members/invites/${INV}/link`, `/api/members/${U}`,
];
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
/** Answered before the session (app.ts): the session itself, setup's state, GitHub's redirects back. Agent tools take a run's token. */
const BEFORE_SESSION = (p: string) => ["/api/session", "/api/setup/state", "/api/connections/github/app/created", "/api/connections/github/app/installed"].includes(p) || p.startsWith("/api/agent/tools/");

/** What a member may reach, written out by hand: the review point for every change. */
const MEMBER_MAY = new Set([
  "GET /api/shell", "GET /api/home", "GET /api/names", "GET /api/names/PHO-12", "GET /api/session",
  "GET /api/chats", "POST /api/chats", `GET /api/chats/${U}`, `PATCH /api/chats/${U}`, `POST /api/chats/${U}/messages`, `GET /api/chats/${U}/live`,
  `POST /api/chats/${U}/files`, `GET /api/chats/${U}/files/${U}/shot.png`,
  "GET /api/work", "GET /api/projects", `GET /api/projects/${U}`, `GET /api/projects/${U}/made-of`, `GET /api/projects/${U}/show`, `GET /api/projects/${U}/description`, `GET /api/projects/${U}/people`,
  `GET /api/brands/${U}/library`, "GET /api/design-items/d1/picture", "GET /api/team", "GET /api/team/people", "PUT /api/team/you", "GET /api/agents/faces",
]);
const ADMIN_MAY = new Set([
  ...MEMBER_MAY,
  "GET /api/members", "POST /api/members/invites", `DELETE /api/members/invites/${INV}`, `GET /api/members/invites/${INV}/link`, `PATCH /api/members/${U}`, `DELETE /api/members/${U}`,
  `PUT /api/projects/${U}/people/${U}`, `DELETE /api/projects/${U}/people/${U}`,
]);

/** The fixed start of every path a route file names: a string, or a regex up to its first pattern character. */
function namedPrefixes(): { file: string; prefix: string }[] {
  const dir = import.meta.dirname;
  const files = [...readdirSync(dir).filter((f) => /routes\.ts$|^task-tools\.ts$/.test(f)).map((f) => join(dir, f)), join(dir, "../broker/routes.ts")];
  const out: { file: string; prefix: string }[] = [];
  for (const file of files) {
    const src = readFileSync(file, "utf8");
    for (const m of src.matchAll(/"(\/api\/[A-Za-z0-9/_-]*)"/g)) out.push({ file, prefix: m[1]! });
    for (const m of src.matchAll(/\/\^((?:\\\/[A-Za-z0-9_-]*)+)/g)) out.push({ file, prefix: m[1]!.replace(/\\\//g, "/") });
    for (const m of src.matchAll(/`\^(\/api\/[A-Za-z0-9/_-]*)/g)) out.push({ file, prefix: m[1]! });
  }
  return out.filter((p) => p.prefix.startsWith("/api"));
}

describe("who may reach which route", () => {
  let app: Running;
  const sessions = createSessionStore();
  const cookies: Record<Role, string> = { owner: "", admin: "", member: "" };
  const reachAll: PlainRoute = async (_req, res) => (sendJson(res, 200, { reached: true }), true);

  beforeAll(async () => {
    const roles: Record<string, Role> = { "m-owner": "owner", "m-admin": "admin", "m-member": "member" };
    app = await listen(
      createApp({
        ownerPasswordHash: "set",
        sessions,
        cookieSecure: false,
        allowedOrigins: [],
        lean: {
          routes: [reachAll],
          members: {
            who: async (id) => (id && roles[id] ? { role: roles[id], memberId: id, name: id } : id === null ? { role: "owner", memberId: null, name: "o" } : null),
            handoff: async () => ({ memberId: "m-member", joined: false }),
            ownerId: async () => "m-owner",
            inviteKey: async () => null,
            self: () => "http://127.0.0.1",
          },
        },
      }),
    );
    for (const r of ["owner", "admin", "member"] as const) cookies[r] = `crew_session=${(await sessions.create(`m-${r}`)).token}`;
  });
  afterAll(() => app.close());

  it("every path the lean route files name has a sample here", () => {
    expect(namedPrefixes().length).toBeGreaterThan(60);
    const missing = namedPrefixes().filter((p) => !SAMPLES.some((s) => s.startsWith(p.prefix)));
    expect(missing.map((m) => `${m.file.split("/").pop()}: ${m.prefix}`)).toEqual([]);
  });

  it("a member and an admin reach exactly what is written out; the owner reaches everything", async () => {
    const got: Record<Role, string[]> = { owner: [], admin: [], member: [] };
    for (const path of SAMPLES)
      for (const method of METHODS)
        for (const role of ["owner", "admin", "member"] as const) {
          if (BEFORE_SESSION(path)) continue;
          const r = await fetch(`${app.base}${path}`, { method, headers: { cookie: cookies[role] } });
          expect(r.status === 200 || r.status === 403, `${role} ${method} ${path}: ${r.status}`).toBe(true);
          if (r.status !== 403) got[role].push(`${method} ${path}`);
          await r.body?.cancel();
        }
    const expectFor = (set: Set<string>) => [...set].filter((k) => !BEFORE_SESSION(k.split(" ")[1]!)).sort();
    expect(got.member.sort()).toEqual(expectFor(MEMBER_MAY));
    expect(got.admin.sort()).toEqual(expectFor(ADMIN_MAY));
    expect(got.owner.length).toBe(SAMPLES.filter((p) => !BEFORE_SESSION(p)).length * METHODS.length);
  });

  it("the Company page is the owner's only: a member or admin may neither read nor set the culture or the owner's way, nor read what a Weemuu always knows, the numbers or the owner's hours, nor who keeps what", () => {
    for (const role of ["member", "admin"] as const)
      for (const [method, path] of [["GET", "/api/company/culture"], ["PUT", "/api/company/culture"], ["PUT", "/api/company/you"], ["GET", "/api/company"], ["PUT", "/api/company/noticed"], ["GET", "/api/company/settings"], ["PUT", "/api/company/settings"], ["GET", "/api/coffee/settings"], ["PUT", "/api/coffee/settings"], ["GET", "/api/coffee/room"], ["POST", "/api/coffee/chats"], ["POST", `/api/chats/${U}/keep`], ["GET", `/api/agents/${U}/notes`], ["DELETE", `/api/agents/${U}/notes/${U}`], ["GET", "/api/company/acts"], ["GET", "/api/company/week"], ["GET", `/api/company/weemuus/${U}`], ["PATCH", `/api/agents/${U}`], ["GET", `/api/agents/${U}/knows`], ["GET", "/api/keeps"], ["PUT", `/api/brands/${U}/keeper`], ["PUT", "/api/brands/weemuu/keeper"], ["PUT", `/api/repos/${U}/keeper`], ["PUT", `/api/repos/${U}/checks`]] as const) expect(mayReach(role, method, path), `${role} ${method} ${path}`).toBe(false);
    expect(mayReach("owner", "PUT", "/api/company/culture")).toBe(true);
  });

  it("the release party is the owner's only: a member or admin may neither watch one nor mark it watched", () => {
    for (const role of ["member", "admin"] as const)
      for (const [method, path] of [["GET", "/api/party"], ["GET", "/api/party/PHO-12"], ["POST", "/api/party/PHO-12/seen"]] as const) expect(mayReach(role, method, path), `${role} ${method} ${path}`).toBe(false);
    expect(mayReach("owner", "GET", "/api/party/PHO-12")).toBe(true);
  });

  it("mayReach agrees, and HEAD is GET", () => {
    expect(mayReach("member", "HEAD", "/api/shell")).toBe(true);
    // A member may PATCH a thread she sees (title, her pin, Add a Weemuu); its mode stays the owner's (chat-routes.db.test.ts).
    expect(mayReach("member", "PATCH", `/api/chats/${U}`)).toBe(true);
    expect(mayReach("member", "PUT", `/api/projects/${U}/people/${U}`)).toBe(false);
    expect(mayReach("admin", "PUT", `/api/projects/${U}/people/${U}`)).toBe(true);
    // Access levels and servers stay the owner's, for members and admins alike.
    for (const role of ["member", "admin"] as const)
      for (const [m, p] of [["GET", `/api/projects/${U}/access`], ["PUT", `/api/projects/${U}/access`], ["GET", `/api/projects/${U}/servers`], ["PUT", `/api/projects/${U}/servers`], ["GET", "/api/servers"], ["PATCH", `/api/projects/${U}`]] as const) expect(mayReach(role, m, p), `${role} ${m} ${p}`).toBe(false);
    expect(mayReach("admin", "PUT", `/api/projects/${U}/access`)).toBe(false);
    // This server (the machine Weemuu runs on): only the owner adds it, checks it or maps it, and
    // only the owner may let Weemuus use it (PATCH /api/servers/:id {agentsMayUse}).
    for (const role of ["member", "admin"] as const)
      for (const [m, p] of [["POST", "/api/servers/this"], ["POST", `/api/servers/${U}/check`], ["PATCH", `/api/servers/${U}`], ["POST", "/api/map-servers"], ["DELETE", `/api/connections/${U}`]] as const) expect(mayReach(role, m, p), `${role} ${m} ${p}`).toBe(false);
    expect(mayReach("owner", "PUT", `/api/projects/${U}/access`)).toBe(true);
    // The library: a member or admin may ask for a brand's library and a picture (the service then
    // answers only through a project of the brand they are on, below); its actions stay the owner's.
    for (const role of ["member", "admin"] as const) {
      expect(mayReach(role, "GET", `/api/brands/${U}/library`)).toBe(true);
      expect(mayReach(role, "GET", "/api/design-items/d1/picture")).toBe(true);
      for (const [m, p] of [["POST", `/api/brands/${U}/library/read`], ["POST", `/api/brands/${U}/library/copy-template`], ["POST", "/api/design-items/d1/real"], ["GET", "/api/design-items/d1/comments"], ["POST", "/api/design-items/d1/comments"], ["POST", `/api/comments/${U}/send-back`]] as const) expect(mayReach(role, m, p), `${role} ${m} ${p}`).toBe(false);
    }
  });

  it("a removed member's session is signed out, and ended", async () => {
    const { token } = await sessions.create("m-gone");
    const r = await fetch(`${app.base}/api/shell`, { headers: { cookie: `crew_session=${token}` } });
    expect(r.status).toBe(401);
    expect(await sessions.get(token)).toBeNull();
  });
});

describe("what a member's nav and Home leave out", () => {
  const act = { working: [] as { agentId: string; since: string }[], waiting: 0, lastActiveAt: "2026-12-01T10:00:00.000Z" };
  const shell = { brands: [{ id: "b", name: "B", projects: [{ id: "p", name: "P", state: "needs" as const, ...act, waiting: 2 }] }], projects: [], waiting: 3, lessonWaits: true, team: [{ id: "a", name: "Olli", role: "dev", status: "waiting" as const, face: null, way: null }], leadId: null, mapWaiting: { open: 1, lead: null }, rulesOff: 1 };
  it("no Needs-you count, lessons, map proposal or waiting states; the owner's is unchanged with me.role", () => {
    expect(shellFor({ role: "member", memberId: "m" }, shell, new Set(["p"]))).toMatchObject({ waiting: 0, lessonWaits: false, mapWaiting: null, me: { role: "member" }, brands: [{ projects: [{ state: "resting" }] }], team: [{ status: "asleep" }] });
    expect(shellFor({ role: "owner", memberId: null }, shell)).toEqual({ ...shell, me: { role: "owner" } });
  });
  it("a member sees who works on their projects and when they last moved, never how many cards wait there", () => {
    const busy = { ...shell, brands: [{ id: "b", name: "B", projects: [{ id: "p", name: "P", state: "needs" as const, working: [{ agentId: "a", since: "2026-12-09T08:00:00.000Z" }], waiting: 2, lastActiveAt: "2026-12-09T08:00:00.000Z" }] }] };
    expect(shellFor({ role: "member", memberId: "m" }, busy, new Set(["p"])).brands[0]!.projects[0]).toEqual({ id: "p", name: "P", state: "moving", working: [{ agentId: "a", since: "2026-12-09T08:00:00.000Z" }], waiting: 0, lastActiveAt: "2026-12-09T08:00:00.000Z" });
    expect(shellFor({ role: "member", memberId: "m" }, shell, new Set(["p"])).brands[0]!.projects[0]).toMatchObject({ state: "resting", waiting: 0, lastActiveAt: act.lastActiveAt });
  });
  it("only the projects they are on: the nav drops the others and brands left empty, Home and Find too", () => {
    const two = { ...shell, brands: [{ id: "b", name: "B", projects: [{ id: "p", name: "P", state: "resting" as const, ...act }, { id: "q", name: "Q", state: "resting" as const, ...act }] }, { id: "c", name: "C", projects: [{ id: "r", name: "R", state: "resting" as const, ...act }] }], projects: [{ id: "o", name: "O", state: "resting" as const, ...act }] };
    const got = shellFor({ role: "member", memberId: "m" }, two, new Set(["p"]));
    expect(got.brands).toEqual([{ id: "b", name: "B", projects: [{ id: "p", name: "P", state: "resting", ...act }] }]);
    expect(got.projects).toEqual([]);
    expect(shellFor({ role: "admin", memberId: "m" }, two, new Set()).brands).toEqual([]);
    expect(shellFor({ role: "owner", memberId: null }, two, null).brands).toHaveLength(2);
    const home = { needs: [], team: [], projects: ["p", "q"].map((id) => ({ id, name: id, brandId: null, status: { doing: [], waiting: { count: 0, first: null }, lastDone: null, month: null, waitingItems: [] } })), setup: null, readiness: null } as unknown as Home;
    expect(homeFor({ role: "member", memberId: "m" }, home, new Set(["q"])).projects.map((p) => p.id)).toEqual(["q"]);
    const names = { entries: [{ id: "project:p", kind: "project" as const, name: "P", key: "PHO", terms: [], group: null }, { id: "project:q", kind: "project" as const, name: "Q", key: "QQ", terms: [], group: null }, { id: "weemuu:a", kind: "weemuu" as const, name: "Olli", terms: [], role: "dev", status: "asleep" as const }], keys: ["PHO", "QQ"] };
    expect(namesFor(names, new Set(["q"]))).toEqual({ entries: [names.entries[1], names.entries[2]], keys: ["QQ"] });
    expect(namesFor(names, null)).toBe(names);
  });
  it("Home without asks, setup or readiness", () => {
    const home = { needs: [{ id: "i" }], team: [], projects: [{ id: "p", name: "P", brandId: null, status: { doing: [], waiting: { count: 2, first: { itemId: "i", title: "t" } }, lastDone: null, month: null, waitingItems: [{ itemId: "i", kind: "access", title: "t", at: "" }] } }], setup: { x: 1 }, readiness: { y: 1 } } as unknown as Home;
    expect(homeFor({ role: "admin", memberId: "m" }, home, new Set(["p"]))).toMatchObject({ needs: [], setup: null, readiness: null, projects: [{ status: { waiting: { count: 0, first: null }, waitingItems: [] } }] });
  });
});

// Which threads and projects: the conditions chats.ts, work and the project routes
// add to every read, list and by id. The SQL's shape here; the database runs it below.
describe("who sees which thread and project", () => {
  const where = (role: Role, memberId: string | null) => {
    const args: unknown[] = ["first"];
    return { sql: threadWhere({ role, memberId }, args, { schema: "l" }), args };
  };
  it("the owner every thread and project, with or without a member row", () => {
    expect(where("owner", null)).toEqual({ sql: "true", args: ["first"] });
    expect(where("owner", U)).toEqual({ sql: "true", args: ["first"] });
    expect(projectWhere({ role: "owner", memberId: null }, [], { schema: "l", id: "p.id" })).toBe("true");
  });
  it("a member and an admin: the threads they started, and those of a project they are on or of a task in one, by their own id after the args given", () => {
    for (const role of ["member", "admin"] as const) {
      const { sql, args } = where(role, U);
      expect(args).toEqual(["first", U]);
      expect(sql).toBe("(c.started_by = $2::uuid OR c.project_id IN (SELECT pp.project_id FROM l.project_person pp WHERE pp.member_id = $2::uuid) OR c.task_ref IN (SELECT t.ref FROM l.task t WHERE t.project_id IN (SELECT pp.project_id FROM l.project_person pp WHERE pp.member_id = $2::uuid)))");
    }
    expect(threadWhere({ role: "member", memberId: U }, [], { schema: "l", alias: "x" })).toMatch(/^\(x\.started_by = \$1::uuid OR x\.project_id IN /);
    const args: unknown[] = [];
    expect(projectWhere({ role: "member", memberId: U }, args, { schema: "l", id: "p.id" })).toBe("p.id IN (SELECT pp.project_id FROM l.project_person pp WHERE pp.member_id = $1::uuid)");
    expect(args).toEqual([U]);
  });
  it("a member or admin without a member row sees none", () => {
    expect(where("member", null)).toEqual({ sql: "false", args: ["first"] });
    expect(where("admin", null)).toEqual({ sql: "false", args: ["first"] });
    expect(projectWhere({ role: "admin", memberId: null }, [], { schema: "l", id: "p.id" })).toBe("false");
  });
  it("never a thread by having no starter or no project: no IS NULL in it", () => {
    expect(where("member", U).sql).not.toMatch(/IS NULL/);
  });
  // Team's people: the owner and admins see everyone; a member herself, the owner
  // and whoever shares a project with her; without a member row, nobody.
  it("Team's people: everyone for the owner and an admin; for a member herself, the owner and who shares a project", () => {
    expect(peopleWhere(OWNER, [], { schema: "l" })).toBe("true");
    expect(peopleWhere({ role: "admin", memberId: U }, [], { schema: "l" })).toBe("true");
    const args: unknown[] = ["first"];
    expect(peopleWhere({ role: "member", memberId: U }, args, { schema: "l", alias: "x" })).toBe(
      "(x.id = $2::uuid OR x.role = 'owner' OR x.id IN (SELECT b.member_id FROM l.project_person a JOIN l.project_person b ON b.project_id = a.project_id WHERE a.member_id = $2::uuid))",
    );
    expect(args).toEqual(["first", U]);
    expect(peopleWhere({ role: "member", memberId: null }, [], { schema: "l" })).toBe("false");
  });
  it("a member sets only her own way: the path names nobody, and a way by id is nobody's but the owner's", () => {
    expect(mayReach("member", "PUT", "/api/team/you")).toBe(true);
    for (const role of ["member", "admin"] as const) {
      expect(mayReach(role, "PUT", `/api/team/you/${U}`)).toBe(false);
      expect(mayReach(role, "PATCH", `/api/members/${U}`)).toBe(role === "admin");
      expect(mayReach(role, "PUT", "/api/company/you")).toBe(false);
      expect(mayReach(role, "PUT", "/api/team/people")).toBe(false);
    }
  });
});

describe.skipIf(!testDatabaseUrl)("who sees which thread and project, in the database", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let chats: LeanChats;
  const ids: Record<string, string> = {};
  const people: Record<"owner" | "meri" | "aino", Who> = { owner: OWNER, meri: OWNER, aino: OWNER };
  const code = async (p: Promise<unknown>) => p.then(() => "none", (e: unknown) => (e instanceof ChatError ? e.code : String(e)));

  beforeAll(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    const one = async (sql: string, args: unknown[] = []) => (await db.pool.query<{ id: string }>(sql, args)).rows[0]!.id;
    chats = createLeanChats({ pool: db.pool, schema: s, runner: null, runs: null, live: createLive(), timeoutMs: 1000, tools: [] });
    const olli = await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('ops', 'Olli', 'live') RETURNING id`);
    const duuni = await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tech_lead', 'Duuni', 'live') RETURNING id`);
    ids.olli = olli;
    ids.duuni = duuni;
    const owner = await one(`INSERT INTO ${s}.member (role, name) VALUES ('owner', 'Ada') RETURNING id`);
    people.owner = { role: "owner", memberId: owner };
    people.meri = { role: "member", memberId: await one(`INSERT INTO ${s}.member (role, name) VALUES ('member', 'Meri') RETURNING id`) };
    people.aino = { role: "admin", memberId: await one(`INSERT INTO ${s}.member (role, name) VALUES ('admin', 'Aino') RETURNING id`) };
    ids.p = await one(`INSERT INTO ${s}.project (name, key) VALUES ('Photon Scan', 'PHO') RETURNING id`);
    ids.q = await one(`INSERT INTO ${s}.project (name, key) VALUES ('Quay', 'QQ') RETURNING id`);
    await db.pool.query(`INSERT INTO ${s}.task (ref, project_id, n, title) VALUES ('PHO-1', $1, 1, 'Fix the pool'), ('QQ-1', $2, 1, 'Dock')`, [ids.p, ids.q]);
    // Meri is on P, Aino on Q.
    await db.pool.query(`INSERT INTO ${s}.project_person (project_id, member_id, added_by) VALUES ($1, $2, $4), ($3, $5, $4)`, [ids.p, people.meri.memberId, ids.q, owner, people.aino.memberId]);
    const thread = async (body: Record<string, unknown>, who: Who = people.owner) => (await chats.create({ members: [olli], ...body }, who)).thread.id;
    ids.private = await thread({ title: "The owner's private one" });
    ids.pThread = await thread({ projectId: ids.p, title: "P's thread" });
    // A task's thread with only its ref: it is P's through the task.
    ids.pTask = await one(`INSERT INTO ${s}.chat (title, task_ref) VALUES ('PHO-1 · Fix the pool', 'PHO-1') RETURNING id`);
    ids.qThread = await thread({ projectId: ids.q, title: "Q's thread" });
    ids.qTask = await thread({ projectId: ids.q, task: "QQ-1", title: "QQ-1's thread" });
    ids.meriOwn = await thread({ title: "Meri's own" }, people.meri);
    // ask_agent threads under P's thread and under the owner's private one take their parent's context and starter.
    const ask = async (parent: string) => one(`INSERT INTO ${s}.chat (title, titled, project_id, task_ref, parent_chat_id, peer_agent_id, started_by) SELECT 'ask', true, project_id, task_ref, id, $2, started_by FROM ${s}.chat WHERE id = $1 RETURNING id`, [parent, duuni]);
    ids.pAsk = await ask(ids.pThread);
    ids.privateAsk = await ask(ids.private);
  });
  afterAll(() => db?.drop());

  const listed = async (who: Who) => (await chats.list(who)).threads.map((t) => t.id).sort();
  const named = (...keys: string[]) => keys.map((k) => ids[k]!).sort();

  it("a member on P sees P's thread, P's task thread, the ask under P's and her own; not Q's or the owner's private one", async () => {
    expect(await listed(people.meri)).toEqual(named("pThread", "pTask", "pAsk", "meriOwn"));
    for (const k of ["pThread", "pTask", "pAsk", "meriOwn"]) expect((await chats.thread(ids[k]!, people.meri)).thread.id).toBe(ids[k]);
    for (const k of ["private", "privateAsk", "qThread", "qTask"]) {
      expect(await code(chats.thread(ids[k]!, people.meri)), k).toBe("not_found");
      expect(await code(chats.post(ids[k]!, { text: "hi" }, people.meri)), k).toBe("not_found");
      expect(await code(chats.patch(ids[k]!, { title: "x" }, people.meri)), k).toBe("not_found");
      expect(await code(chats.liveOf(ids[k]!, people.meri)), k).toBe("not_found");
    }
    expect((await chats.list(people.meri)).tasks.map((t) => t.ref)).toEqual(["PHO-1"]);
    expect((await chats.list(people.meri)).projects.map((p) => p.id)).toEqual([ids.p]);
  });

  it("an admin on Q sees Q's threads only; the owner every one", async () => {
    expect(await listed(people.aino)).toEqual(named("qThread", "qTask"));
    expect(await code(chats.thread(ids.pThread!, people.aino))).toBe("not_found");
    expect(await code(chats.thread(ids.meriOwn!, people.aino))).toBe("not_found");
    expect(await listed(people.owner)).toEqual(Object.entries(ids).filter(([k]) => !["olli", "duuni", "p", "q"].includes(k)).map(([, v]) => v).sort());
    expect(await listed(OWNER)).toEqual(await listed(people.owner));
  });

  it("a member may start a thread only on a project she is on, or with no project", async () => {
    expect(await code(chats.create({ members: [ids.olli], projectId: ids.q }, people.meri))).toBe("bad_input");
    expect(await code(chats.create({ members: [ids.olli], task: "QQ-1" }, people.meri))).toBe("bad_input");
    expect(await code(chats.create({ members: [ids.olli], projectId: ids.p, task: "PHO-1", title: "Mine on P" }, people.meri))).toBe("none");
  });

  it("taken off P, she no longer sees P's threads; her own stays hers", async () => {
    await db.pool.query(`DELETE FROM ${s}.project_person WHERE member_id = $1`, [people.meri.memberId]);
    const left = await listed(people.meri);
    expect(left).toContain(ids.meriOwn);
    expect(left).not.toContain(ids.pThread);
    expect(left).not.toContain(ids.pTask);
    expect(await code(chats.thread(ids.pThread!, people.meri))).toBe("not_found");
    await db.pool.query(`INSERT INTO ${s}.project_person (project_id, member_id) VALUES ($1, $2)`, [ids.p, people.meri.memberId]);
  });

  it("Team's people in the database: Meri on P sees herself, the owner and Kai (on P), not Aino (on Q); Aino and the owner see everyone", async () => {
    const kai = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.member (role, name) VALUES ('member', 'Kai') RETURNING id`)).rows[0]!.id;
    await db.pool.query(`INSERT INTO ${s}.member (role, name) VALUES ('member', 'Lone')`);
    await db.pool.query(`INSERT INTO ${s}.project_person (project_id, member_id) VALUES ($1, $2)`, [ids.p, kai]);
    const seen = async (who: Who) => {
      const args: unknown[] = [];
      return (await db.pool.query<{ name: string }>(`SELECT m.name FROM ${s}.member m WHERE m.removed_at IS NULL AND ${peopleWhere(who, args, { schema: s })} ORDER BY m.name`, args)).rows.map((r) => r.name);
    };
    expect(await seen(people.meri)).toEqual(["Ada", "Kai", "Meri"]);
    expect(await seen(people.aino)).toEqual(["Ada", "Aino", "Kai", "Lone", "Meri"]);
    expect(await seen(people.owner)).toEqual(await seen(people.aino));
    expect(await seen({ role: "member", memberId: kai })).toEqual(["Ada", "Kai", "Meri"]);
    expect(await seen({ role: "member", memberId: null })).toEqual([]);
  });

  // Rename, pin and Add a Weemuu: whoever sees a thread may rename it and add a
  // Weemuu (it is the same thread for everyone on it); a pin is each person's own; the mode is the owner's.
  it("a member renames and adds a Weemuu on a thread she sees; her pin is her own; the mode is refused", async () => {
    expect((await chats.patch(ids.pThread!, { title: "P, renamed by Meri" }, people.meri)).thread.title).toBe("P, renamed by Meri");
    expect((await chats.patch(ids.pThread!, { members: [ids.olli, ids.duuni] }, people.meri)).thread.members.map((m) => m.name)).toEqual(["Olli", "Duuni"]);
    expect((await chats.patch(ids.pThread!, { pinned: true }, people.meri)).thread.pinned).toBe(true);
    expect((await chats.list(people.owner)).threads.find((t) => t.id === ids.pThread)!.pinned).toBe(false);
    await chats.patch(ids.qThread!, { pinned: true }, people.owner);
    expect((await chats.list(people.aino)).threads.find((t) => t.id === ids.qThread)!.pinned).toBe(false);
    expect(await code(chats.patch(ids.pThread!, { mode: "auto" }, people.meri))).toBe("owner_only");
    expect(await code(chats.patch(ids.qThread!, { mode: "auto" }, people.aino))).toBe("owner_only");
    expect(await code(chats.patch(ids.pThread!, { mode: "plan" }, people.owner))).toBe("none");
  });

  // The library and its pictures go by the same projects: a brand's library only
  // through a project of it someone is on, and in it only those projects' items; else not_found.
  it("a brand's library and pictures: Meri on P sees B's and P's, Aino on Q neither; the owner both", async () => {
    const one = async (sql: string, args: unknown[] = []) => (await db.pool.query<{ id: string }>(sql, args)).rows[0]!.id;
    const b = await one(`INSERT INTO ${s}.brand (name) VALUES ('Photon') RETURNING id`);
    await db.pool.query(`UPDATE ${s}.project SET brand_id = $2 WHERE id = $1`, [ids.p, b]);
    const logo = await one(`INSERT INTO ${s}.design_item (brand_id, kind, title, origin) VALUES ($1, 'logo', 'Logo', 'owner') RETURNING id`, [b]);
    const screen = await one(`INSERT INTO ${s}.design_item (project_id, kind, title, origin) VALUES ($1, 'screen', 'Screen', 'owner') RETURNING id`, [ids.p]);
    for (const id of [logo, screen]) await db.pool.query(`INSERT INTO ${s}.design_picture (item_id, type, bytes) VALUES ($1, 'image/png', '\\x00')`, [id]);
    const library = createLibrary({ pool: db.pool, schema: s, madeOf: { readDesign: async () => ({ items: 0, retired: 0, files: [] }) } as never });
    const lib = async (who: Who) => library.library(b, who).then((l) => ({ items: l.items.map((i) => i.title), projects: l.projects.map((p) => p.adds), readOnly: l.readOnly }), (e: unknown) => (e instanceof LibraryError ? e.code : String(e)));
    const pic = async (who: Who, id: string) => library.picture(id, who).then(() => "ok", (e: unknown) => (e instanceof LibraryError ? e.code : String(e)));
    expect(await lib(people.meri)).toEqual({ items: ["Logo"], projects: [1], readOnly: true });
    expect(await lib(people.aino)).toBe("not_found");
    expect(await lib(people.owner)).toEqual({ items: ["Logo"], projects: [1], readOnly: false });
    expect(await lib(OWNER)).toEqual(await lib(people.owner));
    expect(await lib({ role: "member", memberId: null })).toBe("not_found");
    expect([await pic(people.meri, logo), await pic(people.meri, screen)]).toEqual(["ok", "ok"]);
    expect([await pic(people.aino, logo), await pic(people.aino, screen)]).toEqual(["not_found", "not_found"]);
    expect([await pic(people.owner, logo), await pic(people.owner, screen)]).toEqual(["ok", "ok"]);
  });
});

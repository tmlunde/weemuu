// Project members, through createApp with members: the owner
// and an admin put team members on a project and take them off; a member sees the projects she
// is on, their tasks on Work and their records, and nothing of another project (404). Access
// levels and servers stay the owner's. A brand's library and its pictures only through a project
// of the brand she is on; Work's month cost the owner's and admins' only.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, type Running } from "../test-helpers.ts";
import { createLibrary } from "./library.ts";
import type { MadeOf } from "./made-of.ts";
import { createProjectPeople } from "./people.ts";
import { projectRoutes } from "./project-routes.ts";
import type { LeanProjects } from "./projects.ts";
import { leanRoutes } from "./routes.ts";
import type { Shell, ShellReader } from "./shell.ts";
import type { Show } from "./show.ts";
import { workRoutes } from "./work-routes.ts";
import type { TaskView } from "./work.ts";

const ORIGIN = "http://127.0.0.1:5173";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = any;

describe.skipIf(!testDatabaseUrl)("project people (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  const ids: Record<string, string> = {};
  const cookies = { owner: "", admin: "", member: "" };

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    const one = async (sql: string, args: unknown[] = []) => (await db.pool.query<{ id: string }>(sql, args)).rows[0]!.id;
    for (const [role, name] of [["owner", "Ada"], ["admin", "Aino"], ["member", "Meri"]] as const) ids[role] = await one(`INSERT INTO ${s}.member (role, name) VALUES ($1, $2) RETURNING id`, [role, name]);
    ids.gone = await one(`INSERT INTO ${s}.member (role, name, removed_at) VALUES ('member', 'Gone', now()) RETURNING id`);
    ids.p = await one(`INSERT INTO ${s}.project (name, key) VALUES ('Photon Scan', 'PHO') RETURNING id`);
    ids.q = await one(`INSERT INTO ${s}.project (name, key) VALUES ('Quay', 'QQ') RETURNING id`);
    const people = createProjectPeople({ pool: db.pool, schema: s });
    const task = (ref: string, projectId: string, state: TaskView["state"] = "todo") => ({ id: ref, ref, title: `Task ${ref}`, project: { id: projectId, name: "", access: "read" }, agent: null, goal: "", state, note: null, updatedAt: "", handIn: null, trial: false, mode: null, chatId: `chat-${ref}`, running: false, lastRun: null, plan: null, step: "brief", path: "small", stepAt: "", turnDue: false, parent: null, parts: [], waitsFor: null, cameFrom: null }) as unknown as TaskView;
    const tasks = [task("PHO-1", ids.p), task("QQ-1", ids.q), task("PHO-2", ids.p, "done")];
    const byRef = async (ref: string) => {
      const t = tasks.find((x) => x.ref === ref);
      if (!t) throw new Error("no task");
      return t;
    };
    const shell: Shell = { brands: [], projects: [{ id: ids.p, name: "Photon Scan", state: "resting", working: [], waiting: 0, lastActiveAt: null }, { id: ids.q, name: "Quay", state: "resting", working: [], waiting: 0, lastActiveAt: null }], waiting: 0, lessonWaits: false, team: [], leadId: null, mapWaiting: null, rulesOff: 0 };
    const sessions = createSessionStore();
    app = await listen(
      createApp({
        ownerPasswordHash: "set",
        sessions,
        cookieSecure: false,
        allowedOrigins: [ORIGIN],
        lean: {
          routes: [
            ...leanRoutes({ shell: { shell: async () => shell, home: async () => ({ needs: [], team: [], projects: [], setup: null, readiness: null, coffee: null, weather: null }), names: async () => ({ entries: [], keys: [] }) } as Pick<ShellReader, "shell" | "home" | "names">, projectsOf: people.projectsOf }),
            ...projectRoutes({
              projects: { detail: async (id: string) => ({ id, name: id === ids.p ? "Photon Scan" : "Quay", access: { level: "read" }, servers: [{ id: "x" }] }) } as unknown as LeanProjects,
              people,
              madeOf: {} as MadeOf,
              library: createLibrary({ pool: db.pool, schema: s, madeOf: { readDesign: async () => ({ items: 0, retired: 0, files: [] }) } as unknown as Pick<MadeOf, "readDesign"> }),
              show: { show: async () => ({ ok: true }) } as unknown as Show,
              allowedOrigins: [ORIGIN],
            }),
            ...workRoutes({
              work: { list: async () => ({ open: tasks.filter((t) => t.state !== "done"), finished: tasks.filter((t) => t.state === "done"), finishedTotal: 1 }), get: byRef, byId: byRef, create: async () => tasks[0]!, setState: async () => tasks[0]!, trail: async () => [], touches: async () => ({ answers: 0, messages: 0, total: 0 }) } as unknown as Parameters<typeof workRoutes>[0]["work"],
              gate: { start: async () => tasks[0]!, startProblems: async () => [] } as unknown as Parameters<typeof workRoutes>[0]["gate"],
              ship: {} as Parameters<typeof workRoutes>[0]["ship"],
              items: {} as Parameters<typeof workRoutes>[0]["items"],
              itemsOf: async () => [],
              team: async () => [],
              projects: async () => [{ id: ids.p!, name: "Photon Scan", access: "read" }, { id: ids.q!, name: "Quay", access: "read" }],
              month: async () => ({ runs: 3, usd: 12.5 }),
              projectsOf: people.projectsOf,
              allowedOrigins: [ORIGIN],
            }),
          ],
          members: {
            who: async (id) => {
              const m = (await db.pool.query<{ role: "owner" | "admin" | "member"; name: string }>(`SELECT role, name FROM ${s}.member WHERE id = $1 AND removed_at IS NULL`, [id])).rows[0];
              return m ? { role: m.role, memberId: id, name: m.name } : null;
            },
            handoff: async () => ({ memberId: ids.member!, joined: false }),
            ownerId: async () => ids.owner!,
            inviteKey: async () => null,
            self: () => "http://127.0.0.1",
          },
        },
      }),
    );
    for (const role of ["owner", "admin", "member"] as const) cookies[role] = `crew_session=${(await sessions.create(ids[role]!)).token}`;
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });
  const call = async (role: keyof typeof cookies, method: string, path: string) => {
    const r = await fetch(`${app.base}${path}`, { method, headers: { cookie: cookies[role], origin: ORIGIN } });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };

  it("the owner puts a member on a project from the team list and takes her off; the owner and removed members are never offered", async () => {
    const before = await call("owner", "GET", `/api/projects/${ids.p}/people`);
    expect(before.body).toEqual({ people: [], team: [{ id: ids.admin, name: "Aino", role: "admin" }, { id: ids.member, name: "Meri", role: "member" }], canEdit: true });
    const added = await call("owner", "PUT", `/api/projects/${ids.p}/people/${ids.member}`);
    expect(added.status).toBe(200);
    expect(added.body.people).toEqual([expect.objectContaining({ id: ids.member, name: "Meri", role: "member" })]);
    expect(added.body.team.map((t: Body) => t.name)).toEqual(["Aino"]);
    expect((await db.pool.query(`SELECT added_by FROM ${s}.project_person WHERE member_id = $1`, [ids.member])).rows[0]).toEqual({ added_by: ids.owner });
    // Twice is once; the owner, a removed member and a stranger can't be put on.
    expect((await call("owner", "PUT", `/api/projects/${ids.p}/people/${ids.member}`)).body.people).toHaveLength(1);
    for (const m of [ids.owner, ids.gone, "00000000-0000-4000-8000-000000000000"]) expect((await call("owner", "PUT", `/api/projects/${ids.p}/people/${m}`)).status).toBe(400);
    expect((await call("owner", "DELETE", `/api/projects/${ids.p}/people/${ids.member}`)).body.people).toEqual([]);
    expect((await call("owner", "GET", `/api/projects/00000000-0000-4000-8000-000000000000/people`)).status).toBe(404);
  });

  it("an admin changes the people on a project she is on; not on another; a member only looks", async () => {
    expect((await call("admin", "PUT", `/api/projects/${ids.q}/people/${ids.member}`)).status).toBe(404);
    await db.pool.query(`INSERT INTO ${s}.project_person (project_id, member_id) VALUES ($1, $2)`, [ids.q, ids.admin]);
    expect((await call("admin", "PUT", `/api/projects/${ids.q}/people/${ids.member}`)).status).toBe(200);
    const seen = await call("member", "GET", `/api/projects/${ids.q}/people`);
    expect(seen.body).toMatchObject({ canEdit: false, team: [] });
    expect(seen.body.people.map((p: Body) => p.name).sort()).toEqual(["Aino", "Meri"]);
    expect((await call("member", "DELETE", `/api/projects/${ids.q}/people/${ids.admin}`)).status).toBe(403);
    expect((await call("member", "PUT", `/api/projects/${ids.q}/people/${ids.member}`)).status).toBe(403);
  });

  it("a member sees the projects she is on, their tasks on Work and their records; another project is 404; access and servers stay the owner's", async () => {
    await db.pool.query(`INSERT INTO ${s}.project_person (project_id, member_id) VALUES ($1, $2)`, [ids.p, ids.member]);
    expect((await call("member", "GET", "/api/shell")).body.projects.map((p: Body) => p.name)).toEqual(["Photon Scan"]);
    expect((await call("owner", "GET", "/api/shell")).body.projects).toHaveLength(2);
    const p = await call("member", "GET", `/api/projects/${ids.p}`);
    expect(p.status).toBe(200);
    expect(p.body).toMatchObject({ access: null, servers: [] });
    for (const path of [`/api/projects/${ids.q}`, `/api/projects/${ids.q}/show`, `/api/projects/${ids.q}/people`]) expect((await call("member", "GET", path)).status, path).toBe(404);
    for (const path of [`/api/projects/${ids.p}/access`, `/api/projects/${ids.p}/servers`]) expect((await call("member", "GET", path)).status, path).toBe(403);
    expect((await call("member", "GET", `/api/projects/${ids.p}/show`)).status).toBe(200);

    const work = (await call("member", "GET", "/api/work")).body;
    expect(work.inProgress.map((t: Body) => t.name)).toEqual(["PHO-1"]);
    expect(work.done.map((t: Body) => t.name)).toEqual(["PHO-2"]);
    expect(work.doneTotal).toBe(1);
    expect(work.choices.projects.map((x: Body) => x.id)).toEqual([ids.p]);
    expect((await call("owner", "GET", "/api/work")).body.inProgress.map((t: Body) => t.name)).toEqual(["PHO-1", "QQ-1"]);
    // A record (and its chatId) only for a task she may see.
    expect((await call("member", "GET", "/api/names/PHO-1")).body.lean.chatId).toBe("chat-PHO-1");
    expect((await call("member", "GET", "/api/names/QQ-1")).status).toBe(404);
    // An admin on no project sees none.
    expect((await call("admin", "GET", "/api/work")).body.inProgress).toEqual([]);
    expect((await call("admin", "GET", `/api/projects/${ids.p}`)).status).toBe(404);
  });

  // The library and its pictures: a member or admin sees a brand's library only when
  // on one of its projects, and in it only those projects' items; a picture likewise. Else 404.
  it("a brand's library and its pictures: the owner every one; a member or admin only through a project of the brand they are on", async () => {
    const one = async (sql: string, args: unknown[] = []) => (await db.pool.query<{ id: string }>(sql, args)).rows[0]!.id;
    const b = await one(`INSERT INTO ${s}.brand (name) VALUES ('Photon') RETURNING id`);
    const c = await one(`INSERT INTO ${s}.brand (name) VALUES ('Quay Co') RETURNING id`);
    const r = await one(`INSERT INTO ${s}.project (name, key, brand_id) VALUES ('Radar', 'RAD', $1) RETURNING id`, [b]);
    await db.pool.query(`UPDATE ${s}.project SET brand_id = $2 WHERE id = $1`, [ids.p, b]);
    await db.pool.query(`UPDATE ${s}.project SET brand_id = $2 WHERE id = $1`, [ids.q, c]);
    const item = (title: string, col: "brand_id" | "project_id", owner: string) => one(`INSERT INTO ${s}.design_item (${col}, kind, title, origin) VALUES ($1, 'logo', $2, 'owner') RETURNING id`, [owner, title]);
    const it = { bLogo: await item("Photon logo", "brand_id", b), pScreen: await item("Scan screen", "project_id", ids.p!), rScreen: await item("Radar screen", "project_id", r), cLogo: await item("Quay logo", "brand_id", c) };
    for (const id of Object.values(it)) await db.pool.query(`INSERT INTO ${s}.design_picture (item_id, type, bytes) VALUES ($1, 'image/png', '\\x89504e47')`, [id]);
    const lib = (role: keyof typeof cookies, brand: string) => call(role, "GET", `/api/brands/${brand}/library`);
    const pic = async (role: keyof typeof cookies, id: string) => (await fetch(`${app.base}/api/design-items/${id}/picture`, { headers: { cookie: cookies[role] } })).status;
    const titles = (body: Body) => [...body.items.map((i: Body) => i.title), ...body.projects.map((p: Body) => p.name)].sort();

    // On no project: no library but Weemuu's own (from code), no picture.
    for (const role of ["member", "admin"] as const) {
      for (const brand of [b, c]) expect((await lib(role, brand)).status, `${role} ${brand}`).toBe(404);
      for (const id of Object.values(it)) expect(await pic(role, id), `${role} ${id}`).toBe(404);
      expect((await lib(role, "weemuu")).status).toBe(200);
    }

    // Meri on P (brand B): B's own items and P's, not Radar's; read only, no asks; C is 404.
    await db.pool.query(`INSERT INTO ${s}.project_person (project_id, member_id) VALUES ($1, $2)`, [ids.p, ids.member]);
    const meri = await lib("member", b);
    expect(meri.status).toBe(200);
    expect(meri.body.items.map((i: Body) => i.title)).toEqual(["Photon logo"]);
    expect(meri.body.projects).toEqual([{ id: ids.p, name: "Photon Scan", adds: 1, overrides: [] }]);
    expect(meri.body).toMatchObject({ readOnly: true, asks: [] });
    expect((await lib("member", c)).status).toBe(404);
    expect([await pic("member", it.bLogo), await pic("member", it.pScreen), await pic("member", it.rScreen), await pic("member", it.cLogo)]).toEqual([200, 200, 404, 404]);
    // The owner's library actions stay the owner's.
    expect((await call("member", "POST", `/api/brands/${b}/library/read`)).status).toBe(403);
    expect((await call("member", "GET", `/api/design-items/${it.pScreen}/comments`)).status).toBe(403);

    // Aino on Radar (brand B): B's own items and Radar's, not P's.
    await db.pool.query(`INSERT INTO ${s}.project_person (project_id, member_id) VALUES ($1, $2)`, [r, ids.admin]);
    const aino = await lib("admin", b);
    expect(titles(aino.body)).toEqual(["Photon logo", "Radar"]);
    expect(aino.body.readOnly).toBe(true);
    expect([await pic("admin", it.bLogo), await pic("admin", it.pScreen), await pic("admin", it.rScreen), await pic("admin", it.cLogo)]).toEqual([200, 404, 200, 404]);

    // The owner: every library, every picture, and the library's actions.
    const owner = await lib("owner", b);
    expect(titles(owner.body)).toEqual(["Photon Scan", "Photon logo", "Radar"]);
    expect(owner.body.readOnly).toBe(false);
    expect(owner.body.projects.map((p: Body) => p.adds)).toEqual([1, 1]);
    expect((await lib("owner", c)).status).toBe(200);
    for (const id of Object.values(it)) expect(await pic("owner", id)).toBe(200);

    // Taken off P, Meri loses B's library and its pictures again.
    await db.pool.query(`DELETE FROM ${s}.project_person WHERE member_id = $1`, [ids.member]);
    expect((await lib("member", b)).status).toBe(404);
    expect(await pic("member", it.bLogo)).toBe(404);
  });

  it("Work's month cost: the owner and admins get it; a member's answer has none", async () => {
    const month = { team: { estimatedUsd: { used: 12.5, limit: 0 }, runs: { used: 3, limit: 0 } } };
    expect((await call("owner", "GET", "/api/work")).body.month).toEqual(month);
    expect((await call("admin", "GET", "/api/work")).body.month).toEqual(month);
    const member = (await call("member", "GET", "/api/work")).body;
    expect(member).not.toHaveProperty("month");
    expect(JSON.stringify(member)).not.toMatch(/12\.5|estimatedUsd/);
  });
});

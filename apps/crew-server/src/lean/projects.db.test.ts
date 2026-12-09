// Part 3's routes over the lean tables through createApp (lean/project-routes.ts): POST
// /api/projects (the only creator, access Read by default), onboarding from a local git repo
// (clone faked, the scan real), the access level, Made of with where it runs, Organise (never
// more than today), the library (template, comments, make real) and Show's description through
// the one runner (faked). Nothing leaves this machine.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashPassword } from "../password.ts";
import type { RunResult, RunSpec } from "../runs/runner.ts";
import { leanSchema } from "../runs/schema.ts";
import { createSessionStore } from "../sessions.ts";
import { TaskLog } from "../tasklog/store.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { createAccess } from "./access.ts";
import { createLibrary } from "./library.ts";
import { createItems } from "./items.ts";
import { createMadeOf } from "./made-of.ts";
import { leanOwnerHash } from "./owner.ts";
import { projectRoutes } from "./project-routes.ts";
import { createProjectPeople } from "./people.ts";
import { createLeanProjects, type LeanProjects } from "./projects.ts";
import { createShow, type Show } from "./show.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

const COMPOSE = `services:
  api:
    image: photon/api:1
    ports: ["8090:8090"]
    depends_on: [db]
  db:
    image: postgres:16
`;
const CSS = `:root {\n  --ink: #151A16;\n  --paper: #F4F6F2;\n}\n`;

function gitRepo(dir: string): string {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "docker-compose.yml"), COMPOSE);
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "src", "tokens.css"), CSS);
  writeFileSync(join(dir, "README.md"), "# Scan\nReads fish sounds.\n");
  const git = (...a: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=T", "-c", "user.email=t@example.invalid", ...a], { stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git("add", ".");
  git("commit", "-q", "-m", "first");
  return dir;
}

describe.skipIf(!testDatabaseUrl)("projects, made of, library and show routes (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let dir: string;
  let repoDir: string;
  let app: Running;
  let cookie: string;
  let projects: LeanProjects;
  let show: Show;
  let gh: string;
  let lead: string;
  let runs: RunSpec[];
  let reply: { result: RunResult; stdout: string; queue?: string[] };
  const knownGithub = new Set<string>();
  const clones: string[] = [];

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    dir = mkdtempSync(join(tmpdir(), "lean-projects-"));
    repoDir = gitRepo(join(dir, "scan"));
    runs = [];
    clones.length = 0;
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    lead = (await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tech_lead', 'Duuni', 'live') RETURNING id`)).rows[0].id;
    gh = (await db.pool.query(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES (gen_random_uuid(), 'github_token', 'github_token', 'GitHub', 'v1.000000000000.x') RETURNING id`)).rows[0].id;
    const access = createAccess({ pool: db.pool, schema: s });
    const madeOf = createMadeOf({ pool: db.pool, schema: s, access });
    const library = createLibrary({ pool: db.pool, schema: s, madeOf, items: createItems({ pool: db.pool, schema: s }) });
    projects = createLeanProjects({
      pool: db.pool,
      schema: s,
      access,
      clone: async (r) => {
        clones.push(r.fullName);
        return r.fullName === "photon/broken" ? { ok: false, reason: "GitHub said no" } : { ok: true, dir: repoDir };
      },
      scan: async (pid) => {
        await madeOf.scan(pid);
        return { designFiles: (await madeOf.readDesign(pid)).designFiles };
      },
      isGithub: async (id) => id === gh || knownGithub.has(id),
    });
    reply = { queue: [], result: { runId: "", status: "done", exitReason: "done", costUsd: 0.01, costKnown: true, tokensIn: 1, tokensOut: 1, sessionId: null, signedOut: false }, stdout: "" };
    show = createShow({
      pool: db.pool,
      schema: s,
      access,
      projects,
      model: "claude-test",
      timeoutMs: 10_000,
      runClaude: async (spec) => {
        runs.push(spec);
        if (reply.queue?.length) reply.stdout = reply.queue.shift()!;
        const runId = (await db.pool.query(`INSERT INTO ${s}.run (agent_id, kind, status, ended_at, cost_usd, cost_known) VALUES ($1, $2, 'done', now(), 0.01, true) RETURNING id`, [spec.agent.id, spec.kind])).rows[0].id;
        return { ...reply.result, runId };
      },
      runs: { log: async (_id: string, after = -1) => (after < 0 && reply.stdout ? [{ seq: 0, ts: "", stream: "stdout" as const, chunk: reply.stdout }] : []) },
    });
    const routes = projectRoutes({ projects, people: createProjectPeople({ pool: db.pool, schema: s }), madeOf, library, show, allowedOrigins: [ORIGIN] });
    app = await listen(createApp({ ownerPasswordHash: null, claim: null, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], lean: { routes, ownerPasswordHash: leanOwnerHash(db.pool, s) } }));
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
  const send = async (path: string, method: string, body?: unknown, o: { origin?: string; cookie?: string } = {}) => {
    const r = await fetch(`${app.base}${path}`, { method, headers: { "content-type": "application/json", cookie: o.cookie ?? cookie, origin: o.origin ?? ORIGIN }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };
  const create = async (body: Record<string, unknown> = {}) => {
    const r = await send("/api/projects", "POST", { connectionId: gh, repos: ["photon/scan"], name: "Photon scan", ...body });
    if (r.status === 201) await projects.settled(r.body.projectId);
    return r;
  };

  it("POST /api/projects makes a project at Read, clones and scans by itself; Made of has the parts and where they run", async () => {
    const r = await create();
    expect(r.status).toBe(201);
    const id = r.body.projectId as string;
    expect(clones).toEqual(["photon/scan"]);
    const p = await get(`/api/projects/${id}`);
    expect(p.body).toMatchObject({ name: "Photon scan", key: expect.stringMatching(/^[A-Z]/), access: { level: "read", by: "owner" }, repos: [{ fullName: "photon/scan", position: 0, cloned: true }] });
    const ob = await get(`/api/projects/${id}/onboarding`);
    expect(ob.body.steps.map((x: Body) => `${x.id}:${x.state}`)).toEqual(["clone:done", "scan:done", "servers:todo", "server_map:todo"]);
    const arch = await get(`/api/projects/${id}/made-of?view=architecture`);
    expect(arch.status).toBe(200);
    expect(arch.body.items.map((i: Body) => i.title).sort()).toEqual(["api", "db"]);
    const api = arch.body.items.find((i: Body) => i.title === "api");
    expect(api.links).toEqual([expect.objectContaining({ to: arch.body.items.find((i: Body) => i.title === "db").id, how: "needs" })]);
    expect(arch.body.otherViews).toEqual(["designs"]);
    expect(arch.body.runs).toMatchObject({ projectId: id, checkedAt: null, servers: [] });
    expect(arch.body.runs.parts.map((x: Body) => `${x.name}:${x.state}`).sort()).toEqual(["api:unknown", "db:unknown"]);
    const designs = await get(`/api/projects/${id}/made-of?view=designs`);
    expect(designs.body.items.map((i: Body) => i.title)).toEqual(expect.arrayContaining(["Ink", "Paper"]));
    expect((await get(`/api/projects/${id}/made-of?view=data`)).status).toBe(404);
    // Reading again changes nothing, and the task log holds together.
    expect((await send(`/api/projects/${id}/scan`, "POST")).body).toMatchObject({ items: 2, retired: 0 });
    expect((await new TaskLog(db.pool).verify()).ok).toBe(true);
    const actions = (await db.pool.query("SELECT action FROM audit_event ORDER BY seq")).rows.map((x) => x.action);
    expect(actions).toEqual(expect.arrayContaining(["project.created", "view.scanned", "view.design_read"]));
  });

  it("New project: a view's keeper left out is who keeps its brand's design system (docs/plans/keepers.md); given, the owner's pick; null, no one", async () => {
    const nuvi = (await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage, personality) VALUES ('designer', 'Nuvi', 'live', 'You are.') RETURNING id`)).rows[0].id as string;
    const brand = (await db.pool.query(`INSERT INTO ${s}.brand (name, keeper_id) VALUES ('Photon', $1) RETURNING id`, [nuvi])).rows[0].id as string;
    const r = await create({ brandId: brand });
    expect(r.body.onboarding.keepers).toEqual({ architecture: null, designs: { agentId: nuvi, name: "Nuvi" } });
    const arch = await get(`/api/projects/${r.body.projectId}/made-of?view=architecture`);
    expect(arch.body.repos).toEqual([{ id: expect.any(String), fullName: "photon/scan", keeper: null, checkBy: "github", checkCmd: null }]);
    const again = await send("/api/projects", "POST", { connectionId: gh, repos: ["photon/other"], name: "Other", brandId: brand, keepers: { designs: null } });
    expect(again.body.onboarding.keepers.designs).toBe(null);
  });

  it("refuses a bad body, a repo in another project, a connection that isn't GitHub; old routes are gone", async () => {
    expect((await send("/api/projects", "POST", { connectionId: gh, repos: [], name: "X" })).body).toMatchObject({ error: "bad_input", field: "repos" });
    expect((await send("/api/projects", "POST", { connectionId: gh, repos: ["a/b"], name: "X", access: "admin" })).body).toMatchObject({ error: "bad_input", field: "access" });
    expect((await send("/api/projects", "POST", { connectionId: "00000000-0000-4000-8000-000000000000", repos: ["a/b"], name: "X" })).body).toMatchObject({ error: "not_github" });
    await create();
    expect((await create({ name: "Again" })).status).toBe(409);
    expect((await send("/api/projects/onboard", "POST", {})).status).toBe(404);
    expect((await get("/api/projects/00000000-0000-4000-8000-000000000000/views/architecture")).status).toBe(404);
    expect((await send("/api/projects", "POST", { connectionId: gh, repos: ["a/b"], name: "X" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await get("/api/projects/00000000-0000-4000-8000-000000000000", "crew_session=nope")).status).toBe(401);
  });

  it("Off: nobody reads it; raising the level picks onboarding up; only the owner, logged", async () => {
    const r = await create({ access: "off" });
    const id = r.body.projectId as string;
    expect(clones).toEqual([]);
    const ob = await get(`/api/projects/${id}/onboarding`);
    expect(ob.body.steps[0]).toMatchObject({ id: "clone", state: "todo", reason: expect.stringContaining("Off") });
    expect((await send(`/api/projects/${id}/scan`, "POST")).body).toMatchObject({ error: "access_off" });
    expect((await send(`/api/projects/${id}/access`, "PUT", { level: "work" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await send(`/api/projects/${id}/access`, "PUT", { level: "admin" })).status).toBe(400);
    const put = await send(`/api/projects/${id}/access`, "PUT", { level: "work" });
    expect(put.body).toMatchObject({ level: "work", by: "owner" });
    expect(put.body.pushRoles).toBeUndefined();
    await projects.settled(id);
    expect(clones).toEqual(["photon/scan"]);
    const log = (await db.pool.query("SELECT details FROM audit_event WHERE action = 'project.access' ORDER BY seq")).rows.map((x) => x.details);
    expect(log).toEqual([
      { projectId: id, from: "read", to: "off", via: "new_project" },
      { projectId: id, from: "off", to: "work", via: "project" },
    ]);
  });

  it("a failed clone says why; Retry picks it up", async () => {
    const r = await send("/api/projects", "POST", { connectionId: gh, repos: ["photon/broken"], name: "Broken" });
    await projects.settled(r.body.projectId);
    const ob = await get(`/api/projects/${r.body.projectId}/onboarding`);
    expect(ob.body.steps[0]).toMatchObject({ state: "failed", reason: "photon/broken: GitHub said no" });
    expect((await send(`/api/projects/${r.body.projectId}/onboarding/retry`, "POST")).status).toBe(200);
    await projects.settled(r.body.projectId);
    expect(clones).toEqual(["photon/broken", "photon/broken"]);
  });

  it("organise: renames and moves all at once; a repo never goes where the team may do more with it", async () => {
    const a = (await create()).body.projectId as string;
    const b = (await send("/api/projects", "POST", { connectionId: gh, repos: ["photon/other"], name: "Other", access: "work" })).body.projectId as string;
    await projects.settled(b);
    const brand = (await db.pool.query(`INSERT INTO ${s}.brand (name) VALUES ('Photon') RETURNING id`)).rows[0].id;
    const st = await get("/api/organise");
    expect(st.body.projects.map((p: Body) => `${p.name}:${p.access}:${p.repos.join(",")}`)).toEqual(["Other:work:photon/other", "Photon scan:read:photon/scan"]);
    const widen = await send("/api/organise", "POST", { moves: [{ repo: "photon/scan", to: b }], names: { [a]: "Renamed" } });
    expect(widen.status).toBe(409);
    expect(widen.body).toMatchObject({ error: "would_widen" });
    expect((await get(`/api/projects/${a}`)).body.name).toBe("Photon scan");
    const ok = await send("/api/organise", "POST", { moves: [{ repo: "photon/other", to: a }], names: { [a]: "Renamed" }, brands: { [a]: brand } });
    expect(ok.status).toBe(200);
    expect(ok.body.projects.find((p: Body) => p.id === a)).toMatchObject({ name: "Renamed", brandId: brand, repos: ["photon/scan", "photon/other"] });
    expect(ok.body.rereads.map((x: Body) => x.projectId).sort()).toEqual([a, b].sort());
  });

  it("create: a repo through another GitHub connection (a token for repos on other accounts) keeps that connection; a non-GitHub one or an unpicked repo is refused", async () => {
    const tok = (await db.pool.query(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES (gen_random_uuid(), 'github_token', 'github_token', 'GitHub token', 'v1.000000000000.x') RETURNING id`)).rows[0].id as string;
    knownGithub.add(tok);
    const ok = await send("/api/projects", "POST", { connectionId: gh, repos: ["photon/scan", "josue/topp3"], name: "Topp3", repoConnections: { "josue/topp3": tok } });
    expect(ok.status).toBe(201);
    await projects.settled(ok.body.projectId);
    const rows = (await db.pool.query(`SELECT full_name, connection_id FROM ${s}.repo WHERE project_id = $1 ORDER BY position`, [ok.body.projectId])).rows;
    expect(rows).toEqual([{ full_name: "photon/scan", connection_id: gh }, { full_name: "josue/topp3", connection_id: tok }]);
    expect((await send("/api/projects", "POST", { connectionId: gh, repos: ["photon/other"], name: "X", repoConnections: { "josue/elsewhere": tok } })).status).toBe(400);
    expect((await send("/api/projects", "POST", { connectionId: gh, repos: ["photon/other"], name: "X", repoConnections: { "photon/other": "00000000-0000-4000-8000-000000000000" } })).status).not.toBe(201);
  });

  it("organise: a new main project is made in the same save, and a project goes under it; a taken name is refused", async () => {
    const a = (await create()).body.projectId as string;
    const ok = await send("/api/organise", "POST", { newBrands: { "new-1": "Oldbox" }, brands: { [a]: "new-1" } });
    expect(ok.status).toBe(200);
    const made = ok.body.brands.find((b: Body) => b.name === "Oldbox");
    expect(made).toBeTruthy();
    expect(ok.body.projects.find((p: Body) => p.id === a).brandId).toBe(made.id);
    const again = await send("/api/organise", "POST", { newBrands: { "new-1": "oldbox" } });
    expect(again.status).toBe(400);
    expect((await send("/api/organise", "POST", { newBrands: { "x": "Bad key" } })).status).toBe(400);
  });

  it("organise: hide keeps a project whole and out of sight; only with no open work, and Off when it has repos; show again", async () => {
    const a = (await create()).body.projectId as string;
    const row = async () => (await get("/api/organise")).body.projects.find((p: Body) => p.id === a);
    expect(await row()).toMatchObject({ hidden: false, mayHide: expect.stringMatching(/reads its repos\. Turn it Off first/) });
    const refused = await send("/api/organise", "POST", { hidden: { [a]: true } });
    expect(refused.status).toBe(400);
    expect((await row()).hidden).toBe(false);
    expect((await send(`/api/projects/${a}/access`, "PUT", { level: "off" })).status).toBe(200);
    expect((await row()).mayHide).toBeNull();
    const hid = await send("/api/organise", "POST", { hidden: { [a]: true } });
    expect(hid.status).toBe(200);
    expect(hid.body.projects.find((p: Body) => p.id === a)).toMatchObject({ hidden: true });
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.repo WHERE project_id = $1`, [a])).rows[0].n).toBe(1);
    // Open work stops it.
    const b = (await db.pool.query(`INSERT INTO ${s}.project (name, key, access) VALUES ('Busy', 'BSY', 'off') RETURNING id`)).rows[0].id;
    await db.pool.query(`INSERT INTO ${s}.task (ref, project_id, n, title) VALUES ('BSY-1', $1, 1, 'Open')`, [b]);
    const busy = (await get("/api/organise")).body.projects.find((p: Body) => p.id === b);
    expect(busy.mayHide).toMatch(/has open work/);
    expect((await send("/api/organise", "POST", { hidden: { [b]: true } })).status).toBe(400);
    // Done, it may go.
    await db.pool.query(`UPDATE ${s}.task SET state = 'done', ended_at = now() WHERE ref = 'BSY-1'`);
    expect((await send("/api/organise", "POST", { hidden: { [b]: true } })).status).toBe(200);
    const shown = await send("/api/organise", "POST", { hidden: { [a]: false } });
    expect(shown.body.projects.find((p: Body) => p.id === a).hidden).toBe(false);
    expect((await send("/api/organise", "POST", { hidden: { [a]: "yes" } })).status).toBe(400);
  });

  it("library: Weemuu's own from code; a brand starts from it, comments, makes real; send back says when it comes", async () => {
    const weemuu = await get("/api/brands/weemuu/library");
    expect(weemuu.body).toMatchObject({ brand: { id: "weemuu", name: "Weemuu" }, readOnly: true });
    expect(weemuu.body.items.length).toBeGreaterThan(20);
    // The owner's Never rule first, and the page keeps the template's order (it sorts by createdAt).
    expect(weemuu.body.items[0]).toMatchObject({ id: "weemuu-rule-never", title: "Never", section: "rules" });
    const made = weemuu.body.items.map((i: Body) => i.createdAt as string);
    expect([...made].sort()).toEqual(made);
    expect(new Set(made).size).toBe(made.length);
    expect((await send(`/api/design-items/${weemuu.body.items[0].id}/real`, "POST")).status).toBe(409);
    const brand = (await db.pool.query(`INSERT INTO ${s}.brand (name) VALUES ('Photon') RETURNING id`)).rows[0].id;
    expect((await send(`/api/brands/${brand}/library/copy-template`, "POST")).body.copied).toBeGreaterThan(10);
    expect((await send(`/api/brands/${brand}/library/copy-template`, "POST")).body.copied).toBe(0);
    const lib = await get(`/api/brands/${brand}/library`);
    expect(lib.body.items.every((i: Body) => i.section !== "creatures" && i.origin === "template")).toBe(true);
    // The owner's rules and the space tokens come along (migration 119 lets those sections in).
    expect(lib.body.items.filter((i: Body) => i.section === "rules").map((i: Body) => i.title)).toContain("Never");
    expect(lib.body.items.some((i: Body) => i.section === "space" && i.title === "Corners")).toBe(true);
    const item = lib.body.items[0].id as string;
    expect((await send(`/api/design-items/${item}/comments`, "POST", { body: "Darker, @Duuni", mentions: [lead] })).status).toBe(201);
    expect((await get(`/api/design-items/${item}/comments`)).body).toMatchObject({ comments: [{ body: "Darker, @Duuni", mentions: [{ id: lead, name: "Duuni" }], done: {} }], sendBack: null, lead: null });
    const c = (await db.pool.query(`SELECT id FROM ${s}.comment`)).rows[0].id;
    // A template design has no maker: nothing to send it back to. One a Weemuu made goes back to it
    // as a comment item (part 6), which the owner can undo from Needs you.
    expect((await send(`/api/comments/${c}/send-back`, "POST")).status).toBe(409);
    await db.pool.query(`UPDATE ${s}.design_item SET by_agent_id = $2 WHERE id = $1`, [item, lead]);
    expect((await get(`/api/design-items/${item}/comments`)).body.sendBack).toMatchObject({ taskName: "Duuni" });
    const back = await send(`/api/comments/${c}/send-back`, "POST");
    expect(back.status).toBe(201);
    expect((await db.pool.query(`SELECT kind, state, agent_id, why FROM ${s}.item WHERE id = $1`, [back.body.itemId])).rows).toEqual([{ kind: "comment", state: "yes", agent_id: lead, why: "Darker, @Duuni" }]);
    expect((await get(`/api/design-items/${item}/comments`)).body.comments[0].done).toEqual({ sentBack: back.body.itemId });
    expect((await send(`/api/comments/${c}/task`, "POST")).status).toBe(501);
    expect((await send(`/api/design-items/${item}/real`, "POST")).body).toEqual({ state: "real" });
    expect((await get(`/api/design-items/${item}/picture`)).status).toBe(404);
    // Read the repo again: a project of the brand at Read or more.
    const pid = (await create({ brandId: brand })).body.projectId as string;
    const read = await send(`/api/brands/${brand}/library/read`, "POST");
    expect(read.body).toMatchObject({ skipped: [] });
    expect((await get(`/api/brands/${brand}/library`)).body.items.some((i: Body) => i.origin === "read" && i.title === "Ink")).toBe(true);
    expect((await get(`/api/projects/${pid}/made-of?view=designs`)).body.items.length).toBe((await get(`/api/brands/${brand}/library`)).body.items.length);
  });

  it("show: one read; Write it again runs the Tech Lead through the runner (kind describe, no tools) and keeps a fingerprint, not the facts", async () => {
    const id = (await create()).body.projectId as string;
    expect((await send(`/api/projects/${id}`, "PATCH", { about: "Listens to fish." })).body.about).toBe("Listens to fish.");
    const text = { what: "Photon scan listens to fish farms.", who: "Fish farmers.", how: ["It records sound.", "It finds lens."], parts: {}, words: [] };
    reply.stdout = `${JSON.stringify({ type: "result", subtype: "success", is_error: false, result: JSON.stringify(text) })}\n`;
    const post = await send(`/api/projects/${id}/description`, "POST");
    expect(post.status).toBe(202);
    expect(post.body.writing).toBe(true);
    await show.settled(id);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ kind: "describe", tools: [], mode: "plan", agent: { id: lead } });
    expect(runs[0]!.prompt).toContain("Reads fish sounds");
    const sh = await get(`/api/projects/${id}/show`);
    expect(sh.body).toMatchObject({ project: { id, about: "Listens to fish." }, status: { doing: [], waiting: { count: 0, first: null } }, description: { writing: false, error: null, description: { text, writer: { id: lead, name: "Duuni" } } } });
    const row = (await db.pool.query(`SELECT * FROM ${s}.project_description`)).rows[0];
    expect(row.fingerprint).toMatch(/^[0-9a-f]{32}$/);
    expect(Object.keys(row)).not.toContain("facts");
    // A paused Tech Lead says so.
    reply.result = { ...reply.result, status: "stopped", exitReason: "paused" };
    await send(`/api/projects/${id}/description`, "POST");
    await show.settled(id);
    expect((await get(`/api/projects/${id}/description`)).body.error).toContain("is paused");
  });

  it("show: the facts carry how it runs (the read's address and services, the owner's note) and the site's address", async () => {
    const id = (await create()).body.projectId as string;
    const site = { hosting: { host: "github_pages", name: "GitHub Pages", domain: "oldbox.no", branch: null, build: null, from: ["CNAME"], sure: false }, services: [{ name: "Google Fonts", what: "fonts" }] };
    await db.pool.query(`UPDATE ${s}.view SET site = $2, owner_note = 'GitHub Pages' WHERE project_id = $1 AND kind = 'architecture'`, [id, JSON.stringify(site)]);
    const f = await show.facts(id);
    expect(f.sites).toEqual([{ id: "w1", url: "https://oldbox.no" }]);
    expect(f.howItRuns).toContain("Published by GitHub Pages at oldbox.no");
    expect(f.howItRuns).toContain("Google Fonts (fonts)");
    expect(f.howItRuns).toContain('The owner says how it runs (their words are the truth): "GitHub Pages"');
    reply.stdout = `${JSON.stringify({ type: "result", subtype: "success", is_error: false, result: JSON.stringify({ what: "A site.", who: "Guests.", how: ["It shows the menu."], parts: {}, words: [] }) })}\n`;
    await send(`/api/projects/${id}/description`, "POST");
    await show.settled(id);
    expect(runs.at(-1)!.prompt).toContain("Published by GitHub Pages at oldbox.no");
  });

  it("show after a merge: About is written again when its facts changed, at most once a day; the stack page's addresses are its sites", async () => {
    const id = (await create()).body.projectId as string;
    const out = `${JSON.stringify({ type: "result", subtype: "success", is_error: false, result: JSON.stringify({ what: "A sky app.", who: "Photographers.", how: ["It shows the light."], parts: {}, words: [] }) })}\n`;
    reply.stdout = out;
    // Nothing written yet: the first merge writes it.
    expect(await show.refresh(id)).toBe(true);
    await show.settled(id);
    const describes = () => runs.filter((r) => r.kind === "describe").length;
    expect(describes()).toBe(1);
    expect((await db.pool.query(`SELECT trigger FROM ${s}.project_description WHERE project_id = $1`, [id])).rows[0].trigger).toBe("read");
    // The same facts: nothing to write. A new part, but written within the day: not yet.
    await db.pool.query(`UPDATE ${s}.project_description SET written_at = now() - interval '2 days' WHERE project_id = $1`, [id]);
    expect(await show.refresh(id)).toBe(false);
    await db.pool.query(`UPDATE ${s}.project_description SET written_at = now() WHERE project_id = $1`, [id]);
    await db.pool.query(`INSERT INTO ${s}.part (project_id, view, kind, title, facts, state, source_key) VALUES ($1, 'architecture', 'site', 'Sky view', $2, 'real', 'stack:sky view')`, [id, JSON.stringify([{ label: "Runs at", value: "Amplify, https://app.earnest.io" }])]);
    expect(await show.refresh(id)).toBe(false);
    await db.pool.query(`UPDATE ${s}.project_description SET written_at = now() - interval '2 days' WHERE project_id = $1`, [id]);
    expect(await show.refresh(id)).toBe(true);
    await show.settled(id);
    expect(describes()).toBe(2);
    expect((await show.facts(id)).sites).toEqual([{ id: "w1", url: "https://app.earnest.io" }]);
  });

  it("show: an answer outside the template gets one more try, told why; twice out says so plainly", async () => {
    const id = (await create()).body.projectId as string;
    const out = (o: unknown) => `${JSON.stringify({ type: "result", subtype: "success", is_error: false, result: JSON.stringify(o) })}\n`;
    const good = { what: "Photon scan listens to fish farms.", who: "Fish farmers.", how: ["It records sound."], parts: {}, words: [] };
    const long = { ...good, what: "One. Two. Three." };
    reply.queue = [out(long), out(good)];
    await send(`/api/projects/${id}/description`, "POST");
    await show.settled(id);
    expect(runs.filter((r) => r.kind === "describe")).toHaveLength(2);
    expect(runs.at(-1)!.prompt).toContain("Your last answer was refused: what is more than two sentences");
    expect((await get(`/api/projects/${id}/description`)).body).toMatchObject({ error: null, description: { text: good } });
    reply.queue = [out(long), out(long)];
    await send(`/api/projects/${id}/description`, "POST");
    await show.settled(id);
    expect(runs.filter((r) => r.kind === "describe")).toHaveLength(4);
    const err = (await get(`/api/projects/${id}/description`)).body.error as string;
    expect(err).toContain("couldn't write it in the short form twice");
    expect(err).not.toContain("template");
  });
  it("servers: linked by id, with checks and deploy folders; who may do what stays per agent", async () => {
    const id = (await create()).body.projectId as string;
    const srv = (await db.pool.query(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret, config) VALUES (gen_random_uuid(), 'server', 'ssh', 'earnest03', 'v1.000000000000.x', '{"host":"203.0.113.7","user":"weemuu","publicKey":"ssh-ed25519 AAAA"}') RETURNING id`)).rows[0].id;
    expect((await send(`/api/projects/${id}/servers`, "PUT", { servers: [{ connectionId: srv, checks: true, deployDirs: ["/srv/scan"] }] })).body).toMatchObject({ servers: [{ connection: { id: srv, label: "earnest03", config: { host: "203.0.113.7", user: "weemuu" } }, checks: true, deployDirs: ["/srv/scan"] }] });
    expect(JSON.stringify((await get(`/api/projects/${id}/servers`)).body)).not.toContain("publicKey");
    expect((await send(`/api/projects/${id}/servers`, "PUT", { servers: [{ connectionId: srv, deployDirs: ["relative"] }] })).status).toBe(400);
    const ob = await get(`/api/projects/${id}/onboarding`);
    expect(ob.body.steps.find((x: Body) => x.id === "servers").state).toBe("done");
  });
});

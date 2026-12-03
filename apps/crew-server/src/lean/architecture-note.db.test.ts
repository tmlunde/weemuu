// A static site from git, end to end over the lean tables (createApp, the one runner faked): the
// read alone says GitHub Pages at the CNAME's domain and the server steps aren't needed; the
// owner's note "GitHub Pages" starts one no-tools describe run by the architecture keeper (else the
// Tech Lead), whose checked answer Made of shows, asked once more on a bad answer, and the note
// alone when that fails too. The made-up site is "Ember Grill" on example.com.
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
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { createAccess } from "./access.ts";
import { createArchitectureNote, type ArchitectureNote } from "./architecture-note.ts";
import { createCompany } from "./company.ts";
import { createItems } from "./items.ts";
import { createLibrary } from "./library.ts";
import { createMadeOf } from "./made-of.ts";
import { leanOwnerHash } from "./owner.ts";
import { createProjectPeople } from "./people.ts";
import { projectRoutes } from "./project-routes.ts";
import { createLeanProjects, type LeanProjects } from "./projects.ts";
import { createShow } from "./show.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

function emberGrill(dir: string): string {
  mkdirSync(dir, { recursive: true });
  const put = (f: string, t: string) => writeFileSync(join(dir, f), t);
  put("index.html", '<title>Ember Grill</title><a href="https://tables.example.com/ember">Book</a><a href="https://order.example.com/ember">Takeaway</a><img src="hero.jpg">');
  put("menu.html", '<title>Menu</title><a href="index.html">Home</a><a href="https://tables.example.com/ember">Book</a>');
  put("CNAME", "grill.example.com\n");
  put("hero.jpg", "x");
  const git = (...a: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=T", "-c", "user.email=t@example.invalid", ...a], { stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git("add", ".");
  git("commit", "-q", "-m", "first");
  return dir;
}

const ANSWER = {
  explanation: "Ember Grill is a static site served by GitHub Pages at grill.example.com. Bookings and takeaway go to two outside services.",
  parts: [{ name: "index.html", what: "the front page" }, { name: "menu.html", what: "the menu" }],
  links: [{ from: "index.html", to: "tables.example.com", what: "table bookings" }],
  runs: { where: "GitHub Pages → grill.example.com (from main)", needsServer: false },
  questions: [],
};
const stream = (text: string) => `${JSON.stringify({ type: "result", result: text })}\n`;

describe.skipIf(!testDatabaseUrl)("tell Duuni how it runs (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let dir: string;
  let app: Running;
  let cookie: string;
  let projects: LeanProjects;
  let note: ArchitectureNote;
  let gh: string;
  let lead: string;
  let runs: RunSpec[];
  /** What each run answers, in turn; the last one again after that. */
  let answers: { result?: Partial<RunResult>; text: string }[];

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    dir = mkdtempSync(join(tmpdir(), "lean-arch-note-"));
    const repoDir = emberGrill(join(dir, "ember"));
    runs = [];
    answers = [{ text: JSON.stringify(ANSWER) }];
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    lead = (await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage, personality) VALUES ('tech_lead', 'Duuni', 'live', 'You are Duuni.') RETURNING id`)).rows[0].id;
    gh = (await db.pool.query(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES (gen_random_uuid(), 'github_token', 'github_token', 'GitHub', 'v1.000000000000.x') RETURNING id`)).rows[0].id;
    const access = createAccess({ pool: db.pool, schema: s });
    const madeOf = createMadeOf({ pool: db.pool, schema: s, access, withFiles: (d, f) => f(d) });
    const library = createLibrary({ pool: db.pool, schema: s, madeOf, items: createItems({ pool: db.pool, schema: s }) });
    projects = createLeanProjects({
      pool: db.pool,
      schema: s,
      access,
      clone: async () => ({ ok: true, dir: repoDir }),
      scan: async (pid) => {
        await madeOf.scan(pid);
        return { designFiles: 0 };
      },
      isGithub: async (id) => id === gh,
    });
    let n = 0;
    const runClaude = async (spec: RunSpec): Promise<RunResult> => {
      runs.push(spec);
      const a = answers[Math.min(n++, answers.length - 1)]!;
      const runId = (await db.pool.query(`INSERT INTO ${s}.run (agent_id, kind, status, ended_at, cost_usd, cost_known) VALUES ($1, $2, 'done', now(), 0.02, true) RETURNING id`, [spec.agent.id, spec.kind])).rows[0].id;
      (runClaude as unknown as { out: Map<string, string> }).out.set(runId, a.text);
      return { runId, status: "done", exitReason: "done", costUsd: 0.02, costKnown: true, tokensIn: 1, tokensOut: 1, sessionId: null, signedOut: false, ...a.result };
    };
    (runClaude as unknown as { out: Map<string, string> }).out = new Map();
    const log = { log: async (id: string, after = -1) => (after < 0 ? [{ seq: 0, ts: "", stream: "stdout" as const, chunk: stream((runClaude as unknown as { out: Map<string, string> }).out.get(id) ?? "") }] : []) };
    note = createArchitectureNote({ pool: db.pool, schema: s, access, runClaude, runs: log, model: "claude-test", timeoutMs: 10_000, withFiles: (d, f) => f(d) });
    const show = createShow({ pool: db.pool, schema: s, access, projects, model: "claude-test", timeoutMs: 10_000, runClaude: null, runs: null });
    const routes = projectRoutes({ projects, people: createProjectPeople({ pool: db.pool, schema: s }), madeOf, library, show, archNote: note, allowedOrigins: [ORIGIN] });
    app = await listen(createApp({ ownerPasswordHash: null, claim: null, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [ORIGIN], lean: { routes, ownerPasswordHash: leanOwnerHash(db.pool, s) } }));
    cookie = sessionCookie(await fetch(`${app.base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
    rmSync(dir, { recursive: true, force: true });
  });
  const get = async (path: string) => {
    const r = await fetch(`${app.base}${path}`, { headers: { cookie } });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };
  const put = async (path: string, body: unknown, origin = ORIGIN) => {
    const r = await fetch(`${app.base}${path}`, { method: "PUT", headers: { "content-type": "application/json", cookie, origin }, body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json().catch(() => null)) as Body };
  };
  const project = async () => {
    const r = await fetch(`${app.base}/api/projects`, { method: "POST", headers: { "content-type": "application/json", cookie, origin: ORIGIN }, body: JSON.stringify({ connectionId: gh, repos: ["example/ember-grill"], name: "Ember Grill" }) });
    const id = ((await r.json()) as Body).projectId as string;
    await projects.settled(id);
    return id;
  };
  const arch = async (id: string) => (await get(`/api/projects/${id}/made-of?view=architecture`)).body;

  it("the read alone: GitHub Pages at the CNAME's domain, the pages and outside services, and no server step waiting", async () => {
    const id = await project();
    await db.pool.query(`UPDATE ${s}.repo SET default_branch = 'main' WHERE project_id = $1`, [id]);
    const a = await arch(id);
    expect(a.site).toEqual({
      hosting: { host: "github_pages", name: "GitHub Pages", domain: "grill.example.com", branch: "main", build: null, from: ["CNAME"], sure: false },
      services: [{ name: "tables.example.com", what: "table booking" }, { name: "order.example.com", what: "online ordering" }],
    });
    expect(a.items.map((i: Body) => `${i.kind}:${i.title}`)).toEqual(["page:index.html", "page:menu.html"]);
    expect(a.note).toEqual({ text: null, at: null, explained: null, explaining: false, who: { id: lead, name: "Duuni" } });
    const ob = (await get(`/api/projects/${id}/onboarding`)).body;
    expect(ob.steps.map((x: Body) => `${x.id}:${x.state}:${x.reason}`)).toEqual(["clone:done:null", "scan:done:null", "servers:done:It runs from git: no server to link or map.", "server_map:done:It runs from git: no server to link or map."]);
    expect(runs).toEqual([]);
  });

  it("the owner's note starts one no-tools describe run by the Tech Lead; Made of shows the checked explanation, and runs read it", async () => {
    const id = await project();
    expect((await put(`/api/projects/${id}/architecture-note`, { note: "GitHub Pages" }, "http://evil.example")).status).toBe(403);
    const r = await put(`/api/projects/${id}/architecture-note`, { note: "  GitHub Pages  " });
    expect(r.status).toBe(202);
    expect(r.body).toMatchObject({ text: "GitHub Pages", explaining: true });
    await note.settled(id);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ kind: "describe", tools: [], mode: "plan", projectId: id, agent: { id: lead, personality: "You are Duuni." }, profile: { args: ["--tools", "", "--setting-sources", ""] } });
    expect(runs[0]!.prompt).toContain("<<<OWNER\nGitHub Pages\nOWNER>>>");
    expect(runs[0]!.prompt).toContain("CNAME\nhero.jpg\nindex.html\nmenu.html");
    const a = await arch(id);
    expect(a.note).toMatchObject({ text: "GitHub Pages", explaining: false, explained: { text: ANSWER.explanation, runs: ANSWER.runs, parts: ANSWER.parts, by: { id: lead, name: "Duuni" }, note: "GitHub Pages", fallback: null } });
    // Its cost is a run's like any other.
    expect((await db.pool.query(`SELECT kind, cost_usd::float AS cost FROM ${s}.run`)).rows).toEqual([{ kind: "describe", cost: 0.02 }]);
    // Every run in this project reads the note and the explanation.
    const co = await createCompany({ pool: db.pool, schema: s }).forRun(lead, id);
    expect(co.architecture).toContain('The owner says how it runs (their words are the truth): "GitHub Pages"');
    expect(co.architecture).toContain(`Duuni's explanation: ${ANSWER.explanation}`);
    // Clearing it clears the explanation; nothing runs.
    expect((await put(`/api/projects/${id}/architecture-note`, { note: "" })).body).toEqual({ text: null, at: null, explaining: false });
    expect((await arch(id)).note).toMatchObject({ text: null, at: null, explained: null, explaining: false });
    expect(runs).toHaveLength(1);
    expect((await db.pool.query("SELECT action FROM audit_event WHERE action LIKE 'view.note%' ORDER BY seq")).rows.map((x) => x.action)).toEqual(["view.noted", "view.note_cleared"]);
  });

  it("the architecture keeper explains when there is one; a bad answer is asked for once more", async () => {
    const id = await project();
    const tove = (await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('ops', 'Tove', 'live') RETURNING id`)).rows[0].id;
    await db.pool.query(`UPDATE ${s}.view SET keeper_id = $2 WHERE project_id = $1 AND kind = 'architecture'`, [id, tove]);
    answers = [{ text: "Sure! It's GitHub Pages." }, { text: JSON.stringify(ANSWER) }];
    await put(`/api/projects/${id}/architecture-note`, { note: "GitHub Pages" });
    await note.settled(id);
    expect(runs.map((r) => r.agent.id)).toEqual([tove, tove]);
    expect(runs[1]!.prompt).toContain("Your last answer wasn't valid JSON");
    expect((await arch(id)).note.explained).toMatchObject({ text: ANSWER.explanation, by: { name: "Tove" } });
  });

  it("never fails the page: two bad answers, a signed-out Claude or no one to ask leave the note alone", async () => {
    const id = await project();
    answers = [{ text: "no" }];
    await put(`/api/projects/${id}/architecture-note`, { note: "A Raspberry Pi in the office" });
    await note.settled(id);
    expect(runs).toHaveLength(2);
    expect((await arch(id)).note).toMatchObject({ text: "A Raspberry Pi in the office", explained: { text: null, fallback: "failed" } });
    answers = [{ text: "", result: { status: "failed", signedOut: true } }];
    await put(`/api/projects/${id}/architecture-note`, { note: "Vercel from main" });
    await note.settled(id);
    expect((await arch(id)).note.explained).toMatchObject({ text: null, fallback: "signed_out" });
    await db.pool.query(`UPDATE ${s}.agent SET paused_at = now(), paused_by = 'owner'`);
    await put(`/api/projects/${id}/architecture-note`, { note: "GitHub Pages" });
    await note.settled(id);
    expect((await arch(id)).note.explained).toMatchObject({ text: null, fallback: "no_team", by: null });
  });

  it("refuses a note that isn't text or is too long, and an unknown project", async () => {
    const id = await project();
    expect((await put(`/api/projects/${id}/architecture-note`, { note: 5 })).status).toBe(400);
    expect((await put(`/api/projects/${id}/architecture-note`, { note: "x".repeat(501) })).status).toBe(400);
    expect((await put("/api/projects/00000000-0000-4000-8000-000000000000/architecture-note", { note: "x" })).status).toBe(404);
    expect(runs).toEqual([]);
  });
});

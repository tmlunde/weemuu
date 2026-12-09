// Part 7 end to end through createApp, with a fake claude that calls Weemuu's agent tools with
// its run's own token: the owner makes a task at Work and starts it; the gate runs it through
// runClaude as a turn in the task's thread; the Weemuu submits a plan (a plan item), the owner
// OKs it, the Weemuu is resumed in its session and hands in; Weemuu pushes a weemuu/ branch and
// opens the pull request (a fake GitHub); at Ship the owner's yes merges, and the task is done:
// its thread is read-only and its Allow for a server has ended. An expired install says
// Reconnect GitHub. The tools refuse a stranger and a run that isn't on the task.
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { RequestListener } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { createLive } from "../chat/live.ts";
import type { CiState } from "../connections/github-app.ts";
import { GitHubError } from "../connections/github.ts";
import type { ConnectionView } from "../connections/store.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashPassword } from "../password.ts";
import { runIdentity } from "../runs/identify.ts";
import { runner } from "../runs/runner.ts";
import { leanSchema } from "../runs/schema.ts";
import { runStore } from "../runs/store.ts";
import { Secret } from "../secret.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, sessionCookie, type Running } from "../test-helpers.ts";
import { createLeanChats } from "./chats.ts";
import { createGate } from "./gate.ts";
import { itemRoutes } from "./item-routes.ts";
import { createItems } from "./items.ts";
import { leanOwnerHash } from "./owner.ts";
import { createShip, type ShipGitHub } from "./ship.ts";
import { taskToolRoutes } from "./task-tools.ts";
import { createWork } from "./work.ts";
import { workRoutes } from "./work-routes.ts";

const ORIGIN = "http://127.0.0.1:5173";
const PASSWORD = "the owner's password";
const COMMIT = "a".repeat(40);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;
// A claude that does what a Weemuu on a small task does: plan first, then hand in after the OK.
const FAKE = String.raw`
const fs = require("fs");
const argv = process.argv.slice(2);
const env = JSON.parse(fs.readFileSync(argv[argv.indexOf("--mcp-config") + 1], "utf8")).mcpServers.crew.env;
const sid = argv[(argv.indexOf("--session-id") + 1) || (argv.indexOf("--resume") + 1)];
let input = "";
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", async () => {
  const out = (m) => process.stdout.write(JSON.stringify(m) + "\n");
  const call = async (name, args) => (await fetch(env.CREW_URL + "/api/agent/tools/" + name, { method: "POST", headers: { authorization: "Bearer " + env.WEEMUU_RUN_TOKEN, "content-type": "application/json" }, body: JSON.stringify(args) })).json();
  let said = "Echo";
  if (/Your task|is yours at/.test(input)) said = "Plan: " + (await call("submit_plan", { summary: "Add last_seen and show it", steps: ["Add it to the query", "Show it on the page"] })).message;
  else if (/OK'd your plan/.test(input)) said = "Done: " + (await call("hand_in", { branch: "work", commit: "${COMMIT}", changed: "The site page shows when each post last sent.", howToCheck: "Open a site.", docs: "nothing to change" })).message;
  out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "a.ts" } }] } });
  out({ type: "result", subtype: "success", is_error: false, result: said, session_id: sid, total_cost_usd: 0 });
});
`;

let dir: string;
let bin: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "work-flow-"));
  bin = join(dir, "claude");
  await writeFile(`${bin}.js`, FAKE);
  await writeFile(bin, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} "$0.js" "$@"\n`);
  await chmod(bin, 0o755);
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe.skipIf(!testDatabaseUrl)("work, end to end (lean)", { timeout: 30_000 }, () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let app: Running;
  let cookie: string;
  let duuni: string;
  let project: string;
  let server: string;
  let github: { calls: string[]; expired: boolean; ci: CiState };
  let ship: ReturnType<typeof createShip>;
  let checkedHere: { on: boolean; started: string[] };

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, password_hash) VALUES (true, 'T', $1)`, [await hashPassword(PASSWORD, { cost: 1024 })]);
    duuni = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage, mode) VALUES ('builder', 'Duuni', 'live', 'manual') RETURNING id`)).rows[0]!.id;
    project = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('Photon Scan', 'PHS', 'ship') RETURNING id`)).rows[0]!.id;
    server = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES (gen_random_uuid(), 'server', 'ssh', 'earnest03', 'v1.000000000000.x') RETURNING id`)).rows[0]!.id;
    github = { calls: [], expired: false, ci: { state: "passed", failing: [], pending: [], count: 1 } };
    checkedHere = { on: false, started: [] };
    const conn = { id: "c1", kind: "github", provider: "github_app", label: "GitHub app (weemuu)", config: {} } as unknown as ConnectionView;
    let pr = { state: "open" as const, merged: false, draft: false, head: COMMIT, mergeCommit: null as string | null };
    const fakeGitHub: ShipGitHub = {
      connectionFor: async () => conn,
      writeToken: async () => {
        if (github.expired) throw new GitHubError("expired");
        return new Secret("t");
      },
      openPullRequest: async (_c, p) => (github.calls.push(`pr ${p.head} → ${p.base}`), { url: "https://github.com/tmlunde/crew-sandbox/pull/7", number: 7, existed: false }),
      pullRequest: async () => pr,
      ci: async () => github.ci,
      mergePullRequest: async (_c, repo, n, sha) => {
        github.calls.push(`merge ${repo}#${n} at ${sha.slice(0, 7)}`);
        pr = { ...pr, merged: true, state: "closed" as never, mergeCommit: "b".repeat(40) };
        return { mergeCommit: "b".repeat(40) };
      },
    };

    let handler: RequestListener = () => undefined;
    app = await listen((req, res) => handler(req, res));
    const base = app.base;
    const store = await runStore(db.pool, s);
    const live = createLive();
    const r = runner({ store, paused: async () => false, onSignedOut: () => undefined, authRefused: /x^/, bin, defaultModel: "fake", crewUrl: base, mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: dir });
    const work = createWork({ pool: db.pool, schema: s });
    // eslint-disable-next-line prefer-const
    let gate: ReturnType<typeof createGate>;
    // eslint-disable-next-line prefer-const
    let chats: ReturnType<typeof createLeanChats>;
    const items = createItems({ pool: db.pool, schema: s, resume: async (item, o) => (await gate.onAnswer(item, o), chats.resume(item, o)) });
    const workWithItems = createWork({ pool: db.pool, schema: s, items });
    chats = createLeanChats({ pool: db.pool, schema: s, runner: r, runs: store, live, timeoutMs: 10_000, tools: ["ask_agent"], items, runFor: (c, a) => gate.runFor(c, a) });
    ship = createShip({
      work: workWithItems,
      items,
      repoOf: async () => ({ repo: "tmlunde/crew-sandbox", shared: dir, defaultBranch: "main", noCi: false, ...(checkedHere.on ? { checkBy: "machine" as const, checkCmd: "pnpm test" } : {}) }),
      // Checks on this machine, faked: start only marks the latest hand-in's check running.
      checks: {
        start: async (ref, commit, command) => {
          checkedHere.started.push(`${ref} ${commit.slice(0, 7)} ${command}`);
          const check = { commit, command, state: "running" as const, startedAt: new Date().toISOString(), endedAt: null, code: null, tail: "" };
          await db.pool.query(`UPDATE ${s}.hand_in SET machine_check = $2 WHERE id = (SELECT h.id FROM ${s}.hand_in h JOIN ${s}.task t ON t.id = h.task_id WHERE t.ref = $1 ORDER BY h.created_at DESC LIMIT 1)`, [ref, JSON.stringify(check)]);
          return check;
        },
      },
      copyDir: () => dir,
      keepDir: () => dir,
      github: fakeGitHub,
      takeIn: async (o) => ({ ok: true, handIn: { branch: o.branch, commit: o.commit, base: "c".repeat(40), files: [{ path: "src/site.ts", added: 12, removed: 3 }], moreFiles: false, repo: dir } }),
      pushBranch: async (o) => (github.calls.push(`push ${o.commit.slice(0, 7)} → ${o.branch}`), { ok: true, already: false }),
    });
    gate = createGate({ pool: db.pool, schema: s, work, chats, workspace: async () => ({ cwd: dir, profile: { args: ["--include-partial-messages"] }, repo: "tmlunde/crew-sandbox" }), merge: async (t) => void (await ship.merge(t)) });
    const identify = runIdentity(store);
    handler = createApp({
      ownerPasswordHash: null,
      claim: null,
      sessions: createSessionStore(),
      cookieSecure: false,
      allowedOrigins: [ORIGIN],
      lean: {
        routes: [
          ...workRoutes({ work, gate, ship, items, itemsOf: async (ref) => (await db.pool.query<{ id: string }>(`SELECT id FROM ${s}.item WHERE task_ref = $1 ORDER BY created_at`, [ref])).rows.length ? Promise.all((await db.pool.query<{ id: string }>(`SELECT id FROM ${s}.item WHERE task_ref = $1 ORDER BY created_at`, [ref])).rows.map((x) => items.get(x.id))) : [], team: async () => [{ id: duuni, name: "Duuni", role: "builder", roleWord: "Builder" }], projects: async () => [{ id: project, name: "Photon Scan", access: "ship" }], month: async () => ({ runs: 0, usd: 0 }), allowedOrigins: [ORIGIN] }),
          ...itemRoutes({ items, allowedOrigins: [ORIGIN] }),
        ],
        agentRoutes: taskToolRoutes({
          identify,
          work: workWithItems,
          ship,
          items,
          runContext: async (runId) => (await db.pool.query(`SELECT r.chat_id AS "chatId", c.task_ref AS "taskRef", c.project_id AS "projectId" FROM ${s}.run r LEFT JOIN ${s}.chat c ON c.id = r.chat_id WHERE r.id = $1`, [runId])).rows[0],
          agentName: async () => "Duuni",
        }),
        ownerPasswordHash: leanOwnerHash(db.pool, s),
      },
    });
    cookie = sessionCookie(await fetch(`${base}/api/session`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify({ password: PASSWORD }) }));
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });

  const get = async (path: string) => {
    const r = await fetch(`${app.base}${path}`, { headers: { cookie } });
    return { status: r.status, body: (await r.json()) as Body };
  };
  const post = async (path: string, body?: unknown) => {
    const r = await fetch(`${app.base}${path}`, { method: "POST", headers: { "content-type": "application/json", cookie, origin: ORIGIN }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json()) as Body };
  };
  const until = async <T>(f: () => Promise<T | null | undefined | false>, what: string): Promise<T> => {
    for (let i = 0; i < 200; i++) {
      const v = await f();
      if (v) return v;
      await new Promise((r) => setTimeout(r, 50));
    }
    await dump();
    throw new Error(`timed out waiting for ${what}`);
  };
  const dump = async () => console.error("DUMP", JSON.stringify((await db.pool.query(`SELECT author, kind, body FROM ${s}.message ORDER BY created_at`)).rows), JSON.stringify((await db.pool.query(`SELECT kind, status, exit_reason FROM ${s}.run`)).rows));
  const openItem = (kind: string) => until(async () => (await get("/api/items")).body.open.find((i: Body) => i.kind === kind) as Body | undefined, kind);
  const idle = () => until(async () => !(await db.pool.query(`SELECT 1 FROM ${s}.run WHERE status = 'running'`)).rowCount, "runs to end");

  it("a task from Work to merged: plan, OK, hand-in, push and pull request, Ship yes, done", async () => {
    const made = await post("/api/tasks", { projectId: project, title: "Show which posts are sending", goal: "On the site page.", agentId: duuni, start: true });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ ref: "PHS-1", task: { name: "PHS-1", stage: "working", agent: "Duuni" } });
    // Duuni plans first: one plan item, in the task's thread.
    const plan = await openItem("plan");
    expect(plan).toMatchObject({ taskRef: "PHS-1", chatId: made.body.chatId, payload: { steps: ["Add it to the query", "Show it on the page"] } });
    await idle();
    const run = (await db.pool.query(`SELECT kind, task_id, chat_id, session_id FROM ${s}.run ORDER BY started_at LIMIT 1`)).rows[0];
    expect(run).toMatchObject({ kind: "task", chat_id: made.body.chatId });
    // The record: the plan waits for the OK, as a card.
    const rec = await get("/api/names/PHS-1");
    expect(rec.body).toMatchObject({ kind: "task", name: "PHS-1", task: { task: { stage: "working" } }, lean: { state: "doing", plan: { revision: 1, state: "open" } } });
    expect(rec.body.lean.items.map((i: Body) => i.kind)).toEqual(["plan"]);
    // The @ list finds it by its ref.
    expect((await get("/api/names/records?q=phs")).body).toEqual({ records: [{ name: "PHS-1", title: made.body.task.title }] });
    expect((await get(`/api/names/records?q=${"x".repeat(61)}`)).status).toBe(400);
    // OK: Duuni goes on in its own session and hands in; Weemuu pushes and opens the PR.
    expect((await post(`/api/items/${plan.id}/answer`, { choice: "yes" })).status).toBe(200);
    const shipItem = await openItem("ship");
    await idle();
    const runs = (await db.pool.query(`SELECT kind, session_id FROM ${s}.run ORDER BY started_at`)).rows;
    expect(runs).toHaveLength(2);
    expect(runs[1]).toMatchObject({ kind: "task", session_id: runs[0].session_id });
    expect(github.calls).toEqual(["push aaaaaaa → weemuu/duuni/phs-1", "pr weemuu/duuni/phs-1 → main"]);
    expect(shipItem).toMatchObject({ title: "Duuni handed in PHS-1: Show which posts are sending", payload: { branch: "work", files: [{ path: "src/site.ts", added: 12, removed: 3 }], pr: { number: 7, url: "https://github.com/tmlunde/crew-sandbox/pull/7" }, pushedBranch: "weemuu/duuni/phs-1", level: "ship", report: { docs: "nothing to change" } } });
    expect((await get("/api/names/PHS-1")).body).toMatchObject({ task: { task: { stage: "review" }, handIn: { pr: { number: 7 }, pushTo: "weemuu/duuni/phs-1" } } });
    // An Allow on a server for this task, to see it end with the task.
    await db.pool.query(`INSERT INTO ${s}."grant" (connection_id, agent_id, level, scope) VALUES ($1, $2, 'write', 'PHS-1')`, [server, duuni]);
    // Ship yes: Weemuu merges, and the task is done.
    expect((await post(`/api/items/${shipItem.id}/answer`, { choice: "yes" })).status).toBe(200);
    await until(async () => (await get("/api/names/PHS-1")).body.lean.state === "done", "done");
    expect(github.calls.at(-1)).toBe("merge tmlunde/crew-sandbox#7 at aaaaaaa");
    expect((await db.pool.query(`SELECT closed_at IS NOT NULL AS c FROM ${s}.chat WHERE id = $1`, [made.body.chatId])).rows[0].c).toBe(true);
    expect((await db.pool.query(`SELECT ended_at IS NOT NULL AS e FROM ${s}."grant" WHERE scope = 'PHS-1'`)).rows[0].e).toBe(true);
    // Work lists it finished.
    const w = await get("/api/work");
    expect(w.body.done.map((t: Body) => t.name)).toEqual(["PHS-1"]);
  });

  it("CI still running at the Ship yes: Weemuu waits, then the merge sweep merges once it passes (WEEM-1)", async () => {
    github.ci = { state: "pending", failing: [], pending: ["a11y"], count: 2 };
    const made = await post("/api/tasks", { projectId: project, title: "Fix the preview", agentId: duuni, start: true });
    const plan = await openItem("plan");
    await idle();
    expect((await post(`/api/items/${plan.id}/answer`, { choice: "yes" })).status).toBe(200);
    const shipItem = await openItem("ship");
    await idle();
    expect((await post(`/api/items/${shipItem.id}/answer`, { choice: "yes" })).status).toBe(200);
    const waiting = await until(async () => {
      const b = (await get(`/api/names/${made.body.ref}`)).body;
      return b.lean.failed?.code === "ci_pending" ? b : undefined;
    }, "waiting for CI");
    expect(waiting.lean).toMatchObject({ state: "review", failed: { code: "ci_pending", reason: "Waiting for CI on crew-sandbox#7: a11y. Weemuu merges as soon as it passes.", tries: 1 } });
    // Still running: the sweep tries again, and the log doesn't get a line a minute.
    expect(await ship.sweepMerges()).toEqual({ tried: [made.body.ref], errors: [] });
    const lines = async () => (await db.pool.query(`SELECT count(*)::int AS n FROM audit_event WHERE action = 'task.github' AND summary LIKE '%merge%'`)).rows[0].n as number;
    expect(await lines()).toBe(1);
    expect((await get(`/api/names/${made.body.ref}`)).body.lean.failed).toMatchObject({ code: "ci_pending", tries: 2 });
    // CI passes: the next sweep merges, and the task is done.
    github.ci = { state: "passed", failing: [], pending: [], count: 2 };
    expect(await ship.sweepMerges()).toEqual({ tried: [made.body.ref], errors: [] });
    expect((await get(`/api/names/${made.body.ref}`)).body.lean.state).toBe("done");
    expect(github.calls.at(-1)).toBe("merge tmlunde/crew-sandbox#7 at aaaaaaa");
    expect(await ship.sweepMerges()).toEqual({ tried: [], errors: [] });
  });

  it("checked on this machine: the check starts at the push, GitHub's CI doesn't count, and the sweep merges once it passed (part 3)", async () => {
    checkedHere.on = true;
    github.ci = { state: "failed", failing: ["check"], pending: [], count: 1 };
    const made = await post("/api/tasks", { projectId: project, title: "Out of CI minutes", agentId: duuni, start: true });
    const plan = await openItem("plan");
    await idle();
    expect((await post(`/api/items/${plan.id}/answer`, { choice: "yes" })).status).toBe(200);
    const shipItem = await openItem("ship");
    await idle();
    expect(checkedHere.started).toEqual([`${made.body.ref} aaaaaaa pnpm test`]);
    expect((await post(`/api/items/${shipItem.id}/answer`, { choice: "yes" })).status).toBe(200);
    const waiting = await until(async () => {
      const b = (await get(`/api/names/${made.body.ref}`)).body;
      return b.lean.failed?.code === "check_running" ? b : undefined;
    }, "checking here");
    expect(waiting.lean.failed.reason).toBe("Weemuu is checking crew-sandbox#7 on this machine: pnpm test. It merges as soon as the check passes.");
    expect(waiting.task.task.shipping).toBe(true);
    // The check passes: the next sweep merges, though GitHub's CI failed.
    await db.pool.query(`UPDATE ${s}.hand_in SET machine_check = machine_check || '{"state": "passed", "code": 0}'::jsonb`);
    expect((await ship.sweepMerges()).errors).toEqual([]);
    expect((await get(`/api/names/${made.body.ref}`)).body.lean.state).toBe("done");
    expect(github.calls.at(-1)).toBe("merge tmlunde/crew-sandbox#7 at aaaaaaa");
  });

  it("checked on this machine and the check failed: Weemuu doesn't merge, and doesn't try again", async () => {
    checkedHere.on = true;
    const made = await post("/api/tasks", { projectId: project, title: "A failing check", agentId: duuni, start: true });
    const plan = await openItem("plan");
    await idle();
    expect((await post(`/api/items/${plan.id}/answer`, { choice: "yes" })).status).toBe(200);
    const shipItem = await openItem("ship");
    await idle();
    await db.pool.query(`UPDATE ${s}.hand_in SET machine_check = machine_check || '{"state": "failed", "code": 1}'::jsonb`);
    expect((await post(`/api/items/${shipItem.id}/answer`, { choice: "yes" })).status).toBe(200);
    await until(async () => (await get(`/api/names/${made.body.ref}`)).body.lean.failed?.code === "check_failed", "check failed");
    expect(await ship.sweepMerges()).toEqual({ tried: [], errors: [] });
    expect(github.calls.some((c) => c.startsWith("merge"))).toBe(false);
  });

  it("an expired GitHub install: the hand-in says Reconnect GitHub, and Try again pushes once it's fixed", async () => {
    github.expired = true;
    const made = await post("/api/tasks", { projectId: project, title: "x", agentId: duuni, start: true });
    const plan = await openItem("plan");
    await idle();
    await post(`/api/items/${plan.id}/answer`, { choice: "yes" });
    // Not pushed: no Ship card, but why, with Push again.
    const why = await openItem("question");
    expect(why).toMatchObject({ title: `Weemuu couldn't push ${made.body.ref} yet, so it isn't ready to ship`, payload: { options: ["Push again", "Leave it for now"], pushFailed: true } });
    await idle();
    const rec = (await get(`/api/names/${made.body.ref}`)).body;
    expect(rec.lean.failed).toMatchObject({ code: "reconnect", reason: "GitHub says the install of GitHub app (weemuu) isn't valid any more. Reconnect GitHub in Connections." });
    expect(github.calls).toEqual([]);
    github.expired = false;
    expect((await post(`/api/tasks/${made.body.ref}/push`)).status).toBe(200);
    expect((await get(`/api/names/${made.body.ref}`)).body.lean.failed).toBeNull();
    expect(github.calls).toEqual(["push aaaaaaa → weemuu/duuni/phs-1", "pr weemuu/duuni/phs-1 → main"]);
    // Pushed: now the Ship card.
    await openItem("ship");
  });

  it("the tools: a stranger is refused unread; a run not on a task can't act on one; the gate's checks", async () => {
    const r = await fetch(`${app.base}/api/agent/tools/submit_plan`, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer nope" }, body: "{}" });
    expect(r.status).toBe(401);
    // A paused Weemuu doesn't start.
    await db.pool.query(`UPDATE ${s}.agent SET paused_at = now(), paused_by = 'owner' WHERE id = $1`, [duuni]);
    const made = await post("/api/tasks", { projectId: project, title: "x", agentId: duuni });
    const start = await post(`/api/tasks/${made.body.ref}/start`);
    expect(start).toMatchObject({ status: 409, body: { message: "Duuni is paused." } });
    expect((await get(`/api/names/${made.body.ref}`)).body.lean.startProblems).toEqual(["Duuni is paused."]);
    // Dropped by the owner: its thread closes.
    expect((await post(`/api/tasks/${made.body.ref}/state`, { state: "dropped" })).body.task.stage).toBe("dropped");
    // The old work routes are gone.
    expect((await get("/api/next-up")).status).toBe(404);
    expect((await post("/api/work-items/PHS-1/rank", {})).status).toBe(404);
  });
});

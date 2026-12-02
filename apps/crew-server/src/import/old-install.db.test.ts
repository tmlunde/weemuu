// The one-time import (import/old-install.ts) over a small fake old install: the old crew tables
// (made by migrations 001–087 in the test schema) with a few rows, and a fake Paperclip schema
// beside it with the tables the import reads. Nothing here reaches a real install.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createExample } from "../lean/example.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { IMPORT_ACTION, ImportError, importOldInstall, reportLines } from "./old-install.ts";

const CO = "11111111-1111-4111-8111-111111111111";
const DUUNI = "22222222-2222-4222-8222-222222222222";
const SOL = "33333333-3333-4333-8333-333333333333";
const GONE = "44444444-4444-4444-8444-444444444444";
const STRANGER = "55555555-5555-4555-8555-555555555555";
const PC_PROJECT = "66666666-6666-4666-8666-666666666666";
const ISSUE = "77777777-7777-4777-8777-777777777777";
const CONN = "88888888-8888-4888-8888-888888888888";
const SERVER = "99999999-9999-4999-8999-999999999999";
const WORK_ITEM = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SEALED = "v1.000000000001.c2VhbGVk";
const MSG = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe.skipIf(!testDatabaseUrl)("importing an old install", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let pcs: string;
  const now = () => new Date("2026-12-01T12:00:00Z");
  const run = (dryRun: boolean, withPaperclip = true) => importOldInstall({ crew: db.pool, paperclip: withPaperclip ? { pool: db.pool, schema: pcs } : null, dryRun, now });
  const rows = async (sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows;
  const leanCount = async (t: string) => (await rows(`SELECT count(*)::int AS n FROM ${s}.${t === "grant" ? '"grant"' : t}`))[0].n as number;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    pcs = `${db.schema}_pc`;
    const q = (sql: string, args: unknown[] = []) => db.pool.query(sql, args);
    // Paperclip's side, just the columns the import reads.
    await q(`CREATE SCHEMA ${pcs}`);
    await q(`CREATE TABLE ${pcs}.companies (id uuid PRIMARY KEY, name text, description text)`);
    await q(`CREATE TABLE ${pcs}.agents (id uuid PRIMARY KEY, company_id uuid, name text, role text, status text, adapter_config jsonb, pause_reason text, paused_at timestamptz, created_at timestamptz, updated_at timestamptz)`);
    await q(`CREATE TABLE ${pcs}.heartbeat_runs (id uuid PRIMARY KEY, company_id uuid, agent_id uuid, status text, started_at timestamptz, finished_at timestamptz, created_at timestamptz, usage_json jsonb, result_json jsonb, session_id_after text, exit_code int, error text)`);
    await q(`CREATE TABLE ${pcs}.issues (id uuid PRIMARY KEY, company_id uuid, project_id uuid, title text, description text, status text, assignee_agent_id uuid, created_by_agent_id uuid, created_at timestamptz, updated_at timestamptz, completed_at timestamptz, cancelled_at timestamptz)`);
    await q(`CREATE TABLE ${pcs}.approvals (id uuid PRIMARY KEY, company_id uuid)`);
    await q(`INSERT INTO ${pcs}.companies VALUES ($1, 'Photon team', 'Albums from old prints')`, [CO]);
    const t0 = "2026-11-01T10:00:00Z";
    await q(`INSERT INTO ${pcs}.agents VALUES ($1, $4, 'Duuni', 'engineer', 'idle', '{"model":"claude-opus-5-5"}', null, null, $5, $5), ($2, $4, 'Sol', 'designer', 'paused', '{}', 'owner paused', $5, $5, $5), ($3, $4, 'Ole', 'engineer', 'terminated', '{}', null, null, $5, $5)`, [DUUNI, SOL, GONE, CO, t0]);
    await q(`INSERT INTO ${pcs}.agents VALUES ($1, '00000000-0000-4000-8000-000000000000', 'Elsewhere', 'engineer', 'idle', '{}', null, null, $2, $2)`, [STRANGER, t0]);
    await q(
      `INSERT INTO ${pcs}.heartbeat_runs VALUES (gen_random_uuid(), $1, $2, 'succeeded', $3, '2026-11-01T10:05:00Z', $3, '{"costUsd":0.42,"inputTokens":1000,"outputTokens":200}', '{}', 'sess-1', 0, null),
       (gen_random_uuid(), $1, $2, 'running', $3, null, $3, '{}', '{}', null, null, null),
       (gen_random_uuid(), $1, $4, 'failed', $3, '2026-11-01T10:01:00Z', $3, '{}', '{"total_cost_usd":0.1}', null, 1, 'boom')`,
      [CO, DUUNI, t0, STRANGER],
    );
    await q(`INSERT INTO ${pcs}.issues VALUES ($1, $2, $3, 'Fix the upload', 'Uploads fail at night', 'in_progress', $4, null, $5, $5, null, null)`, [ISSUE, CO, PC_PROJECT, DUUNI, t0]);
    await q(`INSERT INTO ${pcs}.approvals VALUES (gen_random_uuid(), $1)`, [CO]);

    // Weemuu's own old tables.
    await q(`INSERT INTO settings (key, value) VALUES ('instance', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [
      JSON.stringify({ companyId: CO, publicUrl: "https://team.example.com", ownerPasswordHash: "scrypt:1:2:3:salt:hash", ownerName: "Kari", ownerRole: "Founder", setupProgress: { claim: { doneAt: t0 }, address: { doneAt: t0, value: "https://team.example.com" }, telegram: { doneAt: t0 } } }),
    ]);
    await q(`INSERT INTO hire (id, company_id, role_id, agent_id, name, personality, model, stage, created_at, updated_at) VALUES (gen_random_uuid(), $1, 'tech_lead', $2, 'Duuni', 'Calm and exact.', 'claude-opus-5-5', 'live', $5, $5), (gen_random_uuid(), $1, 'designer', $3, 'Sol', 'Warm.', 'haiku', 'live', $5, $5), (gen_random_uuid(), $1, 'builder', $4, 'Ole', 'Quick.', 'haiku', 'let_go', $5, $5)`, [CO, DUUNI, SOL, GONE, t0]);
    await q(`INSERT INTO agent_face (company_id, agent_id, colour, ears) VALUES ($1, $2, '#8E3A86', 'long')`, [CO, SOL]);
    await q(`INSERT INTO agent_hand (company_id, agent_id, informal, bounce) VALUES ($1, $2, 55, 15)`, [CO, SOL]);
    await q(`INSERT INTO agent_freedom (company_id, agent_id, freedom) VALUES ($1, $2, 'free')`, [CO, DUUNI]);
    await q(`INSERT INTO brand (company_id, id, name) VALUES ($1, 'photon', 'Photon')`, [CO]);
    await q(`INSERT INTO project (company_id, id, brand_id, name, about, paperclip_project_id, read_allowed_at, key) VALUES ($1, 'scan', 'photon', 'Photon Scan', 'Photo kiosks', $2, $3, 'PHO'), ($1, 'quiet', 'photon', 'Quiet', null, null, null, 'QUI')`, [CO, PC_PROJECT, t0]);
    await q(`INSERT INTO connection (id, kind, provider, label, config, sealed, status, secret_hint) VALUES ($1, 'github', 'github_app', 'GitHub app (weemuu-a1)', '{"appId":42}', $3, 'ok', 'abcd'), ($2, 'server', 'ssh', 'photon01', '{"host":"photon01"}', $3, 'ok', null)`, [CONN, SERVER, SEALED]);
    await q(`INSERT INTO connection_role (connection_id, role, level) VALUES ($1, 'tech_lead', 'write'), ($2, 'ops', 'read')`, [CONN, SERVER]);
    await q(`INSERT INTO connection_repo (connection_id, repo, work_allowed_at, work_allowed_by) VALUES ($1, 'photon/scan', $2, 'owner')`, [CONN, t0]);
    await q(`INSERT INTO project_repo (company_id, project_id, position, connection_id, repo, default_branch, dir, cloned_at) VALUES ($1, 'scan', 0, $2, 'photon/scan', 'main', '/data/repos/photon/scan', now())`, [CO, CONN]);
    await q(`INSERT INTO project_server (company_id, project_id, connection_id, checks, deploy_dirs) VALUES ($1, 'scan', $2, true, '["/srv/scan"]')`, [CO, SERVER]);
    await q(`INSERT INTO memory_note (company_id, scope, scope_id, text, by_type, by_id, state) VALUES ($1, 'agent', $2, 'Kari likes short answers.', 'owner', 'owner', 'kept'), ($1, 'project', 'scan', 'The posts sleep at night.', 'owner', 'owner', 'kept')`, [CO, DUUNI]);
    await q(`INSERT INTO chat_message (id, company_id, agent_id, sender, text, created_at) VALUES ($4, $1, $2, 'owner', 'Hi Duuni', $3), (gen_random_uuid(), $1, $2, 'agent', 'Hi Kari', $3)`, [CO, DUUNI, t0, MSG]);
    await q(`INSERT INTO work_item (id, company_id, project_id, lead_agent_id, title, result, why, path, phase, origin, owner_message_id) VALUES ($1, $2, 'scan', $3, 'Upload health per post', 'A health line per post', 'Posts go quiet', 'full', 'build', 'owner', $4)`, [WORK_ITEM, CO, DUUNI, MSG]);
    await q(`INSERT INTO work_name (company_id, key, number, work_item_id) VALUES ($1, 'PHO', 21, $2)`, [CO, WORK_ITEM]);
    await q(`INSERT INTO work_name (company_id, key, number, issue_id) VALUES ($1, 'PHO', 23, $2), ($1, 'WEE', 1, 'no-such-issue')`, [CO, ISSUE]);
    // A plan on crew-sandbox: no project, so no lean task.
    const sandboxPlan = (await q(`INSERT INTO plan (company_id, lead_agent_id, goal, summary, steps, done_when, cost_cap_usd, branch, status) VALUES ($1, $2, 'Say hello in crew-sandbox', 'x', '[{"id":"s1"}]', '["It says hello"]', 1, 'plan/x', 'proposed') RETURNING id`, [CO, DUUNI])).rows[0].id;
    await q(`INSERT INTO work_name (company_id, key, number, plan_id) VALUES ($1, 'WEE', 2, $2)`, [CO, sandboxPlan]);
    await q(`INSERT INTO chat_message (id, company_id, agent_id, project_id, sender, text, created_at) VALUES (gen_random_uuid(), $1, $2, 'scan', 'owner', 'How do the posts upload?', $3)`, [CO, DUUNI, t0]);
    await q(`INSERT INTO inbox_item (id, kind, agent_id, title, why, status, company_id) VALUES (gen_random_uuid(), 'proposal', $1, 'Add a hello script', 'x', 'waiting', $2)`, [DUUNI, CO]);
  });
  afterEach(async () => {
    await db.pool.query(`DROP SCHEMA IF EXISTS ${pcs} CASCADE`);
    await db.drop();
  });

  it("a dry run writes nothing, and says per table what it would write and what it skips, with why", async () => {
    const r = await run(true);
    expect(r.dryRun).toBe(true);
    expect(r.counts).toMatchObject({ owner: 1, brand: 1, project: 2, connection: 2, repo: 1, project_server: 1, grant: 1, agent: 3, memory_note: 1, run: 2, task: 2, chat: 2, chat_member: 2, message: 3 });
    for (const t of ["owner", "agent", "project", "task", "chat", "connection", "run"]) expect(await leanCount(t), t).toBe(0);
    expect((await rows("SELECT 1 FROM audit_event WHERE action = $1", [IMPORT_ACTION])).length).toBe(0);
    const why = Object.fromEntries(r.skipped.map((x) => [x.what, x]));
    expect(why["inbox_item (open asks)"]).toMatchObject({ n: 1 });
    expect(why["approvals"]).toMatchObject({ n: 1 });
    expect(why["agent_freedom"]).toMatchObject({ n: 1 });
    expect(why["connection_role on servers"]).toMatchObject({ n: 1 });
    expect(why["memory_note"]).toMatchObject({ n: 1 });
    expect(why["heartbeat_runs"]).toMatchObject({ n: 1, why: "its agent wasn't imported" });
    expect(r.skipped.filter((x) => x.what === "work_name (a task's name)").map((x) => x.why).sort()).toEqual(["no project (crew-sandbox work); a lean task is in a project, or a trial", "the work it named is gone"]);
    expect(reportLines(r).join("\n")).toContain("Dry run: nothing was written.");
  });

  it("writes the lean schema: the owner can sign in, Weemuus keep their ids and stay careful, projects keep their level", async () => {
    await run(false);
    const [owner] = await rows(`SELECT name, role, password_hash, public_url, team_name, onboarding FROM ${s}.owner`);
    expect(owner).toMatchObject({ name: "Kari", role: "Founder", password_hash: "scrypt:1:2:3:salt:hash", public_url: "https://team.example.com", team_name: "Photon team" });
    expect(Object.keys(owner.onboarding).sort()).toEqual(["account", "address", "telegram"]);

    const agents = await rows(`SELECT id, role, name, stage, mode, sandbox, model, face, hand, paused_by, left_at IS NOT NULL AS left FROM ${s}.agent ORDER BY name`);
    expect(agents.map((a) => [a.name, a.role, a.stage, a.mode, a.sandbox, a.left])).toEqual([
      ["Duuni", "tech_lead", "live", "manual", true, false],
      ["Ole", "builder", "gone", "manual", true, true],
      ["Sol", "designer", "live", "manual", true, false],
    ]);
    expect(agents.find((a) => a.name === "Duuni")).toMatchObject({ id: DUUNI, model: "claude-opus-5-5" });
    expect(agents.find((a) => a.name === "Sol")).toMatchObject({ id: SOL, face: { colour: "#8E3A86", ears: "long" }, hand: { informal: 55, bounce: 15 }, paused_by: "owner" });
    expect(agents.some((a) => a.id === STRANGER)).toBe(false);

    const projects = await rows(`SELECT p.name, p.key, p.access, p.access_by, b.name AS brand FROM ${s}.project p LEFT JOIN ${s}.brand b ON b.id = p.brand_id ORDER BY p.name`);
    expect(projects).toEqual([
      { name: "Photon Scan", key: "PHO", access: "work", access_by: "owner", brand: "Photon" },
      { name: "Quiet", key: "QUI", access: "off", access_by: "owner", brand: "Photon" },
    ]);
    expect(await rows(`SELECT full_name, default_branch, connection_id FROM ${s}.repo`)).toEqual([{ full_name: "photon/scan", default_branch: "main", connection_id: CONN }]);

    const conns = await rows(`SELECT id, kind, provider, sealed_secret, hint, config FROM ${s}.connection ORDER BY label`);
    expect(conns.map((c) => [c.id, c.kind, c.sealed_secret])).toEqual([
      [CONN, "github_app", SEALED],
      [SERVER, "server", SEALED],
    ]);
    expect(conns[0].config).toEqual({ appId: 42, repos: ["photon/scan"] });
    expect(await rows(`SELECT connection_id, role, level FROM ${s}."grant"`)).toEqual([{ connection_id: CONN, role: "tech_lead", level: "write" }]);
    expect(await rows(`SELECT server_id, deploy_dirs FROM ${s}.project_server`)).toEqual([{ server_id: SERVER, deploy_dirs: ["/srv/scan"] }]);

    const tasks = await rows(`SELECT ref, n, title, state, agent_id, created_by FROM ${s}.task ORDER BY ref`);
    expect(tasks).toEqual([
      { ref: "PHO-21", n: 21, title: "Upload health per post", state: "doing", agent_id: DUUNI, created_by: "owner" },
      { ref: "PHO-23", n: 23, title: "Fix the upload", state: "doing", agent_id: DUUNI, created_by: "owner" },
    ]);
    const runs = await rows(`SELECT status, cost_usd::float AS cost, cost_known, tokens_in, session_id, ended_at IS NOT NULL AS ended FROM ${s}.run ORDER BY status`);
    expect(runs).toEqual([
      { status: "done", cost: 0.42, cost_known: true, tokens_in: "1000", session_id: "sess-1", ended: true },
      { status: "lost", cost: null, cost_known: false, tokens_in: null, session_id: null, ended: true },
    ]);
    expect(await rows(`SELECT text, by FROM ${s}.memory_note`)).toEqual([{ text: "Kari likes short answers.", by: "owner" }]);

    const chats = await rows(`SELECT c.title, c.project_id IS NOT NULL AS project, (SELECT array_agg(m.author || ':' || m.body ORDER BY m.created_at, m.author DESC) FROM ${s}.message m WHERE m.chat_id = c.id) AS msgs, (SELECT array_agg(cm.agent_id) FROM ${s}.chat_member cm WHERE cm.chat_id = c.id) AS members FROM ${s}.chat c ORDER BY c.title`);
    expect(chats).toEqual([
      { title: "Chat with Duuni", project: false, msgs: ["owner:Hi Duuni", "agent:Hi Kari"], members: [DUUNI] },
      { title: "Photon Scan with the Tech Lead", project: true, msgs: ["owner:How do the posts upload?"], members: [DUUNI] },
    ]);
    // Nothing old is written or dropped, and the import is in the task log once.
    expect((await rows("SELECT count(*)::int AS n FROM hire"))[0].n).toBe(3);
    expect((await rows(`SELECT count(*)::int AS n FROM ${pcs}.agents`))[0].n).toBe(4);
    expect((await rows("SELECT summary FROM audit_event WHERE action = $1", [IMPORT_ACTION])).map((x) => x.summary)).toEqual([expect.stringContaining("3 agent")]);
  });

  it("runs once: a second run refuses, and so does an install already in use", async () => {
    await run(false);
    await expect(run(false)).rejects.toMatchObject({ code: "already_imported" });
    await expect(run(true)).rejects.toBeInstanceOf(ImportError);
    // A lean install in use (a Weemuu hired after the update) is never merged into.
    await db.pool.query(`DELETE FROM audit_event WHERE action = $1`, [IMPORT_ACTION]).catch(() => undefined);
    const fresh = await freshSchema();
    try {
      const fs = await leanSchema(fresh.pool);
      await fresh.pool.query(`INSERT INTO ${fs}.agent (role, name, stage) VALUES ('ops', 'Olli', 'live')`);
      await expect(importOldInstall({ crew: fresh.pool, paperclip: null, dryRun: true })).rejects.toMatchObject({ code: "lean_in_use" });
    } finally {
      await fresh.drop();
    }
  });

  it("keeps a claim made after the update, and without Paperclip imports only Weemuu's own tables", async () => {
    await db.pool.query(`INSERT INTO ${s}.owner (name, password_hash) VALUES ('Kari', 'scrypt:new')`);
    const r = await run(false, false);
    expect(r.counts).toMatchObject({ owner: 0, agent: 0, run: 0, project: 2, connection: 2 });
    expect(r.notes.join(" ")).toContain("No Paperclip database was given");
    expect(r.skipped.map((x) => x.what)).toContain("settings.instance (the owner)");
    expect((await rows(`SELECT password_hash FROM ${s}.owner`))[0].password_hash).toBe("scrypt:new");
    // Without its Weemuus a thread has no one to talk to, so the chats stay behind too.
    expect(await leanCount("chat")).toBe(0);
  });

  it("a claim after the update made Weemuu's example project: the import still runs, and the old Weemuu project isn't a second one", async () => {
    await db.pool.query(`INSERT INTO brand (company_id, id, name) VALUES ($1, 'weemuu', 'Weemuu')`, [CO]);
    await db.pool.query(`INSERT INTO project (company_id, id, brand_id, name, key) VALUES ($1, 'weemuu', 'weemuu', 'Weemuu', 'WEE')`, [CO]);
    await db.pool.query(`INSERT INTO ${s}.owner (name, password_hash) VALUES ('Kari', 'scrypt:new')`);
    expect((await createExample({ pool: db.pool, schema: s }).ensure()).did).toBe("made");
    const r = await run(false, false);
    expect(r.counts).toMatchObject({ project: 2 });
    expect(r.notes.join(" ")).toContain("Weemuu's example project already");
    expect((await rows(`SELECT name FROM ${s}.project WHERE lower(name) = 'weemuu'`)).length).toBe(1);
    expect(await leanCount("project")).toBe(3);
  });
});

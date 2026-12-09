// Migration 088: the lean tables in their own schema, and identifyRun over run.token_hash.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashToken, mintToken, runIdentity } from "./identify.ts";
import { leanSchema } from "./schema.ts";
import { RUN_KINDS, runStore, type RunStore } from "./store.ts";

describe.skipIf(!testDatabaseUrl)("lean tables (migration 088)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let store: RunStore;
  const agentRow = async (o: { role?: string; name?: string } = {}) =>
    (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name) VALUES ($1, $2) RETURNING id`, [o.role ?? "builder", o.name ?? "Ada"])).rows[0]!.id;
  const open = (agentId: string, tokenHash = mintToken().hash, kind: "task" | "chat" = "task") => store.open({ agentId, kind, cwd: "/w", model: "m", sessionId: "s", tokenHash });

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    store = await runStore(db.pool, s);
  });
  afterEach(() => db.drop());

  it("lives in its own schema beside today's tables, with no company_id", async () => {
    expect(s).toBe(`"${db.schema}_lean"`);
    const { rows } = await db.pool.query<{ table_name: string }>(`SELECT c.relname AS table_name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND c.relkind = 'r' ORDER BY 1`, [`${db.schema}_lean`]);
    expect(rows.map((r) => r.table_name)).toEqual(["agent", "agent_note", "board", "board_answer", "board_version", "brand", "chat", "chat_file", "chat_member", "chat_seen", "coffee_day", "command_grant", "comment", "connection", "design_item", "design_picture", "flag", "grant", "hand_in", "invite", "item", "kit_grant", "kit_install", "lesson", "map_proposal", "member", "memory_note", "message", "owner", "part", "part_link", "plan", "project", "project_description", "project_member", "project_onboarding", "project_person", "project_server", "repo", "run", "run_log", "server_check", "signing_key", "spend", "step", "task", "tool", "tool_grant", "view"]);
    const cols = await db.pool.query(`SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND a.attname = 'company_id'`, [`${db.schema}_lean`]);
    expect(cols.rowCount).toBe(0);
    // Today's tables are where they were; the migration left the search_path as it found it.
    const old = await db.pool.query(`SELECT 1 FROM owner_session LIMIT 1`);
    expect(old.rowCount).toBe(0);
  });

  it("a coffee chat's run is its own kind (coffee C3): the store and the database both know it, and nothing else new", async () => {
    expect(RUN_KINDS).toEqual(["task", "chat", "trial", "describe", "map", "lead_answer", "ask_agent", "draft", "review", "coffee"]);
    const a = await agentRow();
    const id = await store.open({ agentId: a, kind: "coffee", cwd: "/w", model: "claude-haiku-5-5", sessionId: "s", tokenHash: mintToken().hash });
    expect((await db.pool.query(`SELECT kind FROM ${s}.run WHERE id = $1`, [id])).rows[0].kind).toBe("coffee");
    await expect(db.pool.query(`INSERT INTO ${s}.run (agent_id, kind, cwd) VALUES ($1, 'gossip', '/w')`, [a])).rejects.toThrow(/run_kind_check/);
  });

  it("agent: mode defaults to manual and is checked; two of one role are allowed; one owner row", async () => {
    const a = await agentRow();
    await agentRow({ name: "Bo" });
    const { rows } = await db.pool.query(`SELECT mode, stage, skills, "values" FROM ${s}.agent WHERE id = $1`, [a]);
    expect(rows[0]).toEqual({ mode: "manual", stage: "hired", skills: [], values: "" });
    await expect(db.pool.query(`UPDATE ${s}.agent SET mode = 'yolo' WHERE id = $1`, [a])).rejects.toThrow(/check/);
    await expect(db.pool.query(`UPDATE ${s}.agent SET stage = 'gone' WHERE id = $1`, [a])).rejects.toThrow(/agent_left/);
    await db.pool.query(`INSERT INTO ${s}.owner (name) VALUES ('Kari')`);
    await expect(db.pool.query(`INSERT INTO ${s}.owner (name) VALUES ('Ola')`)).rejects.toThrow(/duplicate/);
  });

  it("run: one open task run per agent; a closed run holds no token", async () => {
    const a = await agentRow();
    const id = await open(a);
    await expect(open(a)).rejects.toMatchObject({ code: "busy" });
    await open(a, mintToken().hash, "chat");
    await expect(db.pool.query(`UPDATE ${s}.run SET status = 'done', ended_at = now() WHERE id = $1`, [id])).rejects.toThrow(/run_token_open/);
    await store.finish(id, { status: "done", exitReason: "done", costUsd: 1, costKnown: true, tokensIn: 1, tokensOut: 1, durationMs: 5, sessionId: null, model: null });
    await open(a);
    await store.append(id, 0, "stdout", "a\u0000b");
    expect(await store.log(id)).toMatchObject([{ seq: 0, stream: "stdout", chunk: "ab" }]);
  });

  it("identifyRun: the open run's token only, never after the run ends, never a paused or gone agent", async () => {
    const identifyRun = runIdentity(store);
    const a = await agentRow();
    const t = mintToken();
    const id = await open(a, t.hash);
    expect(t.hash).toBe(hashToken(t.token));
    expect(await identifyRun(t.token)).toEqual({ runId: id, agentId: a, mode: null });
    expect(await identifyRun(`Bearer ${t.token}`)).toEqual({ runId: id, agentId: a, mode: null });
    for (const bad of [null, "", t.hash, `${t.token}x`, mintToken().token]) expect(await identifyRun(bad)).toBeNull();

    await db.pool.query(`UPDATE ${s}.agent SET paused_at = now(), paused_by = 'owner' WHERE id = $1`, [a]);
    expect(await identifyRun(t.token)).toBeNull();
    await db.pool.query(`UPDATE ${s}.agent SET paused_at = NULL, paused_by = NULL WHERE id = $1`, [a]);
    expect(await identifyRun(t.token)).toEqual({ runId: id, agentId: a, mode: null });

    await store.finish(id, { status: "stopped", exitReason: "stopped", costUsd: null, costKnown: false, tokensIn: null, tokensOut: null, durationMs: 1, sessionId: null, model: null });
    expect(await identifyRun(t.token)).toBeNull();
  });

  it("a hire, paused until Go live, is known only on its trial's task run (part 7)", async () => {
    const identifyRun = runIdentity(store);
    const hire = (await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage, paused_at, paused_by) VALUES ('ops', 'Oda', 'hired', now(), 'weemuu') RETURNING id`)).rows[0].id as string;
    const trial = (await db.pool.query(`INSERT INTO ${s}.task (ref, n, title, agent_id, trial, state) VALUES ('TRY-1', 1, 'x', $1, true, 'doing') RETURNING id`, [hire])).rows[0].id as string;
    const onTrial = mintToken();
    await store.open({ agentId: hire, kind: "task", taskId: trial, cwd: "/tmp", model: "m", sessionId: "s1", tokenHash: onTrial.hash });
    expect(await identifyRun(onTrial.token)).toMatchObject({ agentId: hire });
    const chat = mintToken();
    await store.open({ agentId: hire, kind: "chat", cwd: "/tmp", model: "m", sessionId: "s2", tokenHash: chat.hash });
    expect(await identifyRun(chat.token)).toBeNull();
    // Live and paused by the owner: nothing speaks for it, task or not.
    await db.pool.query(`UPDATE ${s}.agent SET stage = 'live' WHERE id = $1`, [hire]);
    expect(await identifyRun(onTrial.token)).toBeNull();
  });

  it("identifyRun refuses when the database can't answer", async () => {
    const identifyRun = runIdentity({ byTokenHash: () => Promise.reject(new Error("down")) });
    expect(await identifyRun(mintToken().token)).toBeNull();
  });
});

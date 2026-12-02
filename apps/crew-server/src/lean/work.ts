// Part 7, Work (work.html, the record n.html; lean spec §2 task, plan, step, hand_in) over
// lean.task (096): one task per piece of work, named per project (PHS-41), with one state
//   todo → doing → review → done, and dropped from any open state; review → doing on a send-back.
// Rules:
//   - A task is made in a project (or as a trial, before Go live, with no project) with the
//     Weemuu who does it, and its own thread (chat.task_ref): the task's runs are turns in it,
//     so the live step trail is the thread's (lean/chats.ts), and the owner talks to the Weemuu
//     there.
//   - Its Weemuu raises what the owner answers: a plan (submit_plan: a plan item, one OK), a
//     question (ask_owner), the hand-in (hand_in: result_to_review, or ship when the project is
//     at Ship), and a proposal for a new task (propose_task). An agent only ever acts on the
//     task its own run is for (run.task_id): it never names another.
//   - Done or dropped ends it: its threads become read-only and leave Recent, and every write
//     it was allowed on a server (a grant scoped to the task) ends, in the same transaction as
//     the state and its task-log line. The next write on that server asks again.
// Nothing here reaches Paperclip (tests/repo.test.ts).
import type pg from "pg";
import { keyCandidates } from "../names/names.ts";
import { roleById } from "../roles.ts";
import { isAgentMode, type AgentMode } from "../runs/mode.ts";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";
import type { Level } from "./access.ts";
import type { ItemView, LeanItems } from "./items.ts";
import { taskTrail } from "./task-trail.ts";

export const TASK_STATES = ["todo", "doing", "review", "done", "dropped"] as const;
export type TaskState = (typeof TASK_STATES)[number];
export const MAX_TITLE = 200;
export const MAX_GOAL = 4000;
export const MAX_STEPS = 12;
const TASK_REF = /^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A trial's tasks have no project: TRY-1, TRY-2… */
export const TRIAL_KEY = "TRY";
const LIST_LIMIT = 300;

export class WorkError extends Error {
  readonly code: "not_found" | "bad_input" | "bad_state" | "no_agent" | "no_project" | "busy" | "not_yours";
  readonly field: string | null;
  constructor(code: WorkError["code"], field: string | null = null, message?: string) {
    super(message ?? code);
    this.name = "WorkError";
    this.code = code;
    this.field = field;
  }
}

/** Which state may follow which. Done and dropped are the end. */
const NEXT: Record<TaskState, readonly TaskState[]> = {
  todo: ["doing", "dropped"],
  doing: ["review", "todo", "dropped"],
  review: ["doing", "done", "dropped"],
  done: [],
  dropped: [],
};
export const mayMove = (from: TaskState, to: TaskState) => NEXT[from].includes(to);

export type Face = { colour: string; ears: string } | null;
export interface TaskView {
  id: string;
  ref: string;
  title: string;
  goal: string;
  state: TaskState;
  mode: AgentMode | null;
  trial: boolean;
  project: { id: string; name: string; access: Level } | null;
  agent: { id: string; name: string; role: string; face: Face; mode: AgentMode; stage: string; paused: boolean } | null;
  chatId: string | null;
  note: string | null;
  createdBy: "owner" | "agent";
  createdAt: string;
  updatedAt: string;
  endedAt: string | null;
  /** A run of this task is open now (the run table, the one source of whether it works). */
  running: boolean;
  /** Its latest run, from the run table: how it ended and when; null before its first. */
  lastRun: { status: "running" | "done" | "failed" | "stopped" | "lost"; endedAt: string | null } | null;
  plan: { revision: number; summary: string; steps: string[]; itemId: string | null; state: "open" | "yes" | "no" | "undone" | null } | null;
  handIn: HandInView | null;
}
export interface HandInView {
  branch: string | null;
  commit: string | null;
  repo: string | null;
  files: { path: string; added: number | null; removed: number | null }[];
  moreFiles: boolean;
  /** docs: what the hand-in changed in the design system and the docs (the house rule, 2 Dec); older hand-ins have none. */
  report: { changed: string; howToCheck: string; docs?: string };
  pushedBranch: string | null;
  pr: { number: number; url: string } | null;
  failed: { code: string; reason: string; at: string; tries: number } | null;
  mergedAt: string | null;
  at: string;
}

export interface WorkDeps {
  pool: pg.Pool;
  schema: string;
  /** Needs you (lean/items.ts): what a Weemuu raises on its task. */
  items?: Pick<LeanItems, "raise"> | null;
  now?: () => number;
}

type Row = {
  id: string; ref: string; title: string; goal: string; state: TaskState; mode: AgentMode | null; trial: boolean; project_id: string | null; project_name: string | null; access: Level | null;
  agent_id: string | null; agent_name: string | null; agent_role: string | null; agent_face: Face; agent_mode: AgentMode | null; agent_stage: string | null; agent_paused: boolean | null;
  chat_id: string | null; note: string | null; created_by: "owner" | "agent"; created_at: Date; updated_at: Date; ended_at: Date | null; running: boolean;
  last_run: { status: NonNullable<TaskView["lastRun"]>["status"]; ended_at: string | null } | null;
  plan: { revision: number; summary: string; steps: string[] | null; item_id: string | null; state: "open" | "yes" | "no" | "undone" | null } | null;
  hand_in: { branch: string | null; commit: string | null; repo: string | null; files: HandInView["files"]; more_files: boolean; report: HandInView["report"]; pushed_branch: string | null; pr_number: number | null; pr_url: string | null; failed: HandInView["failed"]; merged_at: string | null; created_at: string } | null;
};

const str = (v: unknown, field: string, max: number, min = 1): string => {
  if (typeof v !== "string" || v.trim().length < min || v.length > max) throw new WorkError("bad_input", field);
  return v.trim();
};
const opt = (v: unknown, field: string, max: number): string | null => (v === undefined || v === null || v === "" ? null : str(v, field, max));

export function createWork(d: WorkDeps) {
  const s = d.schema;
  const now = d.now ?? Date.now;

  const SELECT = `SELECT t.id, t.ref, t.title, t.goal, t.state, t.mode, t.trial, t.project_id, p.name AS project_name, p.access,
            t.agent_id, a.name AS agent_name, a.role AS agent_role, a.face AS agent_face, a.mode AS agent_mode, a.stage AS agent_stage, a.paused_at IS NOT NULL AS agent_paused,
            t.chat_id, t.note, t.created_by, t.created_at, t.updated_at, t.ended_at,
            EXISTS (SELECT 1 FROM ${s}.run r WHERE r.task_id = t.id AND r.status = 'running') AS running,
            (SELECT json_build_object('status', r.status, 'ended_at', r.ended_at) FROM ${s}.run r WHERE r.task_id = t.id ORDER BY r.started_at DESC LIMIT 1) AS last_run,
            (SELECT json_build_object('revision', pl.revision, 'summary', pl.summary, 'item_id', pl.item_id, 'state', i.state,
                    'steps', (SELECT json_agg(st.title ORDER BY st.n) FROM ${s}.step st WHERE st.plan_id = pl.id))
               FROM ${s}.plan pl LEFT JOIN ${s}.item i ON i.id = pl.item_id WHERE pl.task_id = t.id ORDER BY pl.revision DESC LIMIT 1) AS plan,
            (SELECT row_to_json(h) FROM (SELECT branch, commit, repo, files, more_files, report, pushed_branch, pr_number, pr_url, failed, merged_at, created_at
               FROM ${s}.hand_in WHERE task_id = t.id ORDER BY created_at DESC LIMIT 1) h) AS hand_in
       FROM ${s}.task t LEFT JOIN ${s}.project p ON p.id = t.project_id LEFT JOIN ${s}.agent a ON a.id = t.agent_id`;

  const view = (r: Row): TaskView => ({
    id: r.id,
    ref: r.ref,
    title: r.title,
    goal: r.goal,
    state: r.state,
    mode: r.mode,
    trial: r.trial,
    project: r.project_id ? { id: r.project_id, name: r.project_name ?? "", access: r.access ?? "read" } : null,
    agent: r.agent_id ? { id: r.agent_id, name: r.agent_name ?? "", role: roleById(r.agent_role ?? "")?.label ?? r.agent_role ?? "", face: r.agent_face, mode: r.agent_mode ?? "manual", stage: r.agent_stage ?? "live", paused: !!r.agent_paused } : null,
    chatId: r.chat_id,
    note: r.note,
    createdBy: r.created_by,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
    endedAt: r.ended_at?.toISOString() ?? null,
    running: r.running,
    lastRun: r.last_run ? { status: r.last_run.status, endedAt: r.last_run.ended_at ? new Date(r.last_run.ended_at).toISOString() : null } : null,
    plan: r.plan ? { revision: r.plan.revision, summary: r.plan.summary, steps: r.plan.steps ?? [], itemId: r.plan.item_id, state: r.plan.state ?? null } : null,
    handIn: r.hand_in
      ? {
          branch: r.hand_in.branch,
          commit: r.hand_in.commit,
          repo: r.hand_in.repo,
          files: r.hand_in.files,
          moreFiles: r.hand_in.more_files,
          report: r.hand_in.report,
          pushedBranch: r.hand_in.pushed_branch,
          pr: r.hand_in.pr_number && r.hand_in.pr_url ? { number: r.hand_in.pr_number, url: r.hand_in.pr_url } : null,
          failed: r.hand_in.failed,
          mergedAt: r.hand_in.merged_at ? new Date(r.hand_in.merged_at).toISOString() : null,
          at: new Date(r.hand_in.created_at).toISOString(),
        }
      : null,
  });

  async function rows(where: string, args: unknown[], c: Pick<pg.Pool, "query"> = d.pool): Promise<TaskView[]> {
    return (await c.query<Row>(`${SELECT} WHERE ${where}`, args)).rows.map(view);
  }

  async function get(ref: string, c: Pick<pg.Pool, "query"> = d.pool): Promise<TaskView> {
    const r = typeof ref === "string" ? ref.toUpperCase() : "";
    if (!TASK_REF.test(r)) throw new WorkError("not_found");
    const t = (await rows("t.ref = $1", [r], c))[0];
    if (!t) throw new WorkError("not_found");
    return t;
  }

  async function byId(id: string, c: Pick<pg.Pool, "query"> = d.pool): Promise<TaskView> {
    if (!UUID.test(id)) throw new WorkError("not_found");
    const t = (await rows("t.id = $1", [id], c))[0];
    if (!t) throw new WorkError("not_found");
    return t;
  }

  const entry = (action: string, t: { id: string; ref: string }, summary: string, details: Record<string, unknown>, who: { actorType: "owner" | "agent" | "system"; agentId?: string | null; runId?: string | null }): NewEntry => ({
    at: new Date(now()).toISOString(),
    actorType: who.actorType,
    actorId: who.actorType === "agent" ? (who.agentId ?? null) : who.actorType === "system" ? "weemuu" : null,
    agentId: who.agentId ?? null,
    runId: who.runId ?? null,
    taskId: null,
    action,
    targetType: "task",
    targetId: t.ref,
    summary: summary.slice(0, 300),
    details: { taskId: t.id, ...details },
    decision: null,
    source: "crew",
    sourceId: null,
  });

  async function inTx<T>(f: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const c = await d.pool.connect();
    try {
      await c.query("BEGIN");
      const out = await f(c);
      await c.query("COMMIT");
      return out;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }

  /** The project's key, made from its name the first time a task is named in it. */
  async function keyOf(c: pg.PoolClient, projectId: string): Promise<string> {
    const p = (await c.query<{ key: string | null; name: string; example: boolean }>(`SELECT key, name, example FROM ${s}.project WHERE id = $1 FOR UPDATE`, [projectId])).rows[0];
    if (!p) throw new WorkError("no_project", "projectId");
    // Weemuu's example project (lean/example.ts) has no repo and shows the way; work goes in a real one.
    if (p.example) throw new WorkError("no_project", "projectId", `${p.name} is Weemuu's example project. Start the task in one of your own projects.`);
    if (p.key) return p.key;
    const taken = new Set((await c.query<{ key: string }>(`SELECT key FROM ${s}.project WHERE key IS NOT NULL`)).rows.map((r) => r.key));
    const key = keyCandidates(p.name).find((k) => !taken.has(k) && k !== TRIAL_KEY && /^[A-Z][A-Z0-9]{1,5}$/.test(k));
    if (!key) throw new WorkError("no_project", "projectId", "Give the project a short key first.");
    await c.query(`UPDATE ${s}.project SET key = $2 WHERE id = $1`, [projectId, key]);
    return key;
  }

  /**
   * A new task: its ref, and its thread with its Weemuu in it. `trial`: a hire's first small task,
   * before Go live, with no project. The owner makes one at Work; a Weemuu's proposal becomes
   * one on the owner's yes (propose_task).
   */
  async function create(body: Record<string, unknown>, by: { actorType: "owner" | "agent"; agentId?: string | null; runId?: string | null } = { actorType: "owner" }): Promise<TaskView> {
    const title = str(body.title, "title", MAX_TITLE);
    const goal = opt(body.goal, "goal", MAX_GOAL) ?? "";
    const trial = body.trial === true;
    const projectId = trial ? null : body.projectId;
    if (!trial && (typeof projectId !== "string" || !UUID.test(projectId))) throw new WorkError("bad_input", "projectId");
    const agentId = body.agentId ?? null;
    if (agentId !== null && (typeof agentId !== "string" || !UUID.test(agentId))) throw new WorkError("bad_input", "agentId");
    if (trial && agentId === null) throw new WorkError("bad_input", "agentId");
    const mode = body.mode ?? null;
    if (mode !== null && !isAgentMode(mode)) throw new WorkError("bad_input", "mode");
    const id = await inTx(async (c) => {
      if (agentId) {
        const a = (await c.query<{ stage: string }>(`SELECT stage FROM ${s}.agent WHERE id = $1`, [agentId])).rows[0];
        // A task is a live Weemuu's; a trial is a hire's, before Go live.
        if (!a || (trial ? !["hired", "trial"].includes(a.stage) : a.stage !== "live")) throw new WorkError("no_agent", "agentId", trial ? "Only a hire not yet live takes a trial." : "Only a Weemuu on the team takes a task.");
      }
      const key = projectId ? await keyOf(c, projectId as string) : TRIAL_KEY;
      // One number after another, per project (the advisory lock keeps two creates apart).
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`lean.task:${projectId ?? "trial"}`]);
      const n = (await c.query<{ n: number }>(`SELECT coalesce(max(n), 0) + 1 AS n FROM ${s}.task WHERE project_id IS NOT DISTINCT FROM $1`, [projectId])).rows[0]!.n;
      const ref = `${key}-${n}`;
      const chat = (await c.query<{ id: string }>(`INSERT INTO ${s}.chat (title, titled, project_id, task_ref, mode) VALUES ($1, true, $2, $3, $4) RETURNING id`, [`${ref} · ${title}`.slice(0, 120), projectId, ref, mode])).rows[0]!.id;
      if (agentId) await c.query(`INSERT INTO ${s}.chat_member (chat_id, agent_id, position) VALUES ($1, $2, 0)`, [chat, agentId]);
      const tid = (await c.query<{ id: string }>(
        `INSERT INTO ${s}.task (ref, project_id, n, title, goal, agent_id, mode, trial, chat_id, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [ref, projectId, n, title, goal, agentId, mode, trial, chat, by.actorType === "agent" ? "agent" : "owner"],
      )).rows[0]!.id;
      await appendInTransaction(c, [entry("task.created", { id: tid, ref }, `${ref} made: ${title}`, { projectId, agentId, trial }, by)]);
      return tid;
    });
    return byId(id);
  }

  /**
   * Moves a task on. Done or dropped also closes its threads and ends the writes it was allowed
   * on servers, in the same transaction. `from`: only when it is still in one of these states.
   */
  async function setState(ref: string, to: TaskState, by: { actorType: "owner" | "agent" | "system"; agentId?: string | null; runId?: string | null }, o: { note?: string | null; from?: readonly TaskState[] } = {}): Promise<TaskView> {
    if (!(TASK_STATES as readonly string[]).includes(to)) throw new WorkError("bad_input", "state");
    const note = o.note === undefined ? undefined : opt(o.note, "note", 4000);
    return inTx(async (c) => {
      const t = await get(ref, c);
      await c.query(`SELECT 1 FROM ${s}.task WHERE id = $1 FOR UPDATE`, [t.id]);
      const cur = (await c.query<{ state: TaskState }>(`SELECT state FROM ${s}.task WHERE id = $1`, [t.id])).rows[0]!.state;
      if (cur === to) return get(ref, c);
      if (!mayMove(cur, to) || (o.from && !o.from.includes(cur))) throw new WorkError("bad_state", "state", `${t.ref} is ${cur}; it can't go to ${to}.`);
      const end = to === "done" || to === "dropped";
      await c.query(`UPDATE ${s}.task SET state = $2, updated_at = $3, ended_at = $4${note !== undefined ? ", note = $5" : ""} WHERE id = $1`, [t.id, to, new Date(now()), end ? new Date(now()) : null, ...(note !== undefined ? [note] : [])]);
      const log: NewEntry[] = [entry(`task.${to}`, t, `${t.ref} ${cur} → ${to}${note ? `: ${note}` : ""}`, { from: cur, to, ...(note ? { note } : {}) }, by)];
      if (end) {
        const closed = await c.query(`UPDATE ${s}.chat SET closed_at = $2 WHERE task_ref = $1 AND closed_at IS NULL`, [t.ref, new Date(now())]);
        const ended = await c.query<{ connection_id: string; agent_id: string }>(`UPDATE ${s}."grant" SET ended_at = $2 WHERE scope = $1 AND ended_at IS NULL RETURNING connection_id, agent_id`, [t.ref, new Date(now())]);
        for (const g of ended.rows)
          log.push({ ...entry("grant.task_ended", t, `A write allowed for ${t.ref} ended: the task is ${to}`, { agentId: g.agent_id, scope: t.ref, why: to }, { actorType: "system" }), targetType: "connection", targetId: g.connection_id });
        log[0]!.details = { ...(log[0]!.details as Record<string, unknown>), threadsClosed: closed.rowCount ?? 0, grantsEnded: ended.rowCount ?? 0 };
      }
      await appendInTransaction(c, log);
      return get(ref, c);
    });
  }

  /** The task a running Weemuu's run is for, and that it is that Weemuu's. */
  async function ofRun(caller: { runId: string; agentId: string }): Promise<TaskView> {
    const r = (await d.pool.query<{ task_id: string | null }>(`SELECT task_id FROM ${s}.run WHERE id = $1 AND agent_id = $2 AND status = 'running'`, [caller.runId, caller.agentId])).rows[0];
    if (!r?.task_id) throw new WorkError("not_yours", null, "This run isn't on a task. Use it from a task only.");
    const t = await byId(r.task_id);
    if (t.agent?.id !== caller.agentId) throw new WorkError("not_yours", null, "This task isn't yours.");
    return t;
  }

  return {
    get,
    byId,
    create,
    setState,
    ofRun,

    /** Work's rows: open tasks first, newest change first, then the latest finished. */
    async list(): Promise<{ open: TaskView[]; finished: TaskView[]; finishedTotal: number }> {
      const open = await rows(`t.state IN ('todo', 'doing', 'review') AND NOT t.trial ORDER BY t.updated_at DESC, t.id LIMIT ${LIST_LIMIT}`, []);
      const finished = await rows(`t.state IN ('done', 'dropped') AND NOT t.trial ORDER BY t.ended_at DESC, t.id LIMIT 50`, []);
      const total = (await d.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${s}.task WHERE state IN ('done', 'dropped') AND NOT trial`)).rows[0]!.n;
      return { open, finished, finishedTotal: total };
    },

    /**
     * The @ list's records (GET /api/names/records): tasks whose ref or a word of whose title starts
     * with `q`, refs first, open before finished, at most `limit`. Trials are never named.
     */
    async find(q: string, limit = 7): Promise<{ ref: string; title: string; projectId: string | null }[]> {
      const k = q.trim().toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`);
      if (!k) return [];
      const r = await d.pool.query<{ ref: string; title: string; project_id: string | null }>(
        `SELECT ref, title, project_id FROM ${s}.task
          WHERE NOT trial AND (lower(ref) LIKE ($1 || '%') OR lower(title) LIKE ($1 || '%') OR lower(title) LIKE ('% ' || $1 || '%'))
          ORDER BY (lower(ref) LIKE ($1 || '%')) DESC, (state IN ('todo', 'doing', 'review')) DESC, updated_at DESC, id
          LIMIT $2`,
        [k, Math.max(1, Math.min(limit, 20))],
      );
      return r.rows.map((x) => ({ ref: x.ref, title: x.title, projectId: x.project_id }));
    },

    /** A hire's trials, newest first. */
    async trialsOf(agentId: string): Promise<TaskView[]> {
      if (!UUID.test(agentId)) return [];
      return rows(`t.trial AND t.agent_id = $1 ORDER BY t.created_at DESC LIMIT 10`, [agentId]);
    },

    /** The task's items (open and answered), for the record. */
    async itemsOf(ref: string): Promise<string[]> {
      return (await d.pool.query<{ id: string }>(`SELECT id FROM ${s}.item WHERE task_ref = $1 ORDER BY created_at, id`, [ref])).rows.map((r) => r.id);
    },

    /** What happened: the task log's lines about this task, oldest first. */
    /**
     * What happened on the task, oldest first, one owner's line per moment (task-trail.ts). Its own
     * events by its id, never its ref: a ref can name an earlier task in the log (one made and
     * removed before), and its asks by the items it has now.
     */
    async trail(ref: string): Promise<{ at: string; summary: string }[]> {
      const t = await get(ref);
      const items = (await d.pool.query<{ id: string; kind: string; title: string; server: string | null; agent: string | null }>(
        `SELECT i.id, i.kind, i.title, i.payload->>'server' AS server, a.name AS agent FROM ${s}.item i LEFT JOIN ${s}.agent a ON a.id = i.agent_id WHERE i.task_ref = $1 AND i.created_at >= $2`,
        [t.ref, new Date(t.createdAt)],
      )).rows;
      const r = await d.pool.query<{ at: Date; action: string; target_type: string | null; target_id: string | null; summary: string; details: Record<string, unknown> | null; actor_type: string }>(
        `SELECT at, action, target_type, target_id, summary, details, actor_type FROM audit_event
          WHERE (target_type = 'task' AND target_id = $1 AND details->>'taskId' = $2) OR (target_type = 'item' AND target_id = ANY($3::text[]))
          ORDER BY seq LIMIT 400`,
        [t.ref, t.id, items.map((i) => i.id)],
      );
      return taskTrail(
        r.rows.map((x) => ({ at: new Date(x.at).toISOString(), action: x.action, targetType: x.target_type, targetId: x.target_id, summary: x.summary, details: x.details, actorType: x.actor_type })),
        items,
        t.agent?.name ?? "Its Weemuu",
      );
    },

    /**
     * submit_plan: the Weemuu's plan for its task, as a new revision with its steps, and one plan
     * item for the owner's OK. A plan waiting for its OK is replaced by the new one (the old item
     * is answered no on the Weemuu's behalf, never by the owner).
     */
    async submitPlan(caller: { runId: string; agentId: string }, body: Record<string, unknown>): Promise<{ task: TaskView; item: ItemView }> {
      const summary = str(body.summary, "summary", 4000);
      const raw = body.steps;
      if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_STEPS) throw new WorkError("bad_input", "steps");
      const steps = raw.map((x, i) => str(x, `steps[${i}]`, 300));
      if (!d.items) throw new WorkError("bad_state");
      const t = await ofRun(caller);
      if (t.state !== "doing") throw new WorkError("bad_state", null, `${t.ref} is ${t.state}; a plan goes in while you work on it.`);
      const item = await d.items.raise({ kind: "plan", title: `${t.agent!.name}'s plan for ${t.ref}: ${t.title}`.slice(0, 300), why: summary, agentId: caller.agentId, runId: caller.runId, chatId: t.chatId, projectId: t.project?.id ?? null, taskRef: t.ref, payload: { steps, revision: (t.plan?.revision ?? 0) + 1 } });
      await inTx(async (c) => {
        const rev = (await c.query<{ n: number }>(`SELECT coalesce(max(revision), 0) + 1 AS n FROM ${s}.plan WHERE task_id = $1`, [t.id])).rows[0]!.n;
        const pid = (await c.query<{ id: string }>(`INSERT INTO ${s}.plan (task_id, revision, summary, agent_id, item_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [t.id, rev, summary, caller.agentId, item.id])).rows[0]!.id;
        for (const [i, st] of steps.entries()) await c.query(`INSERT INTO ${s}.step (plan_id, n, title) VALUES ($1, $2, $3)`, [pid, i + 1, st]);
        await c.query(`UPDATE ${s}.task SET updated_at = $2 WHERE id = $1`, [t.id, new Date(now())]);
        await appendInTransaction(c, [entry("task.plan_submitted", t, `${t.agent!.name} submitted plan ${rev} for ${t.ref} (${steps.length} steps)`, { revision: rev, itemId: item.id }, { actorType: "agent", agentId: caller.agentId, runId: caller.runId })]);
      });
      return { task: await get(t.ref), item };
    },

    /** The hand-in's row (hand_in, close_task): what Weemuu took in, before any push. */
    async addHandIn(t: TaskView, h: { agentId: string; branch: string | null; commit: string | null; repo: string | null; files: HandInView["files"]; moreFiles: boolean; report: HandInView["report"] }): Promise<string> {
      return inTx(async (c) => {
        const id = (await c.query<{ id: string }>(
          `INSERT INTO ${s}.hand_in (task_id, agent_id, branch, commit, repo, files, more_files, report) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
          [t.id, h.agentId, h.branch, h.commit, h.repo, JSON.stringify(h.files), h.moreFiles, JSON.stringify(h.report)],
        )).rows[0]!.id;
        await appendInTransaction(c, [entry("task.handed_in", t, h.commit ? `${t.ref} handed in: commit ${h.commit.slice(0, 7)} on ${h.branch}, ${h.files.length} files` : `${t.ref} handed in, with nothing to push`, { handInId: id, commit: h.commit }, { actorType: "agent", agentId: h.agentId })]);
        return id;
      });
    },

    /** What the push, the pull request or the merge did to the latest hand-in. */
    async noteHandIn(t: Pick<TaskView, "id" | "ref">, set: { pushedBranch?: string; pushedCommit?: string; pr?: { number: number; url: string }; failed?: HandInView["failed"] | null; merged?: { commit: string | null } }, line?: string): Promise<void> {
      await inTx(async (c) => {
        const h = (await c.query<{ id: string }>(`SELECT id FROM ${s}.hand_in WHERE task_id = $1 ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, [t.id])).rows[0];
        if (!h) return;
        const sets: string[] = [];
        const args: unknown[] = [h.id];
        const put = (col: string, v: unknown) => {
          args.push(v);
          sets.push(`${col} = $${args.length}`);
        };
        if (set.pushedBranch !== undefined) put("pushed_branch", set.pushedBranch);
        if (set.pushedCommit !== undefined) put("pushed_commit", set.pushedCommit);
        if (set.pr) {
          put("pr_number", set.pr.number);
          put("pr_url", set.pr.url);
        }
        if (set.failed !== undefined) put("failed", set.failed ? JSON.stringify(set.failed) : null);
        if (set.merged) {
          put("merged_at", new Date(now()));
          put("merge_commit", set.merged.commit);
        }
        if (sets.length) await c.query(`UPDATE ${s}.hand_in SET ${sets.join(", ")} WHERE id = $1`, args);
        // The open Ship or review card shows the push as it is now: Ship it only once it is pushed.
        if (sets.length)
          await c.query(
            `UPDATE ${s}.item i SET payload = i.payload || jsonb_build_object('pushedBranch', h.pushed_branch, 'failed', h.failed,
                    'pr', CASE WHEN h.pr_number IS NULL THEN NULL ELSE jsonb_build_object('number', h.pr_number, 'url', h.pr_url) END)
               FROM ${s}.hand_in h WHERE h.id = $1 AND i.task_ref = $2 AND i.kind IN ('ship', 'result_to_review') AND i.state IN ('open', 'undone')`,
            [h.id, t.ref],
          );
        if (line) await appendInTransaction(c, [entry("task.github", { id: t.id, ref: t.ref }, line, { ...set }, { actorType: "system" })]);
      });
    },
  };
}

export type LeanWork = ReturnType<typeof createWork>;

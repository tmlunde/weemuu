// Lessons (part 8; lean spec §2 lesson), over lean.lesson (097): something the team learned.
//   write     the owner writes one on Lessons: in use at once, for one project or every project
//   propose   a Weemuu granted propose_lesson (Tools) proposes one from its run: a lesson item
//             (Needs you and Lessons) for the run's project; it counts only after the owner's yes.
//             The answer goes through the one answer route (lean/items.ts moves the lesson:
//             yes is in use, no is declined, Undo proposes it again).
//   retire    the owner takes one out of use; it stays as history
//   forRun    the lessons in use for a run's project and every project, newest first, for the
//             run's system prompt (runs/runner.ts lessons). A lesson is a note: it grants nothing.
import type pg from "pg";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";
import type { LeanItems } from "./items.ts";

export class LessonError extends Error {
  readonly code: "not_found" | "bad_input" | "bad_state" | "full";
  readonly field: string | null;
  constructor(code: LessonError["code"], field: string | null = null, message?: string) {
    super(message ?? code);
    this.name = "LessonError";
    this.code = code;
    this.field = field;
  }
}

/** Lessons in use at most: each one is in every run's system prompt. */
export const MAX_LESSONS = 25;
/** What one run reads at most, newest first. */
const RUN_LESSONS = MAX_LESSONS;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface LessonView {
  id: string;
  text: string;
  why: string;
  project: { id: string; name: string } | null;
  state: "proposed" | "active" | "declined" | "retired";
  by: { agentId: string; name: string } | null;
  taskRef: string | null;
  itemId: string | null;
  createdAt: string;
  activatedAt: string | null;
}
export interface LessonsPage {
  max: number;
  proposed: LessonView[];
  active: LessonView[];
  projects: { id: string; name: string }[];
}

const text = (v: unknown, field: string, max: number, required = true): string => {
  if (v === undefined || v === null || v === "") {
    if (required) throw new LessonError("bad_input", field, `${field} is missing.`);
    return "";
  }
  if (typeof v !== "string" || !v.trim() || v.trim().length > max) throw new LessonError("bad_input", field, `${field} must be text of at most ${max} characters.`);
  return v.trim();
};

export function createLessons(d: { pool: pg.Pool; schema: string; items: Pick<LeanItems, "raise">; now?: () => number }) {
  const s = d.schema;
  const now = d.now ?? Date.now;
  type Row = { id: string; text: string; why: string; project_id: string | null; project_name: string | null; state: LessonView["state"]; agent_id: string | null; agent_name: string | null; task_ref: string | null; item_id: string | null; created_at: Date; activated_at: Date | null };
  const SELECT = `SELECT l.id, l.text, l.why, l.project_id, p.name AS project_name, l.state, l.agent_id, a.name AS agent_name, l.task_ref, l.item_id, l.created_at, l.activated_at
    FROM ${s}.lesson l LEFT JOIN ${s}.project p ON p.id = l.project_id LEFT JOIN ${s}.agent a ON a.id = l.agent_id`;
  const view = (r: Row): LessonView => ({
    id: r.id,
    text: r.text,
    why: r.why,
    project: r.project_id ? { id: r.project_id, name: r.project_name ?? "" } : null,
    state: r.state,
    by: r.agent_id ? { agentId: r.agent_id, name: r.agent_name ?? "" } : null,
    taskRef: r.task_ref,
    itemId: r.item_id,
    createdAt: r.created_at.toISOString(),
    activatedAt: r.activated_at?.toISOString() ?? null,
  });
  const entry = (action: string, id: string, summary: string, details: Record<string, unknown>, who: { actorType: "owner" | "agent"; agentId?: string | null }): NewEntry => ({
    at: new Date(now()).toISOString(),
    actorType: who.actorType,
    actorId: who.actorType === "agent" ? (who.agentId ?? null) : null,
    agentId: who.agentId ?? null,
    runId: null,
    taskId: null,
    action,
    targetType: "lesson",
    targetId: id,
    summary: summary.slice(0, 300),
    details,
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
  const get = async (id: string, c: Pick<pg.Pool, "query"> = d.pool): Promise<LessonView> => {
    if (!UUID.test(id)) throw new LessonError("not_found");
    const r = (await c.query<Row>(`${SELECT} WHERE l.id = $1`, [id])).rows[0];
    if (!r) throw new LessonError("not_found");
    return view(r);
  };
  const projectOf = async (v: unknown, c: Pick<pg.Pool, "query">): Promise<string | null> => {
    if (v === undefined || v === null || v === "") return null;
    if (typeof v !== "string" || !UUID.test(v)) throw new LessonError("bad_input", "projectId");
    if (!(await c.query(`SELECT 1 FROM ${s}.project WHERE id = $1`, [v])).rowCount) throw new LessonError("bad_input", "projectId", "That project isn't here.");
    return v;
  };
  const full = async (c: Pick<pg.Pool, "query">) => ((await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${s}.lesson WHERE state = 'active'`)).rows[0]!.n >= MAX_LESSONS);

  return {
    async page(): Promise<LessonsPage> {
      const rows = (await d.pool.query<Row>(`${SELECT} WHERE l.state IN ('proposed', 'active') ORDER BY coalesce(l.activated_at, l.created_at) DESC, l.id`)).rows.map(view);
      const projects = (await d.pool.query<{ id: string; name: string }>(`SELECT id, name FROM ${s}.project ORDER BY name, id`)).rows;
      return { max: MAX_LESSONS, proposed: rows.filter((r) => r.state === "proposed").reverse(), active: rows.filter((r) => r.state === "active"), projects };
    },

    /** The owner's own lesson: in use at once. */
    async write(body: Record<string, unknown>): Promise<LessonView> {
      const t = text(body.text, "text", 300);
      const why = text(body.why, "why", 600, false);
      return inTx(async (c) => {
        const projectId = await projectOf(body.projectId, c);
        if (await full(c)) throw new LessonError("full", null, `${MAX_LESSONS} lessons are in use. Retire one first.`);
        const id = (await c.query<{ id: string }>(`INSERT INTO ${s}.lesson (text, why, project_id, state, activated_at) VALUES ($1, $2, $3, 'active', $4) RETURNING id`, [t, why, projectId, new Date(now())])).rows[0]!.id;
        await appendInTransaction(c, [entry("lesson.written", id, `The owner wrote a lesson: ${t}`, { projectId }, { actorType: "owner" })]);
        return get(id, c);
      });
    },

    /** A Weemuu's proposal from its run (propose_lesson): a lesson item for the owner's yes. */
    async propose(caller: { runId: string; agentId: string }, body: Record<string, unknown>, ctx: { chatId: string | null; taskRef: string | null; projectId: string | null; agentName: string }): Promise<{ lesson: LessonView; itemId: string }> {
      const t = text(body.text, "text", 300);
      const why = [text(body.why, "why", 300, false), text(body.caughtBy, "caughtBy", 200, false)].filter(Boolean).join(" Caught by: ");
      const id = await inTx(async (c) => {
        const r = (await c.query<{ id: string }>(`INSERT INTO ${s}.lesson (text, why, project_id, state, agent_id, task_ref) VALUES ($1, $2, $3, 'proposed', $4, $5) RETURNING id`, [t, why.slice(0, 600), ctx.projectId, caller.agentId, ctx.taskRef])).rows[0]!;
        await appendInTransaction(c, [entry("lesson.proposed", r.id, `${ctx.agentName} proposed a lesson: ${t}`, { projectId: ctx.projectId, runId: caller.runId }, { actorType: "agent", agentId: caller.agentId })]);
        return r.id;
      });
      const item = await d.items.raise({ kind: "lesson", title: `${ctx.agentName} proposes a lesson: ${t}`, why, agentId: caller.agentId, runId: caller.runId, chatId: ctx.chatId, projectId: ctx.projectId, taskRef: ctx.taskRef, payload: { lessonId: id, text: t } });
      await d.pool.query(`UPDATE ${s}.lesson SET item_id = $2 WHERE id = $1`, [id, item.id]);
      return { lesson: await get(id), itemId: item.id };
    },

    async retire(id: string): Promise<LessonView> {
      return inTx(async (c) => {
        const l = await get(id, c);
        if (l.state !== "active") throw new LessonError("bad_state", null, "Only a lesson in use can be retired.");
        await c.query(`UPDATE ${s}.lesson SET state = 'retired', retired_at = $2 WHERE id = $1`, [id, new Date(now())]);
        await appendInTransaction(c, [entry("lesson.retired", id, `The owner retired a lesson: ${l.text}`, {}, { actorType: "owner" })]);
        return get(id, c);
      });
    },

    /** The lessons in use for a run: its project's and every project's, newest first. */
    async forRun(projectId: string | null): Promise<string[]> {
      const r = await d.pool.query<{ text: string }>(
        `SELECT text FROM ${s}.lesson WHERE state = 'active' AND (project_id IS NULL OR project_id = $1) ORDER BY activated_at DESC, id LIMIT ${RUN_LESSONS}`,
        [projectId && UUID.test(projectId) ? projectId : null],
      );
      return r.rows.map((x) => x.text);
    },
  };
}

export type LeanLessons = ReturnType<typeof createLessons>;

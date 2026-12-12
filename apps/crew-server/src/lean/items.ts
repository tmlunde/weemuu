// Needs you (part 6; lean spec §4.3 "one ask path") over lean.item (095): every ask the owner
// answers is one row, answered through one route and undone through one, whatever its kind.
//   access       a Weemuu wants to change a server: once per Weemuu, server and task (the scope:
//                the thread's task, else the thread). Allow for this task is a write grant with
//                that scope (lean.grant.scope), remembered until the task is done (endScope) or
//                the owner undoes it. The broker (src/broker/ssh.ts) raises it and reads it.
//   plan         one OK for a plan
//   design_pick  one of the designs offered
//   question     a Weemuu's real question: one of its options or the owner's own words. An
//                option marked read ({projectId, option}) raises that project to Read, and its
//                Undo sets the level back (the bug queue.decide had: no Undo, no read).
//   comment      a design comment sent back to its maker: the owner's yes already, so it can be
//                undone (taken back) and never waits
//   lesson       a Weemuu's proposed lesson (part 8, lean/lessons.ts): yes puts it in use, no
//                declines it (a note sends it back to the Weemuu), Undo proposes it again
//   tool         a Weemuu asks for one of Weemuu's kits (request_tool, lean/kits.ts request): yes
//                (Install) gives that Weemuu the kit (lean.kit_grant, this item's) in the answer's
//                transaction, and the install starts after it commits (lean/kits.ts approved); Undo
//                takes the kit back (an install made stays: Remove is on Tools)
//   git          a Weemuu asks weemuu to push or open a pull request (lean/git-actions.ts): yes makes
//                it once, after the answer commits (wire/lean.ts resume); it can't be undone
//   the old kinds the pages still show (proposal, result_to_review, …): yes or no
// Rules: the owner answers, once (a second press changes nothing). An Undo makes the ask open
// again (state undone) and takes back what the answer did. Every raise, answer, grant and undo
// is written to the task log in the answer's transaction. After it commits, the asking thread's
// Weemuu is resumed (resume) and a new ask is told on Telegram (notify), outside it.
import { isAgentMode } from "../runs/mode.ts";
import type pg from "pg";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";
import { roleById } from "../roles.ts";
import { isLevel, type Access, type Level } from "./access.ts";
import { commandAskOf, grantCommand } from "./command-asks.ts";

export const ITEM_KINDS = ["access", "plan", "design_pick", "question", "comment", "proposal", "result_to_review", "ship", "lesson", "stuck", "hire", "always_ask", "change", "design_plan", "view", "tool", "git", "for_you"] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
export type ItemState = "open" | "yes" | "no" | "undone";
export type Via = "web" | "telegram";
/** Commands one access ask lists at most; later ones join the Weemuu's next ask. */
export const MAX_COMMANDS = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TASK_REF = /^[A-Z][A-Z0-9]{1,5}-[0-9]{1,6}(\.[0-9]{1,2})?$/;
const LIST_LIMIT = 200;
/** Lessons in use at most (lean/lessons.ts MAX_LESSONS). */
const MAX_ACTIVE_LESSONS = 25;

export class ItemError extends Error {
  readonly code: "not_found" | "bad_input" | "answered" | "not_answered" | "stale" | "not_yet";
  constructor(code: ItemError["code"], message?: string) {
    super(message ?? code);
    this.name = "ItemError";
    this.code = code;
  }
}

export type Face = { colour: string; ears: string } | null;
/** One ask as every page draws it: the thread's card, Needs you's row and detail, Telegram. */
export interface ItemView {
  id: string;
  kind: ItemKind;
  state: ItemState;
  title: string;
  why: string;
  agent: { id: string; name: string; role: string; face: Face } | null;
  chatId: string | null;
  chatTitle: string | null;
  taskRef: string | null;
  project: { id: string; name: string } | null;
  payload: Record<string, unknown> & { commands?: string[]; options?: unknown[]; server?: string; serverId?: string; scope?: string };
  answer: { choice?: string; text?: string; note?: string; before?: string } | null;
  answeredAt: string | null;
  answeredBy: "owner" | "lead" | null;
  createdAt: string;
  /** Its task is done or dropped: the answer stands, with no Undo. */
  closed: boolean;
  /**
   * A question's board: the last one made in its thread before it was asked (lean/boards.ts), so the
   * card shows what it asks about.
   */
  board: ItemBoard | null;
}
export interface ItemBoard {
  ref: string;
  label: string | null;
  kind: string;
  version: number;
  /** A prototype's screens' titles, in order: screen n is the file screen-<n>.html. */
  screens: string[];
}

/** The scope a write is remembered for: the thread's task, else the thread, else the run. */
export function scopeOf(o: { taskRef: string | null; chatId: string | null; runId: string | null }): string {
  if (o.taskRef && TASK_REF.test(o.taskRef)) return o.taskRef;
  if (o.chatId) return `chat:${o.chatId}`;
  return `run:${o.runId}`;
}

/** What the scope reads as on the card: "PHS-41", or "this conversation". */
export const scopeWords = (scope: string) => (TASK_REF.test(scope) ? scope : scope.startsWith("chat:") ? "this conversation" : "this run");

export interface ItemDeps {
  pool: pg.Pool;
  schema: string;
  /** The one access level per project (lean/access.ts), for a question's read option. */
  access?: Pick<Access, "setLevel" | "raiseTo"> | null;
  /** After an answer commits: the asking Weemuu goes on (lean/chats.ts resume). */
  resume?: (item: ItemView, outcome: "yes" | "no") => Promise<unknown>;
  /**
   * A For you card's Done (process.md §For you): Weemuu runs its check first (the repo is there, the
   * site answers); not ok, the card stays open and says what's missing.
   */
  checkForYou?: (item: ItemView) => Promise<{ ok: true } | { ok: false; why: string }>;
  /** After a new ask commits: Telegram (lean/telegram.ts notify). */
  notify?: (item: ItemView) => Promise<void>;
  log?: (line: string) => void;
  now?: () => number;
}

type Row = {
  id: string; kind: ItemKind; state: ItemState; title: string; why: string; agent_id: string | null; agent_name: string | null; agent_role: string | null; agent_face: Face;
  chat_id: string | null; chat_title: string | null; task_ref: string | null; project_id: string | null; project_name: string | null; payload: ItemView["payload"]; answer: ItemView["answer"];
  answered_at: Date | null; answered_by: "owner" | "lead" | null; created_at: Date; closed: boolean;
  b_ref: string | null; b_label: string | null; b_kind: string | null; b_version: number | null; b_screens: unknown;
};

/**
 * A question's option that raises its project's level when picked: payload.level {projectId,
 * option, to} (the git tool's "Set it to Work"), or the older payload.read {projectId, option}
 * (to Read). Never lowers: a project already there stays as it is.
 */
export function levelOption(payload: Record<string, unknown>): { projectId: string; option: number; to: Level } | null {
  const l = (payload.level ?? payload.read) as { projectId?: unknown; option?: unknown; to?: unknown } | undefined;
  if (!l || typeof l !== "object" || typeof l.projectId !== "string" || !UUID.test(l.projectId) || typeof l.option !== "number") return null;
  const to = payload.level ? l.to : "read";
  if (to !== "read" && to !== "work" && to !== "ship") return null;
  return { projectId: l.projectId, option: l.option, to };
}

/**
 * ask_auto's option (stuck-work §13): the Weemuu asked to work in Auto; this option puts it there
 * (and the task it asked from, when that task has its own mode). The owner's only: never the lead's.
 */
export function modeOption(payload: Record<string, unknown>): { agentId: string; option: number; taskRef: string | null } | null {
  const m = payload.mode as { agentId?: unknown; option?: unknown; to?: unknown; taskRef?: unknown } | undefined;
  if (!m || typeof m !== "object" || typeof m.agentId !== "string" || !UUID.test(m.agentId) || typeof m.option !== "number" || m.to !== "auto") return null;
  return { agentId: m.agentId, option: m.option, taskRef: typeof m.taskRef === "string" ? m.taskRef : null };
}

const MODE_NAMES: Record<string, string> = { plan: "Plan", design: "Design", manual: "Manual", accept_edits: "Accept edits", auto: "Auto" };

const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() && v.length <= max ? v.trim() : null);

export function createItems(d: ItemDeps) {
  const s = d.schema;
  const now = d.now ?? Date.now;
  const log = d.log ?? (() => undefined);

  const SELECT = `SELECT i.id, i.kind, i.state, i.title, i.why, i.agent_id, a.name AS agent_name, a.role AS agent_role, a.face AS agent_face, i.chat_id, c.title AS chat_title,
            i.task_ref, i.project_id, p.name AS project_name, i.payload, i.answer, i.answered_at, i.answered_by, i.created_at,
            EXISTS (SELECT 1 FROM ${s}.task t WHERE t.ref = i.task_ref AND t.state IN ('done', 'dropped')) AS closed,
            bd.ref AS b_ref, bd.label AS b_label, bd.kind AS b_kind, bd.version AS b_version, bd.screens AS b_screens
       FROM ${s}.item i LEFT JOIN ${s}.agent a ON a.id = i.agent_id LEFT JOIN ${s}.chat c ON c.id = i.chat_id LEFT JOIN ${s}.project p ON p.id = i.project_id
            LEFT JOIN LATERAL (SELECT b.ref, b.label, b.kind, b.version, jsonb_path_query_array(coalesce(bv.flow, '{}'), '$.screens[*].title') AS screens
                                 FROM ${s}.board b JOIN ${s}.board_version bv ON bv.board_id = b.id AND bv.v = b.version
                                WHERE i.kind = 'question' AND b.chat_id = i.chat_id AND b.created_at <= i.created_at + interval '1 minute'
                                ORDER BY b.created_at DESC LIMIT 1) bd ON true`;

  const view = (r: Row): ItemView => ({
    id: r.id,
    kind: r.kind,
    state: r.state,
    title: r.title,
    why: r.why,
    agent: r.agent_id ? { id: r.agent_id, name: r.agent_name ?? "", role: roleById(r.agent_role ?? "")?.label ?? r.agent_role ?? "", face: r.agent_face } : null,
    chatId: r.chat_id,
    chatTitle: r.chat_title,
    taskRef: r.task_ref,
    project: r.project_id ? { id: r.project_id, name: r.project_name ?? "" } : null,
    payload: r.payload,
    answer: r.answer,
    answeredAt: r.answered_at?.toISOString() ?? null,
    answeredBy: r.answered_by,
    createdAt: r.created_at.toISOString(),
    closed: r.closed,
    board: r.b_ref ? { ref: r.b_ref, label: r.b_label, kind: r.b_kind ?? "file", version: r.b_version ?? 1, screens: (Array.isArray(r.b_screens) ? r.b_screens : []).filter((x): x is string => typeof x === "string").slice(0, 12) } : null,
  });

  async function rows(where: string, args: unknown[], c: Pick<pg.Pool, "query"> = d.pool, lock = false): Promise<ItemView[]> {
    return (await c.query<Row>(`${SELECT} WHERE ${where}${lock ? " FOR UPDATE OF i" : ""}`, args)).rows.map(view);
  }

  async function get(id: string, c: Pick<pg.Pool, "query"> = d.pool, lock = false): Promise<ItemView> {
    if (!UUID.test(id)) throw new ItemError("not_found");
    const r = (await rows("i.id = $1", [id], c, lock))[0];
    if (!r) throw new ItemError("not_found");
    return r;
  }

  const entry = (action: string, targetType: string, targetId: string, summary: string, details: Record<string, unknown>, who: { actorType: "owner" | "agent" | "system"; agentId?: string | null; runId?: string | null }): NewEntry => ({
    at: new Date(now()).toISOString(),
    actorType: who.actorType,
    actorId: who.actorType === "agent" ? (who.agentId ?? null) : who.actorType === "system" ? "weemuu" : null,
    agentId: who.agentId ?? null,
    runId: who.runId ?? null,
    taskId: null,
    action,
    targetType,
    targetId,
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

  const after = (what: string, p: Promise<void> | undefined) => void p?.catch((e: unknown) => log(`items: ${what} failed: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`));

  /** A new ask of any kind. `answered`: the owner's own act (a comment sent back), already yes. */
  async function raise(o: { kind: ItemKind; title: string; why?: string; agentId?: string | null; runId?: string | null; chatId?: string | null; projectId?: string | null; taskRef?: string | null; payload?: Record<string, unknown>; answered?: boolean }): Promise<ItemView> {
    if (!(ITEM_KINDS as readonly string[]).includes(o.kind)) throw new ItemError("bad_input", "kind");
    const item = await inTx(async (c) => {
      const yes = o.answered === true;
      const id = (await c.query<{ id: string }>(
        `INSERT INTO ${s}.item (kind, agent_id, chat_id, project_id, task_ref, title, why, payload, state, answer, answered_at, answered_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
        [o.kind, o.agentId ?? null, o.chatId ?? null, o.projectId ?? null, o.taskRef ?? null, o.title.slice(0, 300), (o.why ?? "").slice(0, 4000), JSON.stringify(o.payload ?? {}), yes ? "yes" : "open", yes ? JSON.stringify({ choice: "yes" }) : null, yes ? new Date(now()) : null, yes ? "owner" : null],
      )).rows[0]!.id;
      await appendInTransaction(c, [entry("item.raised", "item", id, `${o.kind}: ${o.title}`, { kind: o.kind, chatId: o.chatId ?? null }, yes ? { actorType: "owner" } : { actorType: "agent", agentId: o.agentId ?? null, runId: o.runId ?? null })]);
      return get(id, c);
    });
    if (item.state === "open") after("notify", d.notify?.(item));
    return item;
  }

  return {
    get,
    raise,

    /**
     * A write on a server with no yes for this task: the Weemuu's open ask for (agent, server,
     * scope), with the command added, or a new one. `created` false: it joined a waiting ask.
     */
    /**
     * ask_auto (stuck-work §13): the Weemuu asks once to work in Auto. One card at a time, none after
     * an answer this week, none from a run in Auto already. Its first option is modeOption's.
     */
    async askAuto(caller: { runId: string; agentId: string }, why: string, ctx: { chatId: string | null; taskRef: string | null; projectId: string | null }): Promise<{ itemId?: string; shown: string; message: string }> {
      const me = (await d.pool.query<{ name: string; mode: string }>(`SELECT name, mode FROM ${s}.agent WHERE id = $1`, [caller.agentId])).rows[0];
      if (!me) throw new ItemError("stale", "Weemuu doesn't know this Weemuu.");
      const run = (await d.pool.query<{ mode: string | null }>(`SELECT mode FROM ${s}.run WHERE id = $1`, [caller.runId])).rows[0];
      if (run?.mode === "auto") return { shown: "In Auto already", message: "You work in Auto already. Go on." };
      const asked = (await d.pool.query<{ state: string }>(
        `SELECT state FROM ${s}.item WHERE kind = 'question' AND agent_id = $1 AND payload ? 'mode' AND (state IN ('open', 'undone') OR (state IN ('yes', 'no') AND answered_at > $2)) ORDER BY created_at DESC LIMIT 1`,
        [caller.agentId, new Date(now() - 7 * 86_400_000)],
      )).rows[0];
      if (asked?.state === "open" || asked?.state === "undone") return { shown: "Asked already", message: "You asked for Auto already; the owner hasn't answered. Go on meanwhile." };
      if (asked) return { shown: "Answered this week", message: "The owner answered your Auto ask this week. Don't ask again: go on in your mode." };
      const item = await raise({
        kind: "question",
        title: `${me.name} asks to work in Auto`,
        why: `${why} In Auto, ${me.name} runs commands, pushes and server changes it may make without Allow cards, each logged; only the hard limits stop it. A push on a project at Read still asks you. Undo puts ${me.name} back in ${MODE_NAMES[me.mode] ?? me.mode}.`.slice(0, 1500),
        agentId: caller.agentId,
        runId: caller.runId,
        chatId: ctx.chatId,
        projectId: ctx.projectId,
        taskRef: ctx.taskRef,
        payload: { options: [`Put ${me.name} in Auto`, "Not now"], recommended: 0, mode: { agentId: caller.agentId, option: 0, to: "auto", ...(ctx.taskRef ? { taskRef: ctx.taskRef } : {}) } },
      });
      return { itemId: item.id, shown: "Asked you for Auto", message: "Asked the owner. Go on with what you can meanwhile; you're brought back with their answer." };
    },

    async raiseAccess(o: { agentId: string; runId: string | null; chatId: string | null; projectId: string | null; taskRef: string | null; scope: string; server: { id: string; label: string }; command: string }): Promise<{ item: ItemView; created: boolean }> {
      const waiting = (await rows(`i.kind = 'access' AND i.state IN ('open', 'undone') AND i.agent_id = $1 AND i.payload ->> 'serverId' = $2 AND i.payload ->> 'scope' = $3`, [o.agentId, o.server.id, o.scope]))[0];
      if (waiting) {
        const list = waiting.payload.commands ?? [];
        if (!list.includes(o.command) && list.length < MAX_COMMANDS) await d.pool.query(`UPDATE ${s}.item SET payload = jsonb_set(payload, '{commands}', $2::jsonb) WHERE id = $1`, [waiting.id, JSON.stringify([...list, o.command])]);
        return { item: await get(waiting.id), created: false };
      }
      const name = (await d.pool.query<{ name: string }>(`SELECT name FROM ${s}.agent WHERE id = $1`, [o.agentId])).rows[0]?.name ?? "A Weemuu";
      try {
        const item = await raise({
          kind: "access",
          agentId: o.agentId,
          runId: o.runId,
          chatId: o.chatId,
          projectId: o.projectId,
          taskRef: o.taskRef,
          title: `${name} wants to make changes on server ${o.server.label} for this task`,
          payload: { server: o.server.label, serverId: o.server.id, scope: o.scope, commands: [o.command] },
        });
        return { item, created: true };
      } catch (e) {
        // Two writes at once: the other made the ask; join it.
        if ((e as { code?: string }).code !== "23505") throw e;
        const w = (await rows(`i.kind = 'access' AND i.state IN ('open', 'undone') AND i.agent_id = $1 AND i.payload ->> 'serverId' = $2 AND i.payload ->> 'scope' = $3`, [o.agentId, o.server.id, o.scope]))[0];
        if (!w) throw e;
        return { item: w, created: false };
      }
    },

    /** The owner said Allow for this task: a live write grant for (agent, server, scope). */
    async taskGrant(agentId: string, connectionId: string, scope: string): Promise<boolean> {
      const r = await d.pool.query(`SELECT 1 FROM ${s}."grant" WHERE agent_id = $1 AND connection_id = $2 AND scope = $3 AND ended_at IS NULL AND level = 'write'`, [agentId, connectionId, scope]);
      return (r.rowCount ?? 0) > 0;
    },

    /** Needs you in one read: what waits (oldest first), then what was answered lately (newest first). */
    async list(): Promise<{ open: ItemView[]; answered: ItemView[] }> {
      const open = await rows(`i.state IN ('open', 'undone') ORDER BY i.created_at, i.id LIMIT ${LIST_LIMIT}`, []);
      const answered = await rows(`i.state IN ('yes', 'no') AND i.answered_at > now() - interval '7 days' ORDER BY i.answered_at DESC, i.id LIMIT ${LIST_LIMIT}`, []);
      return { open, answered };
    },

    /** A task's asks, open and answered, for the record's cards (part 7). */
    async ofTask(ref: string): Promise<ItemView[]> {
      return TASK_REF.test(ref) ? rows(`i.task_ref = $1 ORDER BY i.created_at, i.id LIMIT ${LIST_LIMIT}`, [ref]) : [];
    },

    /** A thread's asks, open and answered, for its cards. */
    async ofChat(chatId: string): Promise<ItemView[]> {
      return rows(`i.chat_id = $1 ORDER BY i.created_at, i.id LIMIT ${LIST_LIMIT}`, [chatId]);
    },

    /**
     * A task's latest card with this payload key (or of these kinds): its state, when it was made,
     * and the owner's choice. Ship's sweep reads it to keep one card open, and to leave alone what
     * the owner said Leave it to.
     */
    async lastCard(taskRef: string, by: { key?: string; kinds?: string[] }): Promise<{ id: string; state: string; createdAt: string; choice: string | null } | null> {
      const r = (
        await d.pool.query<{ id: string; state: string; created_at: Date; choice: string | null }>(
          `SELECT id, state, created_at, answer->>'choice' AS choice FROM ${d.schema}.item WHERE task_ref = $1 AND ${by.key ? "payload ? $2" : "kind = ANY($2::text[])"} ORDER BY created_at DESC, id DESC LIMIT 1`,
          [taskRef, by.key ?? by.kinds ?? []],
        )
      ).rows[0];
      return r ? { id: r.id, state: r.state, createdAt: r.created_at.toISOString(), choice: r.choice } : null;
    },

    /** Whether a task has an open "how is this repo checked" card for this repo (ship.ts noCiCard). */
    async openNoCi(taskRef: string, repo: string): Promise<boolean> {
      return (await d.pool.query(`SELECT 1 FROM ${d.schema}.item WHERE task_ref = $1 AND state IN ('open', 'undone') AND lower(payload->>'noCi') = lower($2) LIMIT 1`, [taskRef, repo])).rows.length > 0;
    },

    /** Closes a task's open cards with this payload key as covered: what they asked for changed (Ship's sweep). */
    async coverOpen(taskRef: string, key: string, why: string): Promise<number> {
      const r = await d.pool.query(`UPDATE ${d.schema}.item SET state = 'yes', answer = jsonb_build_object('covered', $3::text), answered_by = 'owner', answered_at = now() WHERE task_ref = $1 AND payload ? $2 AND state IN ('open', 'undone')`, [taskRef, key, why]);
      return r.rowCount ?? 0;
    },

    /** Closes every open card of a task as covered: the task is finished, so none of them is asked any more (ship.ts finish). */
    async coverTask(taskRef: string, why: string): Promise<number> {
      const r = await d.pool.query(`UPDATE ${d.schema}.item SET state = 'yes', answer = jsonb_build_object('covered', $2::text), answered_by = 'owner', answered_at = now() WHERE task_ref = $1 AND state IN ('open', 'undone')`, [taskRef, why]);
      return r.rowCount ?? 0;
    },

    /** Whether a task has an open card of one of these kinds (one Ship card at a time). */
    async openOfKind(taskRef: string, kinds: string[]): Promise<boolean> {
      return (await d.pool.query(`SELECT 1 FROM ${d.schema}.item WHERE task_ref = $1 AND state IN ('open', 'undone') AND kind = ANY($2::text[]) LIMIT 1`, [taskRef, kinds])).rows.length > 0;
    },

    /** Whether a task has an open card whose payload has this key (one such card at a time). */
    async openWith(taskRef: string, key: string): Promise<boolean> {
      return (await d.pool.query(`SELECT 1 FROM ${d.schema}.item WHERE task_ref = $1 AND state IN ('open', 'undone') AND payload ? $2 LIMIT 1`, [taskRef, key])).rows.length > 0;
    },

    /**
     * The one answer route. `choice`: yes or no; a question's option; a design pick's option id.
     * `text`: a question's own words. `note`: why, on any kind.
     */
    /**
     * The one answer: the owner's, or the lead's in the owner's place (lean/lead-answers.ts, `by`):
     * the same grant, resume and Undo; answered_by lead, logged as the lead's.
     */
    async answer(id: string, body: Record<string, unknown>, via: Via, by?: { lead: { id: string; name: string } } | { setup: { briefItemId: string } }): Promise<ItemView> {
      const lead = by && "lead" in by ? by.lead : null;
      // A plan inside the brief the owner OK'd (lean/task-setup.ts cover): the owner's yes given in that brief, said by Weemuu.
      const covered = by && "setup" in by ? by.setup.briefItemId : null;
      const actor = lead ? { actorType: "agent" as const, agentId: lead.id } : covered ? { actorType: "system" as const } : { actorType: "owner" as const };
      const whoSaid = lead ? lead.name : covered ? "Weemuu, inside the brief the owner OK'd," : "The owner";
      const choice = str(body.choice, 300);
      const text = str(body.text, 4000);
      const note = body.note === undefined || body.note === null || body.note === "" ? null : str(body.note, 4000);
      if (body.note !== undefined && body.note !== null && body.note !== "" && note === null) throw new ItemError("bad_input", "note");
      // A For you card: only the owner says it's done, and only once Weemuu sees it is.
      const pre = await get(id);
      // AWS Amplify's cards (lean/amplify.ts): their answers build again or add a domain on AWS, the owner's alone.
      if (lead && (pre.payload.amplifyBuild !== undefined || pre.payload.amplifyDomain !== undefined)) throw new ItemError("stale", "Only the owner changes what runs on AWS.");
      if (pre.kind === "for_you") {
        if (lead) throw new ItemError("stale", "Only the owner says a part for them is done.");
        if (choice === "Done" && d.checkForYou && pre.state !== "yes" && pre.state !== "no") {
          const ok = await d.checkForYou(pre);
          if (!ok.ok) throw new ItemError("not_yet", ok.why);
        }
      }
      const done = await inTx(async (c) => {
        const it = await get(id, c, true);
        if (it.state === "yes" || it.state === "no") throw new ItemError("answered", "This was answered already.");
        let state: "yes" | "no";
        const answer: Record<string, string> = {};
        const extra: NewEntry[] = [];
        if (it.kind === "question") {
          const options = (Array.isArray(it.payload.options) ? it.payload.options : []).filter((o): o is string => typeof o === "string");
          if (choice !== null) {
            if (!options.includes(choice)) throw new ItemError("bad_input", "choice");
            answer.choice = choice;
          } else if (text !== null) answer.text = text;
          else throw new ItemError("bad_input", "choice");
          state = "yes";
          // An option that raises the project's level: the read ask's, or the git tool's "Set it to Work".
          const raise = levelOption(it.payload);
          if (raise && choice !== null && options.indexOf(choice) === raise.option && d.access) {
            const r = await d.access.raiseTo(raise.projectId, raise.to, { by: "owner", via: "allow_card", client: c });
            if (r.from !== r.level) answer.before = r.from;
          }
          // ask_auto's card: Auto for the Weemuu (and its task, if that has a mode of its own); Undo puts both back.
          const auto = modeOption(it.payload);
          if (auto && choice !== null && options.indexOf(choice) === auto.option) {
            if (lead) throw new ItemError("stale", "Only the owner puts a Weemuu in Auto.");
            const was = (await c.query<{ name: string; mode: string }>(`SELECT name, mode FROM ${s}.agent WHERE id = $1 FOR UPDATE`, [auto.agentId])).rows[0];
            if (!was) throw new ItemError("stale", "This ask lost its Weemuu.");
            const task = auto.taskRef ? (await c.query<{ mode: string | null }>(`UPDATE ${s}.task t SET mode = 'auto' FROM (SELECT id, mode FROM ${s}.task WHERE ref = $1 FOR UPDATE) old WHERE t.id = old.id AND old.mode IS NOT NULL AND old.mode <> 'auto' RETURNING old.mode`, [auto.taskRef])).rows[0] : undefined;
            await c.query(`UPDATE ${s}.agent SET mode = 'auto' WHERE id = $1`, [auto.agentId]);
            answer.modeBefore = was.mode;
            if (task?.mode) answer.taskModeBefore = task.mode;
            extra.push(entry("agent.settings", "agent", auto.agentId, `The owner put ${was.name} in Auto, as ${was.name} asked${task ? ` (and ${auto.taskRef})` : ""}`, { before: { mode: was.mode }, after: { mode: "auto" }, itemId: id, via }, { actorType: "owner", agentId: auto.agentId }));
          }
          // A command card (lean/command-asks.ts): its Allow is a grant, from the Weemuu's next try.
          const cmd = commandAskOf(it.payload);
          if (cmd && choice !== null && it.agent) {
            const granted = await grantCommand(c, s, { itemId: id, agentId: it.agent.id, ask: cmd, option: options.indexOf(choice), at: new Date(now()) });
            if (granted) extra.push(entry("command.granted", "agent", it.agent.id, `${whoSaid} let ${it.agent.name} run ${granted}`, { agentId: it.agent.id, scope: cmd.scope, tool: cmd.tool, itemId: id, via, ...(lead ? { lead: lead.name } : {}) }, lead ? actor : { actorType: "owner", agentId: it.agent.id }));
          }
        } else if (it.kind === "design_pick") {
          const ids = (Array.isArray(it.payload.options) ? it.payload.options : []).map((o) => (o && typeof o === "object" ? (o as { id?: unknown }).id : null)).filter((x): x is string => typeof x === "string");
          if (choice === null || !ids.includes(choice)) throw new ItemError("bad_input", "choice");
          answer.choice = choice;
          state = "yes";
        } else if (it.kind === "for_you") {
          // Done (its check passed above), or I can't: the team hears why (the note) and finds another way.
          // The live check's card may offer one more: "Add app.earnest.io to Amplify" (lean/amplify.ts addDomain).
          const add = (it.payload.amplifyDomain as { add?: unknown } | undefined)?.add;
          const adds = typeof add === "string" && add.length > 0 && choice === add;
          if (choice !== "Done" && choice !== "I can't" && !adds) throw new ItemError("bad_input", "choice");
          if (choice === "I can't" && !note) throw new ItemError("bad_input", "note");
          answer.choice = choice;
          state = choice === "I can't" ? "no" : "yes";
        } else if (it.kind === "comment") {
          throw new ItemError("answered", "A comment sent back is answered already.");
        } else {
          if (choice !== "yes" && choice !== "no") throw new ItemError("bad_input", "choice");
          answer.choice = choice;
          state = choice;
        }
        if (note) answer.note = note;
        if (lead) answer.lead = lead.name;
        if (covered) {
          if (it.kind !== "plan") throw new ItemError("stale", "Only a plan is covered by a brief.");
          answer.covered = covered;
        }
        await c.query(`UPDATE ${s}.item SET state = $2, answer = $3, answered_at = $4, answered_by = $5, undone_at = NULL WHERE id = $1`, [id, state, JSON.stringify(answer), new Date(now()), lead ? "lead" : "owner"]);
        const log: NewEntry[] = [entry("item.answered", "item", id, `${whoSaid} answered ${it.kind} "${it.title}": ${answer.choice ?? "in words"}${lead ? " for the owner" : via === "telegram" ? " via Telegram" : ""}`, { kind: it.kind, choice: answer.choice ?? null, via, chatId: it.chatId, ...(lead ? { lead: lead.name } : {}), ...(covered ? { coveredBy: covered } : {}) }, actor), ...extra];
        if (it.kind === "access" && state === "yes") {
          const serverId = String(it.payload.serverId ?? "");
          const scope = String(it.payload.scope ?? "");
          if (!UUID.test(serverId) || !it.agent || !scope) throw new ItemError("stale", "This ask lost its server or Weemuu.");
          const exists = await c.query(`SELECT 1 FROM ${s}.connection WHERE id = $1 AND kind = 'server'`, [serverId]);
          if (!exists.rowCount) throw new ItemError("stale", "That server isn't in Connections any more.");
          await c.query(`INSERT INTO ${s}."grant" (connection_id, agent_id, level, scope, item_id, granted_at) VALUES ($1, $2, 'write', $3, $4, $5) ON CONFLICT DO NOTHING`, [serverId, it.agent.id, scope, id, new Date(now())]);
          log.push(entry("grant.task_added", "connection", serverId, `${whoSaid} let ${it.agent.name} change ${String(it.payload.server ?? "a server")} for ${scopeWords(scope)}`, { agentId: it.agent.id, scope, itemId: id, via, ...(lead ? { lead: lead.name } : {}) }, actor));
        }
        if (it.kind === "lesson") {
          const lessonId = String(it.payload.lessonId ?? "");
          if (!UUID.test(lessonId)) throw new ItemError("stale", "This ask lost its lesson.");
          if (state === "yes" && (await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${s}.lesson WHERE state = 'active'`)).rows[0]!.n >= MAX_ACTIVE_LESSONS) throw new ItemError("stale", `${MAX_ACTIVE_LESSONS} lessons are in use. Retire one on Lessons first.`);
          const moved = await c.query(`UPDATE ${s}.lesson SET state = $2, activated_at = $3 WHERE id = $1 AND state = 'proposed'`, [lessonId, state === "yes" ? "active" : "declined", state === "yes" ? new Date(now()) : null]);
          if (!moved.rowCount) throw new ItemError("stale", "This lesson isn't waiting any more.");
        }
        if (it.kind === "tool" && state === "yes") {
          const kit = String(it.payload.kit ?? "");
          if (!/^[a-z][a-z0-9-]{0,39}$/.test(kit) || !it.agent) throw new ItemError("stale", "This ask lost its kit or Weemuu.");
          await c.query(
            `INSERT INTO ${s}.kit_grant (kit, agent_id, given, item_id, changed_at) VALUES ($1, $2, true, $3, $4)
             ON CONFLICT (kit, agent_id) DO UPDATE SET given = true, item_id = EXCLUDED.item_id, changed_at = EXCLUDED.changed_at`,
            [kit, it.agent.id, id, new Date(now())],
          );
          log.push(entry("kit.granted", "kit", kit, `The owner gave ${it.agent.name} ${String(it.payload.label ?? kit)}, from a run after it's installed`, { kit, agentId: it.agent.id, itemId: id, via }, { actorType: "owner", agentId: it.agent.id }));
        }
        await appendInTransaction(c, log);
        return get(id, c);
      });
      after("resume", d.resume?.(done, done.state === "no" ? "no" : "yes").then(() => undefined));
      return done;
    },

    /** The one undo route: the ask is open again (a comment: taken back), and what the answer did is taken back. */
    async undo(id: string, via: Via): Promise<ItemView> {
      return inTx(async (c) => {
        const it = await get(id, c, true);
        if (it.state !== "yes" && it.state !== "no") throw new ItemError("not_answered", "There's no answer to undo.");
        if (it.closed) throw new ItemError("answered", `${it.taskRef ?? "Its task"} is finished, so this answer stands.`);
        if (it.kind === "comment" && it.state === "no") throw new ItemError("not_answered", "This send-back was taken back already.");
        if (it.kind === "git" && it.state === "yes") throw new ItemError("answered", "A push stays pushed, so this answer stands.");
        if (it.kind === "for_you" && it.state === "yes") throw new ItemError("answered", "The team went on from your Done, so it stands.");
        const log: NewEntry[] = [entry("item.undone", "item", id, `The owner undid their answer to ${it.kind} "${it.title}"${via === "telegram" ? " via Telegram" : ""}`, { kind: it.kind, was: it.answer, via }, { actorType: "owner" })];
        if (it.kind === "access") {
          const ended = await c.query<{ connection_id: string }>(`UPDATE ${s}."grant" SET ended_at = $2 WHERE item_id = $1 AND ended_at IS NULL RETURNING connection_id`, [id, new Date(now())]);
          for (const g of ended.rows) log.push(entry("grant.task_ended", "connection", g.connection_id, `${it.agent?.name ?? "A Weemuu"} may no longer change ${String(it.payload.server ?? "a server")} for ${scopeWords(String(it.payload.scope ?? ""))}: the owner undid the Allow`, { agentId: it.agent?.id ?? null, scope: it.payload.scope ?? null, itemId: id, why: "undo" }, { actorType: "owner" }));
        }
        const ends = await c.query<{ id: string }>(`UPDATE ${s}.command_grant SET ended_at = $2 WHERE item_id = $1 AND ended_at IS NULL RETURNING id`, [id, new Date(now())]);
        if (ends.rowCount && it.agent) log.push(entry("command.ended", "agent", it.agent.id, `${it.agent.name} may no longer run what this Allow let it: the owner undid it`, { agentId: it.agent.id, itemId: id, why: "undo" }, { actorType: "owner" }));
        // ask_auto's yes: the modes it changed go back.
        const auto = modeOption(it.payload);
        const was = it.answer as { modeBefore?: unknown; taskModeBefore?: unknown } | null;
        if (it.kind === "question" && auto && was && typeof was.modeBefore === "string" && isAgentMode(was.modeBefore)) {
          await c.query(`UPDATE ${s}.agent SET mode = $2 WHERE id = $1`, [auto.agentId, was.modeBefore]);
          if (auto.taskRef && typeof was.taskModeBefore === "string" && isAgentMode(was.taskModeBefore)) await c.query(`UPDATE ${s}.task SET mode = $2 WHERE ref = $1`, [auto.taskRef, was.taskModeBefore]);
          log.push(entry("agent.settings", "agent", auto.agentId, `${it.agent?.name ?? "A Weemuu"} is back in ${was.modeBefore}: the owner undid Auto`, { before: { mode: "auto" }, after: { mode: was.modeBefore }, itemId: id, why: "undo" }, { actorType: "owner", agentId: auto.agentId }));
        }
        const raised = levelOption(it.payload);
        if (it.kind === "question" && it.answer?.before && isLevel(it.answer.before) && raised && d.access) {
          await d.access.setLevel(raised.projectId, it.answer.before, { by: "owner", via: "allow_card", client: c });
        }
        if (it.kind === "lesson") {
          const lessonId = String(it.payload.lessonId ?? "");
          const back = UUID.test(lessonId) ? await c.query(`UPDATE ${s}.lesson SET state = 'proposed', activated_at = NULL WHERE id = $1 AND state IN ('active', 'declined')`, [lessonId]) : { rowCount: 0 };
          if (!back.rowCount) throw new ItemError("stale", "That lesson was retired since, so this answer stands.");
        }
        if (it.kind === "tool") {
          const back = await c.query(`DELETE FROM ${s}.kit_grant WHERE item_id = $1 RETURNING kit, agent_id`, [id]);
          for (const g of back.rows as { kit: string; agent_id: string }[]) log.push(entry("kit.taken", "kit", g.kit, `${it.agent?.name ?? "A Weemuu"} no longer has ${String(it.payload.label ?? g.kit)}: the owner undid the Install`, { kit: g.kit, agentId: g.agent_id, itemId: id, why: "undo" }, { actorType: "owner", agentId: g.agent_id }));
        }
        if (it.kind === "comment") await c.query(`UPDATE ${s}.item SET state = 'no', answer = '{"choice":"no"}', answered_at = $2, undone_at = $2 WHERE id = $1`, [id, new Date(now())]);
        else await c.query(`UPDATE ${s}.item SET state = 'undone', answer = NULL, answered_at = NULL, answered_by = NULL, undone_at = $2 WHERE id = $1`, [id, new Date(now())]);
        await appendInTransaction(c, log);
        return get(id, c);
      });
    },

    /** A task is done (or its thread, for a thread scope): its Allows end. */
    async endScope(scope: string): Promise<number> {
      return inTx(async (c) => {
        const ended = await c.query<{ connection_id: string; agent_id: string }>(`UPDATE ${s}."grant" SET ended_at = $2 WHERE scope = $1 AND ended_at IS NULL RETURNING connection_id, agent_id`, [scope, new Date(now())]);
        if (ended.rowCount) await appendInTransaction(c, ended.rows.map((g) => entry("grant.task_ended", "connection", g.connection_id, `A write allowed for ${scopeWords(scope)} ended: the task is done`, { agentId: g.agent_id, scope, why: "done" }, { actorType: "owner" })));
        // Commands allowed for it end with it too (lean/command-asks.ts); Always stays.
        const commands = await c.query(`UPDATE ${s}.command_grant SET ended_at = $2 WHERE scope = $1 AND ended_at IS NULL`, [scope, new Date(now())]);
        return (ended.rowCount ?? 0) + (commands.rowCount ?? 0);
      });
    },
  };
}

export type LeanItems = ReturnType<typeof createItems>;

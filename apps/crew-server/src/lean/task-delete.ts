// Delete a task for good, or start it over. Owner only (work-routes.ts; who-may.ts gives a member no write on tasks).
//   remove(ref)          a task that is done or dropped, with its parts: their threads and messages
//                        (child threads go with them), cards, boards and their files, task-scoped
//                        grants, plans and hand-ins, and the task's folders in <data>/tasks. Runs and
//                        the log stay: spend is spend, and one task.deleted line says what went.
//   startOver(ref, brief) a whole task, not done: its parts, boards, cards, plans, hand-ins and
//                        folders go; its thread is emptied and keeps the owner's new brief as its one
//                        message; the task is back at brief, doing, its turn owed, its title and ref kept.
// Both refuse while a run of the task or in its threads is running (busy): stop it first.
// A grant or lesson that came from a deleted card stays (an Always allow is the Weemuu's, not the
// task's); it just no longer points at the card.
import { rm } from "node:fs/promises";
import { join } from "node:path";
import type pg from "pg";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";
import { MAX_GOAL, WorkError } from "./work.ts";

export interface TaskDeleteDeps {
  pool: pg.Pool;
  schema: string;
  dataDir: string;
  now?: () => number;
}

export interface Removed {
  tasks: string[];
  threads: number;
  cards: number;
  boards: number;
}

export function createTaskDelete(d: TaskDeleteDeps) {
  const s = d.schema;
  const now = d.now ?? Date.now;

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

  type Task = { id: string; ref: string; title: string; state: string; parent_id: string | null; project_id: string | null };
  const one = async (c: pg.PoolClient, ref: string): Promise<Task> => {
    const t = (await c.query<Task>(`SELECT id, ref, title, state, parent_id, project_id FROM ${s}.task WHERE ref = $1 FOR UPDATE`, [ref])).rows[0];
    if (!t) throw new WorkError("not_found", null, `No task ${ref}.`);
    return t;
  };

  /** The task and its parts (one level: parts have no parts). */
  const treeOf = async (c: pg.PoolClient, t: Task): Promise<Task[]> => [t, ...(await c.query<Task>(`SELECT id, ref, title, state, parent_id, project_id FROM ${s}.task WHERE parent_id = $1 ORDER BY ref FOR UPDATE`, [t.id])).rows];

  /**
   * What a task's work left, for the given tasks: threads (with their children), cards, boards.
   * `keepChat` keeps that thread (start over), emptied.
   */
  async function clear(c: pg.PoolClient, tasks: Task[], keepChat: string | null): Promise<{ threads: number; cards: number; boards: string[]; items: string[] }> {
    const ids = tasks.map((t) => t.id);
    const refs = tasks.map((t) => t.ref);
    const chats = (await c.query<{ id: string }>(
      `WITH RECURSIVE c AS (SELECT id FROM ${s}.chat WHERE task_ref = ANY($1::text[]) OR id IN (SELECT chat_id FROM ${s}.task WHERE id = ANY($2::uuid[]) AND chat_id IS NOT NULL)
                            UNION SELECT k.id FROM ${s}.chat k JOIN c ON k.parent_chat_id = c.id)
       SELECT id FROM c`,
      [refs, ids],
    )).rows.map((r) => r.id);
    const running = await c.query(`SELECT 1 FROM ${s}.run WHERE status = 'running' AND (task_id = ANY($1::uuid[]) OR chat_id = ANY($2::uuid[])) LIMIT 1`, [ids, chats]);
    if (running.rowCount) throw new WorkError("busy", null, `A run of ${refs[0]} is still running: stop it first.`);
    const items = (await c.query<{ id: string }>(`SELECT id FROM ${s}.item WHERE task_ref = ANY($1::text[]) OR task_id = ANY($2::uuid[]) OR chat_id = ANY($3::uuid[])`, [refs, ids, chats])).rows.map((r) => r.id);
    const boards = (await c.query<{ id: string }>(`SELECT id FROM ${s}.board WHERE task_id = ANY($1::uuid[]) OR chat_id = ANY($2::uuid[])`, [ids, chats])).rows.map((r) => r.id);
    // What points at a card without a cascade keeps its row and loses the pointer.
    await c.query(`UPDATE ${s}."grant" SET item_id = NULL WHERE item_id = ANY($1::uuid[])`, [items]);
    await c.query(`UPDATE ${s}.lesson SET item_id = NULL WHERE item_id = ANY($1::uuid[])`, [items]);
    await c.query(`UPDATE ${s}.plan SET item_id = NULL WHERE item_id = ANY($1::uuid[])`, [items]);
    await c.query(`DELETE FROM ${s}.comment WHERE item_id = ANY($1::uuid[])`, [items]);
    await c.query(`DELETE FROM ${s}.design_picture WHERE item_id = ANY($1::uuid[])`, [items]);
    // Grants for these tasks only (scope is the task's ref); a Weemuu's own Always allow stays.
    await c.query(`DELETE FROM ${s}."grant" WHERE scope = ANY($1::text[])`, [refs]);
    await c.query(`DELETE FROM ${s}.command_grant WHERE scope = ANY($1::text[])`, [refs]);
    // A board's card in a thread (kind board) goes with its board, wherever it was posted.
    await c.query(`DELETE FROM ${s}.message WHERE kind = 'board' AND board_id = ANY($1::uuid[])`, [boards]);
    await c.query(`DELETE FROM ${s}.board WHERE id = ANY($1::uuid[])`, [boards]);
    await c.query(`DELETE FROM ${s}.item WHERE id = ANY($1::uuid[])`, [items]);
    await c.query(`UPDATE ${s}.run SET chat_id = NULL WHERE chat_id = ANY($1::uuid[])`, [chats.filter((x) => x !== keepChat)]);
    await c.query(`DELETE FROM ${s}.message WHERE chat_id = $1`, [keepChat]);
    const gone = chats.filter((x) => x !== keepChat);
    await c.query(`DELETE FROM ${s}.chat WHERE id = ANY($1::uuid[])`, [gone]);
    await c.query(`DELETE FROM ${s}.chat WHERE parent_chat_id = $1`, [keepChat]);
    await c.query(`DELETE FROM ${s}.hand_in WHERE task_id = ANY($1::uuid[])`, [ids]);
    await c.query(`DELETE FROM ${s}.plan WHERE task_id = ANY($1::uuid[])`, [ids]);
    return { threads: gone.length, cards: items.length, boards, items };
  }

  /** The files a cleared task left: its folders, its boards', its cards' pictures and its threads' files. */
  async function sweep(top: string, boards: string[], items: string[], chats: string[]): Promise<void> {
    const folder = join(d.dataDir, "tasks", top.split(".")[0]!.toLowerCase());
    const paths = [folder, `${folder}-repos`, ...boards.map((b) => join(d.dataDir, "boards", b)), ...items.map((i) => join(d.dataDir, "item-pictures", i)), ...chats.map((c) => join(d.dataDir, "chat-files", c))];
    await Promise.all(paths.map((p) => rm(p, { recursive: true, force: true }).catch((e: unknown) => console.error(`crew-server: delete ${top}: ${p}: ${e instanceof Error ? e.message : String(e)}`))));
  }

  /** One owner line in the log, as work.ts writes a task's (target: the task's ref). */
  const line = (action: string, ref: string, summary: string, details: Record<string, unknown>): NewEntry => ({
    at: new Date(now()).toISOString(),
    actorType: "owner",
    actorId: null,
    agentId: null,
    runId: null,
    taskId: null,
    action,
    targetType: "task",
    targetId: ref,
    summary: summary.slice(0, 300),
    details,
    decision: null,
    source: "crew",
    sourceId: null,
  });

  const chatsOf = async (c: pg.PoolClient, refs: string[]) => (await c.query<{ id: string }>(`SELECT id FROM ${s}.chat WHERE task_ref = ANY($1::text[])`, [refs])).rows.map((r) => r.id);

  return {
    async remove(ref: string): Promise<Removed> {
      const out = await inTx(async (c) => {
        const t = await one(c, ref);
        if (t.parent_id) throw new WorkError("bad_input", null, `${t.ref} is a part: delete its whole task, or start that over.`);
        if (t.state !== "done" && t.state !== "dropped") throw new WorkError("bad_state", "state", `${t.ref} is ${t.state}: drop it first.`);
        const tree = await treeOf(c, t);
        const chats = await chatsOf(c, tree.map((x) => x.ref));
        const got = await clear(c, tree, null);
        await c.query(`DELETE FROM ${s}.task WHERE id = ANY($1::uuid[])`, [tree.map((x) => x.id)]);
        const removed: Removed = { tasks: tree.map((x) => x.ref), threads: got.threads, cards: got.cards, boards: got.boards.length };
        await appendInTransaction(c, [line("task.deleted", t.ref, `The owner deleted ${t.ref} "${t.title}"${tree.length > 1 ? ` and its ${tree.length - 1} parts` : ""} for good`, { ...removed, title: t.title, projectId: t.project_id })]);
        return { removed, boards: got.boards, items: got.items, chats };
      });
      await sweep(out.removed.tasks[0]!, out.boards, out.items, out.chats);
      return out.removed;
    },

    async startOver(ref: string, brief: unknown): Promise<Removed> {
      if (typeof brief !== "string" || brief.trim().length < 10 || brief.length > MAX_GOAL) throw new WorkError("bad_input", "brief", "Say what the task is now, in a few lines.");
      const words = brief.trim();
      const out = await inTx(async (c) => {
        const t = await one(c, ref);
        if (t.parent_id) throw new WorkError("bad_input", null, `${t.ref} is a part: start its whole task over.`);
        if (t.state === "done") throw new WorkError("bad_state", "state", `${t.ref} is done: make a new task.`);
        const tree = await treeOf(c, t);
        const parts = tree.slice(1);
        const thread = (await c.query<{ chat_id: string | null }>(`SELECT chat_id FROM ${s}.task WHERE id = $1`, [t.id])).rows[0]!.chat_id;
        const chats = (await chatsOf(c, tree.map((x) => x.ref))).filter((x) => x !== thread);
        const got = await clear(c, tree, thread);
        await c.query(`DELETE FROM ${s}.task WHERE id = ANY($1::uuid[])`, [parts.map((x) => x.id)]);
        const at = new Date(now());
        await c.query(`UPDATE ${s}.task SET goal = $2, state = 'doing', step = 'brief', path = 'full', step_at = $3, updated_at = $3, ended_at = NULL, note = NULL, turn_due = true, waits_for_id = NULL WHERE id = $1`, [t.id, words, at]);
        if (thread) {
          await c.query(`UPDATE ${s}.chat SET closed_at = NULL WHERE id = $1`, [thread]);
          await c.query(`INSERT INTO ${s}.message (chat_id, author, kind, body, created_at) VALUES ($1, 'owner', 'text', $2, $3)`, [thread, words, at]);
        }
        const removed: Removed = { tasks: parts.map((x) => x.ref), threads: got.threads, cards: got.cards, boards: got.boards.length };
        await appendInTransaction(c, [line("task.started_over", t.ref, `The owner started ${t.ref} over: back at Brief${parts.length ? `, its ${parts.length} parts gone` : ""}`, { ...removed, brief: words })]);
        return { removed, boards: got.boards, items: got.items, chats };
      });
      await sweep(ref, out.boards, out.items, out.chats);
      return out.removed;
    },
  };
}

export type TaskDelete = ReturnType<typeof createTaskDelete>;

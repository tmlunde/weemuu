// A board's questions in Needs you (9 Dec: Kiko asked "How close should Stand get to the A3
// sketch?" on EAR-1.5-B1, and nothing on Work or Needs you said a part waited for the owner). Each
// question a Weemuu puts on a board becomes a Question card, under the board's task and thread:
//   shown     a board (or its new version) with questions: one card per question still open; the
//             cards of an earlier version that are still open go (answered by none, "superseded")
//   answered  on the board: its card closes with the same answer, the owner's
//   fromItem  on the card: the answer goes on the board; once every question has one, they go to
//             the maker in the board's thread, as an answer on the board does (board-routes.ts)
// Open cards are what Work counts as waiting for the owner (work.ts asks), so the faces say so.
import type pg from "pg";
import { answersText } from "./board-routes.ts";
import type { BoardContext, Boards, BoardView } from "./boards.ts";
import type { ItemView, LeanItems } from "./items.ts";

export interface BoardAsksDeps {
  pool: pg.Pool;
  schema: string;
  items: Pick<LeanItems, "raise">;
  /** The owner's line in the board's thread (wire/lean.ts boardRoutes told). */
  told: (chatId: string, text: string) => Promise<void>;
}

export function createBoardAsks(d: BoardAsksDeps) {
  const s = d.schema;
  const openOf = (ref: string) =>
    d.pool.query<{ id: string; ask: string; v: number }>(`SELECT id, payload ->> 'askId' AS ask, (payload ->> 'v')::int AS v FROM ${s}.item WHERE kind = 'question' AND state IN ('open', 'undone') AND payload ->> 'board' = $1`, [ref]);
  // answered_by is owner or lead (migrations 089/095); a superseded card is "covered", which the
  // owner's touches don't count (work.ts touches), as a plan a brief covered.
  const close = (id: string, answer: Record<string, unknown>) =>
    d.pool.query(`UPDATE ${s}.item SET state = 'yes', answer = $2, answered_at = now(), answered_by = 'owner' WHERE id = $1 AND state IN ('open', 'undone')`, [id, JSON.stringify(answer)]);

  return {
    async shown(b: BoardView, ctx: BoardContext): Promise<void> {
      const open = (await openOf(b.ref)).rows;
      // An earlier version's questions: the new version asks again (boards.ts clears their answers).
      for (const o of open) if (o.v !== b.version) await close(o.id, { covered: `${b.ref} v${b.version}`, superseded: true });
      const asked = new Set(open.filter((o) => o.v === b.version).map((o) => o.ask));
      const task = (await d.pool.query<{ ref: string }>(`SELECT t.ref FROM ${s}.board b JOIN ${s}.task t ON t.id = b.task_id WHERE b.ref = $1`, [b.ref])).rows[0]?.ref ?? null;
      const who = b.by?.name ?? "A Weemuu";
      for (const a of b.asks) {
        if (b.answers[a.id] || asked.has(a.id)) continue;
        await d.items.raise({
          kind: "question",
          title: `${who} asks on ${b.ref}: ${a.text}`.slice(0, 200),
          why: `On the board ${b.ref} (${b.title}). Answer here or on the board: it's the same answer.`,
          agentId: b.by?.id ?? ctx.agentId,
          chatId: b.chat?.id ?? ctx.chatId,
          projectId: b.project.id,
          taskRef: task,
          payload: { options: a.options, board: b.ref, askId: a.id, v: b.version },
        });
      }
    },

    /**
     * The boards that asked before their questions came to Needs you (rc.70): a card for each
     * question still unanswered, on boards of the last 14 days whose task is still open. Once at
     * start; a question with its card already is left alone.
     */
    async backfill(boards: Pick<Boards, "get">): Promise<number> {
      const refs = (
        await d.pool.query<{ ref: string }>(
          `SELECT b.ref FROM ${s}.board b LEFT JOIN ${s}.task t ON t.id = b.task_id
            WHERE jsonb_array_length(b.asks) > 0 AND b.updated_at > now() - interval '14 days' AND (t.id IS NULL OR t.state NOT IN ('done', 'dropped'))
              AND (SELECT count(*) FROM ${s}.board_answer a WHERE a.board_id = b.id) < jsonb_array_length(b.asks)
            ORDER BY b.updated_at`,
        )
      ).rows;
      let n = 0;
      for (const { ref } of refs) {
        const b = await boards.get(ref);
        const before = (await openOf(ref)).rowCount ?? 0;
        await this.shown(b, { projectId: b.project.id, chatId: b.chat?.id ?? null, agentId: b.by?.id ?? null });
        n += ((await openOf(ref)).rowCount ?? 0) - before;
      }
      return n;
    },

    async answered(b: BoardView, askId: string, answer: string): Promise<void> {
      for (const o of (await openOf(b.ref)).rows) if (o.ask === askId) await close(o.id, { choice: answer, onBoard: true });
    },

    /** A board question's card was answered: true when it was one (its answer is on the board now). */
    async fromItem(item: ItemView, boards: Pick<Boards, "get" | "answer">): Promise<boolean> {
      const ref = typeof item.payload.board === "string" ? item.payload.board : null;
      const askId = typeof item.payload.askId === "string" ? item.payload.askId : null;
      if (!ref || !askId) return false;
      const before = await boards.get(ref);
      const choice = (item.answer as { choice?: unknown; note?: unknown } | null)?.choice;
      const note = (item.answer as { note?: unknown } | null)?.note;
      const ask = before.asks.find((a) => a.id === askId);
      if (!ask) return true;
      if (typeof choice === "string" && ask.options.includes(choice)) {
        const after = await boards.answer(ref, askId, choice);
        const all = (x: BoardView) => x.asks.length > 0 && x.asks.every((q) => x.answers[q.id]);
        if (all(after) && !all(before) && after.chat) await d.told(after.chat.id, answersText(after));
        return true;
      }
      // Their own words: straight to the maker, in the board's thread.
      if (typeof note === "string" && note.trim() && before.chat) await d.told(before.chat.id, `${before.by ? `@${before.by.name} ` : ""}On ${ref}, "${ask.text}": ${note.trim()}`.slice(0, 4000));
      return true;
    },
  };
}

export type BoardAsks = ReturnType<typeof createBoardAsks>;

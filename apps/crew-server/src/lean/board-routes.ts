// Boards' read and answer routes (docs/plans/boards.md §6); serving a board's files is its own
// safety step (board-files.ts). Owner only (who-may.ts names them for no one else); writes from an
// allowed origin only.
//   GET  /api/boards/:ref                     one board, its current version and its versions
//   GET  /api/projects/:id/boards             a project's boards, newest first
//   POST /api/boards/:ref/answers {askId, answer}   the owner's answer to one of its questions; the
//                                             last one sends them all to the maker in the board's thread
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import { BoardError, type Boards, type BoardView } from "./boards.ts";
import { originCheck } from "./setup-routes.ts";

const ONE = /^\/api\/boards\/([A-Za-z][A-Za-z0-9]{1,5}-[0-9]{1,6}(?:(?:\.[0-9]{1,2})?-[Bb][0-9]{1,2})?)(\/answers)?$/;
const LIST = /^\/api\/projects\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/boards$/i;
export const BOARD_STATUS: Record<BoardError["code"], number> = { not_found: 404, bad_input: 400, no_project: 409, not_yours: 403 };

/** The owner's answers as one line for the board's maker, once every question has one. */
export function answersText(b: Pick<BoardView, "ref" | "asks" | "answers" | "by">): string {
  const lines = b.asks.map((a) => `${a.text} → ${b.answers[a.id] ?? "(no answer)"}`);
  return `${b.by ? `@${b.by.name} ` : ""}My answers on ${b.ref}: ${lines.join("; ")}`.slice(0, 4000);
}

export function boardRoutes(d: { boards: Boards; allowedOrigins: readonly string[]; told?: (chatId: string, text: string) => Promise<void> }): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      const one = ONE.exec(path);
      const list = one ? null : LIST.exec(path);
      if (!one && !list) return NEXT;
      try {
        if (list) {
          if (req.method !== "GET") throw new HttpError(405, "method_not_allowed");
          return sendJson(res, 200, { boards: await d.boards.list(list[1]!.toLowerCase()) });
        }
        const ref = one![1]!.toUpperCase();
        if (one![2]) {
          if (req.method !== "POST") throw new HttpError(405, "method_not_allowed");
          checkOrigin(req);
          const body = await objectBody(req, 4096);
          const before = await d.boards.get(ref);
          const board = await d.boards.answer(ref, body.askId, body.answer);
          // The last answer in: they go to the maker in the board's thread, once (docs/plans/boards.md §1).
          const all = (b: BoardView) => b.asks.length > 0 && b.asks.every((a) => b.answers[a.id]);
          if (all(board) && !all(before) && board.chat && d.told) await d.told(board.chat.id, answersText(board)).catch(() => undefined);
          return sendJson(res, 200, { board });
        }
        if (req.method !== "GET") throw new HttpError(405, "method_not_allowed");
        return sendJson(res, 200, { board: await d.boards.get(ref) });
      } catch (e) {
        if (!(e instanceof BoardError)) throw e;
        return sendJson(res, BOARD_STATUS[e.code], { error: e.code, ...(e.field ? { field: e.field } : {}), ...(e.message !== e.code ? { message: e.message } : {}) });
      }
    });
  return [route];
}

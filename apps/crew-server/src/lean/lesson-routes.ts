// Part 8's Lessons routes (lean spec §3 "Lessons"), over lean/lessons.ts. Owner only, like every
// lean route; writes from an allowed origin only. A proposed lesson is answered as its item, at
// POST /api/items/:id/answer and /undo.
//   GET  /api/lessons              the page: proposed (with their item), in use, the projects
//   POST /api/lessons              {text, why?, projectId?}: the owner's own lesson, in use at once
//   POST /api/lessons/:id/retire   out of use; kept as history
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import { LessonError, type LeanLessons } from "./lessons.ts";
import { originCheck } from "./setup-routes.ts";

const RETIRE = /^\/api\/lessons\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/retire$/i;
const STATUS: Record<LessonError["code"], number> = { not_found: 404, bad_input: 400, bad_state: 409, full: 409 };

export function lessonRoutes(d: { lessons: LeanLessons; allowedOrigins: readonly string[] }): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      const method = req.method ?? "GET";
      const m = RETIRE.exec(path);
      if (path !== "/api/lessons" && !m) return NEXT;
      try {
        if (path === "/api/lessons" && method === "GET") return sendJson(res, 200, await d.lessons.page());
        if (method !== "POST") throw new HttpError(405, "method_not_allowed");
        checkOrigin(req);
        if (m) return sendJson(res, 200, { lesson: await d.lessons.retire(m[1]!.toLowerCase()) });
        return sendJson(res, 201, { lesson: await d.lessons.write(await objectBody(req, 16 * 1024)) });
      } catch (e) {
        if (!(e instanceof LessonError)) throw e;
        return sendJson(res, STATUS[e.code], { error: e.code, ...(e.field ? { field: e.field } : {}), ...(e.message !== e.code ? { message: e.message } : {}) });
      }
    });
  return [route];
}

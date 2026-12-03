// What a Weemuu always knows (lean/knows.ts). Owner only: who-may.ts names it nowhere, so a
// member or admin gets 403 (who-may.test.ts).
//   GET    /api/agents/:id/knows           the parts of every run's prompt, as the run reads them
//   GET    /api/agents/:id/notes           what it keeps about the owner from coffee chats (C3)
//   DELETE /api/agents/:id/notes/:noteId   Forget: the note is gone, and no run reads it again
import { handled, HttpError, NEXT, sendJson, type PlainRoute } from "../http-core.ts";
import { KnowsError, type LeanKnows } from "./knows.ts";
import { NoteError, type Notes } from "./notes.ts";
import { originCheck } from "./setup-routes.ts";

const UUID = "([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})";
const KNOWS = new RegExp(`^/api/agents/${UUID}/knows$`, "i");
const NOTES = new RegExp(`^/api/agents/${UUID}/notes(?:/${UUID})?$`, "i");

export function knowsRoutes(d: { knows: LeanKnows; notes?: Notes | null; allowedOrigins?: readonly string[] }): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins ?? []);
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      const method = req.method ?? "GET";
      const n = d.notes ? NOTES.exec(path) : null;
      if (n) {
        try {
          if (n[2]) {
            if (method !== "DELETE") throw new HttpError(405, "method_not_allowed");
            checkOrigin(req);
            await d.notes!.forget(n[1]!.toLowerCase(), n[2].toLowerCase());
            return sendJson(res, 200, { notes: await d.notes!.list(n[1]!.toLowerCase()) });
          }
          if (method !== "GET") throw new HttpError(405, "method_not_allowed");
          return sendJson(res, 200, { notes: await d.notes!.list(n[1]!.toLowerCase()) });
        } catch (e) {
          if (e instanceof NoteError) return sendJson(res, 404, { error: "not_found" });
          throw e;
        }
      }
      const m = KNOWS.exec(path);
      if (!m) return NEXT;
      if (method !== "GET") throw new HttpError(405, "method_not_allowed");
      try {
        return sendJson(res, 200, await d.knows.forAgent(m[1]!.toLowerCase()));
      } catch (e) {
        if (e instanceof KnowsError) return sendJson(res, 404, { error: "not_on_team" });
        throw e;
      }
    });
  return [route];
}

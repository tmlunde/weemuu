// What a Weemuu always knows (lean/knows.ts). Owner only: who-may.ts names it nowhere, so a
// member or admin gets 403 (who-may.test.ts).
//   GET /api/agents/:id/knows   the five parts of every run's prompt, as the run reads them
import { handled, HttpError, NEXT, sendJson, type PlainRoute } from "../http-core.ts";
import { KnowsError, type LeanKnows } from "./knows.ts";

const KNOWS = /^\/api\/agents\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/knows$/i;

export function knowsRoutes(d: { knows: LeanKnows }): PlainRoute[] {
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      const m = KNOWS.exec(path);
      if (!m) return NEXT;
      if ((req.method ?? "GET") !== "GET") throw new HttpError(405, "method_not_allowed");
      try {
        return sendJson(res, 200, await d.knows.forAgent(m[1]!.toLowerCase()));
      } catch (e) {
        if (e instanceof KnowsError) return sendJson(res, 404, { error: "not_on_team" });
        throw e;
      }
    });
  return [route];
}

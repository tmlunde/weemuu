// How a codebase is checked before Weemuu merges it (lean/checks.ts). Owner only (who-may.ts names
// no one else); writes from an allowed origin only.
//   PUT /api/repos/:id/checks   {checkBy: github | machine | none, checkCmd?}: checkCmd, one line,
//                               only with machine
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import { ChecksError, type Checks } from "./checks.ts";
import { originCheck } from "./setup-routes.ts";

const REPO = /^\/api\/repos\/([0-9a-f-]{36})\/checks$/i;
const STATUS: Record<ChecksError["code"], number> = { not_found: 404, bad_input: 400 };

export function checkRoutes(d: { checks: Pick<Checks, "setRepo">; allowedOrigins: readonly string[] }): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      const r = REPO.exec(path);
      if (!r) return NEXT;
      if ((req.method ?? "GET") !== "PUT") throw new HttpError(405, "method_not_allowed");
      checkOrigin(req);
      try {
        return sendJson(res, 200, { codebase: await d.checks.setRepo(r[1]!.toLowerCase(), await objectBody(req, 4 * 1024)) });
      } catch (e) {
        if (!(e instanceof ChecksError)) throw e;
        return sendJson(res, STATUS[e.code], { error: e.code, ...(e.message !== e.code ? { message: e.message } : {}) });
      }
    });
  return [route];
}

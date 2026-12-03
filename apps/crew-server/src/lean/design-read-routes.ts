// Read the repo again from a project's own design library (a project with no brand; a brand's
// library reads all its projects through POST /api/brands/:id/library/read, lean/library.ts).
// Weemuu's own read (spaces/design-read.ts), no agent, free. Owner only (who-may.ts names it for
// no one else); from an allowed origin only.
//   POST /api/projects/:id/library/read   {items, retired, files, partial}
import { handled, HttpError, NEXT, sendJson, type PlainRoute } from "../http-core.ts";
import { MadeOfError, type MadeOf } from "./made-of.ts";
import { originCheck } from "./setup-routes.ts";

const READ = /^\/api\/projects\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/library\/read$/i;
const STATUS: Record<MadeOfError["code"], number> = { not_found: 404, no_view: 404, no_repo: 409, access_off: 409 };

export function designReadRoutes(d: { madeOf: Pick<MadeOf, "readDesign">; allowedOrigins: readonly string[] }): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      const m = READ.exec(path);
      if (!m) return NEXT;
      if (req.method !== "POST") throw new HttpError(405, "method_not_allowed");
      checkOrigin(req);
      try {
        const r = await d.madeOf.readDesign(m[1]!.toLowerCase());
        return sendJson(res, 200, { items: r.items, retired: r.retired, files: r.files.length, partial: r.partial });
      } catch (e) {
        if (!(e instanceof MadeOfError)) throw e;
        return sendJson(res, STATUS[e.code], { error: e.code === "not_found" ? "project_not_found" : e.code, ...(e.message !== e.code ? { message: e.message } : {}) });
      }
    });
  return [route];
}

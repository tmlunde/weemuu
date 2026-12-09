// AWS Amplify Hosting on the project page (lean/amplify.ts). Owner only (who-may.ts names no one
// else); writes from an allowed origin only. Nothing here changes AWS: linking is Weemuu's own record.
//   GET    /api/projects/:id/hosting   each repo's Hosting line: its linked app, branch, addresses and
//                                      domains; or the app that builds it ("Connect to Amplify"); or no key
//   PUT    /api/repos/:id/amplify      {appId, branch?}: connect the repo to its app
//   DELETE /api/repos/:id/amplify      take it off
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import { HostingError, type AmplifyHosting } from "./amplify.ts";
import { originCheck } from "./setup-routes.ts";

const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const HOSTING = new RegExp(`^/api/projects/(${ID})/hosting$`, "i");
const LINK = new RegExp(`^/api/repos/(${ID})/amplify$`, "i");
export const HOSTING_ERROR_STATUS: Record<HostingError["code"], number> = { not_found: 404, no_key: 409, not_this_repo: 409, bad_input: 400, aws: 502 };

export function amplifyRoutes(d: { hosting: Pick<AmplifyHosting, "hosting" | "link" | "unlink">; allowedOrigins: readonly string[] }): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      const h = HOSTING.exec(path);
      const l = h ? null : LINK.exec(path);
      if (!h && !l) return NEXT;
      const method = req.method ?? "GET";
      try {
        if (h) {
          if (method !== "GET") throw new HttpError(405, "method_not_allowed");
          return sendJson(res, 200, await d.hosting.hosting(h[1]!.toLowerCase()));
        }
        const repoId = l![1]!.toLowerCase();
        if (method === "PUT") {
          checkOrigin(req);
          return sendJson(res, 200, { link: await d.hosting.link(repoId, await objectBody(req, 4 * 1024)) });
        }
        if (method === "DELETE") {
          checkOrigin(req);
          await d.hosting.unlink(repoId);
          return sendJson(res, 200, { link: null });
        }
        throw new HttpError(405, "method_not_allowed");
      } catch (e) {
        if (!(e instanceof HostingError)) throw e;
        // The owner's words only: ours, or AMPLIFY_REASONS (never AWS's own text).
        return sendJson(res, HOSTING_ERROR_STATUS[e.code], { error: e.code, ...(e.message !== e.code ? { message: e.message } : {}) });
      }
    });
  return [route];
}

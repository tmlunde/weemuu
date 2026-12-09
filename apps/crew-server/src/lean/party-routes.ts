// The release party (lean/party.ts). Owner only: who-may.ts names it nowhere, so a member or admin
// gets 403 (the party is the owner's: their touches, their Needs you).
//   GET  /api/party              the parties not watched yet (Needs you's notice)
//   GET  /api/party/:ref         one live task's party: title, project, team, touches, parts, places
//   POST /api/party/:ref/seen    the owner watched it: it leaves Needs you
import { handled, HttpError, NEXT, sendJson, type PlainRoute } from "../http-core.ts";
import { PartyError, type Party } from "./party.ts";
import { originCheck } from "./setup-routes.ts";

const ONE = /^\/api\/party\/([A-Za-z][A-Za-z0-9]{1,9}-\d{1,9})(\/seen)?$/;
export const PARTY_ERROR_STATUS: Record<PartyError["code"], number> = { not_found: 404, not_live: 409 };

export function partyRoutes(d: { party: Party; allowedOrigins?: readonly string[] }): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins ?? []);
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      const method = req.method ?? "GET";
      if (path === "/api/party") {
        if (method !== "GET") throw new HttpError(405, "method_not_allowed");
        return sendJson(res, 200, { waiting: await d.party.waiting() });
      }
      const m = ONE.exec(path);
      if (!m) return NEXT;
      try {
        if (m[2]) {
          if (method !== "POST") throw new HttpError(405, "method_not_allowed");
          checkOrigin(req);
          return sendJson(res, 200, { seenAt: await d.party.seen(m[1]!) });
        }
        if (method !== "GET") throw new HttpError(405, "method_not_allowed");
        return sendJson(res, 200, await d.party.forTask(m[1]!));
      } catch (e) {
        if (e instanceof PartyError) return sendJson(res, PARTY_ERROR_STATUS[e.code], { error: e.code });
        throw e;
      }
    });
  return [route];
}

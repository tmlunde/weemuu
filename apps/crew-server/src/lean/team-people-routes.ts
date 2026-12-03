// Team's people, over lean/people.ts team() and setWay().
// Everyone signed in may reach both (who-may.ts); who they see is peopleWhere's.
//   GET /api/team/people   {me: {role, way}, people: [{id, name, role, way, projects, everyProject, you}]}
//   PUT /api/team/you      {way}: the viewer's own way of thinking, or null. The owner's goes to
//                          lean.owner.way (company.ts setYou, as PUT /api/company/you); anyone
//                          else's to their own member row. The path names nobody else.
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import { CompanyError, type Company } from "./company.ts";
import { PeopleError, type LeanPeople } from "./people.ts";
import { originCheck } from "./setup-routes.ts";
import { whoOf } from "./who-may.ts";

const PEOPLE_ERROR_STATUS: Record<PeopleError["code"], number> = { not_found: 404, bad_input: 400 };

export function teamPeopleRoutes(d: { people: Pick<LeanPeople, "team" | "setWay">; company: Pick<Company, "setYou">; allowedOrigins: readonly string[] }): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      if (path !== "/api/team/people" && path !== "/api/team/you") return NEXT;
      const method = req.method ?? "GET";
      const who = whoOf(req);
      try {
        if (path === "/api/team/people") {
          if (method !== "GET") throw new HttpError(405, "method_not_allowed");
          return sendJson(res, 200, await d.people.team(who));
        }
        if (method !== "PUT") throw new HttpError(405, "method_not_allowed");
        checkOrigin(req);
        const body = await objectBody(req, 1024);
        if (who.role === "owner") {
          await d.company.setYou(body);
          return sendJson(res, 200, await d.people.team(who));
        }
        return sendJson(res, 200, await d.people.setWay(who, body));
      } catch (e) {
        if (e instanceof PeopleError) return sendJson(res, PEOPLE_ERROR_STATUS[e.code], { error: e.code });
        if (e instanceof CompanyError) return sendJson(res, 400, { error: e.code });
        throw e;
      }
    });
  return [route];
}

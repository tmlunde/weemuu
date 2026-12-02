// The Company page's routes, over lean/company.ts. Owner only: who-may.ts names
// none of them, so a member or admin gets 403 (who-may.test.ts). Writes from an allowed origin only.
//   GET /api/company/culture   the owner's styles, their own way, and the words for the page
//   PUT /api/company/culture   {styles: [..≤2]}
//   PUT /api/company/you       {way}: the owner's own way of thinking, or null
//   GET /api/company           the overview: the headline, six weeks, the guards, at most one
//                              noticed card, day one (lean/company-numbers.ts)
//   PUT /api/company/noticed   {key}: the owner closed that card for its week
//   GET /api/company/acts      where each Weemuu acts on the culture map (Culture, C2)
//   GET /api/company/week      Your week: the last 7 days in the owner's zone
//   GET /api/company/weemuus/:id  a Weemuu's own number, four periods (its page's numbers row)
//   GET|PUT /api/company/settings  {hours: {start, end}, timeZone, weekTelegram}
// A Weemuu's way goes through the team's one PATCH (PATCH /api/agents/:id {way}).
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import { CompanyError, type Company } from "./company.ts";
import type { CompanyNumbers } from "./company-numbers.ts";
import { originCheck } from "./setup-routes.ts";

const COMPANY_ERROR_STATUS: Record<CompanyError["code"], number> = { bad_input: 400 };

const PATHS = new Set(["/api/company", "/api/company/culture", "/api/company/you", "/api/company/noticed", "/api/company/settings", "/api/company/acts", "/api/company/week"]);
const WEEMUU = /^\/api\/company\/weemuus\/([^/]+)$/;

export function companyRoutes(d: { company: Company; numbers?: CompanyNumbers | null; allowedOrigins: readonly string[] }): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      const one = WEEMUU.exec(path);
      if (!PATHS.has(path) && !one) return NEXT;
      const method = req.method ?? "GET";
      if (one) {
        if (!d.numbers) return NEXT;
        if (method !== "GET") throw new HttpError(405, "method_not_allowed");
        const got = await d.numbers.agent(decodeURIComponent(one[1]!));
        return got ? sendJson(res, 200, got) : sendJson(res, 404, { error: "not_found" });
      }
      const numbers = d.numbers;
      if (!numbers && (path === "/api/company" || path === "/api/company/noticed" || path === "/api/company/settings" || path === "/api/company/acts" || path === "/api/company/week")) return NEXT;
      try {
        if (method === "GET" && path === "/api/company") return sendJson(res, 200, await numbers!.overview());
        if (method === "GET" && path === "/api/company/week") return sendJson(res, 200, await numbers!.week());
        if (method === "GET" && path === "/api/company/acts") return sendJson(res, 200, { acts: await numbers!.acts() });
        if (method === "GET" && path === "/api/company/settings") return sendJson(res, 200, await numbers!.settings());
        if (path === "/api/company/culture" && method === "GET") return sendJson(res, 200, await d.company.page());
        if (method !== "PUT" || path === "/api/company" || path === "/api/company/acts" || path === "/api/company/week") throw new HttpError(405, "method_not_allowed");
        checkOrigin(req);
        const body = await objectBody(req, 4 * 1024);
        if (path === "/api/company/noticed") return sendJson(res, 200, await numbers!.dismiss(body));
        if (path === "/api/company/settings") return sendJson(res, 200, await numbers!.setSettings(body));
        return sendJson(res, 200, path === "/api/company/culture" ? await d.company.setCulture(body) : await d.company.setYou(body));
      } catch (e) {
        if (!(e instanceof CompanyError)) throw e;
        return sendJson(res, COMPANY_ERROR_STATUS[e.code], { error: e.code, ...(e.field ? { field: e.field } : {}), ...(e.message !== e.code ? { message: e.message } : {}) });
      }
    });
  return [route];
}

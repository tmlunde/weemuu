// Who keeps what (docs/plans/keepers.md, over lean/keeps.ts). Owner only (who-may.ts names none of
// them); writes from an allowed origin only.
//   GET /api/keeps               every design system and codebase with its keeper (the picker)
//   PUT /api/brands/:id/keeper   {agentId | null}: a design system's keeper ("weemuu": Weemuu's own)
//   PUT /api/repos/:id/keeper    {agentId | null}: a codebase's keeper
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import { KeepsError, type LeanKeeps } from "./keeps.ts";
import { originCheck } from "./setup-routes.ts";

const BRAND = /^\/api\/brands\/([^/]{1,64})\/keeper$/;
const REPO = /^\/api\/repos\/([0-9a-f-]{36})\/keeper$/i;
const STATUS: Record<KeepsError["code"], number> = { not_found: 404, bad_input: 400, not_live: 409 };

export function keepsRoutes(d: { keeps: LeanKeeps; allowedOrigins: readonly string[] }): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      const method = req.method ?? "GET";
      const b = BRAND.exec(path);
      const r = b ? null : REPO.exec(path);
      if (path !== "/api/keeps" && !b && !r) return NEXT;
      try {
        if (path === "/api/keeps") {
          if (method !== "GET") throw new HttpError(405, "method_not_allowed");
          return sendJson(res, 200, await d.keeps.choices());
        }
        if (method !== "PUT") throw new HttpError(405, "method_not_allowed");
        checkOrigin(req);
        const body = await objectBody(req, 4 * 1024);
        if (!("agentId" in body)) throw new KeepsError("bad_input", "Send {agentId}: a Weemuu's id, or null.");
        if (b) return sendJson(res, 200, { designSystem: await d.keeps.setBrand(decodeURIComponent(b[1]!), body.agentId) });
        return sendJson(res, 200, { codebase: await d.keeps.setRepo(r![1]!.toLowerCase(), body.agentId) });
      } catch (e) {
        if (!(e instanceof KeepsError)) throw e;
        return sendJson(res, STATUS[e.code], { error: e.code, ...(e.message !== e.code ? { message: e.message } : {}) });
      }
    });
  return [route];
}

// Kits on Tools, over lean/kits.ts. Owner only, like every lean route not named in
// who-may.ts; writes from an allowed origin only.
//   GET  /api/kits                    Programs: every kit, its state here, who has it, the disk
//   POST /api/kits/:kit/install       starts the install in the background (202); one at a time
//   POST /api/kits/:kit/cancel        stops the install in progress
//   POST /api/kits/:kit/remove        removes an installed kit's folder
//   PUT  /api/kits/:kit/agents        {agents: [agentId…]}: who has it, from their next run
//   PUT  /api/kits/solidcraft/view    {on}: watch the work in SolidCraft on this Mac (lean/solidcraft-view.ts)
import type { ServerResponse } from "node:http";
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import { KitError, type LeanKits } from "./kits.ts";
import { originCheck } from "./setup-routes.ts";

const KIT = /^\/api\/kits\/([a-z][a-z0-9-]{0,39})\/(install|cancel|remove|agents)$/;
export const KIT_ERROR_STATUS: Record<KitError["code"], number> = { not_found: 404, unsupported: 409, busy: 409, bad_input: 400, no_space: 507, not_installing: 409 };
const MAX_BODY = 16 * 1024;

function failure(res: ServerResponse, e: unknown): void {
  if (!(e instanceof KitError)) throw e;
  return sendJson(res, KIT_ERROR_STATUS[e.code], { error: e.code, ...(e.message !== e.code ? { message: e.message } : {}) });
}

export function kitRoutes(d: { kits: LeanKits; allowedOrigins: readonly string[] }): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      const method = req.method ?? "GET";
      try {
        if (path === "/api/kits") {
          if (method !== "GET") throw new HttpError(405, "method_not_allowed");
          return sendJson(res, 200, await d.kits.page());
        }
        if (path === "/api/kits/solidcraft/view") {
          if (method !== "PUT") throw new HttpError(405, "method_not_allowed");
          checkOrigin(req);
          return sendJson(res, 200, { view: await d.kits.setView((await objectBody(req, MAX_BODY)).on) });
        }
        const m = KIT.exec(path);
        if (!m) return NEXT;
        const [, kit, what] = m as unknown as [string, string, "install" | "cancel" | "remove" | "agents"];
        if (method !== (what === "agents" ? "PUT" : "POST")) throw new HttpError(405, "method_not_allowed");
        checkOrigin(req);
        if (what === "agents") return sendJson(res, 200, { kit: await d.kits.setAgents(kit, (await objectBody(req, MAX_BODY)).agents) });
        if (what === "install") return sendJson(res, 202, { kit: await d.kits.install(kit) });
        if (what === "cancel") return sendJson(res, 200, { kit: await d.kits.cancel(kit) });
        return sendJson(res, 200, { kit: await d.kits.remove(kit) });
      } catch (e) {
        return failure(res, e);
      }
    });
  return [route];
}

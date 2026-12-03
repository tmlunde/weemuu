// Part 8's Tools routes (lean spec §3 "Tools"), over lean/tools.ts. Owner only, like every lean
// route; writes from an allowed origin only.
//   GET  /api/tools                 the page: the team and every tool with who may use it
//   PUT  /api/tools/:id/grants      {agents: [agentId…]}: who may use it, from their next run
//   POST /api/tools                 {name, command, about?, agents?}: an MCP server the owner adds
//   POST /api/tools/:id/remove      an MCP server the owner added goes, with its grants
// A grant is per Weemuu. Programs (kits) Weemuu installs are lean/kit-routes.ts (/api/kits).
import type { ServerResponse } from "node:http";
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import { originCheck } from "./setup-routes.ts";
import { ToolError, type LeanTools } from "./tools.ts";

const ID = "([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})";
const TOOL = new RegExp(`^/api/tools/${ID}/(grants|remove)$`, "i");
const STATUS: Record<ToolError["code"], number> = { not_found: 404, bad_input: 400, taken: 409, built_in: 409 };
const MAX_BODY = 16 * 1024;

function failure(res: ServerResponse, e: unknown): void {
  if (!(e instanceof ToolError)) throw e;
  return sendJson(res, STATUS[e.code], { error: e.code, ...(e.field ? { field: e.field } : {}), ...(e.message !== e.code ? { message: e.message } : {}) });
}

export function toolRoutes(d: { tools: LeanTools; allowedOrigins: readonly string[] }): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      const method = req.method ?? "GET";
      const only = (m: string) => {
        if (method !== m) throw new HttpError(405, "method_not_allowed");
        if (m !== "GET") checkOrigin(req);
      };
      try {
        if (path === "/api/tools") {
          if (method === "GET") return sendJson(res, 200, await d.tools.page());
          only("POST");
          return sendJson(res, 201, { tool: await d.tools.addServer(await objectBody(req, MAX_BODY)) });
        }
        const m = TOOL.exec(path);
        if (!m) return NEXT;
        const id = m[1]!.toLowerCase();
        if (m[2] === "grants") {
          only("PUT");
          const body = await objectBody(req, MAX_BODY);
          return sendJson(res, 200, { tool: await d.tools.setGrants(id, body.agents) });
        }
        only("POST");
        await d.tools.remove(id);
        return sendJson(res, 200, { ok: true });
      } catch (e) {
        return failure(res, e);
      }
    });
  return [route];
}

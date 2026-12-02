// Part 2's setup and Telegram routes (lean spec §3 "Session, setup" and "Connections"): the owner's
// own, tried before today's (lean/routes.ts). State, claim, handoff, address, readiness and the
// Claude install and sign-in stay app.ts's and setup/'s, over lean.owner through LeanSetup.
import type { IncomingMessage } from "node:http";
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import { LeanSetupError, type LeanSetup } from "./setup.ts";
import { LeanTelegramError, type LeanTelegram } from "./telegram.ts";

/** Writes from the browser come from an allowed origin only (app.ts checkOrigin). */
export function originCheck(allowed: readonly string[]) {
  return (req: IncomingMessage): void => {
    const origin = req.headers.origin;
    if (origin !== undefined && !allowed.includes(origin)) throw new HttpError(403, "origin_not_allowed", allowed[0] ? { openAt: allowed[0] } : {});
  };
}

const SETUP_STATUS: Record<LeanSetupError["code"], number> = { bad_input: 400, no_database: 503, claude_signed_out: 409, on_trial: 409, not_first: 409 };

export function setupRoutes(d: { setup: LeanSetup; telegram: LeanTelegram | null; allowedOrigins: readonly string[] }): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const setup: PlainRoute = (req, res, path) =>
    handled(async () => {
      const method = req.method ?? "GET";
      const s = d.setup;
      const write = async () => {
        if (method !== "PUT" && method !== "POST") throw new HttpError(405, "method_not_allowed");
        checkOrigin(req);
        return objectBody(req, 16 * 1024);
      };
      try {
        if (path === "/api/setup/company") {
          if (method === "GET") return sendJson(res, 200, await s.company());
          if (method !== "PUT") throw new HttpError(405, "method_not_allowed");
          return sendJson(res, 200, await s.saveCompany(await write()));
        }
        if (path === "/api/setup/plan") {
          if (method !== "PUT") throw new HttpError(405, "method_not_allowed");
          return sendJson(res, 200, await s.savePlan(await write()));
        }
        if (path === "/api/setup/profile") {
          if (method === "GET") return sendJson(res, 200, await s.profile());
          if (method !== "PUT") throw new HttpError(405, "method_not_allowed");
          return sendJson(res, 200, await s.saveProfile(await write()));
        }
        if (path === "/api/setup/progress") {
          if (method !== "POST") throw new HttpError(405, "method_not_allowed");
          return sendJson(res, 200, await s.markDone(await write()));
        }
        if (path === "/api/setup/lead") {
          if (method === "GET") return sendJson(res, 200, await s.lead());
          if (method !== "POST") throw new HttpError(405, "method_not_allowed");
          checkOrigin(req);
          return sendJson(res, 200, await s.joinLead());
        }
      } catch (e) {
        if (e instanceof LeanSetupError) return sendJson(res, SETUP_STATUS[e.code], { error: e.code, ...(e.message !== e.code ? { message: e.message } : {}) });
        throw e;
      }
      return NEXT;
    });

  const telegram: PlainRoute = (req, res, path) =>
    handled(async () => {
      if (path !== "/api/telegram" && path !== "/api/telegram/pair" && path !== "/api/telegram/test") return NEXT;
      const t = d.telegram;
      if (!t) throw new HttpError(503, "telegram_off");
      const method = req.method ?? "GET";
      try {
        if (path === "/api/telegram" && method === "GET") return sendJson(res, 200, await t.status());
        checkOrigin(req);
        if (path === "/api/telegram/pair" && method === "POST") return sendJson(res, 200, await t.pair());
        if (path === "/api/telegram/test" && method === "POST") return sendJson(res, 200, await t.test());
        if (path === "/api/telegram" && method === "DELETE") return sendJson(res, 200, await t.disconnect());
        if (path === "/api/telegram" && method === "POST") return sendJson(res, 200, await t.connect((await objectBody(req)).token));
        throw new HttpError(405, "method_not_allowed");
      } catch (e) {
        if (e instanceof LeanTelegramError) return sendJson(res, e.code === "not_connected" ? 409 : e.code === "unreachable" ? 502 : 400, { error: e.code, message: e.message });
        throw e;
      }
    });

  return [setup, telegram];
}

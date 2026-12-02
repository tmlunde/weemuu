// Setup's address and readiness routes (owner only). Its other steps are lean/setup-routes.ts's;
// Claude's step stays in app.ts with the sign-in lockouts.
import type { IncomingMessage, ServerResponse } from "node:http";
import { HttpError, NEXT, type RouteContext, handled, objectBody, sendJson } from "../http.ts";
import { checkAddress, parseDomain, reachedAs } from "./address.ts";

/** /api/setup/address[/check] and /api/setup/readiness[/prepare]. */
export function setupAddressRoutes(req: IncomingMessage, res: ServerResponse, path: string, ctx: RouteContext): Promise<boolean> {
  const { deps, checkOrigin, restartAnswer } = ctx;
  const method = req.method ?? "GET";
  return handled(async () => {
    // Setup A–D. Owner only; reads are GET, saves are PUT from an allowed origin.
    if (path === "/api/setup/address" || path === "/api/setup/address/check") {
      const address = deps.address;
      if (!address || !deps.firstRun) throw new HttpError(503, "setup_off");
      const url = new URL(req.url ?? "/", "http://localhost");
      if (path === "/api/setup/address/check") {
        if (method !== "GET") throw new HttpError(405, "method_not_allowed");
        const domain = parseDomain(url.searchParams.get("domain"));
        if (!domain) throw new HttpError(400, "bad_input");
        return sendJson(res, 200, await checkAddress(domain, address.deps));
      }
      if (method === "GET") {
        return sendJson(res, 200, { ...reachedAs(req, address.platform), platform: address.platform, publicUrl: address.publicUrl, setInEnv: address.setInEnv });
      }
      if (method !== "POST") throw new HttpError(405, "method_not_allowed");
      checkOrigin(req);
      const body = await objectBody(req);
      if (body.keepIp === true) return sendJson(res, 200, await deps.firstRun.markDone({ step: "address", done: true }, "ip"));
      if (address.setInEnv) throw new HttpError(409, "set_in_env");
      const m = typeof body.publicUrl === "string" ? /^https:\/\/([^/:?#]+)\/?$/.exec(body.publicUrl.trim()) : null;
      const domain = m ? parseDomain(m[1]) : null;
      if (!domain) throw new HttpError(400, "bad_input");
      // Only an address that already answers as this Weemuu over https, so the restart can't lock the owner out.
      const check = await checkAddress(domain, address.deps);
      if (!check.https.ok) throw new HttpError(400, "https_not_ready", { https: check.https });
      const publicUrl = `https://${domain}`;
      await deps.firstRun.savePublicUrl(publicUrl);
      const token = deps.handoff ? await deps.handoff.issue() : null;
      return restartAnswer(res, { publicUrl, continueUrl: token ? `${publicUrl}/setup.html#handoff=${token}` : `${publicUrl}/setup.html` });
    }

    if (path === "/api/setup/readiness") {
      if (method !== "GET") throw new HttpError(405, "method_not_allowed");
      if (!deps.readiness) throw new HttpError(503, "setup_off");
      return sendJson(res, 200, await deps.readiness());
    }
    if (path === "/api/setup/readiness/prepare") {
      if (method !== "POST") throw new HttpError(405, "method_not_allowed");
      checkOrigin(req);
      if (!deps.prepareServer) throw new HttpError(503, "setup_off");
      const started = deps.prepareServer();
      if (!started) throw new HttpError(409, "preparing");
      return sendJson(res, 202, started);
    }
    return NEXT;
  });
}

// The broker's agent tool route (lean spec §3 "Agent tools": POST /api/agent/tools/:name, Bearer:
// the run's own token). Tried before the old agent tool routes and the owner's session, so only
// a running Weemuu reaches it. Answers carry the command's output and code, never a key.
import { handled, HttpError, MAX_BODY, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import { BrokerError, type SshBroker } from "./ssh.ts";

const STATUS: Record<BrokerError["code"], number> = { unauthorized: 401, bad_input: 400, no_grant: 403, read_only: 403, not_pinned: 409 };

export function brokerRoutes(broker: Pick<SshBroker, "run">): PlainRoute[] {
  return [
    (req, res, path) =>
      handled(async () => {
        if (path !== "/api/agent/tools/ssh") return NEXT;
        if (req.method !== "POST") throw new HttpError(405, "method_not_allowed");
        try {
          // Who first: a stranger's body is never read.
          const bearer = req.headers.authorization ?? null;
          return sendJson(res, 200, await broker.run(bearer, () => objectBody(req, MAX_BODY)));
        } catch (e) {
          if (e instanceof BrokerError) return sendJson(res, STATUS[e.code], { error: e.code, message: e.message });
          throw e;
        }
      }),
  ];
}

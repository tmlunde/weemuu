// Members (part 8b): the owner's and admins' routes, over lean/members.ts. app.ts lets only an
// owner or admin reach them (who-may.ts); members.ts checks the role again for each change.
//   GET    /api/members                     the Members page: members, open invites, team
//   POST   /api/members/invites             {role, days, email?}: a new invite link; with an email,
//                                           weemuu.com mails it (mailed: false when it couldn't)
//   GET    /api/members/invites/:id/link    Copy link (the same link again)
//   DELETE /api/members/invites/:id         Cancel
//   PATCH  /api/members/:id                 {role: member | admin}
//   DELETE /api/members/:id                 Remove: their sessions end
// The hand-off from weemuu.com and the install's invite key are app.ts's (before the session).
import type { ServerResponse } from "node:http";
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import { MemberError, type Members } from "./members.ts";
import { originCheck } from "./setup-routes.ts";
import { whoOf } from "./who-may.ts";

const ID = "([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})";
const MEMBER = new RegExp(`^/api/members/${ID}$`, "i");
const INVITE = /^\/api\/members\/invites\/([A-Za-z0-9_-]{16,64})(\/link)?$/;

export const MEMBER_ERROR_STATUS: Record<MemberError["code"], number> = {
  not_found: 404,
  bad_input: 400,
  forbidden: 403,
  owner_stays: 409,
  account_off: 409,
  already_member: 409,
  invite_used: 410,
  invite_expired: 410,
  invite_cancelled: 410,
  not_invited: 403,
  wrong_email: 403,
  removed: 403,
  token_invalid: 401,
  replayed: 401,
  passkey_needed: 401,
};

function failure(res: ServerResponse, e: unknown): void {
  if (!(e instanceof MemberError)) throw e;
  return sendJson(res, MEMBER_ERROR_STATUS[e.code], { error: e.code, ...(e.message !== e.code ? { message: e.message } : {}) });
}

export interface MemberRouteDeps {
  members: Pick<Members, "list" | "createInvite" | "link" | "cancelInvite" | "setRole" | "remove" | "who">;
  /** weemuu.com mails an invite to the email it names; false when it couldn't. */
  mailInvite: (link: string) => Promise<boolean>;
  allowedOrigins: readonly string[];
}

export function memberRoutes(d: MemberRouteDeps): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      if (path !== "/api/members" && !path.startsWith("/api/members/")) return NEXT;
      const method = req.method ?? "GET";
      const only = (m: string) => {
        if (method !== m) throw new HttpError(405, "method_not_allowed");
        if (m !== "GET") checkOrigin(req);
      };
      const by = whoOf(req);
      try {
        if (path === "/api/members") {
          only("GET");
          return sendJson(res, 200, await d.members.list(by));
        }
        if (path === "/api/members/invites") {
          only("POST");
          const me = await d.members.who(by.memberId);
          if (!me) throw new MemberError("forbidden");
          const body = await objectBody(req);
          const made = await d.members.createInvite(me, body);
          const mailed = made.invite.email ? await d.mailInvite(made.link).catch(() => false) : null;
          return sendJson(res, 201, { ...made, mailed });
        }
        const inv = INVITE.exec(path);
        if (inv) {
          if (inv[2]) {
            only("GET");
            return sendJson(res, 200, await d.members.link(by, inv[1]!));
          }
          only("DELETE");
          await d.members.cancelInvite(by, inv[1]!);
          return sendJson(res, 200, { cancelled: true });
        }
        const m = MEMBER.exec(path);
        if (!m) return NEXT;
        const id = m[1]!.toLowerCase();
        if (method === "PATCH") {
          only("PATCH");
          return sendJson(res, 200, await d.members.setRole(by, id, await objectBody(req)));
        }
        only("DELETE");
        return sendJson(res, 200, await d.members.remove(by, id));
      } catch (e) {
        return failure(res, e);
      }
    });
  return [route];
}

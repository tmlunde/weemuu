// Meet's routes (H2, lean/hire-draft.ts). Owner only (lean/who-may.ts names neither), writes from
// an allowed origin, small bodies, and at most RATE_LIMIT calls a minute between them, since each
// is a Claude run. Neither writes an agent: hiring stays POST /api/hires.
//   POST /api/hires/draft   {role, name?, way?, run?: false} | {describe} | {from, change} → {profile, fallback}
//   POST /api/hires/sample  {profile, question?}                               → {question, reply, fallback}
//   POST /api/hires/try     {profile}                     → {brief, answer, verdict, fallback} (H4, lean/hire-try.ts)
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import { isWay } from "./culture.ts";
import { MAX_CHANGE, MAX_QUESTION, MAX_SENTENCE, readProfile, type HireDraft } from "./hire-draft.ts";
import type { HireTry } from "./hire-try.ts";
import { originCheck } from "./setup-routes.ts";

const MAX_BODY = 4 * 1024;
export const RATE_LIMIT = 10;
const WINDOW_MS = 60_000;
const TOO_MANY = "That's a lot of drafts in a minute. Wait a moment and try again.";

const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() && v.trim().length <= max ? v.trim() : null);

export function hireDraftRoutes(d: { drafts: HireDraft; tries: HireTry; openRoles: () => Promise<string[]>; allowedOrigins: readonly string[]; now?: () => number }): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const now = d.now ?? Date.now;
  let calls: number[] = [];
  const bad = (field: string, message: string) => new HttpError(400, "bad_input", { field, message });

  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      if (path !== "/api/hires/draft" && path !== "/api/hires/sample" && path !== "/api/hires/try") return NEXT;
      if (req.method !== "POST") throw new HttpError(405, "method_not_allowed");
      checkOrigin(req);
      const body = await objectBody(req, MAX_BODY);
      const t = now();
      calls = calls.filter((c) => t - c < WINDOW_MS);
      if (calls.length >= RATE_LIMIT) return sendJson(res, 429, { error: "too_many", message: TOO_MANY });
      if (path === "/api/hires/try") {
        const p = readProfile(body.profile);
        if (!p) throw bad("profile", "That profile isn't complete.");
        calls.push(t);
        return sendJson(res, 200, await d.tries.try(p));
      }
      if (path === "/api/hires/sample") {
        const p = readProfile(body.profile);
        if (!p) throw bad("profile", "That profile isn't complete.");
        const q = body.question === undefined || body.question === null ? null : str(body.question, MAX_QUESTION);
        if (body.question !== undefined && body.question !== null && !q) throw bad("question", `A question is 1 to ${MAX_QUESTION} characters.`);
        calls.push(t);
        return sendJson(res, 200, await d.drafts.sample(p, q));
      }
      if (body.from !== undefined || body.change !== undefined) {
        const from = readProfile(body.from);
        if (!from) throw bad("from", "That profile isn't complete.");
        const change = str(body.change, MAX_CHANGE);
        if (!change) throw bad("change", `Say what to change in 1 to ${MAX_CHANGE} characters.`);
        calls.push(t);
        return sendJson(res, 200, await d.drafts.change(from, change));
      }
      const describe = body.describe === undefined ? null : str(body.describe, MAX_SENTENCE);
      if (body.describe !== undefined && !describe) throw bad("describe", `Say who you want in 1 to ${MAX_SENTENCE} characters.`);
      const role = body.role === undefined || body.role === null ? null : str(body.role, 30);
      const name = body.name === undefined || body.name === null ? null : str(body.name, 40);
      const way = isWay(body.way) ? body.way : null;
      if (!describe && !role) throw bad("role", "Pick a role, or say who you want.");
      // `run: false`: the role's defaults only, no Claude run, so it isn't counted.
      if (body.run === false && role) return sendJson(res, 200, await d.drafts.draft({ role, name, way, run: false }, await d.openRoles()));
      calls.push(t);
      return sendJson(res, 200, await d.drafts.draft({ role, name, way, describe }, await d.openRoles()));
    });
  return [route];
}

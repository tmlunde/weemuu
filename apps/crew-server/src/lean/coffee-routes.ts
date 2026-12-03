// What they may bring up (docs/plans/coffee.md, C2), over lean/coffee-settings.ts. Owner only:
// who-may.ts names neither, so a member or admin gets 403. Writes from an allowed origin only.
//   GET /api/coffee/settings   {settings, suggested}: the owner's say, and industries suggested
//                              from the projects
//   PUT /api/coffee/settings   any of {topics, city, industries, sources, chattiness}
//   GET /api/coffee/room       the coffee room (C4): who is in (way, asleep, when they came in),
//                              today's lines and the weather (lean/coffee.ts readRoom)
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import { CoffeeError, type CoffeeSettingsStore } from "./coffee-settings.ts";
import { originCheck } from "./setup-routes.ts";

export function coffeeRoutes(d: { settings: CoffeeSettingsStore; room?: () => Promise<unknown>; allowedOrigins: readonly string[] }): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      const method = req.method ?? "GET";
      if (path === "/api/coffee/room" && d.room) {
        if (method !== "GET") throw new HttpError(405, "method_not_allowed");
        return sendJson(res, 200, await d.room());
      }
      if (path !== "/api/coffee/settings") return NEXT;
      if (method === "GET") return sendJson(res, 200, await d.settings.page());
      if (method !== "PUT") throw new HttpError(405, "method_not_allowed");
      checkOrigin(req);
      const body = await objectBody(req, 8 * 1024);
      try {
        return sendJson(res, 200, await d.settings.save(body));
      } catch (e) {
        if (!(e instanceof CoffeeError)) throw e;
        return sendJson(res, 400, { error: e.code, field: e.field, message: e.message });
      }
    });
  return [route];
}

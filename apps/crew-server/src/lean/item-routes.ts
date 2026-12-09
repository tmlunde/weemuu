// Part 6's Needs you routes (lean spec §3 "Asks"), over lean/items.ts. Owner only, like every
// lean route; writes from an allowed origin only.
//   GET  /api/items              Needs you in one answer: { open, answered }, open oldest first
//   GET  /api/items/:id          one ask
//   POST /api/items/:id/answer   {choice?, text?, note?}: the one answer route for every kind
//   POST /api/items/:id/undo     the one undo route for every kind
//   GET  /api/items/:id/pictures/:n  a card's picture (git-actions.ts: what a push pushes), as it was asked
// Nothing answers an ask any other way (lean spec §3 "Routes that go": the old queue and
// question routes are gone, a 404).
import { readFile } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { join } from "node:path";
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import { ItemError, type LeanItems } from "./items.ts";
import { originCheck } from "./setup-routes.ts";

const ITEM = /^\/api\/items\/([^/]{1,64})(?:\/(answer|undo))?$/;
const PICTURE = /^\/api\/items\/([0-9a-f-]{36})\/pictures\/([1-9])$/;
const STATUS: Record<ItemError["code"], number> = { not_found: 404, bad_input: 400, answered: 409, not_answered: 409, stale: 409, not_yet: 409 };

function failure(res: ServerResponse, e: unknown): void {
  if (!(e instanceof ItemError)) throw e;
  return sendJson(res, STATUS[e.code], { error: e.code, ...(e.message !== e.code ? { message: e.message } : {}) });
}

export function itemRoutes(d: { items: Pick<LeanItems, "list" | "get" | "answer" | "undo">; allowedOrigins: readonly string[]; picturesRoot?: string }): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      const method = req.method ?? "GET";
      const only = (m: string) => {
        if (method !== m) throw new HttpError(405, "method_not_allowed");
        if (m !== "GET") checkOrigin(req);
      };
      try {
        if (path === "/api/items") {
          only("GET");
          return sendJson(res, 200, await d.items.list());
        }
        const pic = PICTURE.exec(path);
        if (pic) {
          only("GET");
          // Only a picture the card names, from Weemuu's own store, by its number.
          const it = await d.items.get(pic[1]!.toLowerCase());
          const n = Number(pic[2]);
          const named = (Array.isArray(it.payload.pictures) ? it.payload.pictures : []).find((p) => !!p && typeof p === "object" && (p as { n?: unknown }).n === n) as { type?: unknown } | undefined;
          const type = named?.type === "image/png" ? "png" : named?.type === "image/jpeg" ? "jpg" : null;
          if (!type || !d.picturesRoot) throw new HttpError(404, "not_found");
          const bytes = await readFile(join(d.picturesRoot, it.id, `${n}.${type}`)).catch(() => null);
          if (!bytes) throw new HttpError(404, "not_found");
          res.writeHead(200, { "content-type": type === "png" ? "image/png" : "image/jpeg", "content-length": bytes.length, "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'" });
          res.end(bytes);
          return;
        }
        const m = ITEM.exec(path);
        if (!m) return NEXT;
        const id = m[1]!.toLowerCase();
        if (m[2] === "answer") {
          only("POST");
          return sendJson(res, 200, { item: await d.items.answer(id, await objectBody(req, 16 * 1024), "web") });
        }
        if (m[2] === "undo") {
          only("POST");
          return sendJson(res, 200, { item: await d.items.undo(id, "web") });
        }
        only("GET");
        return sendJson(res, 200, { item: await d.items.get(id) });
      } catch (e) {
        return failure(res, e);
      }
    });
  return [route];
}

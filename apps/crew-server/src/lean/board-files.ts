// A board's files, served (docs/plans/boards.md §5). What an agent made never runs on Weemuu's origin
// with the owner's session: a prototype screen (HTML) comes with a CSP sandbox (scripts may run, but
// in an opaque origin: no cookies, no API, no storage) and no network but fonts; the page shows it
// in <iframe sandbox="allow-scripts">. Images are served inline with their type; text (csv, md,
// txt, json) as plain text for the page to draw with textContent; a PDF and every other file as a
// download. nosniff everywhere. Owner only (who-may.ts names it for no one else).
//   GET /api/boards/:ref/v/:n/:name
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { handled, HttpError, NEXT, sendJson, type PlainRoute } from "../http-core.ts";
import type { BoardFile, Boards } from "./boards.ts";

const FILE = /^\/api\/boards\/([A-Za-z][A-Za-z0-9]{1,5}-[0-9]{1,6}(?:(?:\.[0-9]{1,2})?-[Bb][0-9]{1,2})?)\/v\/([0-9]{1,4})\/([A-Za-z0-9][A-Za-z0-9._ -]{0,99})$/;

/** The sandbox a prototype screen runs in: scripts in an opaque origin, inline styles, Google Fonts, pictures from data: only. */
export const SCREEN_CSP =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src data: blob:; media-src data: blob:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'";

/** The headers for one file, by how it is shown. */
export function fileHeaders(f: BoardFile, size: number): Record<string, string> {
  const base = { "x-content-type-options": "nosniff", "cache-control": "private, max-age=300", "content-length": String(size), "cross-origin-resource-policy": "same-origin" };
  const name = f.name.replace(/"/g, "");
  // A screen is shown in Weemuu's own pages' frames (the board, its card in a thread): the app's
  // X-Frame-Options DENY (app.ts) would make the browser refuse it, so a screen may be framed by
  // Weemuu's own origin, and nothing else.
  if (f.show === "screen") return { ...base, "content-type": "text/html; charset=utf-8", "content-security-policy": SCREEN_CSP, "x-frame-options": "SAMEORIGIN", "referrer-policy": "no-referrer" };
  if (f.show === "image") return { ...base, "content-type": f.type, "content-disposition": `inline; filename="${name}"`, "content-security-policy": "default-src 'none'; sandbox" };
  if (f.show === "text") return { ...base, "content-type": "text/plain; charset=utf-8", "content-disposition": `inline; filename="${name}"`, "content-security-policy": "default-src 'none'; sandbox" };
  return { ...base, "content-type": f.type, "content-disposition": `attachment; filename="${name}"`, "content-security-policy": "default-src 'none'; sandbox" };
}

export function boardFileRoutes(d: { boards: Pick<Boards, "file"> }): PlainRoute[] {
  return [
    (req, res, path) =>
      handled(async () => {
        const m = FILE.exec(path);
        if (!m) return NEXT;
        if (req.method !== "GET") throw new HttpError(405, "method_not_allowed");
        const got = await d.boards.file(m[1]!.toUpperCase(), Number(m[2]), m[3]!);
        const st = got ? await stat(got.path).catch(() => null) : null;
        if (!got || !st?.isFile()) return sendJson(res, 404, { error: "not_found" });
        res.writeHead(200, fileHeaders(got.file, st.size));
        await new Promise<void>((resolve, reject) => {
          const s = createReadStream(got.path);
          s.on("error", reject);
          s.on("end", () => resolve());
          s.pipe(res);
        });
      }),
  ];
}

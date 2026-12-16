// The built web app (CREW_WEB_DIR), served by crew-server itself: one port, one origin.
// Only files inside the folder are served, by exact name; "/" is index.html. Anything
// else is a 404, never a fallback page, and never a file outside the folder.
import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, sep } from "node:path";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

export type WebResult = "sent" | "not_found";

/**
 * Pages that went into another (lean spec §1: old links get redirects in the server, not HTML
 * entries). Returns where to go, or null.
 */
export function pageRedirect(path: string, search: string): string | null {
  const q = new URLSearchParams(search);
  const id = q.get("id");
  const okId = !!id && /^[A-Za-z0-9_-]{1,100}$/.test(id);
  const hash = (h: string) => (okId ? `${h}${encodeURIComponent(id!)}` : "");
  switch (path) {
    // Chats and a project's chat are chat.html.
    case "/chats.html":
      return "/chat.html";
    case "/project-chat.html":
      return okId ? `/chat.html?project=${encodeURIComponent(id!)}` : "/chat.html";
    // No budgets: a Weemuu's month is on Team. The old agents list is Team too.
    case "/budgets.html":
    case "/agents.html":
      return "/team.html";
    // Needs you is Work's Your turn (docs/plans/simple-nav.md); one ask opens there (#id). The
    // browser keeps a hash the address had, so /queue.html#all/<id> lands on /work.html#all/<id>.
    case "/queue-item.html":
      return `/work.html${hash("#")}`;
    case "/queue.html":
      return "/work.html";
    // A task is its record; plans and the task lists are Work.
    case "/work-task.html":
    case "/task.html":
      return okId ? `/n.html?task=${encodeURIComponent(id!)}` : "/work.html";
    case "/plan.html":
    case "/tasks.html":
      return "/work.html";
    // All projects is Home; What runs where is Made of's "Where it runs".
    case "/projects.html":
      return "/";
    case "/map.html":
      return okId ? `/project.html?id=${encodeURIComponent(id!)}&view=architecture#runs` : "/";
    // Weemuu's own design library is in the library itself.
    case "/template.html":
      return "/library.html?brand=weemuu";
  }
  return null;
}

/**
 * The pages that show a design library (library.html, and project.html's Design library) may load
 * the Google Fonts a project's repo links, so a type preview is drawn in the real face (web
 * library-fonts.ts): stylesheets from fonts.googleapis.com and fonts from fonts.gstatic.com, on
 * those two pages only. Google sees the viewer's address and the family, as it does for every
 * visitor of the site itself; no referrer goes with it (referrer-policy: no-referrer).
 */
export const FONT_PAGES = new Set(["/library.html", "/project.html"]);
export function withGoogleFonts(csp: string): string {
  return csp.replace("style-src 'self'", "style-src 'self' https://fonts.googleapis.com").replace("font-src 'self'", "font-src 'self' https://fonts.gstatic.com");
}

/**
 * Sends the file for `path` (already decoded from the URL, without the query) from `root`,
 * a real, absolute folder. Hidden files, "..", backslashes and links that lead out of
 * the folder are refused.
 */
export async function serveWeb(root: string, path: string, req: IncomingMessage, res: ServerResponse): Promise<WebResult> {
  const name = path === "/" ? "/index.html" : path;
  if (name.includes("\0") || name.includes("\\") || name.endsWith("/")) return "not_found";
  const parts = name.split("/").slice(1);
  if (parts.some((p) => p === "" || p.startsWith("."))) return "not_found";
  const type = TYPES[extname(name).toLowerCase()];
  if (!type) return "not_found";
  let file: string;
  try {
    file = await realpath(join(root, ...parts));
  } catch {
    return "not_found";
  }
  if (!file.startsWith(root + sep)) return "not_found";
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return "not_found";
  // Vite names files in assets/ by their content, so they never change; pages always re-check.
  const cache = parts[0] === "assets" ? "public, max-age=31536000, immutable" : "no-cache";
  const csp = res.getHeader("content-security-policy");
  if (FONT_PAGES.has(name) && typeof csp === "string") res.setHeader("content-security-policy", withGoogleFonts(csp));
  res.writeHead(200, { "content-type": type, "content-length": String(info.size), "cache-control": cache });
  if (req.method === "HEAD") {
    res.end();
    return "sent";
  }
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(file);
    stream.on("error", reject);
    res.on("close", resolve);
    stream.pipe(res);
  });
  return "sent";
}

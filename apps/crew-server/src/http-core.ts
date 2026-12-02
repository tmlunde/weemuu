// The Paperclip-free half of http.ts: the error a route throws, the body readers, sendJson and
// the session cookie's name. http.ts re-exports all of it with the RouteContext, which knows
// every service (AppDeps); the lean routes (src/lean/) import this file only, so nothing they
// reach imports Paperclip (tests/repo.test.ts).
import type { IncomingMessage, ServerResponse } from "node:http";

/** A route that needs no RouteContext: true when it answered, false to leave it to the next. */
export type PlainRoute = (req: IncomingMessage, res: ServerResponse, path: string) => Promise<boolean>;

/** What a route's body returns when the path isn't one of its own. */
export const NEXT: unique symbol = Symbol("next");

/** Runs a route's body, as it was in app.ts's route(): it answers, throws, or returns NEXT. */
export async function handled(body: () => Promise<void | typeof NEXT>): Promise<boolean> {
  return (await body()) !== NEXT;
}

export const COOKIE = "crew_session";
export const MAX_BODY = 8 * 1024;
/** A chat message is up to 4000 characters, which JSON may write in up to 6 bytes each. */
export const MAX_CHAT_BODY = 32 * 1024;

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  /** More fields for the answer's body, such as retryAfter. */
  readonly extra: Record<string, unknown>;
  constructor(status: number, code: string, extra: Record<string, unknown> = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}

/** A JSON object body; anything else is a bad request. */
export async function objectBody(req: IncomingMessage, maxBody = MAX_BODY): Promise<Record<string, unknown>> {
  const body = await readJson(req, maxBody);
  if (body === null || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "bad_input");
  return body as Record<string, unknown>;
}

/** The browser's time zone (web nav.ts), so chat replies give times on the owner's clock. */
export const ZONE_COOKIE = "weemuu_tz";

export function readCookie(req: IncomingMessage, name: string): string | null {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=") || null;
  }
  return null;
}

/** A request's raw body, up to maxBody bytes. */
export async function readBytes(req: IncomingMessage, maxBody: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > maxBody) throw new HttpError(413, "body_too_large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function readJson(req: IncomingMessage, maxBody = MAX_BODY): Promise<unknown> {
  const type = (req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
  if (type !== "application/json") throw new HttpError(415, "json_required");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > maxBody) throw new HttpError(413, "body_too_large");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "bad_json");
  }
}

/** A path segment, decoded; a broken percent-encoding (%E0) is the caller's mistake, so 400, never a 500. */
export function pathSegment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, "bad_path");
  }
}

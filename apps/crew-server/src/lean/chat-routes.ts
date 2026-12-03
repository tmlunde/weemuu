// Part 5's Chat routes (lean spec §3 "Chats"), over lean/chats.ts; writes from an allowed origin
// only. A member or admin reaches them too (who-may.ts) and sees the threads they started and
// those of the projects they are on: every branch hands whoOf(req) to the service, whose one
// check (who-may.ts threadWhere) answers a thread they may not see with not_found (404).
//   GET   /api/chats                      the Chats pane in one answer: threads, team, projects, tasks
//   POST  /api/chats                      a new thread {members, projectId?, task?, title?, mode?, text?}
//   GET   /api/chats/:id                  one thread: its messages, ask cards, stop lines, siblings
//   PATCH /api/chats/:id                  {title?, pinned?, mode?, members?, projectId?}: whoever sees it renames it and
//                                         changes its Weemuus; a pin is their own; the mode is the owner's (403)
//   POST  /api/chats/:id/messages         {text, files?: [id]}: stored, the reply starts (202)
//   POST  /api/chats/:id/files            a file's bytes (x-file-name, its content type): uploaded, not sent yet (201; 25 MB)
//   GET   /api/chats/:id/files/:file/:name a thread's file, never run (chat-files.ts chatFileHeaders)
//   GET   /api/chats/:id/live             the reply as it is written (SSE, chat/live.ts)
//   POST  /api/chats/:id/keep             a coffee chat's Keep it? {choice: note | chat} (owner's; C3)
//   POST  /api/coffee/chats               a new coffee chat, the owner's (C3): {members, seed?: {agentId, text}, answer?}
// A project's chat is a thread here too (?project=). A Weemuu's ask_agent comes in at POST /api/agent/tools/ask_agent with its run's own token (askRoutes).
import type { ServerResponse } from "node:http";
import { serveLive, type Live } from "../chat/live.ts";
import { createReadStream } from "node:fs";
import { handled, HttpError, NEXT, objectBody, pathSegment, readBytes, sendJson, type PlainRoute } from "../http-core.ts";
import { chatFileHeaders, FILE_LIMITS } from "./chat-files.ts";
import { ChatError, type LeanChats } from "./chats.ts";
import { originCheck } from "./setup-routes.ts";
import { whoOf } from "./who-may.ts";

const ID = "([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})";
const CHAT = new RegExp(`^/api/chats/${ID}(?:/(messages|live|keep))?$`, "i");
const MAX_BODY = 64 * 1024;
const FILES = new RegExp(`^/api/chats/${ID}/files$`, "i");
const FILE = new RegExp(`^/api/chats/${ID}/files/${ID}/([^/]{1,300})$`, "i");

const STATUS: Record<ChatError["code"], number> = { too_large: 413, too_many: 429, owner_only: 403, not_found: 404, bad_input: 400, replying: 409, read_only: 409, no_member: 400, no_thread: 409, too_deep: 409, loop: 409, no_answer: 504, off: 503 };
const WORDS: Partial<Record<ChatError["code"], string>> = {
  replying: "A reply is on its way. Send this once it's in.",
  read_only: "This conversation is read-only: its task is done, or two Weemuus talk in it.",
  off: "Chats are off: Weemuu can't run Claude here yet.",
};

function failure(res: ServerResponse, e: unknown): void {
  if (!(e instanceof ChatError)) throw e;
  const message = e.message !== e.code ? e.message : WORDS[e.code];
  return sendJson(res, STATUS[e.code], { error: e.code, ...(e.field ? { field: e.field } : {}), ...(message ? { message } : {}) });
}

/** POST /api/coffee/chats's body, checked: who, the first line from Weemuu's side, the owner's answer. */
function coffeeStart(b: Record<string, unknown>): { members: string[]; seed: { agentId: string; text: string } | null; answer: string | null } {
  const members = Array.isArray(b.members) && b.members.every((x) => typeof x === "string") ? (b.members as string[]) : null;
  if (!members?.length) throw new ChatError("bad_input", "members");
  const s = b.seed as { agentId?: unknown; text?: unknown } | undefined | null;
  const seed = s && typeof s.agentId === "string" && typeof s.text === "string" && s.text.trim() && s.text.length <= 600 ? { agentId: s.agentId, text: s.text.trim() } : null;
  if (s && !seed) throw new ChatError("bad_input", "seed");
  const answer = typeof b.answer === "string" && b.answer.trim() ? b.answer.trim().slice(0, 500) : null;
  return { members, seed, answer };
}

export function chatRoutes(d: { chats: LeanChats; live: Pick<Live, "get" | "subscribe">; allowedOrigins: readonly string[] }): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      const method = req.method ?? "GET";
      const only = (m: string) => {
        if (method !== m) throw new HttpError(405, "method_not_allowed");
        if (m !== "GET") checkOrigin(req);
      };
      try {
        if (path === "/api/coffee/chats") {
          only("POST");
          if (whoOf(req).role !== "owner") throw new ChatError("owner_only");
          const body = await objectBody(req, MAX_BODY);
          return sendJson(res, 201, await d.chats.startCoffee(coffeeStart(body)));
        }
        if (path === "/api/chats") {
          if (method === "POST") {
            only("POST");
            const body = await objectBody(req, MAX_BODY);
            // A thread's mode (how freely its Weemuu works) is the owner's to set (part 8b).
            if (whoOf(req).role !== "owner") delete body.mode;
            return sendJson(res, 201, await d.chats.create(body, whoOf(req)));
          }
          only("GET");
          return sendJson(res, 200, await d.chats.list(whoOf(req)));
        }
        const up = FILES.exec(path);
        if (up) {
          only("POST");
          const name = typeof req.headers["x-file-name"] === "string" ? pathSegment(req.headers["x-file-name"]) : "";
          const type = (req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
          return sendJson(res, 201, await d.chats.upload(up[1]!.toLowerCase(), { bytes: await readBytes(req, FILE_LIMITS.bytes), name, type }, whoOf(req)));
        }
        const one = FILE.exec(path);
        if (one) {
          only("GET");
          const got = await d.chats.fileOf(one[1]!.toLowerCase(), one[2]!.toLowerCase(), pathSegment(one[3]!), whoOf(req));
          res.writeHead(200, chatFileHeaders(got.file));
          await new Promise<void>((resolve, reject) => {
            const s = createReadStream(got.path);
            s.on("error", reject);
            s.on("end", () => resolve());
            s.pipe(res);
          });
          return;
        }
        const m = CHAT.exec(path);
        if (!m) return NEXT;
        const id = m[1]!.toLowerCase();
        if (m[2] === "live") {
          only("GET");
          return serveLive(req, res, d.live, await d.chats.liveOf(id, whoOf(req)));
        }
        if (m[2] === "keep") {
          only("POST");
          return sendJson(res, 200, await d.chats.keep(id, (await objectBody(req, 1024)).choice, whoOf(req)));
        }
        if (m[2] === "messages") {
          only("POST");
          return sendJson(res, 202, await d.chats.post(id, await objectBody(req, MAX_BODY), whoOf(req)));
        }
        if (method === "PATCH") {
          only("PATCH");
          return sendJson(res, 200, await d.chats.patch(id, await objectBody(req, MAX_BODY), whoOf(req)));
        }
        only("GET");
        return sendJson(res, 200, await d.chats.thread(id, whoOf(req)));
      } catch (e) {
        return failure(res, e);
      }
    });
  return [route];
}

/**
 * ask_agent (agent-tools mcp.ts): a running Weemuu asks a teammate, with its run's own token.
 * Tried before the old agent tool routes and the owner's session, like the SSH broker's.
 */
export function askRoutes(d: { chats: Pick<LeanChats, "ask">; identify: (bearer: string | null | undefined) => Promise<{ runId: string; agentId: string } | null> }): PlainRoute[] {
  return [
    (req, res, path) =>
      handled(async () => {
        if (path !== "/api/agent/tools/ask_agent") return NEXT;
        if (req.method !== "POST") throw new HttpError(405, "method_not_allowed");
        if (req.headers.origin !== undefined) throw new HttpError(403, "origin_not_allowed");
        // Who first: a stranger's body is never read.
        const caller = await d.identify(req.headers.authorization ?? null);
        if (!caller) return sendJson(res, 401, { error: "unauthorized", message: "Weemuu didn't recognise this run." });
        try {
          const got = await d.chats.ask(caller, await objectBody(req, 16 * 1024));
          return sendJson(res, 200, { answer: got.answer });
        } catch (e) {
          if (e instanceof ChatError) return sendJson(res, STATUS[e.code], { error: e.code, message: e.message !== e.code ? e.message : "The ask was refused." });
          throw e;
        }
      }),
  ];
}

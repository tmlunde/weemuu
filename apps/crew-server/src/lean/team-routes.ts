// Part 4's Team routes (lean spec §3 "Agents", "Hiring"), over lean.agent. Owner only, like
// every lean route; writes from an allowed origin only, and the service takes { by: "owner" }.
//   GET  /api/team                       the team: members, status, mode, this month
//   GET  /api/agents/faces               every saved face, by agent id
//   GET  /api/agents/:id                 one Weemuu's page: settings, notes, the skill library
//   PATCH /api/agents/:id                any setting: name, face, hand, personality (+ before),
//                                        values, skills, mode, sandbox, model (no cap: )
//   GET  /api/agents/:id/now             its live or last run, in steps, and its pause
//   POST /api/agents/:id/(pause|resume|let-go)
//   GET/POST /api/hires, GET/POST /api/hires/:id/trial, POST /api/hires/:id/live
//   A trial (part 7) is one small task on crew-sandbox (TRY-n), run through runClaude like any
//   task before Go live; Go live itself stays one button and needs no trial.
//   GET  /api/memory?agent=, POST /api/memory, POST /api/memory/:id/remove
import type { ServerResponse } from "node:http";
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import { originCheck } from "./setup-routes.ts";
import { TeamError, type LeanTeam } from "./team.ts";
import { WorkError, type TaskView } from "./work.ts";

const ID = "([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})";
const AGENT = new RegExp(`^/api/agents/${ID}(?:/(now|pause|resume|let-go))?$`, "i");
const HIRE = new RegExp(`^/api/hires/${ID}/(trial|live)$`, "i");
const NOTE = new RegExp(`^/api/memory/${ID}/remove$`, "i");
const MAX_BODY = 16 * 1024;

const STATUS: Record<TeamError["code"], number> = { not_found: 404, bad_input: 400, owner_only: 403, name_taken: 409, conflict: 409, gone: 409, not_yet: 409, full: 409 };
const WORDS: Partial<Record<TeamError["code"], string>> = {
  not_yet: "That role opens once the role before it is on the team.",
  gone: "That Weemuu has left the team.",
};

function failure(res: ServerResponse, e: unknown): void {
  if (!(e instanceof TeamError)) throw e;
  const error = e.code === "not_found" ? "not_on_team" : e.code;
  const message = e.message !== e.code ? e.message : WORDS[e.code];
  return sendJson(res, STATUS[e.code], { error, ...(e.field ? { field: e.field } : {}), ...(message ? { message } : {}) });
}

export function teamRoutes(d: { team: LeanTeam; allowedOrigins: readonly string[]; trials?: { start(agentId: string): Promise<TaskView>; of(agentId: string): Promise<TaskView[]> } | null }): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);
  const owner = { by: "owner" } as const;
  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      const method = req.method ?? "GET";
      const only = (m: string) => {
        if (method !== m) throw new HttpError(405, "method_not_allowed");
        if (m !== "GET") checkOrigin(req);
      };
      const body = () => objectBody(req, MAX_BODY);
      const reply = async (m: string, status: number, v: () => Promise<unknown>) => {
        only(m);
        return sendJson(res, status, await v());
      };
      try {
        if (path === "/api/team") return await reply("GET", 200, async () => d.team.team());
        if (path === "/api/agents/faces") return only("GET"), sendJson(res, 200, { faces: await d.team.faces() });
        const a = AGENT.exec(path);
        if (a) {
          const id = a[1]!.toLowerCase();
          switch (a[2]) {
            case undefined:
              if (method === "PATCH") return await reply(method, 200, async () => d.team.patch(id, await body(), owner));
              return await reply("GET", 200, async () => d.team.agent(id));
            case "now":
              return await reply("GET", 200, async () => d.team.now(id));
            case "pause":
              return await reply("POST", 200, async () => d.team.pause(id, owner));
            case "resume":
              return await reply("POST", 200, async () => d.team.resume(id, owner));
            default:
              return await reply("POST", 200, async () => d.team.letGo(id, owner));
          }
        }
        if (path === "/api/hires") {
          if (method === "POST") return await reply(method, 201, async () => ({ hire: await d.team.hire(await body(), owner) }));
          return await reply("GET", 200, async () => d.team.hiring());
        }
        const h = HIRE.exec(path);
        if (h) {
          const id = h[1]!.toLowerCase();
          if (h[2] === "live") return only("POST"), sendJson(res, 200, { hire: await d.team.live(id, owner) });
          if (method === "POST") {
            only("POST");
            // Part 7: a trial is one small task on crew-sandbox, run through runClaude before Go live.
            if (!d.trials) return sendJson(res, 501, { error: "not_yet", message: "Trials need Work on the new runner. Take the hire live without one." });
            try {
              const t = await d.trials.start(id);
              return sendJson(res, 201, { trial: { ref: t.ref, state: t.state } });
            } catch (e) {
              if (e instanceof WorkError) return sendJson(res, e.code === "not_found" ? 404 : 409, { error: e.code, message: e.message !== e.code ? e.message : "The trial didn't start." });
              throw e;
            }
          }
          only("GET");
          return sendJson(res, 200, { trial: await d.team.trial(id), tasks: d.trials ? (await d.trials.of(id)).map((t) => ({ ref: t.ref, state: t.state })) : [] });
        }
        if (path === "/api/memory") {
          if (method === "POST") return await reply("POST", 200, async () => ({ note: await d.team.addNote(await body(), owner) }));
          only("GET");
          const q = new URL(req.url ?? "/", "http://localhost").searchParams;
          // Project notes come with the project chat (part 5).
          if (!q.get("agent")) return NEXT;
          return sendJson(res, 200, { notes: await d.team.notes(q.get("agent")!) });
        }
        const n = NOTE.exec(path);
        if (n) return await reply("POST", 200, async () => d.team.removeNote(n[1]!.toLowerCase(), owner));
        return NEXT;
      } catch (e) {
        return failure(res, e);
      }
    });
  return [route];
}

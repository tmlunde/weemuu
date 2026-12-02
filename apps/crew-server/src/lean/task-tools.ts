// Part 7's agent tools (agent-tools names.ts LEAN_TASK_TOOLS; lean spec §3 "Agent tools":
// POST /api/agent/tools/:name, Bearer: the run's own token). Tried before the old agent tool
// routes and the owner's session, like the SSH broker's, so a lean run's call never reaches
// Paperclip's handlers. Who first: a stranger's body is never read. Each acts on the run's own
// task (run.task_id) or thread, never on one the agent names:
//   propose_task   a proposal item in the run's project; the owner's yes makes it a task
//   submit_plan    a plan revision and its plan item; the Weemuu waits for the OK
//   ask_owner      a question item; the Weemuu waits for the answer
//   hand_in        the commit taken in, pushed at Work or Ship, and the owner's review or Ship ask
//   close_task     review with nothing to push
//   read_design_system  read only: the design system of the run's own project (lean/library.ts
//                  designSystem), never one the agent names; a thread's run gets it too
//   propose_lesson a lesson item for the owner's yes (part 8), only from a run whose Weemuu the
//                  owner granted it on Tools: checked here again, whatever the run was offered
// The answer is words for the Weemuu (what happened, and to end its turn when it waits), and
// `shown`: the step's "⎿ result" line for the owner (lean/trail.ts). The rest is never shown.
import { LEAN_CHAT_TOOLS, LEAN_GRANTABLE_TOOLS, LEAN_TASK_TOOLS } from "@workforce/agent-tools/names";
import type { DesignSystem } from "./library.ts";
import { LessonError, type LeanLessons } from "./lessons.ts";
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import type { LeanItems } from "./items.ts";
import type { Ship } from "./ship.ts";
import { WorkError, type LeanWork } from "./work.ts";

const TOOL = /^\/api\/agent\/tools\/([a-z_]{1,40})$/;
/** The task run's tools answered here; ssh and ask_agent have their own routes (broker, chats). */
const HERE: ReadonlySet<string> = new Set<string>([...[...LEAN_TASK_TOOLS, ...LEAN_CHAT_TOOLS].filter((t) => t !== "ssh" && t !== "ask_agent"), ...LEAN_GRANTABLE_TOOLS]);
const STATUS: Record<WorkError["code"], number> = { not_found: 404, bad_input: 400, bad_state: 409, no_agent: 409, no_project: 409, busy: 409, not_yours: 403 };
const WAIT = "End your turn now: Weemuu brings you back here with the owner's answer.";

export interface TaskToolDeps {
  identify: (bearer: string | null | undefined) => Promise<{ runId: string; agentId: string } | null>;
  work: Pick<LeanWork, "ofRun" | "submitPlan">;
  ship: Pick<Ship, "handIn" | "close">;
  items: Pick<LeanItems, "raise">;
  /** The run's thread, its project and task (the asks' context). */
  runContext: (runId: string) => Promise<{ chatId: string | null; taskRef: string | null; projectId: string | null }>;
  agentName: (agentId: string) => Promise<string>;
  /** Lessons (part 8); without them propose_lesson is refused. */
  lessons?: Pick<LeanLessons, "propose"> | null;
  /** What the owner granted the agent on Tools (lean/tools.ts granted): a grantable tool needs it. */
  granted?: (agentId: string) => Promise<{ tools: readonly string[] }>;
  /** A project's design system (lean/library.ts designSystem); read_design_system reads the run's own project's only. */
  designSystem?: (projectId: string) => Promise<DesignSystem | null>;
}

/** The most read_design_system answers with, in characters of JSON. */
const DESIGN_SYSTEM_MAX = 12_000;

const text = (v: unknown, field: string, max: number, required = true): string | null => {
  if (v === undefined || v === null || v === "") {
    if (required) throw new WorkError("bad_input", field, `${field} is missing.`);
    return null;
  }
  if (typeof v !== "string" || !v.trim() || v.length > max) throw new WorkError("bad_input", field, `${field} must be text of at most ${max} characters.`);
  return v.trim();
};

export function taskToolRoutes(d: TaskToolDeps): PlainRoute[] {
  async function call(name: string, caller: { runId: string; agentId: string }, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    switch (name) {
      case "submit_plan": {
        const got = await d.work.submitPlan(caller, body);
        return { itemId: got.item.id, shown: "Plan sent to you", message: `Plan ${got.task.plan?.revision ?? 1} for ${got.task.ref} is with the owner. ${WAIT}` };
      }
      case "hand_in": {
        const got = await d.ship.handIn(caller, body);
        return { itemId: got.item?.id ?? null, pr: got.task.handIn?.pr ?? null, shown: got.task.handIn?.pr ? `Handed in · pull request #${got.task.handIn.pr.number}` : "Handed in to you", message: got.message };
      }
      case "close_task": {
        const got = await d.ship.close(caller, body);
        return { itemId: got.item.id, shown: "Handed in to you", message: got.message };
      }
      case "ask_owner": {
        const question = text(body.question, "question", 200)!;
        const why = text(body.why, "why", 1500)!;
        const options = body.options === undefined ? [] : body.options;
        if (!Array.isArray(options) || options.length === 1 || options.length > 4 || !options.every((o) => typeof o === "string" && o.trim() && o.length <= 80)) throw new WorkError("bad_input", "options", "options: 2 to 4 short answers, or none.");
        const suggested = typeof body.suggested === "number" && Number.isInteger(body.suggested) && body.suggested >= 0 && body.suggested < options.length ? body.suggested : null;
        const ctx = await d.runContext(caller.runId);
        const item = await d.items.raise({ kind: "question", title: question, why, agentId: caller.agentId, runId: caller.runId, chatId: ctx.chatId, projectId: ctx.projectId, taskRef: ctx.taskRef, payload: { options: (options as string[]).map((o) => o.trim()), ...(suggested !== null ? { recommended: suggested } : {}) } });
        return { itemId: item.id, shown: "Question sent to you", message: `Asked. ${WAIT}` };
      }
      case "propose_task": {
        const title = text(body.title, "title", 120)!;
        const why = text(body.why, "why", 1000)!;
        const goal = text(body.goal, "goal", 1000, false);
        const ctx = await d.runContext(caller.runId);
        if (!ctx.projectId) throw new WorkError("no_project", null, "Propose a task from a project's thread or task, so the owner knows where it goes.");
        const name = await d.agentName(caller.agentId);
        const item = await d.items.raise({ kind: "proposal", title: `${name} proposes: ${title}`.slice(0, 300), why, agentId: caller.agentId, runId: caller.runId, chatId: ctx.chatId, projectId: ctx.projectId, taskRef: ctx.taskRef, payload: { title, goal: goal ?? "", projectId: ctx.projectId, agentId: caller.agentId } });
        return { itemId: item.id, shown: "Proposal sent to you", message: "Proposed. The owner decides; it starts nothing now. Go on with your work." };
      }
      case "read_design_system": {
        const ctx = await d.runContext(caller.runId);
        const ds = ctx.projectId && d.designSystem ? await d.designSystem(ctx.projectId) : null;
        if (!ds || !ds.items.length) return { designSystem: null, shown: "No design system yet", message: ctx.projectId ? "This project's brand has no design system yet. Use plain, accessible defaults and say what you chose." : "This run has no project, so there is no design system to read." };
        const items: DesignSystem["items"] = [];
        for (const i of ds.items) {
          if (JSON.stringify(items).length + JSON.stringify(i).length > DESIGN_SYSTEM_MAX) break;
          items.push(i);
        }
        const more = ds.items.length - items.length;
        return { designSystem: { brand: ds.brand, shared: ds.shared, items }, shown: `Read the design system · ${items.length} items`, message: `${ds.brand}'s design system: use it as it is.${more ? ` ${more} more items were left out for length.` : ""}` };
      }
      case "propose_lesson": {
        const ctx = await d.runContext(caller.runId);
        const got = await d.lessons!.propose(caller, body, { ...ctx, agentName: await d.agentName(caller.agentId) });
        return { itemId: got.itemId, shown: "Lesson sent to you", message: "Proposed. It counts only after the owner's yes. Go on with your work." };
      }
      default:
        throw new HttpError(404, "not_found");
    }
  }

  return [
    (req, res, path) =>
      handled(async () => {
        const m = TOOL.exec(path);
        if (!m || !HERE.has(m[1]!)) return NEXT;
        if (req.method !== "POST") throw new HttpError(405, "method_not_allowed");
        if (req.headers.origin !== undefined) throw new HttpError(403, "origin_not_allowed");
        const caller = await d.identify(req.headers.authorization ?? null);
        if (!caller) return sendJson(res, 401, { error: "unauthorized", message: "Weemuu didn't recognise this run." });
        // A grantable tool answers only for an agent the owner gave it to (Tools), now.
        if ((LEAN_GRANTABLE_TOOLS as readonly string[]).includes(m[1]!)) {
          const has = d.lessons && d.granted ? (await d.granted(caller.agentId).catch(() => ({ tools: [] as readonly string[] }))).tools.includes(m[1]!) : false;
          if (!has) return sendJson(res, 403, { error: "not_granted", message: "The owner hasn't given you this tool." });
        }
        try {
          return sendJson(res, 200, await call(m[1]!, caller, await objectBody(req, 16 * 1024)));
        } catch (e) {
          if (e instanceof LessonError) return sendJson(res, e.code === "bad_input" ? 400 : 409, { error: e.code, message: e.message !== e.code ? e.message : "Weemuu refused it." });
          if (e instanceof WorkError) return sendJson(res, STATUS[e.code], { error: e.code, message: e.message !== e.code ? e.message : "Weemuu refused it." });
          throw e;
        }
      }),
  ];
}

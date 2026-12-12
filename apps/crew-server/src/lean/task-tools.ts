// Part 7's agent tools (agent-tools names.ts LEAN_TASK_TOOLS; lean spec §3 "Agent tools":
// POST /api/agent/tools/:name, Bearer: the run's own token). Tried before the owner's session,
// like the SSH broker's. Who first: a stranger's body is never read. Each acts on the run's own
// task (run.task_id) or thread, never on one the agent names:
//   propose_task   a proposal item in the run's project; the owner's yes makes it a task
//   submit_plan    a plan revision and its plan item; the Weemuu waits for the OK
//   propose_setup  at the brief: the brief and what the work needs, one Brief card (task-setup.ts)
//   ask_owner      a question item; the Weemuu waits for the answer
//   hand_in        the commit taken in, pushed at Work or Ship, and the owner's review or Ship ask
//   close_task     review with nothing to push
//   move_task, finish_task  the Tech Lead's, in a task run or a thread: a task of the thread's own
//                  project (any, from a thread with no project) moved, or marked done at Ship
//                  (lean/ship.ts finishByLead: unmerged work asks the owner on a card)
//   read_design_system  read only: the design system of the run's own project (lean/library.ts
//                  designSystem), never one the agent names; a thread's run gets it too
//   propose_lesson a lesson item for the owner's yes (part 8), only from a run whose Weemuu the
//                  owner granted it on Tools: checked here again, whatever the run was offered
//   request_tool   a tool item in Needs you for one of Weemuu's kits (lean/kits.ts request): it
//                  installs and gives nothing itself; only the owner's Install there does
//   server_fine    one problem a check found is fine (or not) on a server named by its label: it
//                  changes nothing on the server, only Weemuu's count (lean/servers.ts settle)
//   use_repo       a copy of one of Weemuu's repos in the run's own thread's folder (lean/chat-repos.ts);
//                  an Off project asks the owner first; it pushes nothing
//   git            a push or a pull request weemuu makes after the owner's Allow (lean/git-actions.ts)
//   task_status    a task and its parts as they are now, read only (lean/task-status.ts)
//   permission     not the Weemuu's: Claude Code's --permission-prompt-tool asks it about a call the
//                  run's allow list neither allows nor denies (lean/command-asks.ts decide)
//   show_board     a board in the run's own project and thread (lean/boards.ts); files only from
//                  a task run, read here from its own folder (inside it, plain files, no links)
// The answer is words for the Weemuu (what happened, and to end its turn when it waits), and
// `shown`: the step's "⎿ result" line for the owner (lean/trail.ts). The rest is never shown.
import type { TaskSetups } from "./task-setup.ts";
import { LEAN_CHAT_TOOLS, LEAN_GRANTABLE_TOOLS, LEAN_TASK_TOOLS } from "@workforce/agent-tools/names";
import type { DesignSystem } from "./library.ts";
import { LessonError, type LeanLessons } from "./lessons.ts";
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import type { LeanItems } from "./items.ts";
import type { Ship } from "./ship.ts";
import { WorkError, type LeanWork, type TaskView } from "./work.ts";
import { lstat, readFile, realpath } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { BoardError, type Boards } from "./boards.ts";
import { BOARD_STATUS } from "./board-routes.ts";
import { BOARD_LIMITS } from "./board-shape.ts";
import type { CommandAsks } from "./command-asks.ts";
import type { TaskStatus } from "./task-status.ts";
import type { Frames, Flow } from "./board-shape.ts";
import { TEAM_SECTIONS, type TeamItem } from "./library.ts";

const TOOL = /^\/api\/agent\/tools\/([a-z_]{1,40})$/;
/** The task run's tools answered here; ssh and ask_agent have their own routes (broker, chats). */
const HERE: ReadonlySet<string> = new Set<string>([...[...LEAN_TASK_TOOLS, ...LEAN_CHAT_TOOLS].filter((t) => t !== "ssh" && t !== "ask_agent"), ...LEAN_GRANTABLE_TOOLS]);
const STATUS: Record<WorkError["code"], number> = { not_found: 404, bad_input: 400, bad_state: 409, no_agent: 409, no_project: 409, busy: 409, not_yours: 403 };
const WAIT = "End your turn now: Weemuu brings you back here with the owner's answer.";

export interface TaskToolDeps {
  identify: (bearer: string | null | undefined) => Promise<{ runId: string; agentId: string } | null>;
  work: Pick<LeanWork, "ofRun" | "submitPlan" | "get">;
  ship: Pick<Ship, "handIn" | "close"> & Partial<Pick<Ship, "finishByLead">>;
  items: Pick<LeanItems, "raise">;
  /** The run's thread, its project and task (the asks' context). */
  runContext: (runId: string) => Promise<{ chatId: string | null; taskRef: string | null; projectId: string | null }>;
  agentName: (agentId: string) => Promise<string>;
  /** ask_auto (stuck-work §13): its card, or why not (wire/lean.ts, over lean/items.ts). */
  askAuto?: (caller: { runId: string; agentId: string }, why: string, ctx: { chatId: string | null; taskRef: string | null; projectId: string | null }) => Promise<Record<string, unknown>>;
  /** Lessons (part 8); without them propose_lesson is refused. */
  lessons?: Pick<LeanLessons, "propose"> | null;
  /** What the owner granted the agent on Tools (lean/tools.ts granted): a grantable tool needs it. */
  granted?: (agentId: string) => Promise<{ tools: readonly string[] }>;
  /** request_tool's ask (lean/kits.ts request); without it the tool is refused. */
  requestTool?: (caller: { runId: string; agentId: string }, body: Record<string, unknown>, ctx: { chatId: string | null; taskRef: string | null; projectId: string | null }) => Promise<{ itemId: string | null; shown: string; message: string }>;
  /** A project's design system (lean/library.ts designSystem); read_design_system reads the run's own project's only. */
  designSystem?: (projectId: string) => Promise<DesignSystem | null>;
  /** add_to_library (lean/library.ts fromTeam), with the task's boards by ref; without it the tool is refused. */
  library?: {
    fromTeam(projectId: string, agentId: string, o: { board?: { ref: string; frames: Frames | null; flow: Flow | null } | null; direction?: string | null; items?: TeamItem[] }): Promise<{ added: number; updated: number }>;
    board(ref: string): Promise<{ ref: string; project: { id: string }; frames: Frames | null; flow: Flow | null } | null>;
  } | null;
  /** Boards (lean/boards.ts); without them show_board is refused. */
  boards?: Pick<Boards, "create" | "addVersion"> | null;
  /** server_fine: a server by its label, and the owner's same say (lean/servers.ts settle); without it the tool is refused. */
  serverFine?: (label: string, keys: string[], fine: boolean) => Promise<{ label: string; keys: string[] } | null>;
  /** The process (lean/gate.ts): hand_over and split_task; without it both are refused. */
  steps?: {
    handOver(t: TaskView, body: Record<string, unknown>): Promise<{ message: string }>;
    split(t: TaskView, body: Record<string, unknown>): Promise<{ message: string; parts: string[] }>;
    handedIn(ref: string): Promise<void>;
    addPart?(t: TaskView, body: Record<string, unknown>, by: { agentId: string; name: string }): Promise<{ message: string; part: string }>;
    move?(ref: string, to: unknown, by: { agentId: string; name: string; why: string }): Promise<{ moved: string[]; left: { ref: string; why: string }[] }>;
    wentLive?(t: TaskView, o: { ok: boolean; what: string }): Promise<string>;
  } | null;
  /** request_repo: asks the owner for a repo the task can't use, with where it's set. */
  /** propose_setup: the Brief card (lean/task-setup.ts). */
  setup?: Pick<TaskSetups, "propose">;
  requestRepo?: (t: TaskView, caller: { runId: string; agentId: string }, body: Record<string, unknown>) => Promise<{ message: string }>;
  /** use_repo (lean/chat-repos.ts): a copy of one of Weemuu's repos in the thread's own folder. */
  useRepo?: (caller: { runId: string; agentId: string }, ctx: { chatId: string | null; taskRef: string | null }, body: Record<string, unknown>) => Promise<{ message: string; shown: string; itemId?: string; path?: string }>;
  /** git (lean/git-actions.ts): a push or a pull request, checked, then the owner's Allow. */
  gitTool?: (caller: { runId: string; agentId: string }, ctx: { chatId: string | null; taskRef: string | null }, body: Record<string, unknown>) => Promise<{ message: string; shown: string; itemId?: string }>;
  /** The board as words (lean/task-status.ts); without it task_status is refused. */
  taskStatus?: Pick<TaskStatus, "tool"> | null;
  /** The run's permission prompt (lean/command-asks.ts); without it every ask is a no. */
  commandAsks?: Pick<CommandAsks, "decide"> | null;
  /** A Weemuu's role (add_part and move_task are the Tech Lead's). */
  roleOf?: (agentId: string) => Promise<string | null>;
  /** A task run's own folder (its task copy); null for a thread's run, which has no files to give. */
  runFolder?: (runId: string) => Promise<string | null>;
}

/** The most a tool's body may be: show_board carries prototype screens. */
const BODY_MAX: Record<string, number> = { show_board: 3 * 1024 * 1024 };

/** Files named by a task run, read from its own folder only: inside it, plain files, no links. */
async function runFiles(folder: string | null, raw: unknown): Promise<{ path: string; bytes: Buffer; tool: string | null }[]> {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > BOARD_LIMITS.files) throw new BoardError("bad_input", "files", `files: at most ${BOARD_LIMITS.files}.`);
  if (!raw.length) return [];
  if (!folder) throw new BoardError("bad_input", "files", "Files come from a task's own folder. In a conversation, show frames or prototype screens instead.");
  const root = await realpath(folder);
  const out = [];
  for (const f of raw) {
    const path = f && typeof f === "object" && typeof (f as { path?: unknown }).path === "string" ? (f as { path: string }).path : null;
    if (!path || path.length > 400) throw new BoardError("bad_input", "files", "Each file needs its path in your task's folder.");
    const abs = resolve(root, path);
    const st = await lstat(abs).catch(() => null);
    if (!st || !st.isFile() || st.isSymbolicLink()) throw new BoardError("bad_input", "files", `${path} isn't a file in your task's folder.`);
    const real = await realpath(abs);
    if (real !== root && !real.startsWith(root + sep)) throw new BoardError("bad_input", "files", `${path} is outside your task's folder.`);
    if (st.size > BOARD_LIMITS.fileBytes) throw new BoardError("bad_input", "files", `${path} is over 10 MB.`);
    const tool = (f as { tool?: unknown }).tool;
    out.push({ path, bytes: await readFile(real), tool: typeof tool === "string" && tool.trim() ? tool.trim().slice(0, 60) : null });
  }
  return out;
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
      case "propose_setup": {
        if (!d.setup) throw new WorkError("bad_state", null, "propose_setup isn't on here.");
        const t = await d.work.ofRun(caller);
        const got = await d.setup.propose(t, caller, body);
        return { itemId: got.item.id, shown: "Brief sent to you", message: got.message };
      }
      case "hand_over": {
        if (!d.steps) throw new WorkError("bad_state", null, "hand_over isn't on here.");
        const t = await d.work.ofRun(caller);
        const got = await d.steps.handOver(t, body);
        return { shown: "Handed over", message: got.message };
      }
      case "task_status": {
        if (!d.taskStatus) throw new WorkError("bad_state", null, "task_status isn't on here.");
        return await d.taskStatus.tool(body, await d.runContext(caller.runId));
      }
      case "permission": {
        // The run's permission prompt (lean/command-asks.ts): its answer is Claude Code's {behavior, …}.
        if (!d.commandAsks) return { behavior: "deny", message: "Weemuu can't ask the owner about this here. Say what you needed in your reply." };
        return await d.commandAsks.decide(caller, body);
      }
      case "git": {
        if (!d.gitTool) throw new WorkError("bad_state", null, "git isn't on here.");
        return await d.gitTool(caller, await d.runContext(caller.runId), body);
      }
      case "use_repo": {
        if (!d.useRepo) throw new WorkError("bad_state", null, "use_repo isn't on here.");
        return await d.useRepo(caller, await d.runContext(caller.runId), body);
      }
      case "request_repo": {
        if (!d.requestRepo) throw new WorkError("bad_state", null, "request_repo isn't on here.");
        const t = await d.work.ofRun(caller);
        const got = await d.requestRepo(t, caller, body);
        return { shown: `Asked for ${typeof body.repo === "string" ? body.repo.trim().slice(0, 120) : "a repo"}`, message: got.message };
      }
      case "add_part": {
        // The Tech Lead's: a design follow-up as a part, from a task run.
        if (!d.steps?.addPart || !d.roleOf) throw new WorkError("bad_state", null, `${name} isn't on here.`);
        if ((await d.roleOf(caller.agentId)) !== "tech_lead") throw new WorkError("not_yours", null, `${name} is the Tech Lead's.`);
        const t = await d.work.ofRun(caller);
        const got = await d.steps.addPart(t, body, { agentId: caller.agentId, name: await d.agentName(caller.agentId) });
        return { shown: `Added ${got.part}`, part: got.part, message: got.message };
      }
      case "move_task":
      case "finish_task": {
        // The Tech Lead's, in a task run or a thread, when the owner asks: the owner's drag, and Mark done.
        if (!d.roleOf || (name === "move_task" && !d.steps?.move) || (name === "finish_task" && !d.ship.finishByLead)) throw new WorkError("bad_state", null, `${name} isn't on here.`);
        if ((await d.roleOf(caller.agentId)) !== "tech_lead") throw new WorkError("not_yours", null, `${name} is the Tech Lead's.`);
        const ctx = await d.runContext(caller.runId);
        const ref = typeof body.task === "string" ? body.task.trim().toUpperCase() : "";
        const target = await d.work.get(ref);
        // A project's thread or task reaches its own project's tasks; a thread with no project, any.
        if (ctx.projectId && target.project?.id !== ctx.projectId) throw new WorkError("not_yours", "task", `${ref} isn't in this project.`);
        const why = typeof body.why === "string" ? body.why.trim().slice(0, 600) : "";
        if (!why) throw new WorkError("bad_input", "why", "Send why, in a line: the thread shows it.");
        const me = { agentId: caller.agentId, name: await d.agentName(caller.agentId), why };
        if (name === "finish_task") {
          const got = await d.ship.finishByLead!(target.ref, { ...me, runId: caller.runId, chatId: ctx.chatId });
          return { shown: got.done ? `Marked ${target.ref} done` : `Asked you to mark ${target.ref} done`, ...(got.itemId ? { itemId: got.itemId } : {}), message: got.message };
        }
        const got = await d.steps!.move!(target.ref, body.step, me);
        return { shown: `Moved ${got.moved.join(", ") || ref}`, ...got, message: got.left.length ? `Moved ${got.moved.join(", ")}. Left: ${got.left.map((l) => l.why).join(" ")}` : `Moved ${got.moved.join(", ")}.` };
      }
      case "split_task": {
        if (!d.steps) throw new WorkError("bad_state", null, "split_task isn't on here.");
        const t = await d.work.ofRun(caller);
        const got = await d.steps.split(t, body);
        return { shown: `Split into ${got.parts.join(", ")}`, parts: got.parts, message: got.message };
      }
      case "hand_in": {
        const mine = await d.work.ofRun(caller);
        if (mine.parent) throw new WorkError("bad_state", null, `${mine.ref} is a part: when it holds, hand_over, and ${mine.parent.ref} ships once.`);
        const got = await d.ship.handIn(caller, body);
        await d.steps?.handedIn(got.task.ref);
        return { itemId: got.item?.id ?? null, pr: got.task.handIn?.pr ?? null, shown: got.task.handIn?.pr ? `Handed in · pull request #${got.task.handIn.pr.number}` : "Handed in to you", message: got.message };
      }
      case "went_live": {
        if (!d.steps?.wentLive) throw new WorkError("bad_state", null, "went_live isn't on here.");
        if (typeof body.ok !== "boolean") throw new WorkError("bad_input", "ok", "ok: true or false.");
        const mine = await d.work.ofRun(caller);
        const message = await d.steps.wentLive(mine, { ok: body.ok, what: text(body.what, "what", 2000)! });
        return { shown: body.ok ? "Live" : "Not right live: a fix part", message };
      }
      case "add_to_library": {
        if (!d.library) throw new WorkError("bad_state", null, "add_to_library isn't on here.");
        const mine = await d.work.ofRun(caller);
        if (!mine.project) throw new WorkError("bad_state", null, "A trial has no design library.");
        if (!["design", "plan", "build"].includes(mine.step)) throw new WorkError("bad_state", null, `add_to_library is for design, plan and build; ${mine.ref} is at ${mine.step}.`);
        const ref = body.board === undefined ? null : text(body.board, "board", 40)!;
        const board = ref ? await d.library.board(ref) : null;
        if (ref && (!board || board.project.id !== mine.project.id)) throw new WorkError("bad_input", "board", `${ref} isn't a board of ${mine.project.name}.`);
        const raw = body.items === undefined ? [] : body.items;
        if (!Array.isArray(raw) || raw.length > 30) throw new WorkError("bad_input", "items", "items: at most 30.");
        const items: TeamItem[] = raw.map((x: unknown, i: number) => {
          const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
          if (!(TEAM_SECTIONS as readonly unknown[]).includes(o.section)) throw new WorkError("bad_input", "items", `items[${i}].section: one of ${TEAM_SECTIONS.join(", ")}.`);
          const facts = Array.isArray(o.facts) ? o.facts.slice(0, 20).map((f: unknown) => { const g = (f && typeof f === "object" ? f : {}) as Record<string, unknown>; return { label: text(g.label, "facts", 80)!, value: text(g.value, "facts", 400)! }; }) : [];
          return { section: o.section as TeamItem["section"], title: text(o.title, "title", 300)!, about: o.about === undefined ? null : text(o.about, "about", 4000)!, facts };
        });
        const direction = body.direction === undefined ? null : text(body.direction, "direction", 20)!;
        const got = await d.library.fromTeam(mine.project.id, caller.agentId, { board, direction, items });
        return { shown: `Design library: ${got.added} added, ${got.updated} updated`, ...got, message: `${got.added} added and ${got.updated} updated in ${mine.project.name}'s design library; read_design_system gives it to the builders.` };
      }
      case "close_task": {
        const mine = await d.work.ofRun(caller);
        if (mine.parent) throw new WorkError("bad_state", null, `${mine.ref} is a part: when it's done, hand_over, and ${mine.parent.ref} ships once.`);
        const got = await d.ship.close(caller, body);
        await d.steps?.handedIn(got.task.ref);
        return { itemId: got.item.id, shown: "Handed in to you", message: got.message };
      }
      case "ask_auto": {
        // stuck-work §13: one card, its first option puts the Weemuu in Auto (lean/items.ts modeOption).
        if (!d.askAuto) throw new WorkError("bad_state", null, "ask_auto isn't on here.");
        return await d.askAuto(caller, text(body.why, "why", 600)!, await d.runContext(caller.runId));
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
      case "server_fine": {
        if (!d.serverFine) throw new WorkError("bad_state", null, "This Weemuu can't mark server problems here. Tell the owner instead.");
        const server = text(body.server, "server", 120)!;
        const why = text(body.why, "why", 500)!;
        const what = body.what === undefined ? "service" : body.what;
        if (what !== "service" && what !== "disk" && what !== "memory") throw new WorkError("bad_input", "what", "what: service, disk or memory.");
        const service = what === "service" ? text(body.service, "service", 200)!.replace(/\.service$/, "") : null;
        const fine = body.fine === undefined ? true : body.fine;
        if (typeof fine !== "boolean") throw new WorkError("bad_input", "fine", "fine: true or false.");
        const keys = service ? ["stopped", "restarting", "restarts"].map((k) => `${k}:${service}`) : [what];
        const got = await d.serverFine(server, keys, fine);
        if (!got) throw new WorkError("not_found", "server", `No server is called ${server}. Use its name as the Servers page shows it.`);
        const thing = service ?? what;
        return { shown: fine ? `${thing} on ${got.label}: fine` : `${thing} on ${got.label}: counts again`, message: fine ? `Marked. Weemuu won't count ${thing} on ${got.label} or hand it to you again (${why}). The owner can undo it on the Servers page.` : `${thing} on ${got.label} counts again from the next check.` };
      }
      case "show_board": {
        if (!d.boards) throw new WorkError("bad_state", null, "Boards aren't on here. Describe it in words instead.");
        const ctx = await d.runContext(caller.runId);
        const files = await runFiles(d.runFolder ? await d.runFolder(caller.runId) : null, body.files);
        const input = { kind: body.kind, title: body.title, about: body.about, note: body.note, frames: body.frames, screens: body.screens, taps: body.taps, asks: body.asks, files };
        const where = { projectId: ctx.projectId, chatId: ctx.chatId, agentId: caller.agentId, runId: caller.runId };
        const got = typeof body.board === "string" && body.board.trim() ? await d.boards.addVersion(body.board.trim(), input, where) : await d.boards.create(input, where);
        return { ref: got.ref, version: got.version, shown: `Showed ${got.ref} · ${got.title}${got.version > 1 ? ` · v${got.version}` : ""}`, message: `Here it is: ${got.ref}${got.version > 1 ? `, version ${got.version}` : ""}. The owner sees it as a card in this thread. Say what it is in one line; don't repeat what the card shows.${got.asks.length ? " Their answers to your questions come back here." : ""}` };
      }
      case "request_tool": {
        if (!d.requestTool) throw new WorkError("bad_state", null, "Weemuu can't install programs here. Go on without it.");
        return { ...(await d.requestTool(caller, body, await d.runContext(caller.runId))) };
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
          return sendJson(res, 200, await call(m[1]!, caller, await objectBody(req, BODY_MAX[m[1]!] ?? 16 * 1024)));
        } catch (e) {
          if (e instanceof LessonError) return sendJson(res, e.code === "bad_input" ? 400 : 409, { error: e.code, message: e.message !== e.code ? e.message : "Weemuu refused it." });
          // Never a bare refusal: at least which field.
          if (e instanceof WorkError) return sendJson(res, STATUS[e.code], { error: e.code, ...(e.field ? { field: e.field } : {}), message: e.message !== e.code ? e.message : e.field ? `Weemuu refused it: check ${e.field}.` : "Weemuu refused it." });
          if (e instanceof BoardError) return sendJson(res, BOARD_STATUS[e.code], { error: e.code, message: e.message !== e.code ? e.message : "Weemuu refused the board." });
          throw e;
        }
      }),
  ];
}

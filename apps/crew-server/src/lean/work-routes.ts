// Part 7's owner routes (lean spec §3 "Work"), over lean/work.ts, the gate and the hand-in.
// Writes are the owner's; a member or admin reads Work and a record for the tasks of the projects they are on (who-may.ts projectWhere; another task is not_found). Work and the record
// keep their look: the answers are the shapes work-view.ts and record-view.ts already read.
//   GET  /api/work                 Work: open and finished tasks, Now per Weemuu, this month
//                                  (owner and admins only), and what New task offers (projects, live Weemuus)
//   POST /api/tasks                {projectId, title, goal?, agentId?, mode?, start?}: a new task
//   POST /api/tasks/:ref/start     the gate starts it (or goes on after a restart)
//   POST /api/tasks/:ref/state     {state: dropped, note?}: the owner drops it
//   POST /api/tasks/:ref/push      push the hand-in again (after Reconnect GitHub)
//   POST /api/tasks/:ref/merge     merge again after the Ship yes (CI ran, a reconnect)
//   GET  /api/names/:ref           the record: the task, its plan, hand-in, asks and trail
//   GET  /api/names?task=<id>      a task's ref from its id
//   GET  /api/names/records?q=     the @ list's tasks: ref or a title word starting with q, at most 7
// Nothing reads tasks any other way (the old work-item, plan and next-up routes are gone).
import type { ServerResponse } from "node:http";
import { handled, HttpError, NEXT, objectBody, sendJson, type PlainRoute } from "../http-core.ts";
import type { Gate } from "./gate.ts";
import type { ItemView, LeanItems } from "./items.ts";
import { RETRY_CODES, type Ship } from "./ship.ts";
import { originCheck } from "./setup-routes.ts";
import { atLeastRole, whoOf, type Who } from "./who-may.ts";
import { WorkError, type LeanWork, type TaskView } from "./work.ts";

const TASK = /^\/api\/tasks\/([A-Za-z][A-Za-z0-9]{1,5}-[0-9]{1,6}(?:\.[0-9]{1,2})?)\/(start|state|push|merge|step)$/;
const RECORD = /^\/api\/names\/([A-Za-z][A-Za-z0-9]{1,5}-[0-9]{1,6}(?:\.[0-9]{1,2})?)$/;
const STATUS: Record<WorkError["code"], number> = { not_found: 404, bad_input: 400, bad_state: 409, no_agent: 409, no_project: 409, busy: 409, not_yours: 403 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A task's stage in work-view.ts's words: todo is Next, doing is Working, review waits for you. */
const STAGE = { todo: "approved", doing: "working", review: "review", done: "done", dropped: "dropped" } as const;

/** One Work row (work-view.ts WorkTask). */
export function workTask(t: TaskView) {
  return {
    id: t.id,
    title: t.title,
    name: t.ref,
    project: t.project ? { id: t.project.id, name: t.project.name } : null,
    process: null,
    agent: t.agent?.name ?? null,
    agentId: t.agent?.id ?? null,
    goal: t.goal,
    stage: STAGE[t.state],
    doneWhen: [] as { text: string; ticked: boolean }[],
    limits: [] as { label: string; used: number; limit: number }[],
    stuck: null,
    note: t.note,
    sentBack: t.state === "doing" && !!t.note,
    proof: null,
    updatedAt: t.updatedAt,
    // The process (docs/plans/process.md W3): where it is, since when, and what it's linked to.
    step: t.step,
    path: t.path,
    stepAt: t.stepAt,
    running: t.running,
    inLine: t.state === "todo" && t.turnDue,
    turnDue: t.turnDue,
    parent: t.parent?.ref ?? null,
    parts: t.parts.map((p) => ({ name: p.ref, title: p.title, step: p.step, done: p.state === "done" || p.state === "dropped", agent: p.agent })),
    waitsFor: t.waitsFor ? { name: t.waitsFor.ref, handedIn: t.waitsFor.state === "review" || t.waitsFor.state === "done" } : null,
    // Shipping (WEEM-1): the merge after the Ship yes waits for CI or GitHub, and Weemuu merges by itself.
    shipping: shippingOf(t),
  };
}

/** The Ship yes is given and its merge only waits (a pull request is open; CI still runs, or GitHub didn't answer). */
export const shippingOf = (t: TaskView) => t.state === "review" && !!t.handIn?.pr && (RETRY_CODES as string[]).includes(t.handIn.failed?.code ?? "");

/** The hand-in as work-view.ts's handInOf reads it; null with no commit (close_task). */
export function handInOf(t: TaskView) {
  const h = t.handIn;
  if (!h?.commit || !h.branch) return null;
  return {
    branch: h.branch,
    commit: h.commit,
    files: h.files,
    moreFiles: h.moreFiles,
    planStep: false,
    pushTo: h.pushedBranch,
    repo: h.repo,
    pr: h.pr && h.pushedBranch ? { url: h.pr.url, number: h.pr.number, branch: h.pushedBranch, at: h.at } : null,
    failed: h.failed,
    // At Ship, Weemuu merges after the owner's Ship yes (ship.ts); at Work, the owner merges on GitHub.
    ship: !t.trial && t.project?.access === "ship",
    mergedAt: h.mergedAt,
  };
}

export interface WorkRouteDeps {
  work: Pick<LeanWork, "list" | "get" | "byId" | "create" | "setState" | "trail" | "find">;
  gate: Pick<Gate, "start" | "startProblems" | "move">;
  ship: Pick<Ship, "pushAgain" | "merge">;
  items: Pick<LeanItems, "get">;
  /** The task's asks, open and answered, for the record's cards. */
  itemsOf: (ref: string) => Promise<ItemView[]>;
  /** How many asks wait for the owner, by task ref: the Pipeline's "your turn". */
  openAsks?: () => Promise<Map<string, number>>;
  /** The projects someone is on; null: every one (the owner). Work and a record show only their tasks (lean/people.ts). */
  projectsOf?: (who: Who) => Promise<Set<string> | null>;
  /** New task's choices, and Now: live Weemuus with their face. */
  team: () => Promise<{ id: string; name: string; role: string; roleWord: string }[]>;
  projects: () => Promise<{ id: string; name: string; access: string }[]>;
  /** This month's runs and their cost. */
  month: () => Promise<{ runs: number; usd: number }>;
  allowedOrigins: readonly string[];
  /** What a task made: the boards in its thread and its parts' (lean/boards.ts cardsIn). */
  boardsIn?: (chatIds: readonly string[]) => Promise<unknown[]>;
}

function failure(res: ServerResponse, e: unknown): void {
  if (!(e instanceof WorkError)) throw e;
  return sendJson(res, STATUS[e.code], { error: e.code, ...(e.field ? { field: e.field } : {}), ...(e.message !== e.code ? { message: e.message } : {}) });
}

export function workRoutes(d: WorkRouteDeps): PlainRoute[] {
  const checkOrigin = originCheck(d.allowedOrigins);

  /** Whether `who` may see this task: the owner every one; anyone else a task in a project they are on. */
  async function onProjects(who: Who): Promise<(projectId: string | null) => boolean> {
    if (who.role === "owner") return () => true;
    const mine = d.projectsOf ? await d.projectsOf(who) : new Set<string>();
    return (id) => !mine || (!!id && mine.has(id));
  }
  async function mayOf(who: Who): Promise<(t: TaskView) => boolean> {
    const on = await onProjects(who);
    return (t) => on(t.project?.id ?? null);
  }

  async function view(who: Who) {
    const on = await onProjects(who);
    const may = (t: TaskView) => on(t.project?.id ?? null);
    const all = await d.work.list();
    const open = all.open.filter(may);
    const finished = all.finished.filter(may);
    const finishedTotal = who.role === "owner" ? all.finishedTotal : finished.length;
    const team = await d.team();
    // This month's cost is the owner's and admins': a member's answer has no month at all.
    const month = atLeastRole(who.role, "admin") ? await d.month() : null;
    const doing = (id: string) => open.find((t) => t.agent?.id === id && t.state === "doing") ?? null;
    const asks = d.openAsks ? await d.openAsks().catch(() => new Map<string, number>()) : new Map<string, number>();
    return {
      inProgress: open.map((t) => ({ ...workTask(t), asks: asks.get(t.ref) ?? 0 })),
      proposed: [],
      done: finished.map(workTask),
      doneTotal: finishedTotal,
      proposals: { perWeek: 0, agents: [] },
      lanes: {
        now: team.map((a) => {
          const t = doing(a.id);
          return { agentId: a.id, name: a.name, role: a.role, roleWord: a.roleWord, dri: null, heldBy: null, task: t ? { name: t.ref, title: t.title, stage: t.running ? "Working" : "Doing", stuck: false, workItem: false } : null };
        }),
        lanes: [],
        stuck: [],
        summary: { working: open.filter((t) => t.state === "doing").length, waiting: open.filter((t) => t.state === "review").length },
      },
      ...(month ? { month: { team: { estimatedUsd: { used: month.usd, limit: 0 }, runs: { used: month.runs, limit: 0 } } } } : {}),
      choices: { projects: (await d.projects()).filter((p) => on(p.id)), agents: team.map((a) => ({ id: a.id, name: a.name, role: a.roleWord })) },
    };
  }

  /** Its parts' threads: what they made belongs to the whole task too. */
  async function partChats(t: TaskView): Promise<(string | null)[]> {
    return Promise.all(t.parts.map(async (p) => (await d.work.get(p.ref).catch(() => null))?.chatId ?? null));
  }

  async function record(ref: string, who: Who) {
    const t = await d.work.get(ref);
    if (!(await mayOf(who))(t)) throw new WorkError("not_found");
    const items = await d.itemsOf(t.ref);
    const trail = await d.work.trail(t.ref);
    const h = t.handIn;
    return {
      kind: "task",
      name: t.ref,
      of: null,
      project: t.project ? { id: t.project.id, name: t.project.name } : null,
      who: t.agent ? { [t.agent.id]: t.agent.name } : {},
      task: {
        task: workTask(t),
        report: h ? { changed: h.report.changed, howToCheck: h.report.howToCheck, ...(h.report.docs ? { docs: h.report.docs } : {}), submittedAt: h.at } : null,
        timeline: trail.map((x) => ({ at: x.at, who: "", summary: x.summary })).reverse(),
        timelineTotal: trail.length,
        handIn: handInOf(t),
      },
      lean: {
        ref: t.ref,
        state: t.state,
        mode: t.mode,
        trial: t.trial,
        chatId: t.chatId,
        running: t.running,
        lastRun: t.lastRun,
        level: t.project?.access ?? null,
        agent: t.agent ? { id: t.agent.id, name: t.agent.name, role: t.agent.role } : null,
        plan: t.plan,
        // The process (docs/plans/process.md W3): the record's step strip, its parts and links.
        process: { step: t.step, path: t.path, stepAt: t.stepAt, inLine: t.state === "todo" && t.turnDue, parent: t.parent, parts: t.parts.map((p) => ({ name: p.ref, title: p.title, step: p.step, done: p.state === "done" || p.state === "dropped", agent: p.agent })), waitsFor: t.waitsFor ? { name: t.waitsFor.ref, title: t.waitsFor.title, handedIn: t.waitsFor.state === "review" || t.waitsFor.state === "done" } : null, cameFrom: t.cameFrom?.kind ?? null },
        failed: h?.failed ?? null,
        // A check on this machine of the latest hand-in (lean/checks.ts), when the repo is checked here.
        machineCheck: h?.machineCheck ?? null,
        merged: !!h?.mergedAt,
        items,
        // A part from the plan (135): its story, design, APIs and test criteria.
        spec: t.spec,
        boards: d.boardsIn ? await d.boardsIn([t.chatId, ...(await partChats(t))].filter((x): x is string => !!x)) : [],
        startProblems: t.state === "todo" || (t.state === "doing" && !t.running) ? await d.gate.startProblems(t.ref) : [],
      },
    };
  }

  const route: PlainRoute = (req, res, path) =>
    handled(async () => {
      const method = req.method ?? "GET";
      const only = (m: string) => {
        if (method !== m) throw new HttpError(405, "method_not_allowed");
        if (m !== "GET") checkOrigin(req);
      };
      try {
        if (path === "/api/work") {
          only("GET");
          return sendJson(res, 200, await view(whoOf(req)));
        }
        if (path === "/api/names/records") {
          // The @ list's tasks by ref or title (web names-composer.ts), only those whoever asks may see.
          only("GET");
          const q = new URL(req.url ?? "/", "http://localhost").searchParams.get("q") ?? "";
          if (q.length > 60 || q.includes("\u0000")) throw new HttpError(400, "bad_query");
          const on = await onProjects(whoOf(req));
          const found = (await d.work.find(q, 20)).filter((t) => on(t.projectId)).slice(0, 7);
          return sendJson(res, 200, { records: found.map((t) => ({ name: t.ref, title: t.title })) });
        }
        if (path === "/api/names") {
          const id = new URL(req.url ?? "/", "http://localhost").searchParams.get("task");
          if (id === null) return NEXT;
          only("GET");
          if (!UUID.test(id)) throw new WorkError("not_found");
          const t = await d.work.byId(id);
          if (!(await mayOf(whoOf(req)))(t)) throw new WorkError("not_found");
          return sendJson(res, 200, { name: t.ref });
        }
        if (path === "/api/tasks") {
          only("POST");
          const body = await objectBody(req, 16 * 1024);
          // Start: at once when its step's owner is free, else it waits in their line (lean/gate.ts tick).
          let t = await d.work.create({ ...body, queued: body.start === true, cameFrom: { kind: "owner" } }, { actorType: "owner" });
          if (body.start === true) t = await d.gate.start(t.ref).catch(() => t);
          return sendJson(res, 201, { task: workTask(t), ref: t.ref, chatId: t.chatId });
        }
        const r = RECORD.exec(path);
        if (r) {
          only("GET");
          return sendJson(res, 200, await record(r[1]!.toUpperCase(), whoOf(req)));
        }
        const m = TASK.exec(path);
        if (!m) return NEXT;
        only("POST");
        const ref = m[1]!.toUpperCase();
        if (m[2] === "start") return sendJson(res, 200, { task: workTask(await d.gate.start(ref)) });
        // The Pipeline's drag: {step}; a task with parts moves its open parts.
        if (m[2] === "step") return sendJson(res, 200, await d.gate.move(ref, (await objectBody(req, 1024)).step));
        if (m[2] === "push") return sendJson(res, 200, { task: workTask(await d.ship.pushAgain(ref)) });
        if (m[2] === "merge") return sendJson(res, 200, { task: workTask(await d.ship.merge(await d.work.get(ref))) });
        const body = await objectBody(req, 16 * 1024);
        if (body.state !== "dropped") throw new WorkError("bad_input", "state", "The owner drops a task here; review answers go through its ask.");
        return sendJson(res, 200, { task: workTask(await d.work.setState(ref, "dropped", { actorType: "owner" }, { note: typeof body.note === "string" ? body.note : null })) });
      } catch (e) {
        return failure(res, e);
      }
    });
  return [route];
}

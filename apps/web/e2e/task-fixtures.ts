// A task's record over lean.task (part 7), as GET /api/names/<ref> sends it: the old record's
// shape (kind task, its WorkTask and hand-in) plus `lean`: the state, plan, asks as items, what
// stops a start, a push or merge that failed. Built from the items fake, so answers change it.
import type { Page, Route } from "@playwright/test";
import { itemBody, type FakeItem } from "./shell-fixtures.ts";
import { DUUNI, THREAD_ID, type ItemsFake } from "./items-fixtures.ts";

export type LeanState = "todo" | "doing" | "review" | "done" | "dropped";
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export interface TaskFake {
  ref: string;
  state: LeanState;
  running: boolean;
  /** The latest run, as the run table says (null before the first). */
  lastRun: { status: "running" | "done" | "failed" | "stopped" | "lost"; endedAt: string | null } | null;
  plan: { revision: number; summary: string; steps: string[]; itemId: string | null } | null;
  /** A check on this machine of the hand-in (crew-server lean/checks.ts, part 3). */
  machineCheck?: Record<string, unknown> | null;
  handIn: { branch: string; commit: string; files: { path: string; added: number | null; removed: number | null }[]; pr: { number: number; url: string } | null; pushed: string | null; failed: { code: string; reason: string } | null; report: { changed: string; howToCheck: string } } | null;
  startProblems: string[];
  level: string;
  /** [path, body] of each POST to /api/tasks/… */
  posts: [string, unknown][];
  /** Where it is in the process (docs/plans/process.md W3); left out, an older server's record. */
  process?: unknown;
  /** The boards it made (cards as a thread draws them). */
  boards?: unknown[];
  /** A part's spec from the plan (crew-server migration 135). */
  spec?: unknown;
  /** Its title and project, when not the catalog-api task's. */
  title?: string;
  project?: { id: string; name: string };
}

export const freshTask = (o: Partial<TaskFake> = {}): TaskFake => ({ ref: "PHS-41", state: "doing", running: false, lastRun: null, plan: null, handIn: null, startProblems: [], level: "ship", posts: [], ...o });

const STAGE = { todo: "approved", doing: "working", review: "review", done: "done", dropped: "dropped" } as const;

export function taskRecord(t: TaskFake, items: FakeItem[]) {
  const h = t.handIn;
  const planItem = t.plan?.itemId ? items.find((i) => i.id === t.plan!.itemId) : null;
  return {
    kind: "task",
    name: t.ref,
    of: null,
    project: t.project ?? { id: "p1", name: "Photon Scan" },
    who: { [DUUNI.id]: DUUNI.name },
    task: {
      task: { id: "t1", title: t.title ?? "Pool size on catalog-api", name: t.ref, project: t.project ?? { id: "p1", name: "Photon Scan" }, process: null, agent: DUUNI.name, agentId: DUUNI.id, goal: "The catalog API stops timing out under load.", stage: STAGE[t.state], doneWhen: [], limits: [], stuck: null, note: null, sentBack: false, proof: null, updatedAt: "2026-12-01T08:10:00.000Z", shipping: t.state === "review" && !!h?.pr && (h.failed?.code === "ci_pending" || h.failed?.code === "github_down"), shipsWith: t.state === "done" && isObj(t.process) && isObj(t.process.parent) && t.process.parent.shipped === false ? String(t.process.parent.ref) : null },
      report: h ? { ...h.report, submittedAt: "2026-12-01T08:20:00.000Z" } : null,
      timeline: [{ at: "2026-12-01T08:00:00.000Z", who: "", summary: `${t.ref} made: ${t.title ?? "Pool size on catalog-api"}` }],
      timelineTotal: 1,
      handIn: h ? { branch: h.branch, commit: h.commit, files: h.files, moreFiles: false, planStep: false, pushTo: h.pushed, repo: "example-org/catalog-api", pr: h.pr && h.pushed ? { ...h.pr, branch: h.pushed, at: "2026-12-01T08:20:00.000Z" } : null, failed: h.failed ? { ...h.failed, at: "2026-12-01T08:20:00.000Z", tries: 1 } : null, ship: t.level === "ship", mergedAt: t.state === "done" ? "2026-12-01T08:30:00.000Z" : null } : null,
    },
    lean: {
      ref: t.ref,
      state: t.state,
      mode: null,
      trial: false,
      chatId: THREAD_ID,
      running: t.running,
      lastRun: t.running ? { status: "running", endedAt: null } : t.lastRun,
      level: t.level,
      agent: { id: DUUNI.id, name: DUUNI.name, role: DUUNI.role },
      plan: t.plan ? { ...t.plan, state: planItem?.state ?? "open" } : null,
      failed: h?.failed ? { ...h.failed, at: "2026-12-01T08:20:00.000Z", tries: 1 } : null,
      machineCheck: t.machineCheck ?? null,
      merged: t.state === "done",
      items: items.filter((i) => i.taskRef === t.ref).map((i) => itemBody({ ...i, closed: t.state === "done" || t.state === "dropped" })),
      startProblems: t.startProblems,
      ...(t.process ? { process: t.process } : {}),
      boards: t.boards ?? [],
      ...(t.spec ? { spec: t.spec } : {}),
    },
  };
}

/** Over the items fake (fakeItems): the record and the task's buttons. Registered after it, so it wins. */
export async function fakeTask(page: Page, fake: ItemsFake, t: TaskFake): Promise<void> {
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route(`**/api/names/${t.ref}`, (route) => json(route, 200, taskRecord(t, fake.items)));
  await page.route("**/api/tasks/**", (route) => {
    const p = new URL(route.request().url()).pathname;
    t.posts.push([p, route.request().postDataJSON()]);
    if (p.endsWith("/start")) t.state = "doing";
    if (p.endsWith("/push") && t.handIn) {
      t.handIn = { ...t.handIn, failed: null, pr: { number: 7, url: "https://github.com/example-org/catalog-api/pull/7" }, pushed: "weemuu/duuni/phs-41" };
      // The open Ship card reads the push as it is now (lean/work.ts noteHandIn).
      for (const i of fake.items) if (i.taskRef === t.ref && i.kind === "ship" && (i.state ?? "open") === "open") i.payload = { ...i.payload, failed: null, pr: t.handIn.pr, pushedBranch: t.handIn.pushed };
    }
    if (p.endsWith("/state")) t.state = "dropped";
    // Mark done (lean/ship.ts finish): an open pull request asks first; {unmerged: true} closes it.
    if (p.endsWith("/finish")) {
      const open = t.handIn?.pr ? [`catalog-api #${t.handIn.pr.number}`] : [];
      if (open.length && (route.request().postDataJSON() as { unmerged?: unknown } | null)?.unmerged !== true) return json(route, 200, { done: false, unmerged: open, task: {} });
      t.state = "done";
      return json(route, 200, { done: true, unmerged: open, task: { stage: "done" } });
    }
    if (p.endsWith("/merge")) return json(route, 200, { task: { stage: STAGE[t.state] }, failed: t.handIn?.failed ?? null });
    return json(route, 200, { task: {} });
  });
}

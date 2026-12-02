import { describe, expect, it } from "vitest";
import { eventLines, filterWords, isProjectStatus, needsYou, statusParts, trayLine, type ProjectStatus } from "./status-line.ts";

const NOW = Date.parse("2026-11-24T07:00:00Z");
const BUSY: ProjectStatus = {
  doing: [
    { taskId: "t2", title: "Build the cart", agent: "Duuni", since: "2026-11-24T06:00:00Z" },
    { taskId: "t4", title: "Draw the cart", agent: "Feeni", since: "2026-11-24T06:30:00Z" },
  ],
  waiting: { count: 2, first: { itemId: "q1", title: "Build the cart is stuck" } },
  lastDone: { taskId: "t3", title: "Write the docs", at: "2026-11-24T06:50:00Z" },
  month: { runs: 52, limit: 120 },
};

describe("a project's status line", () => {
  it("reads like the end of a terminal session, each part linking to more", () => {
    expect(statusParts(BUSY, NOW)).toEqual([
      { label: "Doing", text: "Build the cart (Duuni, for 1 h) and 1 more", href: "/n.html?task=t2" },
      { label: "Waiting on you", text: "Build the cart is stuck and 1 more", href: "/n.html?item=q1", alert: true },
      { label: "Done last", text: "Write the docs, 10 min ago", href: "/n.html?task=t3" },
      { label: "This month", text: "52 of 120 runs", href: "/team.html" },
    ]);
  });

  it("a quiet project says so, and leaves out what it doesn't know", () => {
    expect(statusParts({ doing: [], waiting: { count: 0, first: null }, lastDone: null, month: null }, NOW)).toEqual([
      { label: "Doing", text: "Nothing right now", href: null },
      { label: "Waiting on", text: "Nothing: the team carries on by itself", href: null },
    ]);
  });

  it("checks the server's shape", () => {
    expect(isProjectStatus(BUSY)).toBe(true);
    expect(isProjectStatus({ ...BUSY, month: { runs: "52" } })).toBe(false);
    expect(isProjectStatus({ ...BUSY, doing: [{ taskId: "t1" }] })).toBe(false);
    expect(isProjectStatus(null)).toBe(false);
    expect(isProjectStatus({ ...BUSY, events: [{ at: "x", kind: "started", text: 3, taskId: null }] })).toBe(false);
    expect(isProjectStatus({ ...BUSY, waitingItems: [{ itemId: "q1" }] })).toBe(false);
  });
});

describe("the project chat's lines", () => {
  const s: ProjectStatus = {
    ...BUSY,
    waitingItems: [
      { itemId: "q1", kind: "plan", title: "Plan: a cart", at: "2026-11-24T06:00:00Z" },
      { itemId: "q2", kind: "stuck", title: "Build the cart is stuck", at: "2026-11-24T06:10:00Z" },
      { itemId: "q3", kind: "something_new", title: "New", at: "2026-11-24T06:20:00Z" },
    ],
    events: [
      { at: "2026-11-24T06:40:00Z", kind: "stopped", text: "Stopped: Build the cart. It needs you.", taskId: "t2" },
      { at: "2026-11-24T06:30:00Z", kind: "plan_done", text: "Plan done: A cart", taskId: null },
    ],
  };

  it("what happened links to its task, and a stop stands out", () => {
    expect(eventLines(s)).toEqual([
      { id: "ev:2026-11-24T06:40:00Z:stopped:t2", at: "2026-11-24T06:40:00Z", text: "Stopped: Build the cart. It needs you.", href: "/n.html?task=t2", stopped: true, about: null, stage: false },
      { id: "ev:2026-11-24T06:30:00Z:plan_done:", at: "2026-11-24T06:30:00Z", text: "Plan done: A cart", href: null, stopped: false, about: null, stage: false },
    ]);
  });

  it("each thing that needs the owner gets the one button that fits it", () => {
    expect(needsYou(s).map((n) => [n.label, n.href])).toEqual([
      ["Look at the plan", "/n.html?item=q1"],
      ["Decide what's next", "/n.html?item=q2"],
      ["Open", "/n.html?item=q3"],
    ]);
    expect(needsYou(BUSY)).toEqual([]);
    expect(eventLines(BUSY)).toEqual([]);
  });
});

describe("asks answered on the page", () => {
  it("leave a status that still lists them: its items, count and first follow", async () => {
    const { withoutAnswered } = await import("./status-line.ts");
    const s = {
      doing: [],
      waiting: { count: 2, first: { itemId: "q1", title: "Plan: one" } },
      lastDone: null,
      month: null,
      waitingItems: [
        { itemId: "q1", kind: "plan", title: "Plan: one", at: "2026-11-26T10:00:00Z" },
        { itemId: "q2", kind: "access", title: "Read photon-scan", at: "2026-11-26T10:01:00Z" },
      ],
    };
    expect(withoutAnswered(s, new Set())).toBe(s);
    const left = withoutAnswered(s, new Set(["q1"]));
    expect(left.waiting).toEqual({ count: 1, first: { itemId: "q2", title: "Read photon-scan" } });
    expect(left.waitingItems!.map((i) => i.itemId)).toEqual(["q2"]);
    expect(withoutAnswered(s, new Set(["q1", "q2"])).waiting).toEqual({ count: 0, first: null });
  });
});

describe("the project chat's tray (step 12)", () => {
  const tasks = [
    { name: "PHO-21", title: "Upload health", stage: "Verify", you: false },
    { name: "PHO-22", title: "Typo", stage: "Verify · short", you: false },
    { name: "PHO-24", title: "CSV export", stage: "Design and plan", you: true },
    { name: "PHO-26", title: "Post's name", stage: "Brief · short", you: true },
    { name: "PHO-25", title: "Weekly CSV", stage: "Next · after PHO-24", you: false },
  ];
  const base = { ...BUSY, tasks };

  it("counts this project's tasks: those that wait for the owner, and the rest; the runs as before", () => {
    expect(trayLine(base)).toEqual({ working: "3 working", waiting: "2 wait for you", month: "This month: 52 of 120 runs" });
    expect(trayLine({ ...base, tasks: tasks.slice(2, 3) })).toEqual({ working: null, waiting: "1 waits for you", month: "This month: 52 of 120 runs" });
    expect(trayLine({ ...base, tasks: tasks.slice(0, 1), month: null })).toEqual({ working: "1 working", waiting: null, month: null });
    expect(trayLine({ ...base, tasks: [] })).toEqual({ working: "No tasks under way", waiting: null, month: "This month: 52 of 120 runs" });
  });

  it("the filter's words name the task", () => {
    expect(filterWords("PHO-24")).toEqual({ showing: "Showing PHO-24 only", replying: "Replying about PHO-24", placeholder: "Write about PHO-24", stop: "Stop replying about PHO-24" });
  });

  it("takes the server's tasks, abouts and stage lines, and refuses bad ones", () => {
    const ok = { ...base, events: [{ at: "2026-11-24T06:40:00Z", kind: "stage", text: "moved to Verify · Kooti", taskId: null, about: "PHO-21" }], waitingItems: [{ itemId: "q1", kind: "design_plan", title: "t", at: "2026-11-24T06:40:00Z", about: "PHO-24" }] };
    expect(isProjectStatus(ok)).toBe(true);
    expect(eventLines(ok)).toEqual([{ id: "ev:2026-11-24T06:40:00Z:stage:PHO-21", at: "2026-11-24T06:40:00Z", text: "moved to Verify · Kooti", href: null, stopped: false, about: "PHO-21", stage: true }]);
    expect(needsYou(ok)[0]!.about).toBe("PHO-24");
    expect(isProjectStatus({ ...base, tasks: [{ name: "PHO-1", title: "t", stage: "Verify" }] })).toBe(false);
    expect(isProjectStatus({ ...ok, events: [{ ...ok.events[0], about: 7 }] })).toBe(false);
  });
});

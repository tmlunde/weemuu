import { describe, expect, it } from "vitest";
import { groupByPlan, planIdFrom, planListFrom, planStatusText, answerNote, askAnswers, askOptions, costShare, costText, picksNote, planAnswers, quickNote, quickWay, planFrom, planIdOf, planItemAnswers, planItemOf, stepStage, stepWhen, withoutAnswers } from "./plan-view.ts";

const PLAN_ID = "0a1b2c3d-1111-4111-8111-111111111111";
export const plan = {
  id: PLAN_ID,
  companyId: "c1",
  leadAgentId: "lead",
  goal: "A layer panel customers can use",
  summary: "Sol designs it, Ingrid builds it.",
  steps: [
    { id: "s1", title: "Design the panel", goal: "Sketch version B", agentId: "sol", doneWhen: ["OVERVIEW.md shows the panel"], review: true },
    { id: "s2", title: "Build it", goal: "Build version B", agentId: "ingrid", doneWhen: ["It is on the map page"], review: false },
  ],
  ownerDecisions: [{ question: "Which map library?", options: ["MapLibre", "Leaflet"], recommended: 0 }],
  doneWhen: ["The panel is on the map page"],
  costCapUsd: 5,
  status: "proposed",
  ownerNote: null,
  approvedBy: null,
  approvedAt: null,
  branch: "plan/0a1b2c3d",
  createdAt: "2026-11-18T18:00:00.000Z",
};

describe("a plan", () => {
  it("is read from GET /api/plans/<id>, bare or wrapped, and anything odd is refused", () => {
    expect(planFrom(plan)).toMatchObject({ id: PLAN_ID, steps: [{ id: "s1", review: true }, { id: "s2", review: false }], decisionsTaken: [], costSoFarUsd: null });
    expect(planFrom({ plan })).toMatchObject({ id: PLAN_ID });
    expect(planFrom({ ...plan, decisionsTaken: ["Use the existing tiles"], costSoFarUsd: 1.2, stopped: "Reached its cost limit" })).toMatchObject({ decisionsTaken: ["Use the existing tiles"], costSoFarUsd: 1.2, stopped: "Reached its cost limit" });
    for (const bad of [null, "x", { ...plan, steps: [{ id: "s1" }] }, { ...plan, costCapUsd: "5" }, { ...plan, ownerDecisions: [{ question: "q", options: ["a", "b"], recommended: 2 }] }, { ...plan, ownerDecisions: [{ question: "q", options: ["a"], recommended: 0 }] }]) {
      expect(planFrom(bad)).toBeNull();
    }
  });

  it("is found from its queue item's source: the proposal, a stop, or the final review", () => {
    expect(planIdOf({ sourceId: `propose_plan:${PLAN_ID}` })).toBe(PLAN_ID);
    expect(planItemOf({ sourceId: `plan_stopped:${PLAN_ID}:2:cost` })).toEqual({ planId: PLAN_ID, ask: "stopped", stop: "cost" });
    expect(planItemOf({ sourceId: `plan_done:${PLAN_ID}` })).toEqual({ planId: PLAN_ID, ask: "done" });
    for (const s of [null, "propose_task:t1", "propose_plan:../x", `propose_plan:${PLAN_ID}x`, `plan_stopped:${PLAN_ID}`, `plan_stopped:${PLAN_ID}:1:boom`, `plan_done:${PLAN_ID}:1:cost`]) expect(planItemOf({ sourceId: s }), String(s)).toBeNull();
  });

  it("asks a stopped plan to carry on or stop, and a finished one to be accepted", () => {
    const cost = planItemAnswers("stopped", "cost", "Tess");
    expect(cost.question).toMatch(/cost limit/);
    expect(cost.options.map((o) => o.decision)).toEqual(["approve", "drop"]);
    expect(planItemAnswers("stopped", "conflict", null).question).toMatch(/same files/);
    expect(planItemAnswers("stopped", "cost", null, 5).options[0]!.hint).toBe("The limit goes up by half, to $7.50, and the next step starts.");
    expect(planItemAnswers("stopped", "cost", null).options[0]!.hint).toBe("The limit goes up by half, and the next step starts.");
    const done = planItemAnswers("done", undefined, "Tess");
    expect(done.options.map((o) => [o.decision, o.note])).toEqual([["approve", "optional"], ["send_back", "required"]]);
    expect(planItemAnswers("proposal", undefined, "Tess").question).toBe("Approve this plan?");
  });

  it("drops the why's Answers list when the page shows the answers itself", () => {
    expect(withoutAnswers("Which store?\n\nAnswers:\n1. SQLite (recommended)\n2. Postgres")).toBe("Which store?");
    expect(withoutAnswers("No list here.")).toBe("No list here.");
  });

  it("says its cost against its limit", () => {
    expect(costText({ status: "proposed", costCapUsd: 5, costSoFarUsd: null })).toBe("Cost limit $5.00");
    expect(costText({ status: "approved", costCapUsd: 5, costSoFarUsd: null })).toBe("Cost limit $5.00. Weemuu can't count what it has spent right now.");
    expect(costText({ status: "approved", costCapUsd: 5, costSoFarUsd: 0 })).toBe("Nothing spent yet of the $5.00 limit");
    expect(costText({ status: "approved", costCapUsd: 5, costSoFarUsd: 1.234 })).toBe("$1.23 of $5.00 spent");
    expect(costShare({ costCapUsd: 5, costSoFarUsd: 7 })).toBe(1);
    expect(costShare({ costCapUsd: 5, costSoFarUsd: null })).toBeNull();
  });

  it("says each step's stage plainly; a step with no task yet hasn't started", () => {
    expect(stepStage({ stage: null })).toBe("Not started");
    expect(stepStage({ stage: "review" })).toBe("Waiting for your review");
    expect(stepStage({ stage: "done" })).toBe("Done");
  });

  it("sends the owner's picks as numbered lines, then the owner's words", () => {
    const d = [
      { question: "Which map library?", options: ["MapLibre", "Leaflet"], recommended: 0 },
      { question: "Dark mode?", options: ["Yes", "No", "Later"], recommended: 2 },
    ];
    expect(picksNote(d, [1, 2], "")).toBe("1. Which map library?: Leaflet\n2. Dark mode?: Later");
    expect(picksNote(d, [0, -1], "  Keep it small. ")).toBe("1. Which map library?: MapLibre\n2. Dark mode?: Later\n\nKeep it small.");
  });

  it("asks to approve, send back with a note, or drop", () => {
    const q = planAnswers("Tess");
    expect(q.question).toBe("Approve this plan?");
    expect(q.options.map((o) => [o.decision, o.note])).toEqual([["approve", "optional"], ["send_back", "required"], ["drop", "optional"]]);
    expect(q.options[1]!.hint).toContain("Tess gets your note");
  });
});

describe("an agent's question with options", () => {
  it("offers its options, something else, and drop, and marks the recommended one", () => {
    expect(askOptions({ options: ["Use MapLibre", "Use Leaflet"], recommended: 1 })).toEqual({ options: ["Use MapLibre", "Use Leaflet"], recommended: 1 });
    expect(askOptions({ options: ["a", "b"], recommended: 5 })).toEqual({ options: ["a", "b"], recommended: null });
    for (const bad of [{}, { options: ["only one"] }, { options: ["a", " "] }, { options: ["a", "b", "c", "d", "e"] }, { options: "a,b" }]) expect(askOptions(bad)).toBeNull();
    const q = askAnswers({ options: ["Use MapLibre", "Use Leaflet"] }, "Sol");
    expect(q.options.map((o) => o.label)).toEqual(["Use MapLibre", "Use Leaflet", "Something else", "Drop it"]);
    expect(q.options[2]).toMatchObject({ decision: "approve", note: "required" });
  });

  it("sends the chosen option's words, then the owner's", () => {
    expect(answerNote({ noteText: "Use Leaflet" }, "")).toBe("Use Leaflet");
    expect(answerNote({ noteText: "Use Leaflet" }, " and keep tiles ")).toBe("Use Leaflet\n\nand keep tiles");
    expect(answerNote({}, "Something of my own")).toBe("Something of my own");
  });
});

describe("plans together", () => {
  const OTHER = "0a1b2c3d-2222-4222-8222-222222222222";
  it("groups the queue by plan: a plan's own items and its steps' tasks, the rest last", () => {
    const items = [
      { id: "1", sourceId: "ask_owner:t9:1", taskId: "t9" },
      { id: "2", sourceId: `propose_plan:${OTHER}`, taskId: null },
      { id: "3", sourceId: "ask_owner:t1:1", taskId: "t1" },
      { id: "4", sourceId: `plan_stopped:${PLAN_ID}:1:cost`, taskId: null },
    ];
    const groups = groupByPlan(items, [
      { id: PLAN_ID, goal: "Layer panel", taskIds: ["t1"] },
      { id: OTHER, goal: "Dark mode", taskIds: [] },
    ]);
    expect(groups.map((g) => [g.plan?.goal ?? null, g.items.map((i) => i.id)])).toEqual([
      ["Dark mode", ["2"]],
      ["Layer panel", ["3", "4"]],
      [null, ["1"]],
    ]);
    expect(groupByPlan(items.slice(0, 1), [])).toEqual([{ plan: null, items: [items[0]] }]);
  });

  it("says a plan's state plainly, and reads the list of plans", () => {
    expect(planStatusText({ status: "approved", stopped: null })).toBe("Under way");
    expect(planStatusText({ status: "approved", stopped: "cost" })).toBe("Paused");
    expect(planStatusText({ status: "proposed", stopped: null })).toBe("Waiting for your yes");
    expect(planListFrom({ plans: [{ id: PLAN_ID, goal: "g", status: "done", createdAt: "x" }, { id: "nope", goal: "g", status: "done" }] })).toEqual([{ id: PLAN_ID, goal: "g", status: "done", createdAt: "x" }]);
    expect(planListFrom({ error: "plans_off" })).toBeNull();
    expect(planIdFrom(`?id=${PLAN_ID}`)).toBe(PLAN_ID);
    expect(planIdFrom("?id=../x")).toBe("");
  });
});

describe("stepWhen", () => {
  const st = (id: string, after?: string[]) => ({ id, ...(after ? { after } : {}) });
  it("says when a step starts only where it isn't after the one before", () => {
    const steps = [st("s1"), st("s2", []), st("s3", ["s1", "s2"]), st("s4", ["s3"]), st("s5")];
    expect(steps.map((_, i) => stepWhen(steps, i))).toEqual([null, "At the start, alongside step 1", "After steps 1 and 2", null, null]);
    expect(stepWhen([st("s1"), st("s2"), st("s3", ["s1"])], 2)).toBe("After step 1");
  });
});

describe("one-press approval", () => {
  const PLAN = "0b7d3c2a-1f4e-4a5b-9c6d-7e8f9a0b1c2d";
  const w = (kind: string, sourceId: string | null, status: "waiting" | "approved" = "waiting") => quickWay({ kind, sourceId, status });

  it("approves a propose_task proposal, a plan's proposal and an access request", () => {
    expect(w("proposal", "propose_task:t1")).toBe("task");
    expect(w("plan", `propose_plan:${PLAN}`)).toBe("plan");
    expect(w("access", "access:x")).toBe("access");
    expect(w("access", null)).toBe("access");
  });

  it("opens the page for everything the owner should read first", () => {
    // A proposal the watchdog raised is a record, not a task to start.
    expect(w("proposal", "watchdog:t1")).toBeNull();
    expect(w("proposal", null)).toBeNull();
    expect(w("plan", `plan_stopped:${PLAN}:1:cost`)).toBeNull();
    expect(w("plan", `plan_done:${PLAN}`)).toBeNull();
    for (const kind of ["result_to_review", "view", "stuck", "budget_warning", "always_ask", "hire"]) expect(w(kind, null)).toBeNull();
  });

  it("only while the item waits", () => {
    expect(w("access", null, "approved")).toBeNull();
    expect(w("proposal", "propose_task:t1", "approved")).toBeNull();
  });

  it("a plan's approval takes the recommended pick on every open decision", () => {
    const ownerDecisions = [
      { question: "Which map library?", options: ["MapLibre", "Leaflet"], recommended: 1 },
      { question: "Dark mode?", options: ["Yes", "No", "Later"], recommended: 2 },
    ];
    expect(quickNote({ ownerDecisions })).toBe("1. Which map library?: Leaflet\n2. Dark mode?: Later");
    expect(quickNote({ ownerDecisions: [] })).toBe("");
    expect(quickNote(null)).toBe("");
  });
});

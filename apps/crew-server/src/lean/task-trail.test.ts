import { describe, expect, it } from "vitest";
import { taskTrail, type TrailEvent } from "./task-trail.ts";

const ev = (action: string, o: Partial<TrailEvent> = {}): TrailEvent => ({ at: "2026-12-01T12:42:00.000Z", action, targetType: action.startsWith("item.") ? "item" : "task", targetId: "FIS-1", summary: "", details: {}, actorType: "owner", ...o });
const items = [
  { id: "plan", kind: "plan", title: "Duuni's plan for FIS-1: Raise the pool", server: null, agent: "Duuni" },
  { id: "acc", kind: "access", title: "Duuni wants to make changes on server photon02 for this task", server: "photon02", agent: "Duuni" },
  { id: "ship", kind: "ship", title: "Duuni handed in FIS-1", server: null, agent: "Duuni" },
];

describe("a task's What happened", () => {
  it("says each moment once, in the owner's words, with no kind prefixes or task log words", () => {
    const lines = taskTrail(
      [
        ev("task.created"),
        ev("task.doing", { details: { from: "todo", to: "doing" } }),
        ev("item.raised", { targetId: "plan", details: { kind: "plan" } }),
        ev("task.plan_submitted", { actorType: "agent", details: { revision: 1 } }),
        ev("item.answered", { targetId: "plan", details: { choice: "yes", via: "web" } }),
        ev("item.raised", { targetId: "acc", details: { kind: "access" } }),
        ev("item.answered", { targetId: "acc", details: { choice: "yes", via: "web" } }),
        ev("task.handed_in", { actorType: "agent", details: { commit: "e36cd78865217547d76621d72c32116b65e8cdf5" } }),
        ev("task.review", { details: { from: "doing", to: "review" } }),
        ev("task.github", { actorType: "system", summary: "Weemuu pushed FIS-1 to weemuu/duuni/fis-1 and opened pull request #1" }),
        ev("item.raised", { targetId: "ship", details: { kind: "ship" } }),
        ev("item.answered", { targetId: "ship", details: { choice: "yes", via: "telegram" } }),
        ev("task.github", { actorType: "system", summary: "Weemuu merged fish-listener#1 after the owner's Ship yes" }),
        ev("task.done", { details: { from: "review", to: "done" } }),
        ev("item.raised", { targetId: "gone", details: { kind: "plan" } }),
      ],
      items,
      "Duuni",
    ).map((x) => x.summary);
    expect(lines).toEqual([
      "You made the task",
      "Duuni started",
      "Duuni sent the plan",
      "You OK'd the plan",
      "Duuni asked to change photon02",
      "You allowed photon02 for this task",
      "Duuni handed it in (commit e36cd78)",
      "Weemuu pushed FIS-1 to weemuu/duuni/fis-1 and opened pull request #1",
      "You said Ship it on Telegram",
      "Weemuu merged fish-listener#1 after your Ship yes",
      "Done",
    ]);
  });

  it("a failed push says why, and the same line twice in a row is one", () => {
    const fail = ev("task.github", { actorType: "system", summary: "FIS-1: the push to weemuu/duuni/fis-1 failed (github_down)" });
    expect(taskTrail([fail, fail], [], "Duuni").map((x) => x.summary)).toEqual(["The push to weemuu/duuni/fis-1 failed"]);
    expect(taskTrail([ev("task.github", { actorType: "system", summary: "FIS-1: GitHub refused the push (reconnect)" })], [], "Duuni")[0]!.summary).toBe("GitHub refused the push");
  });
});

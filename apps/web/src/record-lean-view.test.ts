import { describe, expect, it } from "vitest";
import { actionSaid, actionsOf, asksOf, designLink, doingNow, finishQuestion, specOf, failedView, isShipping, leanOf, machineCheckLine, RESUME_GRACE_MS, shipsWith, stateLine, stateTag, touchesWords, yesLine } from "./record-lean-view.ts";

const item = (kind: string, state: string) => ({ id: `i-${kind}-${state}`, kind, state, title: "t", why: "", agent: null, chatId: null, chatTitle: null, taskRef: "PHS-1", project: null, payload: {}, answer: null, answeredAt: null, answeredBy: null, createdAt: "2026-12-01T10:00:00Z" });
const body = (lean: Record<string, unknown>) => ({ lean: { ref: "PHS-1", state: "todo", running: false, items: [], startProblems: [], agent: { id: "a", name: "Duuni", role: "Builder" }, ...lean } });

describe("a task's record (lean)", () => {
  it("reads the lean part, and nothing from an older server", () => {
    expect(leanOf({})).toBeNull();
    expect(leanOf(body({ state: "later" }))).toBeNull();
    const l = leanOf(body({ plan: { revision: 2, summary: "s", steps: ["a", 3, "b"], itemId: "p", state: "open" }, failed: { code: "reconnect", reason: "r", at: "x", tries: 1 }, items: [item("plan", "open"), { nope: 1 }] }))!;
    expect(l.plan).toEqual({ revision: 2, summary: "s", steps: ["a", "b"], itemId: "p", state: "open" });
    expect(l.items).toHaveLength(1);
    expect(l.failed?.code).toBe("reconnect");
  });

  it("offers Start when nothing stops it, Go on after a restart, Push or Merge again after a failure, Drop while open", () => {
    expect(actionsOf(leanOf(body({}))!).map((a) => a.id)).toEqual(["start", "drop", "start-over"]);
    expect(actionsOf(leanOf(body({ startProblems: ["Duuni is paused."] }))!).map((a) => a.id)).toEqual(["drop", "start-over"]);
    expect(actionsOf(leanOf(body({ state: "doing", lastRun: { status: "lost", endedAt: "2026-12-01T10:00:00Z" } }))!).map((a) => a.label)).toEqual(["Let Duuni go on", "Drop it", "Start over"]);
    expect(actionsOf(leanOf(body({ state: "doing", running: true, lastRun: { status: "running", endedAt: null } }))!).map((a) => a.id)).toEqual(["drop", "start-over"]);
    // A failed push with its Ship card open: Push again is on the card, not twice.
    expect(actionsOf(leanOf(body({ state: "review", failed: { code: "reconnect", reason: "r", at: "x", tries: 1 }, items: [item("ship", "open")] }))!).map((a) => a.label)).toEqual(["Drop it", "Start over"]);
    expect(actionsOf(leanOf(body({ state: "review", failed: { code: "reconnect", reason: "r", at: "x", tries: 1 }, items: [item("ship", "no")] }))!).map((a) => a.label)).toEqual(["Push again", "Drop it", "Start over"]);
    expect(actionsOf(leanOf(body({ state: "review", failed: { code: "ci_failed", reason: "r", at: "x", tries: 1 }, items: [item("ship", "yes")] }))!).map((a) => a.label)).toEqual(["Merge again", "Drop it", "Start over"]);
    expect(actionsOf(leanOf(body({ state: "done" }))!).map((a) => a.id)).toEqual(["delete"]);
    expect(actionsOf(leanOf(body({ state: "dropped" }))!).map((a) => a.label)).toEqual(["Start over", "Delete for good"]);
    // A part starts over or goes with its whole task, and a trial is Weemuu's own.
    expect(actionsOf(leanOf(body({ state: "dropped", ref: "EAR-1.2" }))!).map((a) => a.id)).toEqual([]);
    expect(actionsOf(leanOf(body({ state: "done", trial: true }))!).map((a) => a.id)).toEqual([]);
  });

  it("after the Ship yes, CI still running is Shipping with Check now, not a failure (WEEM-1)", () => {
    const waiting = (code: string, ship = "yes") => leanOf(body({ state: "review", failed: { code, reason: "Waiting for CI on weemuu#12: a11y.", at: "x", tries: 3 }, items: [item("ship", ship)] }))!;
    expect(isShipping(waiting("ci_pending"))).toBe(true);
    expect(stateLine(waiting("ci_pending"))).toBe("Shipping. Nothing waits for you.");
    expect(actionsOf(waiting("ci_pending")).map((a) => a.label)).toEqual(["Check now", "Drop it", "Start over"]);
    expect(stateLine(waiting("github_down"))).toBe("Shipping. GitHub didn't answer; Weemuu tries again each minute.");
    // A real failure stays one, and nothing ships without the yes.
    expect(isShipping(waiting("ci_failed"))).toBe(false);
    expect(stateLine(waiting("ci_failed"))).toBe("Handed in. The push or merge didn't happen yet.");
    expect(isShipping(waiting("ci_pending", "open"))).toBe(false);
  });

  it("a check on this machine: its line, and waiting for it is Shipping (part 3)", () => {
    const c = (state: "running" | "passed" | "failed" | "lost", code: number | null = null) => ({ commit: "a".repeat(40), command: "pnpm test", state, code, tail: "" });
    expect(machineCheckLine(c("running"))).toBe("Weemuu is checking aaaaaaa on this machine: pnpm test");
    expect(machineCheckLine(c("passed"))).toBe("The check on this machine passed for aaaaaaa: pnpm test");
    expect(machineCheckLine(c("failed", 1))).toBe("The check on this machine failed for aaaaaaa (exit 1): pnpm test");
    expect(machineCheckLine(c("lost"))).toMatch(/cut short by a restart/);
    const l = leanOf(body({ state: "review", failed: { code: "check_running", reason: "r", at: "x", tries: 1 }, machineCheck: { ...c("running"), startedAt: "x" }, items: [item("ship", "yes")] }))!;
    expect(isShipping(l)).toBe(true);
    expect(l.machineCheck).toMatchObject({ state: "running", command: "pnpm test" });
    expect(isShipping(leanOf(body({ state: "review", failed: { code: "check_failed", reason: "r", at: "x", tries: 1 }, items: [item("ship", "yes")] }))!)).toBe(false);
  });

  it("an expired install is Reconnect GitHub, never GitHub down", () => {
    expect(failedView({ code: "reconnect", reason: "GitHub says the install isn't valid any more.", at: "", tries: 1 })).toEqual({ text: "GitHub says the install isn't valid any more.", fix: { label: "Reconnect GitHub", href: "/connections.html" } });
    expect(failedView({ code: "github_down", reason: "GitHub didn't answer.", at: "", tries: 1 }).fix).toBeNull();
  });

  it("says where it stands in a line, and splits the asks", () => {
    expect(stateLine(leanOf(body({ state: "doing", plan: { revision: 1, summary: "s", steps: [], itemId: null, state: "open" } }))!)).toBe("Duuni waits for your OK on the plan.");
    expect(stateLine(leanOf(body({ state: "done", merged: true }))!)).toBe("Done and merged.");
    // A done part of a task that hasn't shipped is handed over, not done (stuck-work.md §6).
    const proc = (parent: Record<string, unknown> | null, shipped?: boolean) => ({ step: "ship", path: "full", stepAt: "2026-12-06T10:00:00Z", parts: [], parent, ...(shipped === undefined ? {} : { shipped }) });
    const part = leanOf(body({ ref: "EAR-1.2", state: "done", process: proc({ ref: "EAR-1", title: "Fresh look", shipped: false }) }))!;
    expect(shipsWith(part)).toBe("EAR-1");
    expect(stateTag(part)).toBe("Handed over");
    expect(stateLine(part)).toBe("Handed over. Nothing of it is shipped yet: it ships with EAR-1.");
    const shippedPart = leanOf(body({ ref: "EAR-1.2", state: "done", process: proc({ ref: "EAR-1", title: "Fresh look", shipped: true }) }))!;
    expect([stateTag(shippedPart), stateLine(shippedPart)]).toEqual(["Done", "Done."]);
    // An older server doesn't say: Done, as before.
    expect(stateTag(leanOf(body({ state: "done", process: proc({ ref: "EAR-1", title: "Fresh look" }) }))!)).toBe("Done");
    expect(stateTag(leanOf(body({ state: "doing", process: proc({ ref: "EAR-1", title: "Fresh look", shipped: false }) }))!)).toBe("Doing");
    const a = asksOf(leanOf(body({ items: [item("plan", "yes"), item("question", "open")] }))!);
    expect([a.open.length, a.answered.length]).toEqual([1, 1]);
  });

  it("a live run is never 'stopped': working and Go on come from the run table only", () => {
    const now = Date.parse("2026-12-01T10:05:00Z");
    const doing = (o: Record<string, unknown>) => leanOf(body({ state: "doing", ...o }))!;
    // The screenshot's case: a run open while an old answer is on record.
    const live = doing({ running: true, lastRun: { status: "running", endedAt: null }, items: [{ ...item("access", "yes"), answeredAt: "2026-12-01T10:04:00Z" }] });
    expect(doingNow(live, now)).toBe("working");
    expect(stateLine(live, now)).toBe("Duuni is working on it.");
    expect(actionsOf(live, now).map((a) => a.id)).toEqual(["drop", "start-over"]);
    // Between the answer and the next turn: it goes on by itself, no button.
    const between = doing({ lastRun: { status: "done", endedAt: "2026-12-01T10:03:00Z" }, items: [{ ...item("access", "yes"), answeredAt: "2026-12-01T10:04:30Z" }] });
    expect(stateLine(between, now)).toBe("Duuni goes on with your answer.");
    expect(actionsOf(between, now).map((a) => a.id)).toEqual(["drop", "start-over"]);
    // …unless the turn never came.
    expect(doingNow(between, Date.parse("2026-12-01T10:04:30Z") + RESUME_GRACE_MS + 1)).toBe("ended");
    expect(stateLine(doing({}), now)).toBe("Duuni is getting started.");
    expect(actionsOf(doing({}), now).map((a) => a.id)).toEqual(["drop", "start-over"]);
    const lost = doing({ lastRun: { status: "lost", endedAt: "2026-12-01T10:00:00Z" } });
    expect(stateLine(lost, now)).toBe("Duuni's last run stopped. Let Duuni go on when you're ready.");
  });

  it("Your yes says the task's real yeses: the plan OK'd, a server allowed, Ship", () => {
    const l = leanOf(body({ items: [{ ...item("plan", "yes"), answeredAt: "2026-12-01T12:42:43Z" }, { ...item("access", "yes"), payload: { server: "photon02" }, answeredAt: "2026-12-01T12:42:47Z" }, { ...item("ship", "yes"), answeredAt: "2026-12-01T12:43:01Z" }, item("question", "no")] }))!;
    expect(yesLine(l, "Europe/Oslo")).toBe("Plan OK'd 13:42 · photon02 allowed for this task · Ship yes 13:43");
    expect(yesLine(leanOf(body({ items: [item("plan", "open")] }))!)).toBe("Waiting for it");
    expect(yesLine(leanOf(body({ items: [item("plan", "undone")] }))!)).toBe("Waiting for it");
    expect(yesLine(leanOf(body({}))!)).toBe("Not asked yet");
  });
});

describe("a part's spec", () => {
  it("is read only with a story and at least one test criterion", () => {
    expect(specOf({ story: "As a hiker …", design: "EAR-1-B1 screens 1–2", api: null, tests: ["Golden hour shows"] })).toEqual({ story: "As a hiker …", design: "EAR-1-B1 screens 1–2", api: null, tests: ["Golden hour shows"] });
    expect(specOf({ story: "As a hiker …", tests: [] })).toBeNull();
    expect(specOf(null)).toBeNull();
  });
  it("links the board a design names, at its first screen", () => {
    expect(designLink("EAR-1-B1 screens 1–2")).toEqual({ ref: "EAR-1-B1", screen: 1 });
    expect(designLink("the board EAR-1.2-B3")).toEqual({ ref: "EAR-1.2-B3", screen: null });
    expect(designLink("the painted look")).toBeNull();
  });
});

describe("touchesWords", () => {
  it("says how often the owner stepped in since the brief, and in what", () => {
    expect(touchesWords({ answers: 0, messages: 0, total: 0 })).toBe("You haven't stepped in since the brief.");
    expect(touchesWords({ answers: 1, messages: 0, total: 1 })).toBe("You stepped in once since the brief: 1 answer.");
    expect(touchesWords({ answers: 4, messages: 1, total: 5 })).toBe("You stepped in 5 times since the brief: 4 answers and 1 message.");
  });
});

describe("Mark done (12 Dec, EAR-28)", () => {
  const atShip = (o: Record<string, unknown> = {}) => body({ state: "review", process: { step: "ship", path: "full", stepAt: "2026-12-11T10:00:00Z", inLine: false, parent: null, parts: [], waitsFor: null, cameFrom: "proposal" }, ...o });
  it("is offered on a whole task waiting at Ship, beside Merge again on a conflict; never on a part or earlier", () => {
    expect(actionsOf(leanOf(atShip({ failed: { code: "not_mergeable", reason: "r", at: "x", tries: 1 }, items: [item("ship", "yes")] }))!).map((a) => a.label)).toEqual(["Merge again", "Mark done", "Drop it", "Start over"]);
    expect(actionsOf(leanOf(atShip({ ref: "PHS-1.2", process: { step: "ship", path: "full", stepAt: "x", inLine: false, parent: { ref: "PHS-1", title: "t" }, parts: [], waitsFor: null, cameFrom: "owner" } }))!).map((a) => a.id)).not.toContain("finish");
    expect(actionsOf(leanOf(atShip({ state: "doing" }))!).map((a) => a.id)).not.toContain("finish");
  });
  it("asks before closing work Weemuu hasn't merged, and says what each action did", () => {
    expect(finishQuestion("EAR-28", ["catalog-api #11"])).toBe("catalog-api #11 isn't merged. Mark EAR-28 done anyway? Weemuu won't merge it, and the pull request stays open on GitHub.");
    expect(finishQuestion("EAR-1", ["app #2", "api #1"])).toBe("app #2 and api #1 aren't merged. Mark EAR-1 done anyway? Weemuu won't merge them, and they stay open on GitHub.");
    expect(actionSaid("merge", "EAR-28", { task: { stage: "review" }, failed: { code: "not_mergeable", reason: "GitHub says catalog-api#11 can't be merged." } })).toBe("Still not merged: GitHub says catalog-api#11 can't be merged.");
    expect(actionSaid("merge", "EAR-28", { task: { stage: "done" }, failed: null })).toBe("EAR-28 is merged and done.");
    expect(actionSaid("finish", "EAR-28", {})).toBe("EAR-28 is done.");
    expect(actionSaid("start-over", "EAR-28", {})).toBeNull();
  });
});

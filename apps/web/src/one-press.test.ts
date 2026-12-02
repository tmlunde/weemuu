// S6 (one fixed process, step 6): a card with several answers is never answered with one press.
// The design-and-plan card (and later a change or a lesson) gets no one-press way, its pill says
// "Open the card", and the pill or A opens it: nothing is ever posted for it.
import { afterEach, describe, expect, it, vi } from "vitest";
import { approveOrOpen } from "./answer-form.ts";
import { quickWay } from "./plan-view.ts";
import { pillWord, takesOneAnswer } from "./queue-view.ts";
import type { QueueItem } from "./queue-view.ts";

const card = (kind: string, sourceId: string): QueueItem =>
  ({ id: "33333333-3333-4333-8333-333333333333", kind, agentId: "lead1", taskId: null, title: "Design and plan PHO-21: Upload health", why: "w", status: "waiting", decidedBy: null, decidedAt: null, note: null, sourceId, createdAt: "2026-11-27T10:00:00.000Z", name: "PHO-21" }) as QueueItem;

afterEach(() => vi.unstubAllGlobals());

describe("multi-answer cards and one press (S6)", () => {
  for (const kind of ["design_plan", "change", "lesson"]) {
    it(`${kind}: no one-press way, even with a source id that looks like a plan's`, () => {
      expect(quickWay({ kind, sourceId: "design_plan:0b7d3c2a-1f4e-4a5b-9c6d-7e8f9a0b1c2d:1", status: "waiting" })).toBeNull();
      expect(quickWay({ kind, sourceId: "propose_plan:0b7d3c2a-1f4e-4a5b-9c6d-7e8f9a0b1c2d", status: "waiting" })).toBeNull();
    });
  }

  it("the design-and-plan card's pill says Open the card, and A takes no part (the board: A does nothing for it)", () => {
    expect(pillWord("design_plan")).toBe("Open the card");
    for (const k of ["design_plan", "change", "lesson"]) expect(takesOneAnswer(k)).toBe(false);
    for (const k of ["plan", "proposal", "access", "result_to_review"]) expect(takesOneAnswer(k)).toBe(true);
  });

  it("the pill and A open the card and never approve it", async () => {
    const fetch = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    const opened: string[] = [];
    const done = vi.fn();
    await approveOrOpen(card("design_plan", "design_plan:0b7d3c2a-1f4e-4a5b-9c6d-7e8f9a0b1c2d:1"), "Duuni", done, undefined, (href) => opened.push(href));
    expect(opened).toEqual(["/n.html?PHO-21#design"]);
    // With its project, it opens in the project's chat, where the card waits.
    await approveOrOpen({ ...card("design_plan", "design_plan:0b7d3c2a-1f4e-4a5b-9c6d-7e8f9a0b1c2d:1"), project: { id: "scan", name: "Photon Scan" } } as QueueItem, "Duuni", done, undefined, (href) => opened.push(href));
    expect(opened[1]).toBe("/chat.html?project=scan");
    expect(fetch).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
  });
});

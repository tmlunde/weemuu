// The Lessons page's words (part 8), from GET /api/lessons: the count against 25, the proposed
// card's lines, the done line after each answer and what it sends to the item's answer route,
// the rows in use with who wrote each and when, and each lesson's project or every project.
import { describe, expect, it } from "vitest";
import { answerBody, dayText, doneLine, lessonsView, refusal } from "./lessons-view.ts";

const lesson = (id: string, o: Record<string, unknown> = {}) => ({ id, text: `Lesson ${id}.`, why: "", project: null, state: "active", by: null, taskRef: null, itemId: null, createdAt: "2026-11-30T10:00:00.000Z", activatedAt: "2026-12-01T10:00:00.000Z", ...o });
const BODY = {
  max: 25,
  proposed: [lesson("p1", { state: "proposed", text: "Restart the service after an env change.", why: "photon02 kept the old pool.", by: { agentId: "d", name: "Duuni" }, taskRef: "PHS-4", itemId: "i1", activatedAt: null, project: { id: "x", name: "Photon Scan" } })],
  active: [lesson("a1", { by: { agentId: "d", name: "Duuni" }, project: { id: "x", name: "Photon Scan" } }), lesson("a2")],
  projects: [{ id: "x", name: "Photon Scan" }],
};

describe("the Lessons page (part 8)", () => {
  it("says how many are in use of 25, and what a lesson does", () => {
    expect(lessonsView(BODY)!.lead).toBe("2 of 25 in use · every Weemuu reads them at the start of each run.");
    expect(lessonsView(BODY)!.projects).toEqual([{ id: "x", name: "Photon Scan" }]);
  });

  it("shows a proposed lesson with its item, its Weemuu, its task and its project", () => {
    expect(lessonsView(BODY)!.proposed).toEqual([{ id: "p1", itemId: "i1", scope: "Photon Scan", text: "Restart the service after an env change.", why: "photon02 kept the old pool.", by: { name: "Duuni", task: "PHS-4" } }]);
    // One without an item can't be answered here.
    expect(lessonsView({ ...BODY, proposed: [lesson("p2", { state: "proposed" })] })!.proposed).toEqual([]);
  });

  it("numbers the lessons in use in the server's order, with who wrote each and when", () => {
    expect(lessonsView(BODY)!.rows).toEqual([
      { id: "a1", n: "1", scope: "Photon Scan", text: "Lesson a1.", caught: `By Duuni · ${dayText("2026-12-01T10:00:00.000Z")}` },
      { id: "a2", n: "2", scope: "Every project", text: "Lesson a2.", caught: `Yours · ${dayText("2026-12-01T10:00:00.000Z")}` },
    ]);
  });

  it("says what each answer did, and sends yes or no to the item's answer route", () => {
    const l = lessonsView(BODY)!.proposed[0]!;
    expect(doneLine("add", l)).toBe("Added. Every run in Photon Scan reads it from now on.");
    expect(doneLine("add", { ...l, scope: "Every project" })).toBe("Added. Every run reads it from now on.");
    expect(doneLine("change", l)).toBe("Sent back to Duuni with your note.");
    expect(doneLine("not", l)).toBe("Not a lesson. Nothing changes.");
    expect([answerBody("add"), answerBody("not"), answerBody("change", "Say which.")]).toEqual([{ choice: "yes" }, { choice: "no" }, { choice: "no", note: "Say which." }]);
  });

  it("refuses anything that isn't the server's answer, and says a refusal's words", () => {
    expect(lessonsView(null)).toBeNull();
    expect(lessonsView({ proposed: [], active: "x", max: 25 })).toBeNull();
    expect(lessonsView({ ...BODY, active: [{ id: "x" }, lesson("a3")] })!.rows.map((r) => r.id)).toEqual(["a3"]);
    expect(refusal(409, { error: "stale", message: "That lesson was retired since, so this answer stands." })).toBe("That lesson was retired since, so this answer stands.");
    expect(refusal(401, null)).toMatch(/signed out/);
  });
});

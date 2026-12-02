import { describe, expect, it } from "vitest";
import { stripItems, type StripStage } from "./stage-strip-view.ts";

const S = (marks: string): StripStage[] =>
  ["Brief", "Design", "Review", "Plan", "Build", "Verify", "Use", "Ship"].map((w, i) => ({ stage: w.toLowerCase(), word: w, mark: ({ d: "done", n: "now", y: "you", f: "failed", t: "later" } as const)[marks[i] as "d"] }));

describe("the stage strip", () => {
  it("marks each stage: done, now, later, and says it to screen readers", () => {
    const items = stripItems(S("ddddnttt"), "build");
    expect(items.map((i) => i.glyph).join("")).toBe("✓✓✓✓●○○○");
    expect(items.map((i) => i.pressed)).toEqual([false, false, false, false, true, false, false, false]);
    expect(items[0]!.state).toBe(", done");
    expect(items[5]!.state).toBe(", not yet");
  });

  it("a stage that waits for you has the yellow dot and no glyph", () => {
    const [brief] = stripItems(S("yttttttt"), "brief");
    expect(brief).toMatchObject({ you: true, glyph: "", state: ", waits for you", squeeze: false });
  });

  it("a failed check shows ✕ on its stage", () => {
    const items = stripItems(S("ddddnftt"), "verify");
    expect(items[5]).toMatchObject({ glyph: "✕", state: ", a check failed", pressed: true });
  });

  it("on a phone only the shown stage keeps its word: the current one at first", () => {
    expect(stripItems(S("ddddnttt"), "build").filter((i) => !i.squeeze).map((i) => i.stage)).toEqual(["build"]);
    expect(stripItems(S("ddddnttt"), "brief").filter((i) => !i.squeeze).map((i) => i.stage)).toEqual(["brief"]);
  });
});

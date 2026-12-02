import { describe, expect, it } from "vitest";
import { isTried, tryError, tryLabel, workingText } from "./hire-try-view.ts";

const tried = { brief: "Make a chart.", answer: "Which month is missing?", verdict: { noticed: true, how: "asked", line: "Pikko asked.", label: "Asked instead of guessing" }, fallback: null };

describe("Try them first's view", () => {
  it("checks crew-server's answer", () => {
    expect(isTried(tried)).toBe(true);
    expect(isTried({ ...tried, verdict: { ...tried.verdict, label: null } })).toBe(true);
    expect(isTried({ ...tried, answer: null, verdict: null, fallback: "signed_out" })).toBe(true);
    expect(isTried({ ...tried, verdict: { ...tried.verdict, how: "guessed" } })).toBe(false);
    expect(isTried({ ...tried, fallback: "nope" })).toBe(false);
    expect(isTried({ ...tried, brief: 3 })).toBe(false);
  });
  it("says few words", () => {
    expect(tryLabel("Pikko", false)).toBe("Try Pikko first");
    expect(tryLabel(" ", false)).toBe("Try them first");
    expect(tryLabel("Pikko", true)).toBe("Try again");
    expect(workingText("Pikko")).toBe("Pikko is on it…");
  });
  it("a refusal: the cap in crew-server's words, else one calm line", () => {
    expect(tryError(429, { message: "Wait a moment and try again." })).toBe("Wait a moment and try again.");
    expect(tryError(500, null)).toBe("Weemuu couldn't run the try just now.");
    expect(tryError(200, { ...tried, answer: null, verdict: null, fallback: "signed_out" })).toBe("Claude isn't connected, so they couldn't try.");
  });
});

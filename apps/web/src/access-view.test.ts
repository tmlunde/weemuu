import { describe, expect, it } from "vitest";
import { accessError, DEFAULT_LEVEL, isAccessState, LEVEL_WORDS, lowerQuestion, lowers } from "./access-view.ts";

describe("a project's access level", () => {
  it("starts at Read, with the server's one line for each level", () => {
    expect(DEFAULT_LEVEL).toBe("read");
    expect(LEVEL_WORDS).toEqual({
      off: "Nobody reads it.",
      read: "The team reads the code and answers. Nothing changes.",
      work: "Plans and builds. Weemuu pushes weemuu/ branches and opens pull requests you review and merge.",
      ship: "As Work. After your Ship yes, Weemuu merges once checks pass.",
    });
  });

  it("checks GET/PUT /api/projects/:id/access before use", () => {
    const a = { level: "work", at: "2026-12-01T10:00:00.000Z", by: "owner", words: LEVEL_WORDS.work };
    expect(isAccessState(a)).toBe(true);
    expect(isAccessState({ ...a, level: "admin" })).toBe(false);
    expect(isAccessState(null)).toBe(false);
  });

  it("asks before lowering, never before raising", () => {
    expect(lowers("ship", "read")).toBe(true);
    expect(lowers("read", "off")).toBe(true);
    expect(lowers("read", "work")).toBe(false);
    expect(lowerQuestion("Photon scan", "read")).toEqual({ question: "Set Photon scan to Read?", note: "Plans under way stop at their next step. The team reads the code and answers. Nothing changes.", yes: "Set it to Read" });
  });

  it("says a refusal in words", () => {
    expect(accessError(400, { error: "bad_input", field: "level" })).toBe("Weemuu couldn't change the level. Try again.");
    expect(accessError(404, null)).toMatch(/can't find that project/);
    expect(accessError(0, null)).toMatch(/can't reach/);
  });
});

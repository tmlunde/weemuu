// The culture and ways words (lean/culture.ts): the eight styles around the map, each beside two
// others both ways round; four ways; a role's default way in one place.
import { describe, expect, it } from "vitest";
import { culturePrompt, sideBySide, STYLE_WORDS, STYLES, tidyStyles, WAY_WORDS, WAYS, wayFor, wayPrompt } from "./culture.ts";

describe("culture", () => {
  it("has eight styles, each beside exactly two others, both ways round, around one ring", () => {
    expect(STYLES).toHaveLength(8);
    for (const s of STYLES) {
      expect(STYLE_WORDS[s].near).toHaveLength(2);
      for (const n of STYLE_WORDS[s].near) expect(STYLE_WORDS[n].near).toContain(s);
    }
    expect(sideBySide("learning", "purpose")).toBe(true);
    expect(sideBySide("learning", "safety")).toBe(false);
  });

  it("has four ways; the roles' defaults: designers explore, builders make, the lead, ops and the writer finish, testers doubt", () => {
    expect(WAYS).toEqual(["explorer", "maker", "finisher", "skeptic"]);
    for (const w of WAYS) expect(WAY_WORDS[w].does.length).toBeGreaterThan(10);
    expect([wayFor("designer"), wayFor("industrial_designer"), wayFor("engineer"), wayFor("builder"), wayFor("tech_lead"), wayFor("ops"), wayFor("tester"), wayFor("qa"), wayFor("writer")]).toEqual([
      "explorer", "explorer", "maker", "maker", "finisher", "finisher", "skeptic", "skeptic", "finisher",
    ]);
  });

  it("keeps at most two known styles, in the map's order", () => {
    expect(tidyStyles(["safety", "nope", "learning", "order"])).toEqual(["learning", "order"]);
  });

  it("the prompt's words: Authority never past a safety limit or an Allow card; none without a pick", () => {
    expect(culturePrompt([])).toBe("");
    expect(wayPrompt(null)).toBe("");
    expect(culturePrompt(["authority"])).toContain("never past a safety limit or an Allow card");
    expect(culturePrompt(["caring"])).toMatch(/It never overrides a safety rule, your mode or an Allow card/);
  });
});

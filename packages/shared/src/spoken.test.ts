import { describe, expect, it } from "vitest";
import { SPOKEN_MAX, spoken, spokenSentences } from "./spoken.ts";

describe("spoken", () => {
  it("takes the tags out of the text and keeps each sentence's mood and weighted words", () => {
    const r = spoken("⟪happy⟫The map page ⟪^works⟫ now. ⟪ask⟫Shall I ⟪^ship⟫ it?");
    expect(r.text).toBe("The map page works now. Shall I ship it?");
    expect(r.sentences).toEqual([
      { text: "The map page works now.", mood: "happy", stress: ["works"] },
      { text: "Shall I ship it?", mood: "ask", stress: ["ship"] },
    ]);
  });

  it("leaves no extra space where a tag was, and a sentence without a mood keeps the last one", () => {
    const r = spoken("⟪grumpy⟫ The build broke again. It needs a key.\n⟪oops⟫ My mistake.");
    expect(r.text).toBe("The build broke again. It needs a key.\nMy mistake.");
    expect(r.sentences.map((s) => s.mood)).toEqual(["grumpy", "grumpy", "oops"]);
  });

  it("drops an unknown tag, and says a reply with no tags from its punctuation", () => {
    expect(spoken("⟪angry⟫No.").text).toBe("No.");
    expect(spoken("Done. Want me to ship it? Great!").sentences.map((s) => s.mood)).toEqual(["calm", "ask", "happy"]);
  });

  it("never says code, links or markdown marks", () => {
    const r = spoken("⟪calm⟫Run `pnpm check` first.\n```\nrm -rf x\n```\nSee **https://example.com** now.");
    expect(r.sentences.map((s) => s.text)).toEqual(["Run first.", "See now."]);
    expect(r.text).toContain("```\nrm -rf x\n```");
  });

  it("live: holds back a half-written tag and the unfinished sentence", () => {
    const r = spoken("⟪happy⟫It works. ⟪ask⟫Shall I ⟪^sh", { live: true });
    expect(r.text).toBe("It works. Shall I ");
    expect(r.sentences).toEqual([{ text: "It works.", mood: "happy", stress: [] }]);
    expect(spoken("⟪hap", { live: true }).text).toBe("");
  });

  it("a stored half tag (cut off) never shows its bracket", () => {
    expect(spoken("All done ⟪hap").text).toBe("All done hap");
  });

  it("keeps at most SPOKEN_MAX sentences, and checks a stored record", () => {
    expect(spoken("Yes. ".repeat(60)).sentences).toHaveLength(SPOKEN_MAX);
    expect(spokenSentences([{ text: "Hi.", mood: "happy", stress: ["Hi"] }, { text: "x", mood: "loud", stress: [] }, null, "x"])).toEqual([{ text: "Hi.", mood: "happy", stress: ["Hi"] }]);
    expect(spokenSentences("nope")).toEqual([]);
  });
});

// The coffee machine's pure rules (lean/coffee.ts): the 280-character cut, the admitted sentence,
// who is at the machine, and the run's answer checked line by line.
import { describe, expect, it } from "vitest";
import { admittedSentence, anniversaryOf, checkLines, checkStarter, paletteFrom, seasonStart, coffeePrompt, cutLine, MAX_LINE, pickWeemuus, plainLine, topFacts, type Fact, type Speaker } from "./coffee.ts";

const fact = (agentId: string, kind: Fact["kind"], over: Partial<Fact> = {}): Fact => ({ agentId, kind, text: `${kind} fact.`, ref: null, projectId: "p1", at: "2026-12-02T15:00:00.000Z", ...over });

describe("cutLine", () => {
  it("keeps a short line as it is, tidied", () => {
    expect(cutLine("  Quiet night   on all three servers. ")).toBe("Quiet night on all three servers.");
  });
  it("cuts a long line at its last whole sentence, never over 280", () => {
    const long = `${"The tiles were slow this morning. ".repeat(10)}And then something else happened that runs on`;
    const out = cutLine(long);
    expect(out.length).toBeLessThanOrEqual(MAX_LINE);
    expect(out.endsWith(".")).toBe(true);
  });
  it("falls back to the last whole word with an ellipsis when there is no sentence end", () => {
    const out = cutLine("word ".repeat(100));
    expect(out.length).toBeLessThanOrEqual(MAX_LINE);
    expect(out.endsWith("…")).toBe(true);
  });
});

describe("admittedSentence", () => {
  it("finds the sentence that admits a mistake", () => {
    expect(admittedSentence("Looked again. And I was wrong yesterday: the forest API is in earnest.io API. Sorry.")).toBe("And I was wrong yesterday: the forest API is in earnest.io API.");
  });
  it("finds none in ordinary work talk", () => {
    expect(admittedSentence("Done. The tests pass and the branch is pushed.")).toBeNull();
  });
});

describe("pickWeemuus", () => {
  it("picks at most two, most to say first", () => {
    const facts = [fact("a", "server_read"), fact("b", "done"), fact("b", "board"), fact("c", "admitted")];
    expect(pickWeemuus(facts, new Set())).toEqual(["b", "c"]);
  });
  it("puts those seen lately after the others", () => {
    const facts = [fact("a", "server_read"), fact("b", "done"), fact("b", "board"), fact("c", "admitted")];
    expect(pickWeemuus(facts, new Set(["b"]))).toEqual(["c", "a"]);
  });
  it("one Weemuu with facts: one line", () => {
    expect(pickWeemuus([fact("a", "done")], new Set())).toEqual(["a"]);
  });
});

describe("plainLine", () => {
  it("is the most telling fact, with its ref and time", () => {
    const facts = topFacts([fact("a", "server_read", { at: "2026-12-02T20:00:00.000Z" }), fact("a", "done", { ref: "PHO-3", text: "I finished PHO-3: Tiles." })], "a");
    expect(plainLine("a", facts)).toEqual({ agentId: "a", text: "I finished PHO-3: Tiles.", at: "2026-12-02T20:00:00.000Z", ref: "PHO-3", projectId: "p1", plain: true });
  });
  it("has no project when its facts come from more than one place", () => {
    expect(plainLine("a", [fact("a", "done"), fact("a", "server_read", { projectId: null })]).projectId).toBeNull();
  });
});

describe("checkLines", () => {
  const speakers: Speaker[] = [
    { id: "a", name: "Nuvi", role: "Designer", way: "explorer", personality: "", facts: [fact("a", "board", { ref: "HAR-7" })] },
    { id: "b", name: "Duuni", role: "Tech Lead", way: "finisher", personality: "", facts: [fact("b", "admitted")] },
  ];
  it("takes one line per Weemuu, in order", () => {
    const got = checkLines({ lines: [{ weemuu: "Nuvi", text: "I made HAR-7, the library. The menu's reds are brighter on purpose." }, { weemuu: "Duuni", text: "I was wrong about the forest API. It's in the first repo." }] }, speakers);
    expect(got?.map((l) => [l.agentId, l.ref, l.plain])).toEqual([
      ["a", "HAR-7", false],
      ["b", null, false],
    ]);
  });
  it("refuses a missing Weemuu, a wrong name or a list", () => {
    expect(checkLines({ lines: [{ weemuu: "Nuvi", text: "I made HAR-7, the library." }] }, speakers)).toBeNull();
    expect(checkLines({ lines: [{ weemuu: "Kooti", text: "I made HAR-7, the library." }, { weemuu: "Duuni", text: "Something true here." }] }, speakers)).toBeNull();
    expect(checkLines({ lines: [{ weemuu: "Nuvi", text: "- one\n- two" }, { weemuu: "Duuni", text: "Something true here." }] }, speakers)).toBeNull();
    expect(checkLines("not json", speakers)).toBeNull();
  });
  it("cuts a long line to 280", () => {
    const got = checkLines({ lines: [{ weemuu: "Nuvi", text: "I made the library. ".repeat(30) }, { weemuu: "Duuni", text: "Fine." + " ok".repeat(3) }] }, speakers);
    expect(got?.[0]?.text.length).toBeLessThanOrEqual(MAX_LINE);
  });
  it("the prompt marks facts as data and names each Weemuu's way", () => {
    const p = coffeePrompt(speakers);
    expect(p).toContain("<<<FACTS");
    expect(p).toContain("Explorer");
    expect(p).toContain('"weemuu": "Duuni"');
  });
});

describe("the conversation starter", () => {
  it("is small talk: a short question and 3–4 chips; a question about the work is refused", () => {
    expect(checkStarter({ question: "Rain or sun for a Thursday walk?", chips: ["Rain", "Sun", "Neither"] })).toEqual({ question: "Rain or sun for a Thursday walk?", chips: ["Rain", "Sun", "Neither"] });
    // The first real one on photon (3 Dec).
    expect(checkStarter({ question: "Which earnest.io piece would you like me to give a fresh look first?", chips: ["The map", "Layers", "Something else"] })).toBeNull();
    expect(checkStarter({ question: "What should we build next?", chips: ["A", "B", "C"] })).toBeNull();
    expect(checkStarter({ question: "Coffee or tea?", chips: ["Coffee", "Tea"] })).toBeNull();
    expect(checkStarter({ question: "No question mark", chips: ["A", "B", "C"] })).toBeNull();
  });
});

describe("the surprises' facts", () => {
  it("a palette from the sky: the sky, a light and a deep shade, a warm accent", () => {
    const p = paletteFrom("#8A949B")!;
    expect(p).toHaveLength(4);
    expect(p[0]).toBe("#8a949b");
    expect(p.every((c) => /^#[0-9a-f]{6}$/.test(c))).toBe(true);
    expect(paletteFrom("grey")).toBeNull();
  });
  it("an anniversary is the same day a whole year or more ago", () => {
    expect(anniversaryOf([{ name: "earnest.io", date: "2022-12-03T09:00:00Z" }], "2026-12-03")).toEqual({ name: "earnest.io", years: 4 });
    expect(anniversaryOf([{ name: "new", date: "2026-12-03T09:00:00Z" }], "2026-12-03")).toBeNull();
    expect(anniversaryOf([{ name: "x", date: "2022-12-04" }], "2026-12-03")).toBeNull();
  });
  it("a winter runs from July", () => {
    expect(seasonStart("2026-12-03")).toBe("2026-07-01");
    expect(seasonStart("2027-02-10")).toBe("2026-07-01");
  });
});

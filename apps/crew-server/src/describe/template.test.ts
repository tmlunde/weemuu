// The description's template: the model's answer is kept only when it follows it exactly.
import { describe, expect, it } from "vitest";
import { factIds, jsonOf, LIMITS, promptInput, readDescription, SYSTEM, type Facts } from "./template.ts";

export const FACTS: Facts = {
  project: { id: "cashbook", name: "Cashbook", about: null, brand: "earnest.io" },
  readme: null,
  repos: [{ id: "r1", repo: "example-org/cashbook", url: "https://github.com/example-org/cashbook", branch: "main" }],
  servers: [{ id: "s1", label: "203.0.113.174", runs: ["gfs-cloud-api", "gfs-fetcher"] }],
  sites: [{ id: "w1", url: "https://cashbook.earnest.io" }],
  parts: [{ kind: "service", title: "gfs-cloud-api", about: "GFS Cloud Profile API" }],
  apis: [{ id: "a1", title: "GFS Cloud Profile API", repo: "example-org/cashbook", file: "api/service.py", docs: { url: "https://cashbook.earnest.io/docs", from: "code" }, docsPath: "/docs" }],
  databases: [],
  read: { at: "2026-11-30T09:55:00.000Z", files: 4 },
};

const GOOD = {
  what: "Cashbook tells you how cloudy the sky will be. It looks at clouds high and low.",
  who: "It helps photographers plan when to go out and take pictures.",
  how: ["It fetches weather data from a big weather model.", "It sorts the clouds into kinds.", "It answers questions about any place on Earth."],
  parts: { r1: "The code for all of it.", a1: "Answers questions about clouds.", w1: "Where the answers live on the web." },
  words: [{ word: "API", means: "A door other programs knock on to ask for things." }],
};

describe("readDescription", () => {
  it("keeps an answer that follows the template", () => {
    const r = readDescription(GOOD, FACTS);
    expect(r).toEqual({ ok: true, text: GOOD });
  });

  it("reads the JSON bare or in a fenced block", () => {
    expect(jsonOf(`Here:\n\`\`\`json\n${JSON.stringify(GOOD)}\n\`\`\``)).toEqual(GOOD);
    expect(jsonOf(JSON.stringify(GOOD))).toEqual(GOOD);
    expect(jsonOf("no json here")).toBeNull();
  });

  it.each([
    ["a field outside the template", { ...GOOD, extra: "x" }, /outside the template/],
    ["no what", { ...GOOD, what: undefined }, /what is missing/],
    ["an empty who", { ...GOOD, who: "  " }, /who is empty/],
    ["a long what", { ...GOOD, what: "Cashbook is big. ".repeat(20) }, /too long/],
    ["three sentences in what", { ...GOOD, what: "One. Two. Three." }, /more than two sentences/],
    ["a long sentence", { ...GOOD, who: "It helps all the people who like to take pictures of the sky and the sun and the moon and the stars at night." }, /over 22 words/],
    ["no steps", { ...GOOD, how: [] }, /1 to 3 steps/],
    ["four steps", { ...GOOD, how: ["a", "b", "c", "d"] }, /1 to 3 steps/],
    ["a link", { ...GOOD, what: "See https://cashbook.earnest.io for more." }, /has a link/],
    ["markdown", { ...GOOD, who: "**Photographers**." }, /markdown/],
    ["a line break", { ...GOOD, who: "Photographers.\nAnd others." }, /line break/],
    ["a part that isn't in the facts", { ...GOOD, parts: { d9: "A database." } }, /d9, which isn't in the facts/],
    ["four words", { ...GOOD, words: [1, 2, 3, 4].map((i) => ({ word: `w${i}`, means: "x." })) }, /0 to 3 entries/],
    ["a word with more fields", { ...GOOD, words: [{ word: "API", means: "A door.", link: "x" }] }, /isn't \{word, means\}/],
    ["not an object", ["what"], /not a JSON object/],
  ])("refuses %s", (_name, raw, why) => {
    const r = readDescription(raw, FACTS);
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.why).toMatch(why);
  });

  it("allows a project name with a dot, which isn't a link", () => {
    expect(readDescription({ ...GOOD, what: "Cashbook is part of earnest.io." }, FACTS).ok).toBe(true);
  });
});

describe("the prompt", () => {
  it("gives the model ids and words, and says what it may name", () => {
    const input = JSON.parse(promptInput(FACTS)) as Record<string, unknown>;
    expect(input.apis).toEqual([{ id: "a1", title: "GFS Cloud Profile API", repo: "example-org/cashbook", docs: "found" }]);
    expect(input.repos).toEqual([{ id: "r1", repo: "example-org/cashbook" }]);
    expect([...factIds(FACTS)].sort()).toEqual(["a1", "r1", "s1", "w1"]);
    expect(SYSTEM).toContain("Not found yet.");
    expect(SYSTEM).toContain(`at most ${LIMITS.what} characters`);
  });
});

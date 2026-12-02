// The 50 sentences (plan "@ mentions", step 1): tests/fixtures/names-sentences.json. Runs in
// `pnpm test`, so CI runs it. A new false alarm the owner sees becomes a sentence there.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildIndex, findNames, type NameEntry } from "./names-find.ts";

type Sentence = { lang: "en" | "no"; text: string; names: Record<string, string[]>; maybes?: string[]; guesses?: Record<string, string[]>; unknown?: string[] };
const fixture = JSON.parse(readFileSync(new URL("../../../tests/fixtures/names-sentences.json", import.meta.url), "utf8")) as { keys: string[]; entries: NameEntry[]; sentences: Sentence[] };
const ix = buildIndex(fixture.entries, fixture.keys);

describe("the 50 sentences", () => {
  it("has 25 in each language", () => {
    expect(fixture.sentences.filter((s) => s.lang === "no")).toHaveLength(25);
    expect(fixture.sentences.filter((s) => s.lang === "en")).toHaveLength(25);
  });
  it.each(fixture.sentences.map((s) => [s.text, s] as const))("%s", (_, s) => {
    const found = findNames(s.text, ix);
    const of = (type: string) => Object.fromEntries(found.filter((f) => f.type === type).map((f) => [f.said, "ids" in f ? [...f.ids].sort() : []]));
    expect(of("name")).toEqual(Object.fromEntries(Object.entries(s.names).map(([k, v]) => [k, [...v].sort()])));
    expect(Object.keys(of("maybe"))).toEqual(s.maybes ?? []);
    expect(of("guess")).toEqual(Object.fromEntries(Object.entries(s.guesses ?? {}).map(([k, v]) => [k, [...v].sort()])));
    expect(Object.keys(of("unknown"))).toEqual(s.unknown ?? []);
    for (const f of found) expect(s.text.slice(f.start, f.end)).toBe(f.said);
  });
});

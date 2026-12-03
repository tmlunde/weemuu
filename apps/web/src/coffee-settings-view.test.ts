import { describe, expect, it } from "vitest";
import { isCoffeePage, laterWords, placeLine, saveError, stillSuggested, TOPIC_WORDS, type CoffeePage } from "./coffee-settings-view.ts";

const page = (over: Partial<CoffeePage["settings"]> = {}, suggested = ["Aquaculture", "Weather and maps"]): CoffeePage => ({
  settings: { topics: { done: true, outside: true, city: true, starter: true }, city: null, industries: [], sources: [], chattiness: "morning", ...over },
  suggested,
});

describe("isCoffeePage", () => {
  it("takes the server's shape", () => {
    expect(isCoffeePage(page())).toBe(true);
    expect(isCoffeePage(page({ city: { name: "Bergen", lat: 60.39, lon: 5.32 }, sources: [{ url: "https://yr.no/", host: "yr.no" }] }))).toBe(true);
  });
  it("refuses anything else", () => {
    expect(isCoffeePage(null)).toBe(false);
    expect(isCoffeePage({ ...page(), suggested: [1] })).toBe(false);
    expect(isCoffeePage(page({ chattiness: "loud" as never }))).toBe(false);
    expect(isCoffeePage(page({ topics: { done: true } as never }))).toBe(false);
    expect(isCoffeePage(page({ city: { name: "Oslo", lat: "59" as never, lon: null } }))).toBe(false);
  });
});

describe("words", () => {
  it("Your city starts once earnest.io is connected and the city placed", () => {
    const city = TOPIC_WORDS.find((t) => t.id === "city")!;
    expect(laterWords(page(), city)).toMatch(/^Starts once earnest\.io is connected/);
    expect(laterWords({ ...page({ city: { name: "Bergen", lat: null, lon: null } }), weather: { connected: true } }, city)).toMatch(/^Starts once/);
    expect(laterWords({ ...page({ city: { name: "Bergen", lat: 60.39, lon: 5.32 } }), weather: { connected: true } }, city)).toBeNull();
  });
  it("says where the city is", () => {
    expect(placeLine(null)).toBe("No city yet.");
    expect(placeLine({ name: "Bergen", lat: 60.39, lon: 5.32 })).toBe("Placed at 60.39, 5.32, to about a kilometre.");
    expect(placeLine({ name: "Bergen", lat: null, lon: null })).toMatch(/^Not placed yet/);
  });
  it("suggests only what isn't picked", () => {
    expect(stillSuggested(page({ industries: ["aquaculture"] }))).toEqual(["Weather and maps"]);
  });
  it("says what went wrong, and that nothing changed", () => {
    expect(saveError(400, { field: "sources" })).toMatch(/web address.*Nothing changed\.$/);
    expect(saveError(500, null)).toBe("Weemuu couldn't save it right now. Nothing changed.");
  });
});

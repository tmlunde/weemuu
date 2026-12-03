// What they may bring up (C2), pure: the defaults, each field's check, sources, the industries
// suggested from projects, and when the machine speaks (coffee.ts machineState).
import { describe, expect, it } from "vitest";
import { machineState } from "./coffee.ts";
import { applySettings, COFFEE_DEFAULTS, CoffeeError, settingsOf, sourceOf, suggestIndustries } from "./coffee-settings.ts";

describe("settingsOf", () => {
  it("is the defaults for nothing saved, and keeps only what it knows", () => {
    expect(settingsOf({})).toEqual(COFFEE_DEFAULTS);
    expect(settingsOf(undefined)).toEqual(COFFEE_DEFAULTS);
    expect(settingsOf({ topics: { outside: false, nope: true }, chattiness: "loud", industries: ["Aquaculture", 3] })).toEqual({ ...COFFEE_DEFAULTS, topics: { ...COFFEE_DEFAULTS.topics, outside: false }, industries: ["Aquaculture"] });
  });
});

describe("applySettings", () => {
  const cur = COFFEE_DEFAULTS;
  const bad = (body: Record<string, unknown>, field: string) => {
    try {
      applySettings(cur, body);
    } catch (e) {
      expect(e).toBeInstanceOf(CoffeeError);
      expect((e as CoffeeError).field).toBe(field);
      return;
    }
    throw new Error("no error");
  };
  it("changes only what is sent", () => {
    const next = applySettings(cur, { topics: { starter: false }, chattiness: "few" });
    expect(next.topics).toEqual({ done: true, outside: true, city: true, starter: false });
    expect(next.chattiness).toBe("few");
    expect(next.sources).toEqual([]);
  });
  it("keeps a city's place to two decimals, about a kilometre", () => {
    expect(applySettings(cur, { city: { name: "  Bergen ", lat: 60.39299, lon: 5.32415 } }).city).toEqual({ name: "Bergen", lat: 60.39, lon: 5.32 });
    expect(applySettings(cur, { city: { name: "Bergen" } }).city).toEqual({ name: "Bergen", lat: null, lon: null });
    expect(applySettings({ ...cur, city: { name: "Oslo", lat: 59.91, lon: 10.75 } }, { city: null }).city).toBeNull();
  });
  it("tidies industries and sources, without repeats", () => {
    const next = applySettings(cur, { industries: ["Aquaculture", "aquaculture", "Weather and maps"], sources: ["fishfarmingexpert.com", { url: "https://www.yr.no/nb" }, "https://fishfarmingexpert.com/"] });
    expect(next.industries).toEqual(["Aquaculture", "Weather and maps"]);
    expect(next.sources).toEqual([
      { url: "https://fishfarmingexpert.com/", host: "fishfarmingexpert.com" },
      { url: "https://www.yr.no/nb", host: "yr.no" },
    ]);
  });
  it("names the field that is off", () => {
    bad({}, "body");
    bad({ topics: { weather: true } }, "topics");
    bad({ topics: { done: "yes" } }, "topics");
    bad({ city: { name: "" } }, "city");
    bad({ city: { name: "Oslo", lat: 59.9 } }, "city");
    bad({ city: { name: "Oslo", lat: 95, lon: 10 } }, "city");
    bad({ industries: Array.from({ length: 7 }, (_, i) => `I${i}`) }, "industries");
    bad({ sources: ["javascript:alert(1)"] }, "sources");
    bad({ chattiness: "always" }, "chattiness");
  });
});

describe("sourceOf", () => {
  it("takes web addresses only, no passwords inside", () => {
    expect(sourceOf("yr.no")).toEqual({ url: "https://yr.no/", host: "yr.no" });
    expect(sourceOf("ftp://example.com")).toBeNull();
    expect(sourceOf("https://user:pw@example.com")).toBeNull();
    expect(sourceOf("localhost")).toBeNull();
    expect(sourceOf("x".repeat(301))).toBeNull();
  });
});

describe("suggestIndustries", () => {
  it("reads the projects' words", () => {
    expect(suggestIndustries(["Photon lens model", "earnest.io Weather", "Ember Grill: menu and bookings"])).toEqual(["Aquaculture", "Weather and maps", "Food and restaurants", "Photography"]);
    expect(suggestIndustries([])).toEqual([]);
  });
});

describe("machineState: when the machine speaks", () => {
  const zone = "Europe/Oslo";
  // Oslo is UTC+1 in December.
  const at = (iso: string) => Date.parse(iso);
  const base = { zone, start: 8, end: 17, settings: COFFEE_DEFAULTS };
  it("a work-day morning, from an hour before the owner's hours", () => {
    expect(machineState({ ...base, t: at("2026-12-03T06:00:00Z") })).toEqual({ today: "2026-12-03", open: true, due: ["morning"], since: "2026-12-02" });
    expect(machineState({ ...base, t: at("2026-12-03T05:30:00Z") }).open).toBe(false);
  });
  it("never after the owner's hours or on a weekend", () => {
    expect(machineState({ ...base, t: at("2026-12-03T16:00:00Z") }).open).toBe(false);
    expect(machineState({ ...base, t: at("2026-12-05T09:00:00Z") }).open).toBe(false);
  });
  it("Monday's morning reads from Friday", () => {
    expect(machineState({ ...base, t: at("2026-12-07T08:00:00Z") }).since).toBe("2026-12-04");
  });
  it("off, or the team's work off: closed", () => {
    expect(machineState({ ...base, settings: { ...COFFEE_DEFAULTS, chattiness: "off" }, t: at("2026-12-03T08:00:00Z") }).open).toBe(false);
    expect(machineState({ ...base, settings: { ...COFFEE_DEFAULTS, topics: { ...COFFEE_DEFAULTS.topics, done: false } }, t: at("2026-12-03T08:00:00Z") }).open).toBe(false);
  });
  it("a few times a day: one more after lunch", () => {
    const few = { ...COFFEE_DEFAULTS, chattiness: "few" as const };
    expect(machineState({ ...base, settings: few, t: at("2026-12-03T11:00:00Z") }).due).toEqual(["morning"]);
    expect(machineState({ ...base, settings: few, t: at("2026-12-03T12:30:00Z") }).due).toEqual(["morning", "afternoon"]);
  });
  it("an early start: not before 05:00", () => {
    expect(machineState({ ...base, start: 4, t: at("2026-12-03T03:30:00Z") }).open).toBe(false);
    expect(machineState({ ...base, start: 4, t: at("2026-12-03T04:00:00Z") }).open).toBe(true);
  });
});

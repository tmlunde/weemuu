import { describe, expect, it } from "vitest";
import { atTheMachine, coffeeOf, counterOf, dateLine, inWords, isSomethingElse, starterWho, lineLink, weatherOf, weatherWords, whenOf, paletteOf } from "./coffee-view.ts";

const line = (over: Record<string, unknown> = {}) => ({ agentId: "a1", name: "Nuvi", role: "Designer", text: "I finished the library.", at: "2026-12-02T20:10:00.000Z", ref: "HAR-7", projectId: "p", plain: false, ...over });

describe("coffeeOf", () => {
  it("reads the day and its lines", () => {
    expect(coffeeOf({ day: "2026-12-03", lines: [line()] })).toEqual({ day: "2026-12-03", lines: [{ agentId: "a1", name: "Nuvi", role: "Designer", text: "I finished the library.", at: "2026-12-02T20:10:00.000Z", ref: "HAR-7" }], starter: null });
  });
  it("is null on a quiet day or a strange shape", () => {
    expect(coffeeOf(null)).toBeNull();
    expect(coffeeOf({ day: "today", lines: [line()] })).toBeNull();
    expect(coffeeOf({ day: "2026-12-03", lines: [] })).toBeNull();
    expect(coffeeOf({ day: "2026-12-03", lines: [line({ text: "" }), line({ name: 4 })] })).toBeNull();
  });
  it("drops a bad ref, keeps at most three lines, and refuses text over 280", () => {
    const c = coffeeOf({ day: "2026-12-03", lines: [line({ ref: "javascript:x" }), line({ text: "x".repeat(281) }), line({ name: "Duuni" }), line({ name: "Kooti" }), line({ name: "Olli" })] });
    expect(c?.lines.map((l) => [l.name, l.ref])).toEqual([
      ["Nuvi", null],
      ["Duuni", "HAR-7"],
      ["Kooti", "HAR-7"],
    ]);
  });
});

describe("words", () => {
  it("says who is at the machine", () => {
    expect(atTheMachine(null)).toBe("");
    expect(atTheMachine(coffeeOf({ day: "2026-12-03", lines: [line()] }))).toBe("Nuvi is at the coffee machine.");
    expect(atTheMachine(coffeeOf({ day: "2026-12-03", lines: [line(), line({ name: "Duuni" }), line()] }))).toBe("Nuvi and Duuni are at the coffee machine.");
    expect(atTheMachine(coffeeOf({ day: "2026-12-03", lines: [line(), line({ name: "Duuni" })] }))).toBe("Nuvi and Duuni are at the coffee machine.");
  });
  it("dates the morning", () => {
    expect(dateLine(new Date(2026, 11, 3, 8))).toBe("Thursday 3 December");
  });
  it("says when, by the browser's clock", () => {
    const now = new Date(2026, 11, 3, 8, 0);
    expect(whenOf(new Date(2026, 11, 2, 21, 5).toISOString(), now)).toBe("last night");
    expect(whenOf(new Date(2026, 11, 2, 14, 0).toISOString(), now)).toBe("yesterday");
    expect(whenOf(new Date(2026, 11, 3, 7, 10).toISOString(), now)).toBe("07:10");
    expect(whenOf(new Date(2026, 11, 1, 14, 0).toISOString(), now)).toBe("earlier");
  });
  it("links a line to its task or board", () => {
    expect(lineLink({ agentId: "a", name: "N", role: "", text: "t", at: "", ref: "HAR-7" })).toEqual({ label: "Open HAR-7", href: "/n.html?HAR-7" });
    expect(lineLink({ agentId: "a", name: "N", role: "", text: "t", at: "", ref: null })).toBeNull();
  });
});

describe("the weather on the date line", () => {
  const w = { city: "Bergen", tempC: 6.4, precip: "rain", fog: false, wind: "breezy", label: "Grey day", sky: { color: "#8a949b", sunElevation: 6 }, at: "2026-12-03T09:00:00Z" };
  it("reads the server's shape, and nothing else", () => {
    expect(weatherOf(w)).toEqual({ city: "Bergen", tempC: 6, precip: "rain", fog: false, wind: "breezy", label: "Grey day", sky: { color: "#8a949b", sunElevation: 6 } });
    expect(weatherOf(null)).toBeNull();
    expect(weatherOf({ ...w, city: "" })).toBeNull();
    expect(weatherOf({ ...w, sky: { color: "red", sunElevation: 1 } })?.sky).toBeNull();
  });
  it("says it in a few words", () => {
    expect(weatherWords(weatherOf(w)!)).toBe("Bergen, 6° and rain");
    expect(weatherWords(weatherOf({ ...w, tempC: -3, precip: "snow" })!)).toBe("Bergen, −3° and snow");
    expect(weatherWords(weatherOf({ ...w, precip: null, fog: true })!)).toBe("Bergen, 6° and fog");
    expect(weatherWords(weatherOf({ ...w, precip: null })!)).toBe("Bergen, 6° and a breeze");
    expect(weatherWords(weatherOf({ ...w, tempC: null, label: "Golden hour" })!)).toBe("Bergen, golden hour");
  });
});

describe("the counter on a quiet morning", () => {
  it("the team, Bob aside, at most four", () => {
    const team = ["Duuni", "Bob", "Nuvi", "Kooti", "Olli", "Feeni"].map((name) => ({ name }));
    expect(counterOf(team).map((m) => m.name)).toEqual(["Duuni", "Nuvi", "Kooti", "Olli"]);
  });
  it("says who is in", () => {
    expect(inWords([])).toBe("");
    expect(inWords(["Duuni"])).toBe("Duuni is in.");
    expect(inWords(["Duuni", "Nuvi", "Kooti"])).toBe("Duuni, Nuvi and Kooti are in.");
  });
});

describe("the conversation starter", () => {
  const st = { agentId: "k", name: "Kooti", role: "Tester", question: "If earnest.io could keep only one map layer, which one?", chips: ["Clouds", "Atlas", "Waves", "Something else"], quietDays: 9 };
  it("comes with the day, even without lines", () => {
    expect(coffeeOf({ day: "2026-12-03", lines: [], starter: st })).toEqual({ day: "2026-12-03", lines: [], starter: st });
    expect(coffeeOf({ day: "2026-12-03", lines: [], starter: { ...st, chips: ["one"] } })).toBeNull();
  });
  it("says who asks and how long it's been", () => {
    expect(starterWho(st)).toBe("Kooti · Tester · you two haven't talked for 9 days");
    expect(starterWho({ ...st, quietDays: null })).toBe("Kooti · Tester · you two haven't talked yet");
    expect(starterWho({ ...st, quietDays: 1 })).toBe("Kooti · Tester");
    expect(isSomethingElse("Something else")).toBe(true);
    expect(isSomethingElse("Clouds")).toBe(false);
  });
});

describe("a palette (coffee C6)", () => {
  it("2 to 6 colours of #rrggbb, lower case; anything else is no palette", () => {
    expect(paletteOf(["#8A949B", "#c9ced1"])).toEqual(["#8a949b", "#c9ced1"]);
    expect(paletteOf(["#8a949b"])).toBeNull();
    expect(paletteOf(["red", "blue"])).toBeNull();
    expect(paletteOf(["#000000", "#000000", "#000000", "#000000", "#000000", "#000000", "#000000"])).toBeNull();
  });
});


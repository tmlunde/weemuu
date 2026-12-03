import { describe, expect, it } from "vitest";
import { arrivals, lightOf, momentsOf, quietWords, roomOf, script, typingMs, windowWeather, windowWords, type RoomMember } from "./coffee-room-view.ts";

const member = (over: Partial<RoomMember> = {}): RoomMember => ({ id: "a", name: "Duuni", role: "Tech Lead", way: "finisher", asleep: false, arrivedAt: null, ...over });
const weather = { city: "Bergen", tempC: 6, precip: "rain", fog: false, wind: "breezy", label: "Grey day", sky: { color: "#8a949b", sunElevation: 6 } };

describe("roomOf", () => {
  it("reads the server's shape", () => {
    const r = roomOf({ day: "2026-12-03", open: true, team: [member(), { id: "b", name: "Bob", role: "Engineer", way: "maker", asleep: true, arrivedAt: null }, { id: 3 }], coffee: null, weather });
    expect(r?.team.map((m) => m.name)).toEqual(["Duuni", "Bob"]);
    expect(r?.weather?.city).toBe("Bergen");
    expect(roomOf(null)).toBeNull();
    expect(roomOf({ day: "x", team: [] })).toBeNull();
  });
});

describe("the light and the window", () => {
  it("follows the sun when earnest.io gave it, else the clock", () => {
    expect([-20, -3, 5, 25].map((e) => lightOf(e, 8))).toEqual(["dark", "dawn", "golden", "day"]);
    expect(lightOf(-3, 16)).toBe("dusk");
    expect([5, 7, 12, 18, 22].map((h) => lightOf(null, h))).toEqual(["dark", "dawn", "day", "dusk", "dark"]);
  });
  it("shows rain, snow, fog, sun or nothing", () => {
    expect(windowWeather(weather, "day")).toBe("rain");
    expect(windowWeather({ ...weather, precip: "sleet" }, "day")).toBe("snow");
    expect(windowWeather({ ...weather, precip: null, fog: true }, "day")).toBe("fog");
    expect(windowWeather({ ...weather, precip: null }, "golden")).toBe("sun");
    expect(windowWeather({ ...weather, precip: null }, "dark")).toBe("plain");
    expect(windowWeather(null, "day")).toBe("plain");
  });
  it("says what the window shows", () => {
    expect(windowWords(weather, "dawn")).toEqual({ pill: "Bergen, 6° and rain", label: "The window: first light, fine rain" });
    expect(windowWords(null, "day")).toEqual({ pill: null, label: "The window: daylight" });
  });
});

describe("arrivals", () => {
  const team = [member({ id: "n", name: "Nuvi", way: "explorer" }), member({ id: "b", name: "Bob", way: "maker", asleep: true }), member({ id: "k", name: "Kooti", way: "skeptic" }), member({ id: "d", name: "Duuni" })];
  it("the finisher first, the skeptic already there, the explorer drifting in; Bob in the corner", () => {
    const a = arrivals(team, false);
    expect(a.counter.map((m) => [m.name, m.delay])).toEqual([
      ["Duuni", 0],
      ["Kooti", 700],
      ["Nuvi", 2600],
    ]);
    expect(a.corner.map((m) => m.name)).toEqual(["Bob"]);
  });
  it("whoever worked first today comes in first", () => {
    const a = arrivals([...team.slice(0, 3), member({ id: "d", name: "Duuni" })].map((m) => (m.name === "Nuvi" ? { ...m, arrivedAt: "2026-12-03T05:00:00Z" } : m)), false);
    expect(a.counter[0]!.name).toBe("Nuvi");
  });
  it("reduced motion: all in at once; at most four at the counter", () => {
    expect(arrivals(team, true).counter.every((m) => m.delay === 0)).toBe(true);
    const many = Array.from({ length: 6 }, (_, i) => member({ id: `m${i}`, name: `M${i}`, way: null }));
    expect(arrivals(many, false).counter).toHaveLength(4);
  });
});

describe("what's said, and when", () => {
  const lines = [
    { agentId: "d", name: "Duuni", text: "Quiet night on all three servers." },
    { agentId: "n", name: "Nuvi", text: "The sky's grey today. I'm stealing it." },
  ];
  it("typing in proportion to the line, then a pause before the next voice", () => {
    const s = script(lines, 3000, false);
    expect(s[0]).toMatchObject({ typeAt: 3900, sayAt: 3900 + typingMs(lines[0]!.text) });
    expect(s[1]!.typeAt).toBe(s[0]!.sayAt + 1400);
    expect(typingMs("hi")).toBe(700);
    expect(typingMs("x".repeat(500))).toBe(2600);
  });
  it("reduced motion: all at once", () => {
    expect(script(lines, 3000, true).map((l) => l.sayAt)).toEqual([0, 0]);
  });
  it("a quiet room says why", () => {
    expect(quietWords({ day: "d", open: true, team: [], coffee: null, weather: null, palette: null })).toMatch(/^Nothing said yet/);
    expect(quietWords({ day: "d", open: false, team: [], coffee: null, weather: null, palette: null })).toMatch(/within your hours/);
  });
});

describe("talking in the room", () => {
  it("plays each new message once, as a line, a face, a pass or a quiet note; the owner's lines and stops are skipped", () => {
    const seen = new Set<string>(["o1"]);
    const nuvi = { id: "nuvi", name: "Nuvi" };
    const msgs = [
      { id: "o1", author: "owner", kind: "text", text: "Rainy here.", agent: null },
      { id: "a1", author: "agent", kind: "text", text: "Good day for fast tiles.", agent: { id: "duuni", name: "Duuni" } },
      { id: "a2", author: "agent", kind: "reaction", text: "surprised", agent: nuvi },
      { id: "a3", author: "agent", kind: "pass", text: "", agent: nuvi },
      { id: "s1", author: "weemuu", kind: "stop", text: "failed", agent: null },
      { id: "n1", author: "weemuu", kind: "note", text: "They rest now.", agent: null },
    ];
    expect(momentsOf(msgs, seen)).toEqual([
      { kind: "line", agentId: "duuni", name: "Duuni", text: "Good day for fast tiles." },
      { kind: "face", agentId: "nuvi", name: "Nuvi", state: "surprised", words: "Nuvi looks surprised" },
      { kind: "pass", agentId: "nuvi", name: "Nuvi", words: "Nuvi passes, and sips" },
      { kind: "note", text: "They rest now." },
    ]);
    expect(momentsOf(msgs, seen)).toEqual([]);
  });
});

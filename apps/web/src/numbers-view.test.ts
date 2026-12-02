import { describe, expect, it } from "vitest";
import { agentWords, bars, cardWords, cultureValue, dayOne, fmt, headline, hoursText, isAgentNumbers, isCompanyOverview, isOwnerSettings, isWeekView, oneWayBars, qualityHeld, ratio, settle, teamValue, weekWords, type AgentNumbers, type CompanyOverview, type WeekView } from "./numbers-view.ts";

const base: CompanyOverview = {
  ready: true,
  shippedEver: 30,
  firstShipped: [],
  onIt: null,
  headline: { asks: 16, shipped: 10, before: { asks: 24, shipped: 10 } },
  weeks: [
    { asks: 29, shipped: 10 },
    { asks: 26, shipped: 10 },
    { asks: 24, shipped: 10 },
    { asks: 20, shipped: 10 },
    { asks: 18, shipped: 10 },
    { asks: 16, shipped: 10 },
  ],
  guards: [
    { id: "sent_back", now: { n: 1, of: 10 }, before: { n: 1, of: 9 }, tripped: false },
    { id: "fix_ups", now: { n: 0, of: 8 }, before: { n: 0, of: 7 }, tripped: false },
    { id: "after_hours", now: { n: 1, of: 16 }, before: { n: 2, of: 24 }, tripped: false },
  ],
  noticed: null,
  culture: ["learning", "results"],
  team: [{ id: "a", name: "Duuni", role: "Tech Lead", way: "finisher" }],
  week: { shipped: 7 },
};

describe("isCompanyOverview", () => {
  it("takes the server's shape, and both cards", () => {
    expect(isCompanyOverview(base)).toBe(true);
    expect(isCompanyOverview({ ...base, noticed: { key: "sent_back:2026-11-30", kind: "guard", guard: "sent_back", now: { n: 4, of: 10 }, before: { n: 1, of: 9 }, skeptic: false } })).toBe(true);
    expect(isCompanyOverview({ ...base, noticed: { key: "one_way:2026-11-30", kind: "one_way", way: "explorer", size: 3, ideas: { now: 31, before: 13 }, shipped: { now: 3, before: 11 } } })).toBe(true);
  });
  it("refuses a broken one", () => {
    expect(isCompanyOverview(null)).toBe(false);
    expect(isCompanyOverview({ ...base, weeks: [{ asks: -1, shipped: 0 }] })).toBe(false);
    expect(isCompanyOverview({ ...base, guards: [{ id: "x", now: { n: 0, of: 0 }, before: { n: 0, of: 0 }, tripped: false }] })).toBe(false);
    expect(isCompanyOverview({ ...base, noticed: { kind: "guard" } })).toBe(false);
    expect(isCompanyOverview({ ...base, team: [{ id: "a", name: "D", role: "R", way: "wizard" }] })).toBe(false);
  });
});

describe("the headline", () => {
  it("counts from the four weeks before", () => {
    expect(headline(base)).toEqual({ h1: "The team needed you 1.6 times per thing it shipped.", sub: "Down from 2.4 the four weeks before.", value: 1.6, from: 2.4 });
    expect(headline({ headline: { asks: 43, shipped: 10, before: { asks: 21, shipped: 10 } } }).sub).toBe("Up from 2.1 the four weeks before.");
    expect(headline({ headline: { asks: 10, shipped: 10, before: { asks: 10, shipped: 10 } } }).h1).toBe("The team needed you once per thing it shipped.");
    expect(headline({ headline: { asks: 10, shipped: 10, before: { asks: 10, shipped: 10 } } }).sub).toBe("The same as the four weeks before.");
  });
  it("says it plainly with nothing before, nothing shipped, or no asks", () => {
    expect(headline({ headline: { asks: 6, shipped: 3, before: { asks: 0, shipped: 0 } } })).toMatchObject({ h1: "The team needed you 2 times per thing it shipped.", sub: "3 shipped in the last four weeks.", from: null });
    expect(headline({ headline: { asks: 4, shipped: 0, before: { asks: 2, shipped: 2 } } })).toEqual({ h1: "Nothing shipped in the last four weeks.", sub: "The team needed you 4 times.", value: null, from: null });
    expect(headline({ headline: { asks: 0, shipped: 3, before: { asks: 0, shipped: 0 } } }).h1).toBe("The team shipped without needing you.");
  });
  it("formats with one decimal at most", () => {
    expect([fmt(1.6), fmt(2), fmt(0.25), fmt(4.333)]).toEqual(["1.6", "2", "0.3", "4.3"]);
    expect(ratio({ asks: 3, shipped: 0 })).toBeNull();
  });
});

describe("bars", () => {
  it("scale to the tallest, label the last, and say the trend", () => {
    const b = bars(base.weeks);
    expect(b.heights[0]).toBe(1);
    expect(b.heights[5]).toBeCloseTo(16 / 29);
    expect(b.label).toBe("1.6");
    expect(b.aria).toBe("Six weeks, falling from 2.9 to 1.6.");
  });
  it("leave a week with nothing shipped empty", () => {
    const b = bars([{ asks: 2, shipped: 0 }, { asks: 2, shipped: 1 }]);
    expect(b.heights).toEqual([null, 1]);
    expect(b.aria).toBe("Six weeks: too little shipped to draw a trend.");
    expect(bars([{ asks: 1, shipped: 1 }, { asks: 0, shipped: 0 }]).label).toBe("–");
  });
});

describe("quiet when normal", () => {
  it("says Quality held only when ready, nothing tripped and no card", () => {
    expect(qualityHeld(base)).toBe(true);
    expect(qualityHeld({ ...base, ready: false })).toBe(false);
    expect(qualityHeld({ ...base, guards: [{ ...base.guards[0]!, tripped: true }] })).toBe(false);
  });
});

describe("the noticed card", () => {
  it("says the catch after a better headline, with one action", () => {
    const w = cardWords({ key: "k", kind: "guard", guard: "sent_back", now: { n: 4, of: 10 }, before: { n: 1, of: 9 }, skeptic: false }, base);
    expect(w).toEqual({ title: "But 4 of 10 hand-ins came back.", body: "Fewer asks only helps if the work holds. The four weeks before: 1 of 9.", action: { label: "Who's next?", href: "/hire.html", primary: true } });
    expect(cardWords({ key: "k", kind: "guard", guard: "fix_ups", now: { n: 3, of: 8 }, before: { n: 0, of: 7 }, skeptic: true }, { headline: { asks: 30, shipped: 10, before: { asks: 20, shipped: 10 } } })).toMatchObject({ title: "3 of 8 shipped tasks needed a fix.", action: { label: "See the work", href: "/work.html" } });
    expect(cardWords({ key: "k", kind: "guard", guard: "after_hours", now: { n: 5, of: 10 }, before: { n: 0, of: 10 }, skeptic: true }, base).action.href).toBe("#week");
  });
  it("tells an all-one-way month as ideas against shipped", () => {
    const n = { key: "k", kind: "one_way" as const, way: "explorer" as const, size: 3, ideas: { now: 31, before: 13 }, shipped: { now: 3, before: 11 } };
    expect(cardWords(n, base)).toEqual({ title: "31 ideas, 3 shipped.", body: "All Explorers. Grey is the four weeks before: 13 ideas, 11 shipped.", action: { label: "Who's next?", href: "/hire.html", primary: false } });
    expect(oneWayBars(n)).toEqual({ ideas: [1, 13 / 31], shipped: [3 / 31, 11 / 31] });
  });
});

describe("day one", () => {
  it("names who is on the first one and fills the marks as tasks ship", () => {
    const duuni = { id: "d", name: "Duuni", role: "Tech Lead" };
    expect(dayOne({ shippedEver: 0, firstShipped: [], onIt: duuni })).toEqual({
      h1: "Your numbers start after 3 shipped tasks.",
      sub: "Duuni is on the first one.",
      marks: [{ state: "next", who: duuni }, { state: "empty", who: null }, { state: "empty", who: null }],
      aria: "0 of 3 shipped",
    });
    const two = dayOne({ shippedEver: 2, firstShipped: [duuni, null], onIt: null });
    expect(two.sub).toBe("2 of 3 shipped.");
    expect(two.marks.map((m) => m.state)).toEqual(["done", "done", "next"]);
    expect(dayOne({ shippedEver: 0, firstShipped: [], onIt: null }).sub).toBe("Give a Weemuu its first task.");
  });
});

describe("rows", () => {
  it("says the team's one way, or leaves it to the faces", () => {
    expect(teamValue([])).toBe("No one yet");
    expect(teamValue([{ id: "a", name: "A", role: "r", way: "explorer" }, { id: "b", name: "B", role: "r", way: "explorer" }, { id: "c", name: "C", role: "r", way: "explorer" }])).toBe("3 Explorers");
    expect(teamValue(base.team)).toBeNull();
    expect(cultureValue(["learning", "results"], { learning: "Learning", results: "Results" })).toBe("Learning, Results");
    expect(cultureValue([], {})).toBe("Not picked");
  });
});

describe("settle", () => {
  it("runs 0 to 1, fast then slow", () => {
    expect(settle(0)).toBe(0);
    expect(settle(1)).toBe(1);
    expect(settle(0.3)).toBeGreaterThan(0.75);
    expect(settle(0.5)).toBeLessThan(1);
  });
});

describe("Your week", () => {
  const W: WeekView = {
    from: "2026-11-24",
    to: "2026-11-30",
    days: [
      { date: "2026-11-24", inside: 3, outside: 0 },
      { date: "2026-11-25", inside: 2, outside: 0 },
      { date: "2026-11-26", inside: 2, outside: 0 },
      { date: "2026-11-27", inside: 1, outside: 0 },
      { date: "2026-11-28", inside: 2, outside: 0 },
      { date: "2026-11-29", inside: 0, outside: 0 },
      { date: "2026-11-30", inside: 0, outside: 1 },
    ],
    shipped: Array.from({ length: 7 }, (_, i) => ({ ref: `PHS-${i + 1}`, title: "t" })),
    needed: 11,
    outside: 1,
    guard: null,
    hours: { start: 8, end: 17 },
    timeZone: "Europe/Oslo",
  };
  it("checks the shape", () => {
    expect(isWeekView(W)).toBe(true);
    expect(isWeekView({ ...W, days: W.days.slice(1) })).toBe(false);
    expect(isWeekView({ ...W, from: "monday" })).toBe(false);
    expect(isOwnerSettings({ hours: { start: 8, end: 17 }, timeZone: "UTC", timeZoneSaved: false, weekTelegram: true })).toBe(true);
    expect(isOwnerSettings({ hours: { start: 8 }, timeZone: "UTC" })).toBe(false);
  });
  it("says the week in one sentence, a dot per ask, the open one explained", () => {
    const w = weekWords(W);
    expect(w.h1).toBe("7 things shipped. You were needed 11 times.");
    expect(w.sub).toBe("24 to 30 November");
    expect(w.days.map((d) => d.letter).join("")).toBe("TWTFSSM");
    expect(w.days[0]!.dots).toEqual(["in", "in", "in"]);
    expect(w.days[6]!.dots).toEqual(["out"]);
    expect(w.line).toBe("The open dot: Monday. It could have waited.");
    expect(w.held).toBe(true);
    expect(w.aria).toContain("Monday 1, 1 outside your hours");
  });
  it("caps the dots, spans months, and turns a tripped guard into one suggestion", () => {
    const busy = { ...W, from: "2026-11-26", to: "2026-12-02", days: W.days.map((d, i) => (i === 0 ? { ...d, inside: 9 } : d)), outside: 0, guard: { guard: "after_hours" as const, now: { n: 5, of: 10 }, before: { n: 0, of: 10 } } };
    const w = weekWords(busy);
    expect(w.days[0]!.dots).toHaveLength(6);
    expect(w.days[0]!.more).toBe(3);
    expect(w.sub).toBe("26 November to 2 December");
    expect(w.line).toBeNull();
    expect(w.held).toBe(false);
    expect(w.guard).toEqual({ title: "5 of 10 answers came outside your hours this month.", action: { label: "Set your hours", href: "#week-hours" } });
    expect(weekWords({ ...W, needed: 0, shipped: [{ ref: "A-1", title: "x" }] }).h1).toBe("1 thing shipped. You weren't needed.");
    expect(hoursText({ start: 8, end: 17 })).toBe("Mon–Fri 08–17");
  });
});

describe("a Weemuu's numbers", () => {
  const P = (value: number | null, n = 0, of = 0) => ({ value, n, of });
  const base: AgentNumbers = { id: "d", name: "Duuni", role: "Tech Lead", way: "finisher", ready: true, measure: "first_ok", periods: [P(0.5, 2, 4), P(0.6, 3, 5), P(0.6, 3, 5), P(5 / 6, 5, 6)], more: { shipped: 6, sentBack: { n: 1, of: 6 }, asks: 9 } };
  it("checks the shape", () => {
    expect(isAgentNumbers(base)).toBe(true);
    expect(isAgentNumbers({ ...base, periods: base.periods.slice(1) })).toBe(false);
    expect(isAgentNumbers({ ...base, measure: "vibes" })).toBe(false);
  });
  it("says its way's own number against the four weeks before, with four bars", () => {
    const w = agentWords(base);
    expect(w.h1).toBe("5 of 6 plans OK'd the first time.");
    expect(w.sub).toBe("Up from 3 of 5 the four weeks before.");
    expect(w.heights[3]).toBe(1);
    expect(w.value).toBe("5 of 6");
    expect(w.moreValue).toBe("All fine");
    expect(w.more).toEqual(["Shipped in the last four weeks: 6.", "Hand-ins sent back: 1 of 6.", "Times it needed you: 9."]);
  });
  it("words each way's measure", () => {
    expect(agentWords({ ...base, measure: "options", periods: [P(null), P(2), P(2.5, 4, 4), P(3.2, 5, 5)] }).h1).toBe("3.2 options per design pick.");
    expect(agentWords({ ...base, measure: "days", periods: [P(null), P(null), P(4, 3, 3), P(2.5, 4, 4)] })).toMatchObject({ h1: "2.5 days from first run to done.", sub: "Down from 4 the four weeks before." });
    expect(agentWords({ ...base, measure: "checked", periods: [P(null), P(null), P(null), P(0.5, 4, 8)] })).toMatchObject({ h1: "Checked 4 of 8 shipped tasks before hand-in.", sub: "The last four weeks." });
    expect(agentWords({ ...base, measure: "options", periods: [P(null), P(null), P(null), P(null)] }).h1).toBe("No design picks in the last four weeks.");
    expect(agentWords({ ...base, measure: "checked", periods: [P(null), P(null), P(1 / 3, 5, 15), P(1 / 3, 9, 27)] }).sub).toBe("The same share as the four weeks before: 5 of 15.");
  });
  it("waits for 3 shipped tasks, and says when hand-ins came back", () => {
    expect(agentWords({ ...base, ready: false, more: { ...base.more, shipped: 0 } })).toMatchObject({ h1: "Numbers show after 3 shipped tasks.", sub: "Duuni hasn't shipped one yet.", heights: [] });
    expect(agentWords({ ...base, more: { ...base.more, sentBack: { n: 3, of: 6 } } }).moreValue).toBe("3 of 6 came back");
  });
});

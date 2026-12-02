// The trip rule and the week a dismissal holds for (lean/company-numbers.ts), on their own.
import { describe, expect, it } from "vitest";
import { actsAt, addDays, localClock, localDate, TRIP, trips, weekMessage, weekOf } from "./company-numbers.ts";

describe("trips", () => {
  it("trips when enough cases, over the floor and clearly worse than before", () => {
    expect(trips({ n: 4, of: 10 }, { n: 1, of: 9 })).toBe(true);
    expect(trips({ n: 2, of: 10 }, { n: 0, of: 10 })).toBe(true); // exactly the floor, 20 points worse
  });
  it("holds under the floor, within the margin, or with too few cases now or before", () => {
    expect(trips({ n: 1, of: 10 }, { n: 0, of: 10 })).toBe(false); // 10 %: under the floor
    expect(trips({ n: 5, of: 10 }, { n: 4, of: 10 })).toBe(false); // 50 % but only 10 points worse
    expect(trips({ n: 4, of: 4 }, { n: 0, of: 10 })).toBe(false); // 4 cases: too few to judge
    expect(trips({ n: 9, of: 10 }, { n: 0, of: 4 })).toBe(false); // nothing to compare with
    expect(trips({ n: 3, of: 10 }, { n: 4, of: 10 })).toBe(false); // better
  });
  it("is the rule the plan names", () => expect(TRIP).toEqual({ min: 5, floor: 0.2, margin: 0.15 }));
});

describe("weekOf", () => {
  it("is the Monday of the week, in UTC", () => {
    expect(weekOf(Date.parse("2026-12-02T12:00:00Z"))).toBe("2026-11-30");
    expect(weekOf(Date.parse("2026-11-30T00:00:00Z"))).toBe("2026-11-30");
    expect(weekOf(Date.parse("2026-12-06T23:59:00Z"))).toBe("2026-11-30");
  });
});

describe("actsAt", () => {
  it("together runs left to right; plans in steps and few options run down to stable", () => {
    expect(actsAt({ together: 0, planned: 0, options: null })).toEqual({ x: 10, y: 10 });
    expect(actsAt({ together: 1, planned: 1, options: null })).toEqual({ x: 90, y: 90 });
    expect(actsAt({ together: 0.5, planned: 1, options: 1 })).toEqual({ x: 50, y: 90 });
    expect(actsAt({ together: 0.25, planned: 1, options: 4 })).toEqual({ x: 30, y: 50 });
    expect(actsAt({ together: 2, planned: -1, options: 9 })).toEqual({ x: 90, y: 10 });
  });
});

describe("the owner's clock and the Monday message", () => {
  it("reads the date, weekday and hour in a zone", () => {
    const t = Date.parse("2026-11-29T23:30:00Z");
    expect(localDate(t, "Europe/Oslo")).toBe("2026-11-30");
    expect(localClock(t, "Europe/Oslo")).toEqual({ dow: 1, hour: 0 });
    expect(localClock(t, "UTC")).toEqual({ dow: 7, hour: 23 });
    expect(addDays("2026-12-01", -6)).toBe("2026-11-25");
  });
  it("is three lines: the week, the catch or Quality held, and a link", () => {
    const w = { shipped: [{ ref: "A-1", title: "x" }, { ref: "A-2", title: "y" }], needed: 11, outside: 0, guard: null };
    expect(weekMessage(w, "https://team.example.com/")).toBe("Your week: 2 things shipped, you were needed 11 times.\nQuality held.\nhttps://team.example.com/company.html#week");
    expect(weekMessage({ ...w, guard: { guard: "sent_back", now: { n: 4, of: 10 }, before: { n: 1, of: 9 } } }, null)).toBe("Your week: 2 things shipped, you were needed 11 times.\n4 of 10 hand-ins came back.\nOpen Company in Weemuu to see it.");
    expect(weekMessage(w, null)).not.toMatch(/A-1|x/);
  });
});

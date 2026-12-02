import { describe, expect, it } from "vitest";
import { agentLevel, agentText, hoursText, isUsageView, levelText, planLine, resetsText, runsText, trialsText, valueText, type UsageView } from "./usage-view.ts";

const VIEW: UsageView = {
  plan: "light",
  stopped: false,
  month: { start: "2026-11-16T00:00:00.000Z", resets: "2026-11-23T00:00:00.000Z" },
  warnAt: 0.8,
  team: { runs: { used: 2, limit: 40, level: "ok" }, hours: { used: 1.5, limit: 4, level: "ok" }, estimatedUsd: { used: 1.2, limit: 20, level: "ok" } },
  agents: [{ agent: "Test Tech Lead", runs: { used: 2, limit: 20, level: "ok" }, hours: { used: 1.5, limit: 2, level: "near" }, estimatedUsd: { used: 1.2, limit: 10, level: "ok" } }],
};

it("checks the shape of the answer", () => {
  expect(isUsageView(VIEW)).toBe(true);
  expect(isUsageView({ ...VIEW, team: { runs: { used: 1 } } })).toBe(false);
  expect(isUsageView({ members: [] })).toBe(false);
  expect(isUsageView(null)).toBe(false);
});

describe("planLine", () => {
  it("names the share", () => {
    expect(planLine(VIEW)).toBe("Your team uses the Light share of your Claude plan.");
    expect(planLine({ ...VIEW, plan: "custom" })).toBe("Your team uses hand-set monthly limits on your Claude plan.");
  });
  it("says everything is stopped when the limits are broken, and where to fix them", () => {
    expect(planLine({ ...VIEW, plan: null, stopped: true })).toMatch(/Every agent is stopped.*Set up, under Your company and goals/);
  });
});

it("writes amounts", () => {
  expect(runsText({ used: 2, limit: 40, level: "ok" })).toBe("2 of 40 runs");
  expect(hoursText({ used: 1.5, limit: 4, level: "ok" })).toBe("1.5 of 4 hours");
  expect(hoursText({ used: 9.96, limit: 10, level: "near" })).toBe("9.96 of 10 hours");
  expect(hoursText({ used: 0, limit: 0.04, level: "ok" })).toBe("0 of 0.04 hours");
  expect(valueText({ used: 1.2, limit: 20, level: "ok" })).toBe("$1.20 of $20.00 estimated API value");
  expect(agentText(VIEW.agents[0]!)).toBe("Test Tech Lead: 2 of 20 runs, 1.5 of 2 hours, $1.20 of $10.00 estimated API value · near its limit");
});

it("says when the month starts again, in the owner's time zone", () => {
  // The true reset moment, said in UTC: never a local 01:00 that looks like the reset time.
  expect(resetsText("2026-12-01T00:00:00.000Z")).toBe("Counts start again 1 Dec, 00:00 UTC.");
  expect(resetsText("nope")).toBe("");
  expect(resetsText("nonsense")).toBe("");
});

it("says an agent's worst level in words, so it never rests on colour alone", () => {
  const a = VIEW.agents[0]!;
  expect(agentLevel(a)).toBe("near");
  expect(agentLevel({ ...a, estimatedUsd: { ...a.estimatedUsd, level: "at" } })).toBe("at");
  expect(levelText("at")).toBe(" · stopped: at its limit");
  expect(levelText("ok")).toBe("");
});

it("refuses an amount without a level", () => {
  expect(isUsageView({ ...VIEW, team: { ...VIEW.team, runs: { used: 1, limit: 2 } } })).toBe(false);
});

describe("trials on the card", () => {
  it("says what trials used, and that it's in the team's total", () => {
    expect(trialsText({ runs: 3, hours: 0.25, estimatedUsd: 1.2 })).toBe("Trials this month: 3 runs, 0.25 h, about $1.20. That's counted in the team's use above.");
    expect(trialsText({ runs: 1, hours: 0.1, estimatedUsd: 0.4 })).toContain("1 run,");
    expect(trialsText(null)).toBeNull();
    expect(trialsText(undefined)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { capError, capNote, heroText, isStops, money, monthName, ofText, share, stepCap, stopWhen, alwaysOn, isRules, offConfirm, rulesOffText, stopRule } from "./budgets-view.ts";
import type { UsageView } from "./usage-view.ts";

const amt = (used: number, limit: number, level: "ok" | "near" | "at" = "ok") => ({ used, limit, level });
const view = (over: Partial<UsageView> = {}): UsageView => ({
  plan: "normal",
  stopped: false,
  month: { start: "2026-11-01T00:00:00.000Z", resets: "2026-12-01T00:00:00.000Z" },
  warnAt: 0.8,
  team: { runs: amt(40, 520), hours: amt(3, 52), estimatedUsd: amt(76.1, 240) },
  agents: [],
  ...over,
});

describe("Budgets", () => {
  it("writes the month's total as the hero, and at least past 1000 runs", () => {
    expect(heroText(view())).toBe("$76.10 of $240 this month");
    expect(heroText(view({ atLeast: true }))).toBe("At least $76.10 of $240 this month");
    expect(money(12.8)).toBe("$12.80");
    expect(money(120)).toBe("$120");
    expect(ofText(amt(41.2, 120))).toBe("$41.20 of $120");
    expect(monthName("2026-11-01T00:00:00.000Z", "en")).toBe("November");
  });

  it("fills the bar from 0 to 100, also over the cap and with no cap", () => {
    expect(share(amt(76.1, 240))).toBe(32);
    expect(share(amt(300, 240))).toBe(100);
    expect(share(amt(0, 0))).toBe(0);
    expect(share(amt(1, 0))).toBe(100);
  });

  it("steps a cap on the $5 grid, from $5 to $10,000", () => {
    expect(stepCap(45, 1)).toBe(50);
    expect(stepCap(45, -1)).toBe(40);
    expect(stepCap(52.2, 1)).toBe(55);
    expect(stepCap(52.2, -1)).toBe(50);
    expect(stepCap(5, -1)).toBeNull();
    expect(stepCap(7, -1)).toBe(5);
    expect(stepCap(10_000, 1)).toBeNull();
    expect(stepCap(0, 1)).toBe(5);
  });

  it("says whose cap it is and how close, in words", () => {
    const a = { agent: "Duuni", agentId: "a1", runs: amt(1, 90), hours: amt(1, 9), estimatedUsd: amt(41.2, 120, "near"), ownCap: true };
    expect(capNote(a)).toBe("Its own cap · near its cap");
    expect(capNote({ ...a, ownCap: false, atLeast: true, estimatedUsd: amt(130, 130, "at") })).toBe("The share's cap · stopped: at its cap · at least, past 1000 runs");
  });

  it("lists the rules that are always on in true words, with the real warning share", () => {
    expect(alwaysOn(0.8)[0]).toBe("You are warned at 80% of any monthly cap");
    expect(alwaysOn(0.8)).toContain("A Weemuu that wakes itself is stopped and paused");
    // As the watchdog does it: cancelled and paused; a proposal only while the weekly allowance lasts.
    expect(alwaysOn(0.8).find((l) => l.startsWith("A task a Weemuu makes on its own"))).toBe("A task a Weemuu makes on its own is cancelled and the Weemuu paused; it comes to you as a proposal while that Weemuu has proposals left this week");
    expect(alwaysOn(0.8)).toContain("Everyone is paused at the team's 100% cap, and live runs are cancelled");
    expect(alwaysOn(0.8)).toContain("Nothing new starts while usage can't be read");
    expect(alwaysOn(0.5)).toHaveLength(6);
  });

  it("reads the four switchable rules, asks before one goes off, and counts the ones that are", () => {
    const rules = [{ id: "stuck", name: "Pause a Weemuu after 45 minutes without progress", on: false, changedAt: null }];
    expect(isRules({ rules, off: 1 })).toBe(true);
    expect(isRules({ rules: [{ ...rules[0], id: "self_wake" }], off: 1 })).toBe(false);
    expect(isRules({ rules })).toBe(false);
    expect(offConfirm(rules[0]!)).toMatchObject({ question: "Pause a Weemuu after 45 minutes without progress off?", keep: "Keep", off: "Turn off" });
    expect(offConfirm(rules[0]!).note).toMatch(/logged/);
    expect([rulesOffText(0), rulesOffText(1), rulesOffText(3)]).toEqual([null, "1 watchdog rule off", "3 watchdog rules off"]);
  });

  it("reads the last stops, and writes when in 24-hour time", () => {
    expect(isStops({ stops: [{ at: "2026-11-25T22:14:00Z", action: "budget.agent_paused", agentId: "a1", summary: "Paused" }] })).toBe(true);
    expect(isStops({ stops: [{ at: 1 }] })).toBe(false);
  });

  it("names the switchable rule behind a stop", () => {
    expect(stopRule("flow.run_lost")).toBe("failed_tries");
    expect(stopRule("plan.stopped")).toBe("plan_cap");
    expect(stopRule("watchdog.stuck")).toBe("stuck");
    expect(stopRule("budget.month_90")).toBe("month_90");
    expect(stopRule("budget.month_90_paused")).toBe("month_90");
    expect(stopRule("watchdog.self_wake")).toBeNull();
    expect(stopRule("budget.agent_paused")).toBeNull();
    expect(isStops(null)).toBe(false);
    expect(stopWhen("2026-11-25T22:14:00Z", "UTC")).toBe("25 Nov 22:14");
    // One format whatever the browser's language: day, short month, 24-hour clock.
    expect(stopWhen("2026-11-25T09:05:00Z", "UTC")).toBe("25 Nov 09:05");
    expect(stopWhen("2026-11-25T22:14:00Z", "Europe/Oslo")).toBe("25 Nov 23:14");
    expect(stopWhen("nope")).toBe("");
  });

  it("says what went wrong with a cap change", () => {
    expect(capError(401, "signed_out")).toMatch(/signed out/);
    expect(capError(409, "limits_invalid")).toMatch(/broken/);
    expect(capError(400, "invalid_cap")).toBe("A cap is a whole number of $5 steps, from $5 to $10,000.");
    expect(capError(404, "not_found")).toMatch(/isn't on the team/);
    expect(capError(0, null)).toMatch(/Try again/);
  });
});

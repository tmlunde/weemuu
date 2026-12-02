// The three shares of the owner's Claude plan setup offers (light, normal, heavy): what each
// one means in monthly runs and hours, and Claude Code's estimated API value. Weemuus run on the
// owner's subscription, so nothing is billed; the share is how much of it the team may use.
// No budgets enforce them: run cost is recorded per run (lean.run) and summed.
export type PlanShare = "light" | "normal" | "heavy";

export type PlanSummary = { id: PlanShare; team: { runs: number; hours: number }; agent: { runs: number; hours: number }; estimatedUsd: number; warnAt: number; pauseAt: number };

export const PLAN_SUMMARIES: readonly PlanSummary[] = [
  { id: "light", team: { runs: 180, hours: 18 }, agent: { runs: 90, hours: 9 }, estimatedUsd: 90, warnAt: 0.8, pauseAt: 0.9 },
  { id: "normal", team: { runs: 520, hours: 52 }, agent: { runs: 260, hours: 26 }, estimatedUsd: 260, warnAt: 0.8, pauseAt: 0.9 },
  { id: "heavy", team: { runs: 1000, hours: 130 }, agent: { runs: 650, hours: 65 }, estimatedUsd: 650, warnAt: 0.8, pauseAt: 0.9 },
];

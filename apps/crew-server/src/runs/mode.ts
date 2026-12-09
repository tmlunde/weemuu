// An agent's mode (plan "How a Weemuu works": like Claude Code), set per agent and per chat,
// and the --permission-mode claude -p gets for it. Checked against claude 2.1.333's --help:
// its choices are acceptEdits, auto, bypassPermissions, manual, dontAsk and plan.
// The owner's policy (docs/plans/stuck-work.md §9): a Weemuu works like Claude Code's auto mode.
// Its local work in its own folders goes through on auto mode's own judgement (its classifier);
// what auto mode would put to a person comes to the owner as an Allow card (--permission-prompt-
// tool, args.ts ASKS); outward acts (push, pull request, server commands) are Weemuu's own tools,
// each with its own yes, and the deny lists (push, curl, ssh, sudo …) hold in every mode.
//   plan          plan: reads and investigates, then stops with a plan for one OK
//   design        auto, with Allow cards: designs go into the library and wait for a pick
//   manual        auto, with Allow cards
//   accept_edits  auto, with Allow cards (the same as manual since §9)
//   auto          auto, no asks: what auto mode would ask isn't run; the hard limits (budget,
//                 sandbox, deny lists, no keys in the box) still hold.
// Never bypassPermissions: runs are --restricted, which refuses it, and it would drop the deny
// lists. Where auto mode can't run (a model or plan without it), Claude Code starts in manual and
// the Allow cards (lean/command-asks.ts) take every ask.
export const AGENT_MODES = ["plan", "design", "manual", "accept_edits", "auto"] as const;
export type AgentMode = (typeof AGENT_MODES)[number];
export const isAgentMode = (v: unknown): v is AgentMode => (AGENT_MODES as readonly unknown[]).includes(v);

export const PERMISSION_MODE: Record<AgentMode, "plan" | "auto"> = {
  plan: "plan",
  design: "auto",
  manual: "auto",
  accept_edits: "auto",
  auto: "auto",
};

/** Anything that isn't a known mode runs as manual: auto with Allow cards, never without them. */
export const permissionMode = (mode: unknown) => PERMISSION_MODE[isAgentMode(mode) ? mode : "manual"];

/** The modes whose asks come to the owner as Allow cards (args.ts promptTool). */
export const ASKING_MODES: readonly AgentMode[] = ["design", "manual", "accept_edits"];
/** Whether a run in this mode gets Allow cards; an unknown mode does, as manual. */
export const asksOwner = (mode: unknown) => ASKING_MODES.includes(isAgentMode(mode) ? mode : "manual");

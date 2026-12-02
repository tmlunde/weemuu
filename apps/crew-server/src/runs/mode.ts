// An agent's mode (plan "How a Weemuu works": like Claude Code), set per agent and per chat,
// and the --permission-mode claude -p gets for it. Checked against claude 2.1.333's --help:
// its choices are acceptEdits, auto, bypassPermissions, manual, dontAsk and plan.
//   plan          plan: reads and investigates, then stops with a plan for one OK
//   design        manual: designs go into the library and wait for a pick; every outward
//                 action is still asked
//   manual        manual: every outward action is an Allow card (--permission-prompt-tool)
//   accept_edits  acceptEdits: file edits go through, outward actions are asked
//   auto          auto: Claude Code's own auto mode, no asks; the hard limits (budget, sandbox,
//                 deny lists, no keys in the box) still hold. Never bypassPermissions: runs are
//                 --restricted, which refuses it, and it would drop the deny lists' asks too.
export const AGENT_MODES = ["plan", "design", "manual", "accept_edits", "auto"] as const;
export type AgentMode = (typeof AGENT_MODES)[number];
export const isAgentMode = (v: unknown): v is AgentMode => (AGENT_MODES as readonly unknown[]).includes(v);

export const PERMISSION_MODE: Record<AgentMode, "plan" | "manual" | "acceptEdits" | "auto"> = {
  plan: "plan",
  design: "manual",
  manual: "manual",
  accept_edits: "acceptEdits",
  auto: "auto",
};

/** Fails closed: anything that isn't a known mode runs as manual. */
export const permissionMode = (mode: unknown) => PERMISSION_MODE[isAgentMode(mode) ? mode : "manual"];

// Every Crew agent tool by name, and who is offered which. The one place tool names are written.
// To add a tool: its name in TOOL_NAMES; its definition in mcp.ts (names.test.ts checks the two
// match); its handler in crew-server's src/tools/ (the route takes every name here); then add it
// to the lists below for the runs that may use it. Who gets a tool is a safety rule: owner's yes.

export const TOOL_NAMES = [
  "propose_task",
  "propose_plan",
  "propose_brief",
  "hand_in_design",
  "tick_check",
  "take_stack_shots",
  "propose_change",
  "needs_full_path",
  "propose_lesson",
  "ask_owner",
  "close_task",
  "report_view",
  "note_task",
  "request_tool",
  "change_setup",
  "look",
  "remember",
  "progress",
  "ssh",
  "ask_agent",
  "submit_plan",
  "hand_in",
  "read_design_system",
] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export const isToolName = (v: string): v is ToolName => (TOOL_NAMES as readonly string[]).includes(v);

/**
 * A Weemuu's task run (crew-server hire/runconfig.ts). ssh goes to the
 * broker (crew-server src/broker/), which checks the agent's grant on that server; only here.
 */
export const AGENT_TOOLS = ["propose_task", "ask_owner", "close_task", "report_view", "request_tool", "look", "progress", "hand_in_design", "tick_check", "propose_plan", "take_stack_shots", "propose_change", "needs_full_path", "propose_lesson", "ssh"] as const satisfies readonly ToolName[];

/** A chat reply (chat/reply.ts): it can only propose or ask. */
export const CHAT_TOOLS = ["propose_task", "ask_owner"] as const satisfies readonly ToolName[];

/** The Tech Lead's own chat adds plans (naming who does each step) and Weemuu's setup (chat/reply.ts). */
export const LEAD_CHAT_TOOLS = [...CHAT_TOOLS, "propose_brief", "propose_change", "change_setup", "look", "remember"] as const satisfies readonly ToolName[];

/** The Tech Lead's reply in a project chat (chat/lead-reply.ts). */
export const LEAD_TOOLS = ["propose_task", "ask_owner", "propose_brief", "propose_change", "note_task", "change_setup", "look", "remember"] as const satisfies readonly ToolName[];

/**
 * A lean thread's reply (crew-server lean/chats.ts): it may ask a teammate, use servers, and
 * propose a task (part 7: a proposal item; the owner's yes makes it a task).
 * ask_agent runs the teammate in a child thread the owner can read, two levels deep at most,
 * never back up the chain, with a time limit (lean/chats.ts ask). ssh goes to the broker (part 6): reads never ask; a write in manual waits for the owner's Allow for this
 * task (the Allow card in the thread); plan mode reads only; auto runs on a write grant.
 * read_design_system reads the design system of the run's own project, read only;
 * a run with no project gets nothing from it.
 */
export const LEAN_CHAT_TOOLS = ["ask_agent", "ssh", "propose_task", "read_design_system"] as const satisfies readonly ToolName[];

/**
 * A lean task run (part 7: crew-server lean/gate.ts, a turn in the task's thread): the thread's
 * tools, and what a Weemuu raises on its own task (weemuus raise these
 * themselves, asking only when the mode or a limit requires it): submit_plan (a plan item, one
 * OK), ask_owner (a question item), hand_in (Weemuu pushes a weemuu/ branch and opens the pull
 * request at Work or Ship), close_task (nothing to push). Each acts only on the run's own task
 * (run.task_id), never on one it names.
 */
export const LEAN_TASK_TOOLS = ["ask_agent", "ssh", "propose_task", "submit_plan", "ask_owner", "hand_in", "close_task", "read_design_system"] as const satisfies readonly ToolName[];

/** A guest's answer in a chat (chat/turns.ts): it reads records and raises nothing. */
export const GUEST_TOOLS = ["look"] as const satisfies readonly ToolName[];

/**
 * Weemuu's own agent tools the owner may give one Weemuu on Tools (part 8: crew-server
 * lean.tool_grant, per agent). A lean run's tools are its built-ins (LEAN_CHAT_TOOLS or
 * LEAN_TASK_TOOLS) plus the ones granted to its agent (runs/runner.ts). Each needs a lean handler
 * (crew-server lean/task-tools.ts); a name here is a safety rule: owner's yes.
 *   propose_lesson  a lesson item in Needs you and on Lessons; it counts only after the owner's yes
 */
export const LEAN_GRANTABLE_TOOLS = ["propose_lesson"] as const satisfies readonly ToolName[];

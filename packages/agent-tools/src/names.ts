// Every Crew agent tool by name, and who is offered which. The one place tool names are written.
// To add a tool: its name in TOOL_NAMES; its definition in mcp.ts (names.test.ts checks the two
// match); its handler in crew-server's src/tools/ (the route takes every name here); then add it
// to the lists below for the runs that may use it. Who gets a tool is a safety rule: owner's yes.

export const TOOL_NAMES = [
  "propose_task",
  "propose_plan",
  "propose_brief",
  "propose_setup",
  "went_live",
  "add_to_library",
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
  "show_board",
  "server_fine",
  "hand_over",
  "split_task",
  "add_part",
  "move_task",
  "finish_task",
  "request_repo",
  "use_repo",
  "git",
  "permission",
  "task_status",
  "ask_auto",
] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export const isToolName = (v: string): v is ToolName => (TOOL_NAMES as readonly string[]).includes(v);

/**
 * The tools a Weemuu may use in Plan mode. Claude Code's plan
 * mode runs an MCP tool only when it says it changes nothing (readOnlyHint, mcp.ts tools/list).
 * These change nothing without the owner: each one reads, or asks the owner or a teammate, or
 * proposes for the owner's yes. ssh is here because the broker runs only the read-only checks for
 * a plan run (crew-server broker/ssh.ts planOnly). Anything that moves a task, hands in, saves a
 * note or changes a view stays out: Plan mode refuses it, as before.
 */
export const PLAN_SAFE_TOOLS = ["propose_task", "propose_plan", "propose_brief", "propose_setup", "propose_lesson", "ask_owner", "submit_plan", "ask_agent", "read_design_system", "show_board", "look", "progress", "ssh", "task_status"] as const satisfies readonly ToolName[];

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
 * never back up the chain, with a time limit (lean/chats.ts ask). ssh goes to the broker (part 6,
 * ): reads never ask; a write in manual waits for the owner's Allow for this
 * task (the Allow card in the thread); plan mode reads only; auto runs on a write grant.
 * read_design_system reads the design system of the run's own project, read only;
 * a run with no project gets nothing from it.
 * show_board
 * shows what the Weemuu made as a board with an ID in the run's own project, its card in the run's
 * own thread: inline frames or prototype screens here; never a file (a thread's run has none).
 * server_fine: marks one problem a check found on a server as fine, or not fine any more, with why.
 * It changes nothing on the server, only whether Weemuu counts it (crew-server lean/servers.ts settle).
 * use_repo (docs/plans/acts.md 2): a working copy of one of Weemuu's repos in the thread's own folder,
 * made by Weemuu; a project that is Off asks the owner first. It pushes nothing (crew-server lean/chat-repos.ts).
 * git (acts.md 3): asks weemuu to push the thread's copy of a repo, or to open a pull request. Weemuu
 * checks it and asks the owner with exactly what will happen; on the Allow weemuu does it with its own
 * token, leased on what the owner saw. The default branch and force pushes ask every time
 * (crew-server lean/git-actions.ts). In a task (stuck-work §13) it pushes the task's copy to any
 * branch but the default one (that ships with hand_in), such as test; pictures (look's screens) go on
 * the card. Below Work every push asks the owner, Auto too. A safety rule.
 * permission (docs/plans/stuck-work.md §3): not for the Weemuu to call. Claude Code asks it, as the
 * run's --permission-prompt-tool, about a command the run's allow list neither allows nor denies;
 * Weemuu answers: local work in the run's own folder runs, an earlier Allow of the owner's covers it,
 * or one Allow card and no for now (crew-server lean/command-asks.ts). A safety rule.
 * ask_auto (stuck-work.md §13): when the owner's Allow cards keep stopping work the Weemuu would do
 * anyway, it asks once to work in Auto, with why: one card, the owner's only (never the lead's);
 * its yes puts the Weemuu (and the task it asked from) in Auto, and Undo puts them back
 * (crew-server lean/items.ts modeOption). A safety rule.
 * task_status (stuck-work.md §5): reads the board, changes nothing: a task and its parts, each with
 * its state, step, holder, branch, what waits for the owner and its last words (lean/task-status.ts).
 * move_task and finish_task (12 Dec, EAR-28: the owner asked Duuni in a chat to close a finished
 * task, and nothing could): the Tech Lead's only (crew-server lean/task-tools.ts refuses anyone else),
 * on a task of the thread's own project, when the owner asks. move_task moves it between brief and
 * verify, as the owner's drag on Work does. finish_task marks a task at Ship done when Weemuu finds
 * its pull requests merged; one that isn't makes one card, and only the owner's Mark it done there
 * closes it (crew-server lean/ship.ts finishByLead). Neither merges, pushes or touches a server.
 * A safety rule.
 */
export const LEAN_CHAT_TOOLS = ["ask_agent", "ssh", "propose_task", "read_design_system", "show_board", "server_fine", "use_repo", "git", "permission", "task_status", "ask_auto", "move_task", "finish_task"] as const satisfies readonly ToolName[];

/**
 * A lean task run (part 7: crew-server lean/gate.ts, a turn in the task's thread): the thread's
 * tools, and what a Weemuu raises on its own task: submit_plan (a plan item, one
 * OK), ask_owner (a question item), hand_in (Weemuu pushes a weemuu/ branch and opens the pull
 * request at Work or Ship), close_task (nothing to push). Each acts only on the run's own task
 * (run.task_id), never on one it names.
 * request_tool: asks for one of Weemuu's
 * kits, or a program one of them has, as a tool item in Needs you. It installs nothing and gives
 * nothing itself: only the owner's Install there does (crew-server lean/kits.ts). Task runs only:
 * a thread's run has no shell to run a program in.
 * show_board here may also take files the run made, read by crew-server from the task's own folder
 * only (a path inside it, a plain file, no link).
 * propose_setup (process.md §The setup in the brief): at the brief, the brief and what the work needs
 * (a new project and the repo the owner makes, the repos it reads, its site, the server changes it
 * knows of) as one Brief card; the owner's OK keeps it on the task and puts the task in Auto, and a
 * plan inside it is OK'd for the owner (crew-server lean/task-setup.ts). It makes nothing itself.
 * hand_over and split_task (the process; docs/plans/process.md W2): the step's holder ends its
 * step and Weemuu's gate picks the next step and its owner; at plan, the holder splits the work
 * into parts. Neither reaches past Weemuu: no push, no server, nothing the owner hasn't said yes to.
 */
export const LEAN_TASK_TOOLS = ["ask_agent", "ssh", "propose_task", "submit_plan", "propose_setup", "ask_owner", "hand_in", "close_task", "went_live", "add_to_library", "read_design_system", "request_tool", "show_board", "server_fine", "hand_over", "split_task", "add_part", "move_task", "finish_task", "request_repo", "permission", "task_status", "git", "ask_auto"] as const satisfies readonly ToolName[];

/**
 * A coffee chat's reply (coffee C3): small talk, so nothing that reads, runs, asks a teammate or touches a
 * server; only a proposal, which waits for the owner's yes in Needs you like every other.
 */
export const LEAN_COFFEE_TOOLS = ["propose_task"] as const satisfies readonly ToolName[];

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

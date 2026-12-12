import { describe, expect, it } from "vitest";
import { TOOLS } from "./mcp.ts";
import { AGENT_TOOLS, CHAT_TOOLS, GUEST_TOOLS, LEAD_CHAT_TOOLS, LEAD_TOOLS, LEAN_CHAT_TOOLS, LEAN_COFFEE_TOOLS, LEAN_GRANTABLE_TOOLS, LEAN_TASK_TOOLS, TOOL_NAMES, isToolName } from "./names.ts";

describe("tool names", () => {
  it("has a definition in mcp.ts for every name, and a name for every definition", () => {
    expect(TOOLS.map((t) => t.name).sort()).toEqual([...TOOL_NAMES].sort());
  });

  it("names each tool once", () => {
    expect(new Set(TOOL_NAMES).size).toBe(TOOL_NAMES.length);
    for (const list of [AGENT_TOOLS, CHAT_TOOLS, LEAD_CHAT_TOOLS, LEAD_TOOLS, GUEST_TOOLS, LEAN_CHAT_TOOLS, LEAN_TASK_TOOLS]) expect(new Set(list).size).toBe(list.length);
  });

  it("offers each run only known tools", () => {
    for (const t of [...AGENT_TOOLS, ...CHAT_TOOLS, ...LEAD_CHAT_TOOLS, ...LEAD_TOOLS, ...GUEST_TOOLS]) expect(isToolName(t), t).toBe(true);
    expect(isToolName("run_shell")).toBe(false);
  });

  it("offers ssh to task runs only: never a chat, the Tech Lead's chat or a guest", () => {
    expect(AGENT_TOOLS).toContain("ssh");
    for (const list of [CHAT_TOOLS, LEAD_CHAT_TOOLS, LEAD_TOOLS, GUEST_TOOLS] as readonly (readonly string[])[]) expect(list).not.toContain("ssh");
  });

  it("gives a lean thread's reply ask_agent, ssh, propose_task, read_design_system, show_board, server_fine, use_repo, git and the permission prompt (part 7, acts.md 2, 3, stuck-work §3): nothing that acts on a task", () => {
    expect(LEAN_CHAT_TOOLS).toEqual(["ask_agent", "ssh", "propose_task", "read_design_system", "show_board", "server_fine", "use_repo", "git", "permission", "task_status", "ask_auto", "move_task", "finish_task"]);
    // The old runs never get it: their tool route refuses it.
    for (const list of [AGENT_TOOLS, CHAT_TOOLS, LEAD_CHAT_TOOLS, LEAD_TOOLS, GUEST_TOOLS] as readonly (readonly string[])[]) expect(list).not.toContain("ask_agent");
  });

  it("gives a lean task run what it raises on its own task (part 7, owner's yes): plan, question, hand-in, close; and the process's hand_over and split_task (3 Dec)", () => {
    expect(LEAN_TASK_TOOLS).toEqual(["ask_agent", "ssh", "propose_task", "submit_plan", "propose_setup", "ask_owner", "hand_in", "close_task", "went_live", "add_to_library", "read_design_system", "request_tool", "show_board", "server_fine", "hand_over", "split_task", "add_part", "move_task", "finish_task", "request_repo", "permission", "task_status", "git", "ask_auto"]);
    // The old runs never get the lean ones: their tool route doesn't know them. A thread never works a task's own steps.
    for (const list of [AGENT_TOOLS, CHAT_TOOLS, LEAD_CHAT_TOOLS, LEAD_TOOLS, GUEST_TOOLS, LEAN_CHAT_TOOLS, LEAN_COFFEE_TOOLS] as readonly (readonly string[])[]) for (const t of ["submit_plan", "propose_setup", "hand_in", "hand_over", "split_task", "add_part", "request_repo", "went_live", "add_to_library"]) expect(list).not.toContain(t);
    // move_task and finish_task (12 Dec, EAR-28, owner's yes): a thread's too, the Tech Lead's only (task-tools.ts); never a coffee chat, a guest or an old run.
    for (const list of [AGENT_TOOLS, CHAT_TOOLS, LEAD_CHAT_TOOLS, LEAD_TOOLS, GUEST_TOOLS, LEAN_COFFEE_TOOLS, LEAN_GRANTABLE_TOOLS] as readonly (readonly string[])[]) for (const t of ["move_task", "finish_task"]) expect(list).not.toContain(t);
    for (const t of LEAN_TASK_TOOLS) expect(isToolName(t), t).toBe(true);
  });

  it("keeps who gets which tool as it was (a safety rule: change only with the owner's yes)", () => {
    expect(CHAT_TOOLS).toEqual(["propose_task", "ask_owner"]);
    expect(GUEST_TOOLS).toEqual(["look"]);
    expect(LEAD_CHAT_TOOLS).toEqual(["propose_task", "ask_owner", "propose_brief", "propose_change", "change_setup", "look", "remember"]);
    expect(LEAD_TOOLS).toEqual(["propose_task", "ask_owner", "propose_brief", "propose_change", "note_task", "change_setup", "look", "remember"]);
    expect(AGENT_TOOLS).toEqual(["propose_task", "ask_owner", "close_task", "report_view", "request_tool", "look", "progress", "hand_in_design", "tick_check", "propose_plan", "take_stack_shots", "propose_change", "needs_full_path", "propose_lesson", "ssh"]);
  });

  it("offers server_fine to lean runs only: it changes nothing on a server, only Weemuu's count", () => {
    expect(LEAN_CHAT_TOOLS).toContain("server_fine");
    expect(LEAN_TASK_TOOLS).toContain("server_fine");
    for (const list of [AGENT_TOOLS, CHAT_TOOLS, LEAD_CHAT_TOOLS, LEAD_TOOLS, GUEST_TOOLS, LEAN_GRANTABLE_TOOLS] as readonly (readonly string[])[]) expect(list).not.toContain("server_fine");
  });

  it("offers show_board to lean runs only: never an old run or a guest, never a grant", () => {
    expect(LEAN_CHAT_TOOLS).toContain("show_board");
    expect(LEAN_TASK_TOOLS).toContain("show_board");
    for (const list of [AGENT_TOOLS, CHAT_TOOLS, LEAD_CHAT_TOOLS, LEAD_TOOLS, GUEST_TOOLS, LEAN_GRANTABLE_TOOLS] as readonly (readonly string[])[]) expect(list).not.toContain("show_board");
  });

  it("offers read_design_system to lean runs only, read only: never an old run or a guest, never a grant", () => {
    expect(LEAN_CHAT_TOOLS).toContain("read_design_system");
    expect(LEAN_TASK_TOOLS).toContain("read_design_system");
    for (const list of [AGENT_TOOLS, CHAT_TOOLS, LEAD_CHAT_TOOLS, LEAD_TOOLS, GUEST_TOOLS, LEAN_GRANTABLE_TOOLS] as readonly (readonly string[])[]) expect(list).not.toContain("read_design_system");
  });

  it("offers request_tool to a lean task run only: never a thread's reply, a guest or a grant", () => {
    expect(LEAN_TASK_TOOLS).toContain("request_tool");
    for (const list of [LEAN_CHAT_TOOLS, GUEST_TOOLS, LEAN_GRANTABLE_TOOLS, CHAT_TOOLS, LEAD_CHAT_TOOLS, LEAD_TOOLS] as readonly (readonly string[])[]) expect(list).not.toContain("request_tool");
  });

  it("lets the owner grant only propose_lesson beyond a lean run's built-ins (part 8, owner's yes)", () => {
    expect(LEAN_GRANTABLE_TOOLS).toEqual(["propose_lesson"]);
    for (const t of LEAN_GRANTABLE_TOOLS) {
      expect(isToolName(t), t).toBe(true);
      // A built-in is never a grant: every run has it already.
      expect(LEAN_CHAT_TOOLS as readonly string[]).not.toContain(t);
      expect(LEAN_TASK_TOOLS as readonly string[]).not.toContain(t);
    }
  });
  it("a coffee chat's run (coffee C3) may only propose a task: nothing that reads, runs, asks a teammate or touches a server", () => {
    expect(LEAN_COFFEE_TOOLS).toEqual(["propose_task"]);
  });
});

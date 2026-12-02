import { describe, expect, it } from "vitest";
import { TOOLS } from "./mcp.ts";
import { AGENT_TOOLS, CHAT_TOOLS, GUEST_TOOLS, LEAD_CHAT_TOOLS, LEAD_TOOLS, LEAN_CHAT_TOOLS, LEAN_GRANTABLE_TOOLS, LEAN_TASK_TOOLS, TOOL_NAMES, isToolName } from "./names.ts";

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

  it("gives a lean thread's reply ask_agent, ssh, propose_task and read_design_system (part 7): nothing that acts on a task", () => {
    expect(LEAN_CHAT_TOOLS).toEqual(["ask_agent", "ssh", "propose_task", "read_design_system"]);
    // The old runs never get it: their tool route refuses it.
    for (const list of [AGENT_TOOLS, CHAT_TOOLS, LEAD_CHAT_TOOLS, LEAD_TOOLS, GUEST_TOOLS] as readonly (readonly string[])[]) expect(list).not.toContain("ask_agent");
  });

  it("gives a lean task run what it raises on its own task (part 7, owner's yes): plan, question, hand-in, close", () => {
    expect(LEAN_TASK_TOOLS).toEqual(["ask_agent", "ssh", "propose_task", "submit_plan", "ask_owner", "hand_in", "close_task", "read_design_system"]);
    // The old runs never get the lean ones: their tool route doesn't know them.
    for (const list of [AGENT_TOOLS, CHAT_TOOLS, LEAD_CHAT_TOOLS, LEAD_TOOLS, GUEST_TOOLS, LEAN_CHAT_TOOLS] as readonly (readonly string[])[]) for (const t of ["submit_plan", "hand_in"]) expect(list).not.toContain(t);
    for (const t of LEAN_TASK_TOOLS) expect(isToolName(t), t).toBe(true);
  });

  it("keeps who gets which tool as it was (a safety rule: change only with the owner's yes)", () => {
    expect(CHAT_TOOLS).toEqual(["propose_task", "ask_owner"]);
    expect(GUEST_TOOLS).toEqual(["look"]);
    expect(LEAD_CHAT_TOOLS).toEqual(["propose_task", "ask_owner", "propose_brief", "propose_change", "change_setup", "look", "remember"]);
    expect(LEAD_TOOLS).toEqual(["propose_task", "ask_owner", "propose_brief", "propose_change", "note_task", "change_setup", "look", "remember"]);
    expect(AGENT_TOOLS).toEqual(["propose_task", "ask_owner", "close_task", "report_view", "request_tool", "look", "progress", "hand_in_design", "tick_check", "propose_plan", "take_stack_shots", "propose_change", "needs_full_path", "propose_lesson", "ssh"]);
  });

  it("offers read_design_system to lean runs only, read only: never an old run or a guest, never a grant", () => {
    expect(LEAN_CHAT_TOOLS).toContain("read_design_system");
    expect(LEAN_TASK_TOOLS).toContain("read_design_system");
    for (const list of [AGENT_TOOLS, CHAT_TOOLS, LEAD_CHAT_TOOLS, LEAD_TOOLS, GUEST_TOOLS, LEAN_GRANTABLE_TOOLS] as readonly (readonly string[])[]) expect(list).not.toContain("read_design_system");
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
});

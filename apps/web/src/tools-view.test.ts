import { describe, expect, it } from "vitest";
import { isToolsView, rowSource, switchedLine, toggleAgent, toolDetail, weemuuSections, type Tool, type ToolsView } from "./tools-view.ts";

const tool = (over: Partial<Tool> = {}): Tool => ({ id: "t1", kind: "agent", name: "propose_lesson", label: "Propose a lesson", about: "x", command: null, agents: [], ...over });
const v: ToolsView = {
  agents: [
    { id: "a1", name: "Duuni", role: "tech_lead", roleLabel: "Tech Lead", face: null },
    { id: "a2", name: "Olli", role: "ops", roleLabel: "Ops", face: null },
  ],
  tools: [tool({ agents: ["a2"] }), tool({ id: "t2", kind: "mcp", name: "notes", label: "notes", command: "notes-mcp --read-only" })],
};

describe("the Tools page (part 8)", () => {
  it("reads the server's answer", () => {
    expect(isToolsView(v)).toBe(true);
    expect(isToolsView({ agents: [], tools: [{ id: 1 }] })).toBe(false);
    expect(isToolsView({ roles: [], tools: [] })).toBe(false);
  });

  it("gives each Weemuu a row per tool, on where it is granted to that Weemuu only", () => {
    const s = weemuuSections(v);
    expect(s.map((x) => [x.agent.name, x.rows.map((r) => [r.tool.id, r.on])])).toEqual([
      ["Duuni", [["t1", false], ["t2", false]]],
      ["Olli", [["t1", true], ["t2", false]]],
    ]);
    expect(weemuuSections({ ...v, tools: [] })).toEqual([]);
  });

  it("turns one Weemuu on or off, the rest as they are", () => {
    expect(toggleAgent(["a2"], "a1")).toEqual(["a2", "a1"]);
    expect(toggleAgent(["a2", "a1"], "a2")).toEqual(["a1"]);
  });

  it("says where a tool comes from and what a switch did", () => {
    expect(rowSource(tool())).toBe("Weemuu");
    expect(rowSource(tool({ kind: "mcp" }))).toBe("MCP");
    expect(toolDetail(tool({ kind: "mcp", command: "notes-mcp" }))).toBe("An MCP server you added. Its runs start it with: notes-mcp");
    expect(switchedLine("Duuni", "Propose a lesson", true)).toBe("Duuni can now use Propose a lesson, from the next run.");
  });
});

// The Tools page (part 8, GET /api/tools: crew-server lean/tools.ts): what the owner gives one
// Weemuu beyond the tools every run has. A tool is one of Weemuu's own agent tools or an MCP
// server the owner added; a grant is per Weemuu and counts from its next run. Pure, so it is
// tested; tools.ts puts it on the page with textContent only.

export type Face = { colour: string; ears: string } | null;
export interface ToolAgent {
  id: string;
  name: string;
  role: string;
  roleLabel: string;
  face: Face;
}
export interface Tool {
  id: string;
  kind: "agent" | "mcp";
  name: string;
  label: string;
  about: string;
  /** An MCP server's command line; null for one of Weemuu's own tools. */
  command: string | null;
  /** Who may use it, by agent id. */
  agents: string[];
}
export interface ToolsView {
  agents: ToolAgent[];
  tools: Tool[];
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;

export function isToolsView(x: unknown): x is ToolsView {
  if (!isObj(x) || !Array.isArray(x.agents) || !Array.isArray(x.tools)) return false;
  return (
    x.agents.every((a) => isObj(a) && typeof a.id === "string" && typeof a.name === "string" && typeof a.roleLabel === "string") &&
    x.tools.every((t) => isObj(t) && typeof t.id === "string" && (t.kind === "agent" || t.kind === "mcp") && typeof t.label === "string" && Array.isArray(t.agents))
  );
}

/** The page's one sentence under its title. */
export const TOOLS_INTRO = "What each Weemuu may use beyond the tools every run has (servers, asking a teammate, its task's own). A switch counts from that Weemuu's next run.";

/** The agents after a tap on one Weemuu's switch: that one on or off, the rest as they are. */
export function toggleAgent(agents: readonly string[], id: string): string[] {
  return agents.includes(id) ? agents.filter((a) => a !== id) : [...agents, id];
}

/** One row under a Weemuu: a tool, and whether that Weemuu may use it now. */
export type ToolRow = { tool: Tool; on: boolean };

/** Each Weemuu in hiring order, with a row per tool (on or off, so a switch can be turned back on). */
export function weemuuSections(v: ToolsView): { agent: ToolAgent; rows: ToolRow[] }[] {
  if (!v.tools.length) return [];
  return v.agents.map((agent) => ({ agent, rows: v.tools.map((tool) => ({ tool, on: tool.agents.includes(agent.id) })) }));
}

/** What opens under a tool's name: where it comes from and what a grant gives. */
export function toolDetail(t: Tool): string {
  if (t.kind === "agent") return "One of Weemuu's own tools. It answers through Weemuu, so nothing outside is reached without you.";
  return `An MCP server you added. Its runs start it with: ${t.command ?? ""}`;
}

/** The short word in mono at a row's end: where the tool comes from. */
export const rowSource = (t: Tool) => (t.kind === "agent" ? "Weemuu" : "MCP");

/** The status line after a switch. */
export function switchedLine(name: string, label: string, on: boolean): string {
  return `${name} ${on ? "can now use" : "can no longer use"} ${label}, from the next run.`;
}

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
export const TOOLS_INTRO = "What your Weemuus may use beyond what every run has.";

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

// Programs: GET /api/kits (crew-server
// lean/kits.ts). Each kit Weemuu installs in user space for the Weemuus that have it: its state
// here, the disk it needs before an install, and who has it (its role's default, or the owner's say).
export type KitState = "unsupported" | "missing" | "installing" | "installed" | "failed";
export interface Kit {
  id: string;
  label: string;
  about: string;
  programs: string[];
  version: string | null;
  state: KitState;
  needMb: number;
  sizeMb: number | null;
  progress: { step: string; doneMb?: number; totalMb?: number } | null;
  error: string | null;
  agents: { id: string; byRole: boolean }[];
  roles: string[];
}
export interface KitsView {
  platform: string | null;
  installing: string | null;
  disk: { freeMb: number | null; kitsMb: number };
  agents: ToolAgent[];
  kits: Kit[];
  /** Watch the work in SolidCraft: offered on a Mac with the solidcraft kit installed. */
  view?: { offered: boolean; on: boolean };
}

/** The switch on SolidCraft's panel: its name, what it does, and the line after a tap. */
export const VIEW_WORDS = {
  label: "Show the work in SolidCraft on this Mac",
  about: "A read-only SolidCraft window shows each stage a Weemuu saves. The Weemuu can't reach the window.",
  switched: (on: boolean) => (on ? "SolidCraft will show each stage from the next run." : "SolidCraft won't show the work any more."),
};

const KIT_STATES: readonly string[] = ["unsupported", "missing", "installing", "installed", "failed"];
export function isKitsView(x: unknown): x is KitsView {
  if (!isObj(x) || !Array.isArray(x.kits) || !Array.isArray(x.agents) || !isObj(x.disk)) return false;
  return x.kits.every(
    (k) => isObj(k) && typeof k.id === "string" && typeof k.label === "string" && typeof k.about === "string" && KIT_STATES.includes(k.state as string) && typeof k.needMb === "number" && Array.isArray(k.programs) && Array.isArray(k.agents) && Array.isArray(k.roles),
  );
}

/** Megabytes in words: "150 MB", "1.8 GB". */
export const mbText = (mb: number) => (mb >= 1000 ? `${(Math.round(mb / 100) / 10).toLocaleString("en")} GB` : `${Math.max(1, Math.round(mb))} MB`);

/** The few words at a kit row's end, in mono: where it is. */
export function kitStateText(k: Kit): string {
  switch (k.state) {
    case "installed":
      return k.version ? `Installed ${k.version}` : "Installed";
    case "installing": {
      const p = k.progress;
      if (p?.doneMb !== undefined && p.totalMb) return `${p.doneMb} of ${mbText(p.totalMb)}`;
      return "Installing…";
    }
    case "failed":
      return "Didn't install";
    case "unsupported":
      return "No build here";
    default:
      return mbText(k.needMb);
  }
}

/** The one action a row offers: Install (with its size), Cancel while it installs, else none. */
export function kitAction(k: Kit, busy: string | null): { word: "Install" | "Try again" | "Cancel"; label: string; disabled: boolean } | null {
  if (k.state === "installing") return { word: "Cancel", label: `Cancel installing ${k.label}`, disabled: false };
  if (k.state === "missing" || k.state === "failed") return k.state === "failed" ? { word: "Try again", label: `Try again to install ${k.label}, ${mbText(k.needMb)}`, disabled: busy !== null } : { word: "Install", label: `Install ${k.label}, ${mbText(k.needMb)}`, disabled: busy !== null };
  return null;
}

/** Who has the kit, by name, in the team's order: "Lena, Otso", or "Nobody yet". */
export function kitWho(k: Kit, agents: readonly ToolAgent[]): string {
  const names = agents.filter((a) => k.agents.some((x) => x.id === a.id)).map((a) => a.name);
  return names.length ? names.join(", ") : "Nobody yet";
}

/** Whether one Weemuu has the kit, and whether that is its role's default. */
export const kitHas = (k: Kit, agentId: string) => k.agents.find((a) => a.id === agentId) ?? null;

/** The agents after a tap on one Weemuu's switch for a kit. */
export const toggleKit = (k: Kit, agentId: string): string[] => toggleAgent(k.agents.map((a) => a.id), agentId);

/** The status line after a kit switch. */
export const kitSwitchedLine = (name: string, label: string, on: boolean, installed: boolean) =>
  on ? `${name} has ${label}${installed ? ", from the next run." : " once it's installed."}` : `${name} no longer has ${label}, from the next run.`;

/** The disk line under Programs. */
export function diskLine(v: KitsView): string {
  const used = v.disk.kitsMb ? `Programs use ${mbText(v.disk.kitsMb)}` : "No programs installed yet";
  return v.disk.freeMb === null ? `${used}.` : `${used} · ${mbText(v.disk.freeMb)} free.`;
}

/** The sentence under Programs. */
export const PROGRAMS_INTRO = "Programs a Weemuu runs in its tasks. Weemuu installs them in its own folder, never as root, each download checked.";
/** The sentence under Connections for weemuus. */
export const CONNECTIONS_INTRO = "Weemuu's own tools and MCP servers, per Weemuu. A switch counts from that Weemuu's next run.";

import { describe, expect, it } from "vitest";
import { diskLine, isKitsView, isToolsView, kitAction, kitStateText, kitSwitchedLine, kitWho, mbText, rowSource, switchedLine, toggleAgent, toggleKit, toolDetail, VIEW_WORDS, weemuuSections, type Kit, type KitsView, type Tool, type ToolsView } from "./tools-view.ts";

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

describe("Programs", () => {
  const kit = (over: Partial<Kit> = {}): Kit => ({ id: "imagemagick", label: "ImageMagick", about: "Resizes pictures.", programs: ["magick"], version: "7.1.2", state: "missing", needMb: 150, sizeMb: null, progress: null, error: null, agents: [], roles: ["Designer"], ...over });
  const kv: KitsView = { platform: "linux-x64", installing: null, disk: { freeMb: 50_000, kitsMb: 0 }, agents: v.agents, kits: [kit()] };

  it("reads the server's answer", () => {
    expect(isKitsView(kv)).toBe(true);
    expect(isKitsView({ ...kv, kits: [{ ...kit(), state: "gone" }] })).toBe(false);
    expect(isKitsView({ ...kv, view: { offered: true, on: false } })).toBe(true);
    expect(VIEW_WORDS.about).toContain("can't reach the window");
    expect(VIEW_WORDS.switched(true)).toBe("SolidCraft will show each stage from the next run.");
    expect(VIEW_WORDS.switched(false)).toBe("SolidCraft won't show the work any more.");
    expect(isKitsView({ kits: [] })).toBe(false);
  });

  it("says where a kit is in a few words, its size before an install", () => {
    expect(kitStateText(kit())).toBe("150 MB");
    expect(kitStateText(kit({ needMb: 2030 }))).toBe("2 GB");
    expect(kitStateText(kit({ state: "installed", sizeMb: 140 }))).toBe("Installed 7.1.2");
    expect(kitStateText(kit({ state: "installing", progress: { step: "Downloading", doneMb: 34, totalMb: 150 } }))).toBe("34 of 150 MB");
    expect(kitStateText(kit({ state: "installing", progress: { step: "Installing" } }))).toBe("Installing…");
    expect(kitStateText(kit({ state: "failed" }))).toBe("Didn't install");
    expect(kitStateText(kit({ state: "unsupported" }))).toBe("No build here");
  });

  it("offers one action: Install with its size, Cancel while it installs, nothing once it's there; one install at a time", () => {
    expect(kitAction(kit(), null)).toEqual({ word: "Install", label: "Install ImageMagick, 150 MB", disabled: false });
    expect(kitAction(kit(), "jq")?.disabled).toBe(true);
    expect(kitAction(kit({ state: "failed" }), null)?.word).toBe("Try again");
    expect(kitAction(kit({ state: "installing" }), "imagemagick")).toEqual({ word: "Cancel", label: "Cancel installing ImageMagick", disabled: false });
    expect(kitAction(kit({ state: "installed" }), null)).toBeNull();
    expect(kitAction(kit({ state: "unsupported" }), null)).toBeNull();
  });

  it("names who has it, switches one Weemuu, and says so", () => {
    const k = kit({ agents: [{ id: "a2", byRole: true }] });
    expect(kitWho(k, v.agents)).toBe("Olli");
    expect(kitWho(kit(), v.agents)).toBe("Nobody yet");
    expect(toggleKit(k, "a1")).toEqual(["a2", "a1"]);
    expect(toggleKit(k, "a2")).toEqual([]);
    expect(kitSwitchedLine("Duuni", "ImageMagick", true, false)).toBe("Duuni has ImageMagick once it's installed.");
    expect(kitSwitchedLine("Duuni", "ImageMagick", true, true)).toBe("Duuni has ImageMagick, from the next run.");
    expect(kitSwitchedLine("Duuni", "ImageMagick", false, true)).toBe("Duuni no longer has ImageMagick, from the next run.");
  });

  it("says the disk in one line", () => {
    expect(diskLine(kv)).toBe("No programs installed yet · 50 GB free.");
    expect(diskLine({ ...kv, disk: { freeMb: null, kitsMb: 42 } })).toBe("Programs use 42 MB.");
    expect(mbText(0.2)).toBe("1 MB");
  });
});

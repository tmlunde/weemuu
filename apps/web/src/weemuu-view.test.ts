import { describe, expect, it } from "vitest";
import { aboutValue, heroLine, skillsValue, agentIdFrom, isAgentPage, MODE_CHOICES, modeLine, SANDBOX_CHOICES, sandboxLine, sandboxSwitchNote, pageError, programsValue, handText, houseRulesOf, isHandBody, isModelBody, notesOf, roleLine, ruleGroups, sameHand, statusLine, wayLine, weemuuHref, withNow } from "./weemuu-view.ts";

const m = (o: object = {}) => ({ id: "a1", name: "Duuni", role: "Tech Lead", status: "working" as const, doing: "Planning PHO-15", paused: false, ...o });

describe("a Weemuu's page", () => {
  it("reads its id from the address, and nothing that isn't one", () => {
    expect(agentIdFrom("?id=11111111-1111-4111-8111-111111111111")).toBe("11111111-1111-4111-8111-111111111111");
    expect(agentIdFrom("?id=../x")).toBeNull();
    expect(agentIdFrom("")).toBeNull();
    expect(weemuuHref("a 1")).toBe("/weemuu.html?id=a%201");
  });
  it("says what it does now in calm words", () => {
    expect(statusLine(m())).toEqual({ word: "Working", tone: "working", doing: "Planning PHO-15" });
    expect(statusLine(m({ status: "waiting" })).word).toBe("Waiting for you");
    expect(statusLine(m({ status: "asleep", doing: null }))).toEqual({ word: "Resting", tone: "asleep", doing: "Nothing on the go" });
    expect(statusLine(m({ paused: true })).word).toBe("Paused");
  });
  it("reads a hand and notes, and writes the hand in words", () => {
    expect(isHandBody({ hand: null })).toBe(true);
    expect(isHandBody({ hand: { informal: 1, bounce: 2 } })).toBe(true);
    expect(isHandBody({ hand: { informal: "1" } })).toBe(false);
    expect(isHandBody(null)).toBe(false);
    expect(handText({ informal: 55, bounce: 15 })).toBe("Informal 55 · Bounce 15");
    expect(sameHand({ informal: 1, bounce: 2 }, { informal: 1, bounce: 2 })).toBe(true);
    expect(notesOf({ notes: [{ id: "n1", text: "Uses pnpm" }, { id: 2 }] })).toEqual([{ id: "n1", text: "Uses pnpm" }]);
    expect(notesOf({})).toBeNull();
  });
  it("never says Working with nothing on it", () => {
    expect(statusLine(m({ doing: null }))).toEqual({ word: "Working", tone: "working", doing: "On a run that isn't on a task" });
    expect(statusLine(m({ doing: null, activity: { label: "Running the full checks", since: "2026-11-26T10:00:00.000Z" } })).doing).toBe("Running the full checks");
  });
  it("takes its status from the Now answer, so the hero and Now and lately agree", () => {
    const idle = { live: false, task: { id: "i1", title: "Plan PHO-15" }, paused: null };
    expect(withNow(m(), idle)).toMatchObject({ status: "asleep", doing: null, paused: false });
    expect(statusLine(withNow(m(), idle))).toEqual({ word: "Resting", tone: "asleep", doing: "Nothing on the go" });
    expect(withNow(m({ status: "asleep", doing: "Old task" }), { live: true, task: { id: "i2", title: "Live task" }, paused: null })).toMatchObject({ status: "working", doing: "Live task" });
    expect(withNow(m({ status: "waiting", doing: "Proposal: X" }), idle)).toMatchObject({ status: "waiting", doing: "Proposal: X" });
    expect(withNow(m(), { live: false, task: null, paused: { by: "owner", reason: null, at: null, canResume: true } }).paused).toBe(true);
  });
  it("says the model in the role line, and reads a model answer", () => {
    expect(roleLine({ role: "Tech Lead", model: { id: "claude-opus-5-5", name: "Opus" } })).toBe("Tech Lead · runs on Opus");
    expect(roleLine({ role: "Tech Lead", model: null })).toBe("Tech Lead");
    expect(roleLine({ role: "Tech Lead" })).toBe("Tech Lead");
    expect(isModelBody({ model: { id: "claude-sonnet-5-5", name: "Sonnet" } })).toBe(true);
    expect(isModelBody({ model: "claude-sonnet-5-5" })).toBe(false);
    expect(isModelBody(null)).toBe(false);
  });
  it("reads the house rules and groups them, leaving out empty groups", () => {
    const rules = houseRulesOf({ rules: [{ text: "A", who: "all" }, { text: "B", who: "lead" }, { text: 3, who: "all" }, { text: "C", who: "boss" }] })!;
    expect(rules).toEqual([{ text: "A", who: "all" }, { text: "B", who: "lead" }]);
    expect(ruleGroups(rules)).toEqual([{ title: "Every Weemuu", rules: ["A"] }, { title: "The Tech Lead", rules: ["B"] }]);
    expect(houseRulesOf({})).toBeNull();
  });
});

describe("modes, skills and values (part 4)", () => {
  const page = { member: { id: "a1", name: "Duuni", role: "Tech Lead", status: "asleep", doing: null, paused: false, mode: "manual", month: { usd: 0, cap: null, runs: 0, hours: 0 } }, face: null, hand: null, personality: "Calm.", values: "", skills: ["planning"], notes: [], models: [], library: [{ id: "planning", words: "Plans." }] };
  it("offers the five modes in order, one line each, and says auto still has limits", () => {
    expect(MODE_CHOICES.map((c) => c.id)).toEqual(["plan", "design", "manual", "accept_edits", "auto"]);
    for (const c of MODE_CHOICES) expect(c.line.length).toBeGreaterThan(20);
    expect(modeLine("auto")).toMatch(/server grants, the project's access level and its sandbox setting still hold/);
  });
  it("offers the sandbox switch, off first (the default), one line each in the owner's words", () => {
    expect(SANDBOX_CHOICES.map((c) => c.label)).toEqual(["Off", "On"]);
    expect(sandboxLine(false)).toBe("Works like Claude Code on the server, as its own user, without access to Weemuu's keys.");
    expect(sandboxLine(true)).toBe("Runs inside a box (bwrap) with only its work folder.");
    // Switching asks once: Claude keeps sessions per OS user, so open conversations start fresh.
    expect(sandboxSwitchNote("Olli")).toBe("Olli starts fresh in open conversations; what was said stays visible.");
  });
  it("reads GET /api/agents/<id> only when it has what the page draws", () => {
    expect(isAgentPage(page)).toBe(true);
    expect(isAgentPage({ ...page, member: { ...page.member, mode: "yolo" } })).toBe(false);
    expect(isAgentPage({ ...page, member: { ...page.member, sandbox: true } })).toBe(true);
    expect(isAgentPage({ ...page, member: { ...page.member, sandbox: "on" } })).toBe(false);
    expect(isAgentPage({ ...page, face: { colour: "#2E4FA3", ears: "round" } })).toBe(false);
    expect(isAgentPage({ ...page, values: null })).toBe(false);
    expect(isAgentPage(null)).toBe(false);
    // How it thinks: a known way or none; the four choices when the server sends them.
    const ways = [{ id: "explorer", name: "Explorer", line: "Asks what if." }];
    expect(isAgentPage({ ...page, member: { ...page.member, way: "explorer" }, ways })).toBe(true);
    expect(isAgentPage({ ...page, member: { ...page.member, way: null } })).toBe(true);
    expect(isAgentPage({ ...page, member: { ...page.member, way: "wizard" } })).toBe(false);
    expect(isAgentPage({ ...page, ways: [{ id: "wizard", name: "W", line: "x" }] })).toBe(false);
  });
  it("says the chosen way's line, or that none is set", () => {
    const ways = [{ id: "skeptic" as const, name: "Skeptic", line: "Questions everything, finds what breaks." }];
    expect(wayLine("Kooti", "skeptic", ways)).toBe("Questions everything, finds what breaks. It's in every run Kooti starts.");
    expect(wayLine("Kooti", null, ways)).toBe("Kooti has no way of thinking set. Pick one, and it goes into every run.");
  });
  it("a gone or unknown Weemuu isn't on the team", () => {
    expect(pageError(404)?.text).toMatch(/isn't on the team/);
    expect(pageError(409)?.text).toMatch(/isn't on the team/);
    expect(pageError(401)).toBeNull();
  });
});

describe("the page's folded rows (H3)", () => {
  const ways = [{ id: "explorer" as const, name: "Explorer", line: "x" }];
  it("the hero says role · way; the rows say a few words", () => {
    expect(heroLine({ role: "Designer", way: "explorer" }, ways)).toBe("Designer · Explorer");
    expect(heroLine({ role: "Designer", way: null }, ways)).toBe("Designer");
    expect(aboutValue("Curious, quick, two options.\nYou work in your own folder.")).toBe("Curious, quick, two options.");
    expect(aboutValue("  ")).toBe("Not written yet");
    expect(aboutValue("x".repeat(60))).toBe(`${"x".repeat(47)}…`);
    expect(skillsValue(["planning", "review"])).toBe("Planning, Review");
    expect(skillsValue(["design", "cad"])).toBe("Design, CAD");
    expect(skillsValue([])).toBe("None");
  });
});

describe("its programs (kits)", () => {
  it("names the kits it has, says which aren't installed yet, and None", () => {
    const kits = { kits: [{ label: "ImageMagick", state: "installed", agents: [{ id: "a1" }] }, { label: "Blender", state: "missing", agents: [{ id: "a1" }] }, { label: "jq and yq", state: "installed", agents: [{ id: "a2" }] }] };
    expect(programsValue(kits, "a1")).toBe("ImageMagick · Blender, not installed yet");
    expect(programsValue(kits, "a3")).toBe("None");
    expect(programsValue({ error: "forbidden" }, "a1")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { SPOKEN_RULE } from "@workforce/shared/spoken";
import { addressee, chatSystem, promptFor, replyOf, STOP_WORDS, stopOf, stopWords, titleFrom } from "./chat-reply.ts";

const line = (m: unknown) => `${JSON.stringify(m)}\n`;
const tool = (name: string, input: unknown) => line({ type: "assistant", message: { content: [{ type: "tool_use", id: name, name, input }] } });
const result = (result: string, isError = false) => line({ type: "result", subtype: "success", is_error: isError, result });

describe("replyOf", () => {
  it("reads the reply and folds the tool calls: servers first, with the count and seconds", () => {
    const out = line({ type: "system", subtype: "init" }) + tool("mcp__crew__ssh", { server: "photon02", command: "systemctl status catalog-api" }) + tool("mcp__crew__ssh", { server: "photon02", command: "journalctl -u catalog-api -n 50" }) + tool("Read", { file_path: "/x/deploy/compose.yml" }) + result("Found it.");
    expect(replyOf(out, 41_200)).toEqual({
      text: "Found it.",
      resultText: "Found it.",
      isError: false,
      voice: [{ text: "Found it.", mood: "calm", stress: [] }],
      tools: {
        calls: 3,
        seconds: 41,
        what: "Looked at photon02",
        items: [
          { t: "step", id: "mcp__crew__ssh", tool: "ssh", arg: "photon02, systemctl status catalog-api", result: null, ok: null },
          { t: "step", id: "mcp__crew__ssh", tool: "ssh", arg: "photon02, journalctl -u catalog-api -n 50", result: null, ok: null },
          { t: "step", id: "Read", tool: "Read", arg: "/x/deploy/compose.yml", result: null, ok: null },
        ],
      },
    });
  });

  it("has no fold without tool calls, and no text from an error result", () => {
    expect(replyOf(result("Hello"), 900)).toMatchObject({ text: "Hello", tools: null });
    expect(replyOf(result("Claude AI usage limit reached|1764590400", true), 900)).toMatchObject({ text: null, isError: true });
    expect(replyOf(tool("Read", { file_path: "a" }) + tool("Glob", { pattern: "*.ts" }), 10).tools?.what).toBe("Read 2 things");
    expect(replyOf(tool("mcp__crew__ask_agent", { name: "Duuni", question: "?" }), 10).tools?.what).toBe("Asked Duuni");
  });

  it("takes out the tags saying how it is said, and keeps them as the reply's voice", () => {
    expect(replyOf(result("⟪happy⟫The map page ⟪^works⟫ now. ⟪ask⟫Shall I ⟪^ship⟫ it?"), 900)).toMatchObject({
      text: "The map page works now. Shall I ship it?",
      voice: [
        { text: "The map page works now.", mood: "happy", stress: ["works"] },
        { text: "Shall I ship it?", mood: "ask", stress: ["ship"] },
      ],
    });
    // A reply of tags only is no reply.
    expect(replyOf(result("⟪calm⟫"), 900).text).toBe("Done for now.");
  });

  it("tells the owner's chats and the coffee machine to tag their words; never a teammate's answer", () => {
    expect(chatSystem({ name: "Duuni", role: "Tech Lead", team: ["Duuni"], peer: false })).toContain(SPOKEN_RULE);
    expect(chatSystem({ name: "Duuni", role: "Tech Lead", team: ["Duuni"], peer: false, coffee: true })).toContain(SPOKEN_RULE);
    expect(chatSystem({ name: "Duuni", role: "Tech Lead", team: ["Duuni"], peer: true })).not.toContain(SPOKEN_RULE);
  });
});

describe("stopOf: one stop line for every thread", () => {
  const done = { status: "done" as const, exitReason: "done", signedOut: false };
  it("is null for a reply, and names signed out, the usage limit, a pause or a failure", () => {
    expect(stopOf(done, { text: "Hi", resultText: "Hi", isError: false })).toBeNull();
    expect(stopOf({ status: "failed", exitReason: "Claude is signed out", signedOut: true }, { text: null, resultText: "Invalid API key", isError: true })).toBe("signed_out");
    expect(stopOf({ status: "failed", exitReason: "error: x", signedOut: false }, { text: null, resultText: "Claude AI usage limit reached|1764590400", isError: true })).toBe("usage_limit");
    expect(stopOf({ status: "failed", exitReason: "exit 1", signedOut: false }, { text: null, resultText: "You've hit your limit · resets 3pm (Europe/Oslo)", isError: true })).toBe("usage_limit");
    expect(stopOf({ status: "stopped", exitReason: "paused", signedOut: false }, { text: null, resultText: null, isError: false })).toBe("paused");
    expect(stopOf({ status: "failed", exitReason: "no result (exit 3)", signedOut: false }, { text: null, resultText: null, isError: false })).toBe("failed");
    // A reply that merely talks about limits is a reply.
    expect(stopOf(done, { text: "Your nginx hit your limit of 100 connections", resultText: "Your nginx hit your limit of 100 connections", isError: false })).toBeNull();
    expect(stopOf(done, { text: "Claude AI usage limit reached|1764590400", resultText: "Claude AI usage limit reached|1764590400", isError: false })).toBe("usage_limit");
    expect(Object.keys(STOP_WORDS).sort()).toEqual(["failed", "looping", "not_installed", "paused", "signed_out", "stuck", "team_not_installed", "team_signed_out", "usage_limit"]);
  });

  it("names whose sign-in ran out: the team's own (the agent user's) or Weemuu's", () => {
    const refused = { status: "failed" as const, exitReason: "Claude is signed out", signedOut: true };
    const said = { text: null, resultText: "Invalid API key", isError: true };
    expect(stopOf({ ...refused, signedOutAs: "team" }, said)).toBe("team_signed_out");
    expect(stopOf({ ...refused, signedOutAs: "server" }, said)).toBe("signed_out");
    expect(stopOf(refused, said)).toBe("signed_out");
    expect(STOP_WORDS.team_signed_out).toBe("The team's own Claude sign-in has run out, so no Weemuu can answer. Sign in for the team, then send your message again.");
  });

  it("says the watchdog stopped a run, stuck or looping, even after some words (part 8)", () => {
    expect(stopOf({ status: "stopped", exitReason: "stopped: watchdog: stuck, no progress for 46 minutes", signedOut: false }, { text: "Looking…", resultText: null, isError: false })).toBe("stuck");
    expect(stopOf({ status: "stopped", exitReason: "stopped: watchdog: looping, the same step 6 times in a row (Reading a.ts)", signedOut: false }, { text: null, resultText: null, isError: false })).toBe("looping");
    expect(stopOf({ status: "stopped", exitReason: "stopped: the owner stopped this Weemuu", signedOut: false }, { text: null, resultText: null, isError: false })).toBe("failed");
    expect(STOP_WORDS.looping).toMatch(/^Weemuu's watchdog stopped this run/);
  });
});

describe("titles, addressees and prompts", () => {
  it("titles a thread from its first line, cut at a word", () => {
    expect(titleFrom("map.photon.example gives 502 since this morning.\nCan you look?")).toBe("map.photon.example gives 502 since this morning.");
    expect(titleFrom("@Olli " + "word ".repeat(30))).toMatch(/^word( word)+…$/);
    expect(titleFrom("  ")).toBe("New conversation");
  });

  it("answers with the member named first, else the first member", () => {
    const m = [{ name: "Olli" }, { name: "Duuni" }];
    expect(addressee("Can you look?", m)?.name).toBe("Olli");
    expect(addressee("Duuni, can you look?", m)?.name).toBe("Duuni");
    expect(addressee("what do you think @duuni", m)?.name).toBe("Duuni");
    // The name said first answers, not the first member named anywhere.
    const two = [{ name: "Bob" }, { name: "Duuni" }];
    expect(addressee("@Duuni  @Bob refuses to work", two)?.name).toBe("Duuni");
    expect(addressee("ask @Bob, or @Duuni", two)?.name).toBe("Bob");
    expect(addressee("@Duuni2 hi", two)?.name).toBe("Bob");
    expect(addressee("Duuniverse", m)?.name).toBe("Olli");
    expect(addressee("x", [])).toBeNull();
  });

  it("gives the context and earlier lines on a member's first turn only", () => {
    const context = { title: "502", project: { name: "Photon Scan", about: "scans", access: "read" }, task: "PHO-41", others: [{ title: "Catch env renames", last: "Kooti: I can add a test" }], members: ["Olli", "Duuni"], earlier: [{ who: "You", text: "map gives 502" }] };
    const first = promptFor({ first: true, context, from: "You", text: "Duuni, what changed?" });
    expect(first).toContain("the project Photon Scan (scans)");
    expect(first).toContain('- "Catch env renames": Kooti: I can add a test');
    expect(first).toContain("You: map gives 502");
    expect(first.endsWith("You: Duuni, what changed?")).toBe(true);
    expect(promptFor({ first: false, context, from: "You", text: "And now?" })).toBe("You: And now?");
  });
});

describe("a run whose claude isn't there", () => {
  const none = { text: null, resultText: null, isError: false };
  it("is not_installed (Weemuu's own user) or team_not_installed (the agent user), never 'No answer came this time'", () => {
    expect(stopOf({ status: "failed", exitReason: "didn't start: Claude Code isn't installed for deploy", signedOut: false, notInstalled: { as: "server", user: "deploy" } }, none)).toBe("not_installed");
    expect(stopOf({ status: "failed", exitReason: "didn't start: Claude Code isn't installed for weemuu-agent", signedOut: false, notInstalled: { as: "team", user: "weemuu-agent" } }, none)).toBe("team_not_installed");
    expect(stopOf({ status: "failed", exitReason: "exit 1", signedOut: false, notInstalled: null }, none)).toBe("failed");
  });
  it("names the user whose Claude Code is missing, and where to set it up", () => {
    const users = { server: "deploy", team: "weemuu-agent" };
    expect(stopWords("team_not_installed", users)).toBe("Claude Code isn't installed for weemuu-agent. Set it up in Setup → Claude.");
    expect(stopWords("not_installed", users)).toBe("Claude Code isn't installed for deploy. Set it up in Setup → Claude.");
    expect(stopWords("team_not_installed", null)).toBe(STOP_WORDS.team_not_installed);
    expect(stopWords("failed", users)).toBe(STOP_WORDS.failed);
  });
});

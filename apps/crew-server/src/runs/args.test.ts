// What a run of claude -p gets: the mode as --permission-mode, the profile's args with this
// run's own MCP file, the token only in the MCP server's environment, and the result read.
import { describe, expect, it } from "vitest";
import { claudeArgs, runEnv, runMcpConfig } from "./args.ts";
import { AGENT_MODES, asksOwner, permissionMode, PERMISSION_MODE } from "./mode.ts";
import { leanSchemaFor } from "./schema.ts";
import { readStream, signedOut, StreamReader } from "./stream.ts";

const profile = { args: ["--restricted", "--tools", "Bash,Read", "--settings", "/a/settings.json", "--mcp-config", "/a/mcp.json", "--strict-mcp-config"] };
const base = { profile, mcpConfigPath: "/run/mcp.json", model: "m", session: { id: "s1", resume: false } } as const;

describe("modes", () => {
  it("maps each mode to a permission mode claude knows, never bypassPermissions", () => {
    expect(PERMISSION_MODE).toEqual({ plan: "plan", design: "auto", manual: "auto", accept_edits: "auto", auto: "auto" });
    for (const m of AGENT_MODES) expect(permissionMode(m)).not.toMatch(/bypass|dontAsk/);
  });
  it("runs an unknown mode as manual: auto mode, with Allow cards", () => {
    expect(permissionMode("yolo")).toBe("auto");
    expect(permissionMode(undefined)).toBe("auto");
    expect(asksOwner("yolo")).toBe(true);
    expect(asksOwner(undefined)).toBe(true);
    expect(asksOwner("auto")).toBe(false);
    expect(asksOwner("plan")).toBe(false);
  });
});

describe("claudeArgs", () => {
  it("adds stream-json, the model, the mode and the session to the profile, with this run's MCP file", () => {
    const a = claudeArgs({ ...base, mode: "manual" });
    expect(a).toEqual(["-p", "--output-format", "stream-json", "--verbose", "--model", "m", "--restricted", "--tools", "Bash,Read", "--settings", "/a/settings.json", "--mcp-config", "/run/mcp.json", "--strict-mcp-config", "--permission-mode", "auto", "--session-id", "s1"]);
  });
  it("resumes a session, adds the system prompt, and keeps MCP strict when the profile has no config", () => {
    const a = claudeArgs({ ...base, profile: { args: ["--tools", ""] }, mode: "auto", system: "You are Ada", session: { id: "s2", resume: true } });
    expect(a.join(" ")).toContain("--system-prompt You are Ada --tools  --mcp-config /run/mcp.json --strict-mcp-config --permission-mode auto --resume s2");
  });
  it("adds the skills plugin, the Skill tool and its allow only when the run has skills", () => {
    const a = claudeArgs({ ...base, mode: "manual", pluginDir: "/run/weemuu-skills" });
    expect(a.join(" ")).toContain("--tools Bash,Read,Skill --settings /a/settings.json --mcp-config /run/mcp.json --strict-mcp-config --plugin-dir /run/weemuu-skills --allowedTools Skill --permission-mode auto");
    expect(claudeArgs({ ...base, profile: { args: ["--tools", ""] }, mode: "manual", pluginDir: "/p" }).join(" ")).toContain("--tools Skill ");
  });
  it("a run with Weemuu's permission tool works in auto mode and asks the owner what auto mode would ask; never in plan or auto (stuck-work §3, §9)", () => {
    expect(claudeArgs({ ...base, mode: "manual", promptTool: true }).join(" ")).toContain("--permission-mode auto --permission-prompt-tool mcp__crew__permission --session-id s1");
    expect(claudeArgs({ ...base, mode: "design", promptTool: true }).join(" ")).toContain("--permission-mode auto --permission-prompt-tool mcp__crew__permission");
    expect(claudeArgs({ ...base, mode: "accept_edits", promptTool: true }).join(" ")).toContain("--permission-mode auto --permission-prompt-tool mcp__crew__permission");
    for (const mode of ["plan", "auto"] as const) expect(claudeArgs({ ...base, mode, promptTool: true })).not.toContain("--permission-prompt-tool");
    expect(claudeArgs({ ...base, mode: "manual" })).not.toContain("--permission-prompt-tool");
  });
  it("refuses a profile that sets the runner's own flags, so it can't loosen the mode", () => {
    for (const f of ["--permission-prompt-tool", "--permission-prompts", "--disallowedTools", "--plugin-dir", "--allowedTools", "--permission-mode", "--dangerously-skip-permissions", "--resume", "--model", "--mcp-config=/x"]) {
      expect(() => claudeArgs({ ...base, profile: { args: [...profile.args, f] }, mode: "manual" }), f).toThrow();
    }
  });
});

describe("runMcpConfig and runEnv", () => {
  it("puts the token and the run's tools only in the MCP server's environment", () => {
    const c = runMcpConfig({ server: { command: "node", args: ["main.ts"] }, crewUrl: "http://127.0.0.1:3200", token: "tok", tools: ["ask_owner"] });
    expect(c.mcpServers.crew).toEqual({ type: "stdio", command: "node", args: ["main.ts"], env: { CREW_URL: "http://127.0.0.1:3200", WEEMUU_RUN_TOKEN: "tok", CREW_TOOLS: "ask_owner" } });
  });
  it("passes claude's sign-in and the profile's env, none of Weemuu's secrets", () => {
    const e = runEnv({ PATH: "/bin", HOME: "/h", ANTHROPIC_API_KEY: "sk", CREW_BOARD_TOKEN: "b", WEEMUU_RUN_TOKEN: "p", CLAUDE_CODE_OAUTH_TOKEN: "o" }, { args: [], env: { CLAUDE_CODE_TMPDIR: "/tmp/x" } });
    expect(e).toEqual({ PATH: "/bin", HOME: "/h", CLAUDE_CODE_OAUTH_TOKEN: "o", CLAUDE_CODE_TMPDIR: "/tmp/x" });
  });
});

describe("reading the stream", () => {
  const result = { type: "result", subtype: "success", is_error: false, result: "ok", total_cost_usd: 0.5, usage: { input_tokens: 1, cache_read_input_tokens: 2, output_tokens: 3 }, session_id: "s9" };
  it("reads the session, model, cost and tokens, across chunks split mid-line", () => {
    const text = `${JSON.stringify({ type: "system", subtype: "init", session_id: "s1", model: "m1" })}\nnot json\n${JSON.stringify(result)}\n`;
    const r = new StreamReader();
    for (let i = 0; i < text.length; i += 7) r.push(text.slice(i, i + 7));
    expect(r.end()).toMatchObject({ sawResult: true, isError: false, costUsd: 0.5, tokensIn: 3, tokensOut: 3, sessionId: "s9", model: "m1", plain: "not json\n" });
  });
  it("has no cost without a result", () => {
    expect(readStream(JSON.stringify({ type: "system", subtype: "init", session_id: "s1" }))).toMatchObject({ sawResult: false, isError: true, costUsd: null, tokensIn: null, sessionId: "s1" });
  });
  it("finds a sign-in refusal only where claude speaks, and only in a failed run", () => {
    const re = /Invalid API key/;
    const said = readStream(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "Invalid API key" }] } }));
    expect(signedOut(said, "", 1, re)).toBe(false);
    expect(signedOut(readStream(JSON.stringify({ ...result, is_error: true, result: "Invalid API key" })), "", 1, re)).toBe(true);
    expect(signedOut(readStream(""), "Error: Invalid API key", 1, re)).toBe(true);
    expect(signedOut(readStream(JSON.stringify({ ...result, result: "Invalid API key" })), "", 0, re)).toBe(false);
  });
});

describe("the lean schema", () => {
  it("is lean on a real install, the test schema's own otherwise", () => {
    expect(leanSchemaFor("public")).toBe("lean");
    expect(leanSchemaFor("t_abc")).toBe("t_abc_lean");
  });
});

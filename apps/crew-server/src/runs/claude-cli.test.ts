// The claude CLI as Weemuu calls it once (runs/claude-cli.ts): reading its stream-json, the clean
// env, its version and the spawn with a fake claude.
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { atLeast, claudeReady, createSpawn, MIN_CLAUDE_VERSION, parseStream, parseVersion, replyEnv } from "./claude-cli.ts";

const lines = (...m: unknown[]) => m.map((x) => JSON.stringify(x)).join("\n");
const assistantUse = (id: string, name: string, input: unknown) => ({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
const toolResult = (id: string, text: string, isError = false) => ({
  type: "user",
  message: { content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text }], ...(isError ? { is_error: true } : {}) }] },
});
const result = (over: Record<string, unknown> = {}) => ({
  type: "result",
  subtype: "success",
  is_error: false,
  result: "  I've proposed it.  ",
  total_cost_usd: 0.0123,
  usage: { input_tokens: 100, cache_creation_input_tokens: 20, cache_read_input_tokens: 5, output_tokens: 40 },
  ...over,
});

describe("parseStream", () => {
  it("reads the reply, the cost and the calls to Weemuu's tools with Weemuu's answers", () => {
    const out = parseStream(
      lines(
        { type: "system", subtype: "init" },
        assistantUse("u1", "mcp__crew__propose_task", { title: "Add a hello script" }),
        toolResult("u1", '{"taskId":"t1","proposalsLeft":1}'),
        assistantUse("u2", "mcp__crew__ask_owner", { question: "Which repo?" }),
        toolResult("u2", "You can only ask about your own task.", true),
        result(),
      ) + "\nnot json\n",
      ["propose_task", "ask_owner"],
    );
    expect(out).toEqual({
      text: "I've proposed it.",
      isError: false,
      costUsd: 0.0123,
      inputTokens: 125,
      outputTokens: 40,
      otherTools: [],
      tools: [
        { tool: "propose_task", input: { title: "Add a hello script" }, ok: true, result: { taskId: "t1", proposalsLeft: 1 } },
        { tool: "ask_owner", input: { question: "Which repo?" }, ok: false, result: null },
      ],
    });
  });

  it("ignores other tools and results it didn't see asked for", () => {
    const out = parseStream(lines(assistantUse("u1", "Bash", { command: "ls" }), toolResult("u1", "{}"), toolResult("u9", '{"taskId":"x"}'), result()));
    expect(out.tools).toEqual([]);
    expect(out.otherTools).toEqual(["Bash"]);
  });

  it("is an error without a successful result line", () => {
    expect(parseStream("").isError).toBe(true);
    expect(parseStream(lines(result({ subtype: "error_max_turns" }))).isError).toBe(true);
    expect(parseStream(lines(result({ is_error: true }))).isError).toBe(true);
    expect(parseStream(lines(result({ total_cost_usd: "x", usage: {} })))).toMatchObject({ costUsd: null, inputTokens: null, outputTokens: null });
  });
});

describe("replyEnv", () => {
  it("passes what the CLI needs to find its sign-in, and none of Weemuu's secrets", () => {
    const env = replyEnv({
      PATH: "/bin",
      HOME: "/home/o",
      CREW_OWNER_PASSWORD_HASH: "h",
      CREW_DATABASE_URL: "postgres://x",
      BETTER_AUTH_SECRET: "s",
      WEEMUU_RUN_TOKEN: "other",
      ANTHROPIC_API_KEY: "sk-ant-api",
      CLAUDE_CODE_OAUTH_TOKEN: "plan",
    });
    // No API key: a call runs on the owner's plan, never billed to the API.
    expect(env).toEqual({ PATH: "/bin", HOME: "/home/o", CLAUDE_CODE_OAUTH_TOKEN: "plan" });
  });
});

describe("the claude CLI's version", () => {
  it("reads it and compares it", () => {
    expect(parseVersion("2.1.327 (Claude Code)\n")).toEqual([2, 1, 327]);
    expect(parseVersion("claude")).toBeNull();
    expect(atLeast([2, 1, 327], "2.1.327")).toBe(true);
    expect(atLeast([2, 2, 0], "2.1.327")).toBe(true);
    expect(atLeast([3, 0, 0], "2.1.327")).toBe(true);
    expect(atLeast([2, 1, 326], "2.1.327")).toBe(false);
    expect(atLeast([1, 9, 999], "2.1.327")).toBe(false);
  });

  it("is ready only for a CLI at least as new as the one the flags were checked with", async () => {
    const answers = (stdout: string) => async () => ({ stdout });
    expect(await claudeReady("claude", answers(`${MIN_CLAUDE_VERSION} (Claude Code)`))).toEqual({ ok: true, version: MIN_CLAUDE_VERSION });
    expect(await claudeReady("claude", answers("2.0.1 (Claude Code)"))).toEqual({ ok: false, code: "claude_too_old", reason: `the claude CLI is 2.0.1, older than ${MIN_CLAUDE_VERSION}`, version: "2.0.1" });
    expect(await claudeReady("claude", answers("hello"))).toMatchObject({ ok: false, code: "claude_unknown", version: null });
    const missing = async () => Promise.reject(Object.assign(new Error("spawn claude ENOENT"), { code: "ENOENT" }));
    expect(await claudeReady("claude", missing)).toEqual({ ok: false, code: "claude_missing", reason: "the claude CLI isn't installed", version: null });
    expect(await claudeReady("claude", async () => Promise.reject(new Error("timeout")))).toMatchObject({ ok: false });
  });
});

describe.skipIf(process.platform === "win32")("spawnClaude, with a fake claude", () => {
  let dir = "";
  const fake = async (body: string) => {
    dir = await mkdtemp(join(tmpdir(), "crew-fake-claude-"));
    const bin = join(dir, "claude");
    // A sh wrapper, since node's path may hold spaces a #! line can't.
    await writeFile(`${bin}.js`, `${body}\n`);
    await writeFile(bin, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} "$0.js" "$@"\n`);
    await chmod(bin, 0o755);
    return bin;
  };
  const opts = (timeoutMs = 5000) => ({ input: "hello on stdin", cwd: tmpdir(), timeoutMs, env: { PATH: process.env.PATH } });
  const cleanup = () => rm(dir, { recursive: true, force: true });

  it("passes the input on stdin and reads stdout", async () => {
    const bin = await fake(`let i = ""; process.stdin.on("data", (d) => (i += d)); process.stdin.on("end", () => { process.stdout.write(JSON.stringify({ got: i, args: process.argv.slice(2) })); });`);
    try {
      const r = await createSpawn()(bin, ["-p", "--model", "haiku"], opts());
      expect(r).toMatchObject({ code: 0, timedOut: false });
      expect(JSON.parse(r.stdout)).toEqual({ got: "hello on stdin", args: ["-p", "--model", "haiku"] });
    } finally {
      await cleanup();
    }
  });

  it("stops a claude that runs too long with SIGTERM, then SIGKILL if it ignores that", async () => {
    const bin = await fake(`process.on("SIGTERM", () => {}); process.stdout.write("started"); setInterval(() => {}, 1000);`);
    try {
      const started = Date.now();
      const r = await createSpawn({ killGraceMs: 200 })(bin, [], opts(300));
      expect(r).toMatchObject({ timedOut: true, code: null, stdout: "started" });
      expect(Date.now() - started).toBeLessThan(4000);
    } finally {
      await cleanup();
    }
  });

  it("keeps at most maxOutput of stdout and stops the process", async () => {
    const bin = await fake(`const chunk = "x".repeat(64 * 1024); const t = setInterval(() => process.stdout.write(chunk), 1);`);
    try {
      const r = await createSpawn({ killGraceMs: 200, maxOutput: 256 * 1024 })(bin, [], opts(10_000));
      expect(r.stdout.length).toBe(256 * 1024);
      expect(r.timedOut).toBe(false);
      expect(r.code).not.toBe(0);
    } finally {
      await cleanup();
    }
  });

  it("fails with ENOENT when there is no claude, so the call fails", async () => {
    await expect(createSpawn()(join(tmpdir(), "no-such-claude-here"), [], opts())).rejects.toMatchObject({ code: "ENOENT" });
  });
});


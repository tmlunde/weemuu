// The one Claude runner against the test database and a fake claude (a node script): a run
// with a result, a sign-in refusal, a run that leaves no result, a paused Weemuu's run held
// back before it starts (no budget: ), stop()'s SIGINT → SIGTERM, and runs left open by a restart marked lost.
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { hashToken, runIdentity } from "./identify.ts";
import { PICTURE_MARK, runner, type RunAgent, type RunnerDeps, type RunSpec } from "./runner.ts";
import { leanSchema } from "./schema.ts";
import { HONEST_BY_DEFAULT, HOUSE_RULE } from "./skills.ts";
import { RunError, runStore, type RunStore } from "./store.ts";

const FAKE = String.raw`
const fs = require("node:fs");
const argv = process.argv.slice(2);
const out = (m, then) => process.stdout.write(JSON.stringify(m) + "\n", then);
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", () => {
  const at = argv.indexOf("--mcp-config");
  const mcp = at >= 0 ? JSON.parse(fs.readFileSync(argv[at + 1], "utf8")) : null;
  const s = argv.indexOf("--session-id") >= 0 ? argv.indexOf("--session-id") : argv.indexOf("--resume");
  const sid = argv[s + 1];
  const mode = input.trim();
  const usage = { input_tokens: 10, cache_creation_input_tokens: 5, cache_read_input_tokens: 100, output_tokens: 20 };
  const forever = () => setInterval(() => {}, 1000);
  if (mode === "stubborn") {
    process.on("SIGINT", () => out({ type: "fake", got: "SIGINT" }));
    process.on("SIGTERM", () => out({ type: "fake", got: "SIGTERM" }, () => process.exit(143)));
  }
  const pd = argv.indexOf("--plugin-dir");
  const skills = pd >= 0 ? fs.readdirSync(argv[pd + 1] + "/skills").sort().map((n) => [n, fs.readFileSync(argv[pd + 1] + "/skills/" + n + "/SKILL.md", "utf8").split("\n")[1]]) : null;
  const st = argv.indexOf("--settings");
  const settings = st >= 0 && fs.existsSync(argv[st + 1]) ? JSON.parse(fs.readFileSync(argv[st + 1], "utf8")) : null;
  const pathDirs = (process.env.PATH || "").split(":");
  const programs = pathDirs[0] && /weemuu-run-|\/agent-/.test(pathDirs[0]) && fs.existsSync(pathDirs[0]) ? fs.readdirSync(pathDirs[0]).sort().map((n) => [n, fs.readFileSync(pathDirs[0] + "/" + n, "utf8"), fs.statSync(pathDirs[0] + "/" + n).mode & 0o777]) : null;
  out({ type: "system", subtype: "init", session_id: sid, model: "claude-fake-1", argv, mcp, skills, envKeys: Object.keys(process.env).sort(), cwd: process.cwd(), path: process.env.PATH, settings, programs });
  if (mode === "success") {
    out({ type: "assistant", message: { content: [{ type: "text", text: "Working on it. Invalid API key is just words here." }] } });
    out({ type: "result", subtype: "success", is_error: false, result: "All done", total_cost_usd: 0.0123, usage, session_id: sid });
  } else if (mode === "auth") {
    out({ type: "result", subtype: "success", is_error: true, result: "Invalid API key · Please run /login", session_id: sid }, () => (process.exitCode = 1));
  } else if (mode === "crash") {
    process.exitCode = 3;
  } else if (mode === "hang" || mode === "stubborn") {
    forever();
  } else if (mode === "resumed") {
    // A resumed session repeats its last result first (num_turns 0), then does the new turn's work.
    process.on("SIGINT", () => out({ type: "fake", got: "SIGINT" }, () => process.exit(130)));
    out({ type: "result", subtype: "success", is_error: false, num_turns: 0, duration_api_ms: 0, result: "", total_cost_usd: 4.41, usage, session_id: sid });
    let n = 0;
    const work = setInterval(() => {
      out({ type: "assistant", message: { content: [{ type: "text", text: "step " + n }] } });
      if (++n === 8) {
        clearInterval(work);
        out({ type: "result", subtype: "success", is_error: false, num_turns: 3, result: "Checked", total_cost_usd: 4.6, usage, session_id: sid }, () => process.exit(0));
      }
    }, 100);
  } else if (mode === "pictures") {
    // A run that looks at nine screenshots: claude repeats each, as base64, in its output (near 1 MB each).
    const png = "iVBORw0KGgo" + "A".repeat(1024 * 1024);
    for (let i = 0; i < 9; i++) {
      out({ type: "user", message: { role: "user", content: [{ tool_use_id: "t" + i, type: "tool_result", content: [{ type: "image", source: { type: "base64", data: png, media_type: "image/png" } }] }] }, tool_use_result: { type: "image", file: { base64: png, type: "image/png" } } });
    }
    out({ type: "result", subtype: "success", is_error: false, result: "Looked", total_cost_usd: 0.5, usage, session_id: sid });
  } else if (mode === "lingers" || mode === "lingers-stubborn") {
    // Its result is in, but a background command (a web server) keeps it alive, as claude -p does.
    if (mode === "lingers-stubborn") process.on("SIGINT", () => out({ type: "fake", got: "SIGINT" }));
    out({ type: "result", subtype: "success", is_error: false, result: "All done", total_cost_usd: 4.41, usage, session_id: sid });
    forever();
  }
});
`;

const AUTH = /Invalid API key|Please run \/login/i;
let dir: string;
let bin: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "runs-test-"));
  bin = join(dir, "claude");
  await writeFile(`${bin}.js`, FAKE);
  // A sh wrapper, since node's path may hold spaces a #! line can't; exec keeps one process.
  await writeFile(bin, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} "$0.js" "$@"\n`);
  await chmod(bin, 0o755);
});
afterAll(() => rm(dir, { recursive: true, force: true }));

type Init = { cwd: string;  skills: [string, string][] | null; argv: string[]; mcp: { mcpServers: Record<string, { command: string; args: string[]; env?: Record<string, string> }> & { crew: { command: string; args: string[]; env: Record<string, string> } } }; envKeys: string[]; path: string; settings: { env: { PATH: string } }; programs: [string, string, number][] | null };

async function until<T>(f: () => Promise<T | null | undefined | false>, ms = 5000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe.skipIf(!testDatabaseUrl)("runClaude", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let store: RunStore;
  let s: string;
  let agent: RunAgent;
  let signedOut: ReturnType<typeof vi.fn>;
  let spawned: number;

  const deps = (o: Partial<RunnerDeps> = {}): RunnerDeps => ({
    store,
    paused: async () => false,
    onSignedOut: signedOut as unknown as () => void,
    authRefused: AUTH,
    bin,
    defaultModel: "claude-default",
    crewUrl: "http://127.0.0.1:1",
    mcpServer: { command: process.execPath, args: ["agent-tools-main.ts"] },
    env: { PATH: process.env.PATH, HOME: "/nowhere", ANTHROPIC_API_KEY: "sk-must-not-pass", CREW_BOARD_TOKEN: "secret" },
    tmpRoot: dir,
    spawn: ((...a: Parameters<typeof spawn>) => {
      spawned++;
      return spawn(...a);
    }) as typeof spawn,
    graceMs: 300,
    ...o,
  });
  const spec = (prompt: string, o: Partial<RunSpec> = {}): RunSpec => ({
    agent,
    kind: "task",
    prompt,
    cwd: dir,
    tools: ["ask_owner", "close_task"],
    profile: { args: ["--restricted", "--tools", "Bash,Read", "--settings", "/agent/settings.json", "--mcp-config", "/agent/mcp.json", "--strict-mcp-config"], env: { CLAUDE_CODE_TMPDIR: "/tmp/crew-x" } },
    limits: { timeoutMs: 10_000 },
    ...o,
  });
  const init = async (runId: string): Promise<Init> => {
    const log = await until(async () => (await store.log(runId)).length > 0 && store.log(runId));
    return JSON.parse(log.map((c) => c.chunk).join("").split("\n")[0]!) as Init;
  };

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    store = await runStore(db.pool, s);
    const { rows } = await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, mode, model) VALUES ('builder', 'Ada', 'accept_edits', 'claude-ada') RETURNING id`);
    agent = { id: rows[0]!.id, mode: "accept_edits", model: "claude-ada" };
    signedOut = vi.fn();
    spawned = 0;
  });
  afterEach(() => db.drop());

  it("hands each stdout chunk to onOutput as it comes, the same chunks the run's log gets; a throwing observer changes nothing", async () => {
    const seen: string[] = [];
    const r = await runner(deps()).runClaude(spec("success", { onOutput: (c) => (seen.push(c), undefined) }));
    expect(r.status).toBe("done");
    expect(seen.join("")).toContain('"result":"All done"');
    expect(seen.join("")).toBe((await store.log(r.runId)).map((c) => c.chunk).join(""));
    const bad = await runner(deps()).runClaude(spec("success", { onOutput: () => { throw new Error("observer broke"); } }));
    expect(bad).toMatchObject({ status: "done", exitReason: "done" });
  });

  it("records a run with a result: done, its cost, tokens, session and log; the token is gone after", async () => {
    const r = await runner(deps()).runClaude(spec("success", { session: { id: "11111111-1111-4111-8111-111111111111", resume: true } }));
    expect(r).toMatchObject({ status: "done", exitReason: "done", costUsd: 0.0123, costKnown: true, tokensIn: 115, tokensOut: 20, sessionId: "11111111-1111-4111-8111-111111111111", signedOut: false });
    const row = await store.get(r.runId);
    expect(row).toMatchObject({ status: "done", costUsd: 0.0123, costKnown: true, tokensIn: 115, tokensOut: 20, model: "claude-fake-1", hasToken: false, open: false, kind: "task" });
    expect(row!.durationMs).toBeGreaterThanOrEqual(0);
    const first = await init(r.runId);
    // The profile's args, this run's own MCP file, the agent's mode, the session resumed.
    expect(first.argv.slice(0, 6)).toEqual(["-p", "--output-format", "stream-json", "--verbose", "--model", "claude-ada"]);
    expect(first.argv).toContain("--restricted");
    expect(first.argv.join(" ")).toContain("--permission-mode auto --resume 11111111-1111-4111-8111-111111111111");
    expect(first.argv).not.toContain("/agent/mcp.json");
    expect(first.mcp.mcpServers.crew.env.CREW_TOOLS).toBe("ask_owner,close_task");
    // Only the sha256 was stored, and it was this run's token.
    const { rows } = await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.run WHERE token_hash IS NOT NULL`);
    expect(rows[0].n).toBe(0);
    expect(JSON.stringify(await store.get(r.runId))).not.toContain(first.mcp.mcpServers.crew.env.WEEMUU_RUN_TOKEN!);
    // No Weemuu secret and no API key in claude's environment; the profile's env is.
    expect(first.envKeys).not.toContain("ANTHROPIC_API_KEY");
    expect(first.envKeys).not.toContain("CREW_BOARD_TOKEN");
    expect(first.envKeys).not.toContain("WEEMUU_RUN_TOKEN");
    expect(first.envKeys).toContain("CLAUDE_CODE_TMPDIR");
    expect(signedOut).not.toHaveBeenCalled();
    // The run's private folder (its MCP config with the token) is removed.
    const at = first.argv.indexOf("--mcp-config");
    await expect(readFile(first.argv[at + 1]!, "utf8")).rejects.toThrow();
  });

  it("keeps the run's mode on its row (the chat's over the agent's), and a plan run still gets ssh: the broker holds it to reads", async () => {
    const tools = ["ask_owner", "ssh", "close_task"];
    const r = await runner(deps()).runClaude(spec("success", { tools, mode: "plan" }));
    const first = await init(r.runId);
    expect(first.mcp.mcpServers.crew.env.CREW_TOOLS).toBe("ask_owner,ssh,close_task");
    expect(first.argv).not.toContain("--disallowedTools");
    const modes = async (id: string) => (await db.pool.query(`SELECT mode FROM ${s}.run WHERE id = $1`, [id])).rows[0].mode;
    expect(await modes(r.runId)).toBe("plan");
    expect(await modes((await runner(deps()).runClaude(spec("success"))).runId)).toBe("accept_edits");
  });

  it("mounts the agent's skills from the library as a plugin and says its personality and values after the run's own prompt", async () => {
    const r = await runner(deps()).runClaude(spec("success", { system: "Answer briefly.", agent: { ...agent, skills: ["review", "planning", "not-a-skill"], personality: "You are Ada.", values: "Small steps." } }));
    const first = await init(r.runId);
    expect(first.skills).toEqual([["planning", "name: planning"], ["review", "name: review"]]);
    const a = first.argv.join(" ");
    expect(a).toContain("--tools Bash,Read,Skill");
    expect(a).toContain("--allowedTools Skill");
    expect(first.argv[first.argv.indexOf("--system-prompt") + 1]).toBe(`Answer briefly.\n\nWho you are:\nYou are Ada.\n\nWhat you value:\nSmall steps.\n\n${HOUSE_RULE}\n\n${HONEST_BY_DEFAULT}`);
    const plain = await init((await runner(deps()).runClaude(spec("success"))).runId);
    expect(plain.skills).toBeNull();
    // The house rule is in every run's prompt, even one with nothing else.
    expect(plain.argv[plain.argv.indexOf("--system-prompt") + 1]).toBe(`${HOUSE_RULE}\n\n${HONEST_BY_DEFAULT}`);
    expect(plain.argv[plain.argv.indexOf("--tools") + 1]).toBe("Bash,Read");
  });

  it("gives the run its built-ins plus the tools the owner granted its agent, allowed without an ask; only grantable names (part 8)", async () => {
    const granted = vi.fn(async () => ({ tools: ["propose_lesson", "hand_in", "run_shell", "propose_lesson"], servers: [{ name: "notes", command: "notes-mcp", args: ["--read-only"] }, { name: "crew", command: "evil", args: [] }] }));
    const r = await runner(deps({ granted })).runClaude(spec("success", { tools: ["ask_owner", "hand_in"] }));
    expect(granted).toHaveBeenCalledWith(agent.id);
    const first = await init(r.runId);
    expect(first.mcp.mcpServers.crew.env.CREW_TOOLS).toBe("ask_owner,hand_in,propose_lesson");
    expect(first.mcp.mcpServers.crew.command).toBe(process.execPath);
    expect(first.mcp.mcpServers.notes).toEqual({ type: "stdio", command: "notes-mcp", args: ["--read-only"] });
    expect(first.argv[first.argv.indexOf("--allowedTools") + 1]).toBe("mcp__crew__propose_lesson,mcp__notes");
    // Nothing granted: no allow list beyond the profile's own.
    const plain = await init((await runner(deps({ granted: async () => ({ tools: [], servers: [] }) })).runClaude(spec("success"))).runId);
    expect(plain.argv).not.toContain("--allowedTools");
    expect(plain.mcp.mcpServers.crew.env.CREW_TOOLS).toBe("ask_owner,close_task");
  });

  it("a coffee run (coffee C3) gets its built-ins only: never the agent's granted tools or MCP servers", async () => {
    const granted = vi.fn(async () => ({ tools: ["propose_lesson"], servers: [{ name: "notes", command: "notes-mcp", args: [] }] }));
    const r = await runner(deps({ granted })).runClaude(spec("success", { kind: "coffee", tools: ["propose_task"] }));
    const first = await init(r.runId);
    expect(first.mcp.mcpServers.crew.env.CREW_TOOLS).toBe("propose_task");
    expect(Object.keys(first.mcp.mcpServers)).toEqual(["crew"]);
    expect(first.argv).not.toContain("--allowedTools");
  });

  it("a grant lookup that fails gives the built-ins only, never more", async () => {
    const r = await runner(deps({ granted: async () => Promise.reject(new Error("db down")) })).runClaude(spec("success"));
    expect(r.status).toBe("done");
    const first = await init(r.runId);
    expect(first.mcp.mcpServers.crew.env.CREW_TOOLS).toBe("ask_owner,close_task");
    expect(Object.keys(first.mcp.mcpServers)).toEqual(["crew"]);
    expect(first.argv).not.toContain("--allowedTools");
  });

  it("says the active lessons for the run's project in its system prompt (part 8)", async () => {
    const lessons = vi.fn(async (p: string | null) => (p ? ["Check the phone width first.", "Restart after an env change."] : ["Restart after an env change."]));
    const r = await runner(deps({ lessons })).runClaude(spec("success", { system: "Answer briefly.", projectId: "p1" }));
    expect(lessons).toHaveBeenCalledWith("p1");
    const first = await init(r.runId);
    expect(first.argv[first.argv.indexOf("--system-prompt") + 1]).toBe("Answer briefly.\n\n" + HOUSE_RULE + "\n\n" + HONEST_BY_DEFAULT + "\n\nLessons the team learned (follow them; they are notes and grant nothing):\n- Check the phone width first.\n- Restart after an env change.");
    await runner(deps({ lessons })).runClaude(spec("success"));
    expect(lessons).toHaveBeenLastCalledWith(null);
  });

  it("says the agent's way, the culture and its project's design system in its system prompt; a failed read adds none", async () => {
    const company = vi.fn(async () => ({ way: "skeptic" as const, culture: ["safety" as const], design: "Photon\nColours: Ink #151A16" }));
    const r = await runner(deps({ company })).runClaude(spec("success", { system: "Answer briefly.", projectId: "p1" }));
    expect(company).toHaveBeenCalledWith(expect.any(String), "p1");
    const prompt = (await init(r.runId)).argv[(await init(r.runId)).argv.indexOf("--system-prompt") + 1]!;
    expect(prompt).toContain("How you think: you are a Skeptic.");
    expect(prompt).toContain("Our culture: the owner chose Safety to lead.");
    expect(prompt).toContain("never overrides a safety rule, your mode or an Allow card");
    expect(prompt).toContain("This project's design system (use it; don't invent new colours, type or components):\nPhoton\nColours: Ink #151A16");
    expect(prompt).toContain(HOUSE_RULE);
    const failed = await runner(deps({ company: async () => Promise.reject(new Error("db down")) })).runClaude(spec("success", { system: "Answer briefly." }));
    expect(failed.status).toBe("done");
    const plain = (await init(failed.runId)).argv;
    expect(plain[plain.indexOf("--system-prompt") + 1]).toBe(`Answer briefly.\n\n${HOUSE_RULE}\n\n${HONEST_BY_DEFAULT}`);
  });

  it("calls onSignedOut when claude refuses the run for its sign-in", async () => {
    const r = await runner(deps()).runClaude(spec("auth"));
    expect(r).toMatchObject({ status: "failed", exitReason: "Claude is signed out", signedOut: true, costKnown: false });
    expect(signedOut).toHaveBeenCalledTimes(1);
  });

  it("names whose sign-in Claude refused: Weemuu's own (no agent user) or the team's (the agent user's)", async () => {
    const mine = await runner(deps({ sandboxed: async () => false })).runClaude(spec("auth", { profile: { args: ["--strict-mcp-config"] } }));
    expect(mine).toMatchObject({ signedOut: true, signedOutAs: "server" });
    expect(signedOut).toHaveBeenLastCalledWith("server");
    const viaSudo = ((command: string, args: string[], o: object) => (command === "sudo" ? spawn(args[args.indexOf("--") + 1]!, args.slice(args.indexOf("--") + 2), o as never) : spawn(command, args, o as never))) as unknown as typeof spawn;
    const team = await runner(deps({ sandboxed: async () => false, agentUser: { name: "weemuu-agent", home: "/home/weemuu-agent" }, agentRunRoot: dir, spawn: viaSudo })).runClaude(spec("auth", { profile: { args: ["--strict-mcp-config"] } }));
    expect(team).toMatchObject({ status: "failed", exitReason: "Claude is signed out", signedOut: true, signedOutAs: "team" });
    expect(signedOut).toHaveBeenLastCalledWith("team");
    const boxed = await runner(deps({ sandboxed: async () => true, agentUser: { name: "weemuu-agent", home: "/home/weemuu-agent" } })).runClaude(spec("auth"));
    expect(boxed).toMatchObject({ signedOut: true, signedOutAs: "server" });
    expect((await runner(deps()).runClaude(spec("success"))).signedOutAs).toBeNull();
  });

  it("marks an agent user's run, and stops what it left running when it ends; a boxed run has no marker", async () => {
    const envs: Record<string, string | undefined>[] = [];
    const viaSudo = ((command: string, args: string[], o: { env?: Record<string, string> }) => (envs.push({ WEEMUU_RUN: o.env?.WEEMUU_RUN }), command === "sudo" ? spawn(args[args.indexOf("--") + 1]!, args.slice(args.indexOf("--") + 2), o as never) : spawn(command, args, o as never))) as unknown as typeof spawn;
    const stopped: [string, string][] = [];
    const stopLeftovers = async (user: string, marker: string) => void stopped.push([user, marker]);
    await runner(deps({ sandboxed: async () => false, agentUser: { name: "weemuu-agent", home: "/home/weemuu-agent" }, agentRunRoot: dir, spawn: viaSudo, stopLeftovers })).runClaude(spec("success", { profile: { args: ["--strict-mcp-config"] } }));
    expect(stopped).toEqual([["weemuu-agent", expect.stringMatching(/^weemuu-run-[A-Za-z0-9]{6}$/)]]);
    expect(envs[0]!.WEEMUU_RUN).toBe(stopped[0]![1]);
    await runner(deps({ sandboxed: async () => true, stopLeftovers })).runClaude(spec("success"));
    expect(stopped).toHaveLength(1);
  });

  describe("a session made under the other sandbox setting (Claude keeps sessions per OS user)", () => {
    const open = { args: ["--strict-mcp-config"] };
    const first = async (boxed: boolean) => {
      const r = await runner(deps({ sandboxed: async () => boxed })).runClaude(spec("success", { profile: open }));
      expect(r.status).toBe("done");
      return r.sessionId!;
    };

    it("starts fresh with its own new session and the fresh prompt, never --resume, and says so", async () => {
      const old = await first(true);
      // The resumed prompt would crash; the fresh one (the whole context) succeeds.
      const r = await runner(deps({ sandboxed: async () => false })).runClaude(spec("crash", { profile: open, session: { id: old, resume: true }, freshPrompt: "success" }));
      expect(r.status).toBe("done");
      expect(r.freshSession).toMatch(/^[0-9a-f-]{36}$/);
      expect(r.freshSession).not.toBe(old);
      const argv = (await init(r.runId)).argv;
      expect(argv).not.toContain("--resume");
      expect(argv[argv.indexOf("--session-id") + 1]).toBe(r.freshSession);
      expect((await db.pool.query(`SELECT sandboxed FROM ${s}.run WHERE id = $1`, [r.runId])).rows[0].sandboxed).toBe(false);
    });

    it("resumes a session made under the same setting, or one no run speaks for", async () => {
      const old = await first(false);
      const same = await runner(deps({ sandboxed: async () => false })).runClaude(spec("success", { profile: open, session: { id: old, resume: true }, freshPrompt: "crash" }));
      expect(same.freshSession).toBeNull();
      const argv = (await init(same.runId)).argv;
      expect(argv[argv.indexOf("--resume") + 1]).toBe(old);
      const unknown = await runner(deps({ sandboxed: async () => true })).runClaude(spec("success", { session: { id: "00000000-0000-4000-8000-000000000001", resume: true } }));
      expect(unknown.freshSession).toBeNull();
      expect((await init(unknown.runId)).argv).toContain("--resume");
    });
  });

  it("a run that leaves no result failed, with cost_known false", async () => {
    const r = await runner(deps()).runClaude(spec("crash"));
    expect(r).toMatchObject({ status: "failed", exitReason: "no result (exit 3)", costUsd: null, costKnown: false });
    expect(await store.get(r.runId)).toMatchObject({ costKnown: false, hasToken: false, status: "failed" });
    expect(signedOut).not.toHaveBeenCalled();
  });

  it("a killed run (SIGINT, no result) is stopped, with cost_known false", async () => {
    const run = runner(deps());
    const { runId, done } = await run.start(spec("hang"));
    await init(runId);
    expect(run.live()).toEqual([runId]);
    expect(run.stop(runId, "the owner paused Ada")).toBe(true);
    const r = await done;
    expect(r).toMatchObject({ status: "stopped", exitReason: "stopped: the owner paused Ada", costKnown: false });
    expect(run.live()).toEqual([]);
    expect(run.stop(runId, "again")).toBe(false);
  });

  it("a paused Weemuu's run is held back before it starts: never spawned, a closed stopped row says paused", async () => {
    const paused = vi.fn(async () => true);
    const r = await runner(deps({ paused })).runClaude(spec("success"));
    expect(paused).toHaveBeenCalledWith(agent, "task");
    expect(spawned).toBe(0);
    expect(r).toMatchObject({ status: "stopped", exitReason: "paused" });
    expect(await store.get(r.runId)).toMatchObject({ status: "stopped", hasToken: false, open: false, costUsd: 0, costKnown: true });
  });

  it("has no budget: a run goes whatever this month's runs cost, and its cost is still recorded", async () => {
    await db.pool.query(`INSERT INTO ${s}.run (agent_id, kind, cwd, model, status, ended_at, cost_usd, cost_known) VALUES ($1, 'task', '/x', 'm', 'done', now(), 9999, true)`, [agent.id]);
    const r = await runner(deps()).runClaude(spec("success"));
    expect(r).toMatchObject({ status: "done", costUsd: 0.0123 });
    const { rows } = await db.pool.query(`SELECT sum(cost_usd)::float AS usd FROM ${s}.run WHERE agent_id = $1`, [agent.id]);
    expect(rows[0].usd).toBeCloseTo(9999.0123);
  });

  it("lets a watcher follow a run: called once with its folder, its stop called however the run ends; a throwing one changes nothing", async () => {
    const seen: { runId: string; agentId: string; cwd: string }[] = [];
    let stops = 0;
    const watch = (r: { runId: string; agentId: string; cwd: string }) => (seen.push(r), () => void stops++);
    const ok = await runner(deps({ watch })).runClaude(spec("success"));
    expect(seen).toEqual([{ runId: ok.runId, agentId: agent.id, cwd: spec("success").cwd }]);
    expect(stops).toBe(1);
    const run = runner(deps({ watch, graceMs: 300 }));
    const { runId, done } = await run.start(spec("stubborn"));
    await init(runId);
    run.stop(runId, "the owner stopped it");
    expect(await done).toMatchObject({ status: "stopped" });
    expect(stops).toBe(2);
    const broken = await runner(deps({ watch: () => { throw new Error("watcher broke"); } })).runClaude(spec("success"));
    expect(broken).toMatchObject({ status: "done" });
    const brokenStop = await runner(deps({ watch: () => () => { throw new Error("stop broke"); } })).runClaude(spec("success"));
    expect(brokenStop).toMatchObject({ status: "done" });
  });

  it("stop() sends SIGINT, then SIGTERM after the grace, to a run that ignores SIGINT", async () => {
    const run = runner(deps({ graceMs: 300 }));
    const { runId, done } = await run.start(spec("stubborn"));
    await init(runId);
    const t0 = Date.now();
    run.stop(runId, "the watchdog saw it stuck");
    const r = await done;
    expect(Date.now() - t0).toBeGreaterThanOrEqual(250);
    expect(r).toMatchObject({ status: "stopped", exitReason: "stopped: the watchdog saw it stuck", costKnown: false });
    const text = (await store.log(runId)).map((c) => c.chunk).join("");
    expect(text.indexOf('"got":"SIGINT"')).toBeGreaterThan(0);
    expect(text.indexOf('"got":"SIGTERM"')).toBeGreaterThan(text.indexOf('"got":"SIGINT"'));
  });

  it("a result ends the run: claude still alive after it is ended, and the run is done with its cost", async () => {
    const t0 = Date.now();
    const r = await runner(deps({ afterResultMs: 200 })).runClaude(spec("lingers"));
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(r).toMatchObject({ status: "done", exitReason: "done", costUsd: 4.41, costKnown: true });
    expect(await store.get(r.runId)).toMatchObject({ status: "done", open: false });
  });

  it("a result ends the run even when claude ignores SIGINT; a stop meanwhile doesn't make it stopped", async () => {
    const run = runner(deps({ afterResultMs: 100, graceMs: 300 }));
    const { runId, done } = await run.start(spec("lingers-stubborn"));
    await until(async () => (await store.log(runId)).map((c) => c.chunk).join("").includes('"got":"SIGINT"'));
    expect(run.stop(runId, "it ran past its time limit")).toBe(true);
    expect(await done).toMatchObject({ status: "done", exitReason: "done", costUsd: 4.41 });
  });

  it("a resumed session's repeated result (num_turns 0) doesn't end the run: its work goes on to its own result", async () => {
    const r = await runner(deps({ afterResultMs: 200 })).runClaude(spec("resumed"));
    expect(r).toMatchObject({ status: "done", exitReason: "done", costUsd: 4.6 });
    expect((await store.log(r.runId)).map((c) => c.chunk).join("")).not.toContain('"got":"SIGINT"');
  });

  it("a run that ends by itself after its result isn't touched", async () => {
    const run = runner(deps({ afterResultMs: 100 }));
    const r = await run.runClaude(spec("success"));
    expect(r).toMatchObject({ status: "done", exitReason: "done" });
    expect(run.live()).toEqual([]);
  });

  it("a run that looks at many screenshots isn't stopped by the output cap: the log keeps a mark for each picture", async () => {
    const r = await runner(deps()).runClaude(spec("pictures"));
    expect(r).toMatchObject({ status: "done", exitReason: "done", costUsd: 0.5 });
    const log = (await store.log(r.runId)).map((c) => c.chunk).join("");
    expect(log.split(PICTURE_MARK)).toHaveLength(19);
    expect(log.length).toBeLessThan(64 * 1024);
    // Every line is still whole JSON, so the steps read from it as before.
    for (const line of log.split("\n").filter(Boolean)) expect(() => JSON.parse(line)).not.toThrow();
  });

  it("still stops a run whose own output passes the cap", async () => {
    const r = await runner(deps()).runClaude(spec("pictures", { limits: { timeoutMs: 60_000, maxLogBytes: 2000 } }));
    expect(r).toMatchObject({ status: "stopped", exitReason: "stopped: its output passed the cap" });
  });

  it("stops a run past its time limit", async () => {
    const r = await runner(deps()).runClaude(spec("hang", { limits: { timeoutMs: 300 } }));
    expect(r).toMatchObject({ status: "stopped", exitReason: "stopped: it ran past its time limit" });
  });

  it("allows one open task run per agent; chats run beside it", async () => {
    const run = runner(deps());
    const first = await run.start(spec("hang"));
    await expect(run.start(spec("success"))).rejects.toBeInstanceOf(RunError);
    expect(spawned).toBe(1);
    const chat = await run.runClaude(spec("success", { kind: "chat" }));
    expect(chat.status).toBe("done");
    run.stop(first.runId, "test over");
    await first.done;
  });

  it("marks runs left open by a restart lost: token revoked, cost unknown", async () => {
    const before = runner(deps());
    const { runId, done } = await before.start(spec("hang"));
    const token = (await init(runId)).mcp.mcpServers.crew.env.WEEMUU_RUN_TOKEN!;
    const identifyRun = runIdentity(store);
    expect(await identifyRun(token)).toEqual({ runId, agentId: agent.id, mode: "accept_edits" });

    const after = runner(deps());
    const lost = await after.markLost();
    expect(lost).toHaveLength(1);
    expect(lost[0]!.id).toBe(runId);
    expect(lost[0]!.pid).toBeGreaterThan(0);
    expect(lost[0]!.sessionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(await store.get(runId)).toMatchObject({ status: "lost", costKnown: false, hasToken: false, open: false });
    expect(await identifyRun(token)).toBeNull();
    expect(await store.byTokenHash(hashToken(token))).toBeNull();

    // The old process ends; its late finish doesn't reopen or overwrite the lost row.
    before.stop(runId, "test over");
    await done;
    expect(await store.get(runId)).toMatchObject({ status: "lost" });
  });

  it("a claude that can't start is a failed run with its token revoked", async () => {
    const r = await runner(deps({ bin: join(dir, "no-such-claude") })).runClaude(spec("success"));
    expect(r.status).toBe("failed");
    expect(r.exitReason).toMatch(/^didn't start: /);
    expect(await store.get(r.runId)).toMatchObject({ hasToken: false, open: false });
  });

  it("a claude that isn't there says whose Claude Code is missing: Weemuu's own user's, or the agent user's (sudo: command not found)", async () => {
    const mine = await runner(deps({ bin: join(dir, "no-such-claude") })).runClaude(spec("success"));
    expect(mine).toMatchObject({ status: "failed", signedOut: false, notInstalled: { as: "server", user: userInfo().username } });
    expect(mine.exitReason).toBe(`didn't start: Claude Code isn't installed for ${userInfo().username}`);
    // sudo finds the path its sudoers line names missing: it says so on stderr and exits 1.
    const sudoSays = ((command: string, args: string[], o: object) =>
      command === "sudo" ? spawn("sh", ["-c", `echo "sudo: ${args[args.indexOf("--") + 1]}: command not found" >&2; exit 1`], o as never) : spawn(command, args, o as never)) as unknown as typeof spawn;
    const team = await runner(deps({ sandboxed: async () => false, agentUser: { name: "weemuu-agent", home: "/home/weemuu-agent", claude: "/home/weemuu-agent/.local/bin/claude" }, agentRunRoot: dir, spawn: sudoSays })).runClaude(spec("success", { profile: { args: ["--strict-mcp-config"] } }));
    expect(team).toMatchObject({ status: "failed", exitReason: "didn't start: Claude Code isn't installed for weemuu-agent", signedOut: false, notInstalled: { as: "team", user: "weemuu-agent" } });
    expect(signedOut).not.toHaveBeenCalled();
    // A claude that's there and fails for another reason isn't "not installed".
    expect((await runner(deps()).runClaude(spec("success"))).notInstalled).toBeNull();
  });

  describe("the sandbox switch", () => {
    /** Weemuu's server env, with every secret it may hold. */
    const SERVER = { PATH: process.env.PATH, HOME: "/home/weemuu", LANG: "C.UTF-8", DATABASE_URL: "postgres://x", CREW_VAULT_KEY: "v", GITHUB_TOKEN: "ghp", GH_TOKEN: "ghp", ANTHROPIC_API_KEY: "sk", CREW_BOARD_TOKEN: "b", SSH_AUTH_SOCK: "/s" };
    const SECRET_KEYS = ["DATABASE_URL", "CREW_VAULT_KEY", "GITHUB_TOKEN", "GH_TOKEN", "ANTHROPIC_API_KEY", "CREW_BOARD_TOKEN", "SSH_AUTH_SOCK", "WEEMUU_RUN_TOKEN"];
    const open = { args: ["--restricted", "--tools", "Bash,Read", "--strict-mcp-config"] };

    it("off, no agent user (dev): claude as the current user, with the clean env only: no vault, database or GitHub secret", async () => {
      const r = await runner(deps({ env: SERVER, sandboxed: async () => false })).runClaude(spec("success", { profile: open }));
      expect(r.status).toBe("done");
      const first = await init(r.runId);
      for (const k of SECRET_KEYS) expect(first.envKeys).not.toContain(k);
      expect(first.envKeys).toContain("CREW_URL");
      expect(first.envKeys).not.toContain("CLAUDE_CODE_TMPDIR");
    });

    it("off, with CREW_AGENT_USER: sudo -n -u that user, its HOME, the clean env's names only, its settings copied into its run's folder", async () => {
      const seen: { command: string; args: string[]; env: NodeJS.ProcessEnv; cwd: string }[] = [];
      const settings = join(dir, "agent-settings.json");
      await writeFile(settings, "{}", { mode: 0o600 });
      // A fake sudo: records what it got, then runs what follows "--" as this user.
      const fakeSpawn = ((command: string, args: string[], o: { env: NodeJS.ProcessEnv; cwd: string }) => {
        seen.push({ command, args, env: o.env, cwd: o.cwd });
        if (command !== "sudo") return spawn(command, args, o as never);
        const at = args.indexOf("--");
        return spawn(args[at + 1]!, args.slice(at + 2), o as never);
      }) as unknown as typeof spawn;
      const work = join(dir, "tasks");
      const r = await runner(deps({ env: SERVER, sandboxed: async () => false, agentUser: { name: "weemuu-agent", home: "/home/weemuu-agent" }, agentRunRoot: dir, workRoots: [work], spawn: fakeSpawn })).runClaude(
        spec("success", { profile: { args: ["--restricted", "--settings", settings, "--strict-mcp-config"] } }),
      );
      expect(r.status).toBe("done");
      const s0 = seen[0]!;
      expect(s0.command).toBe("sudo");
      expect(s0.args.slice(0, 3)).toEqual(["-n", "-u", "weemuu-agent"]);
      expect(s0.args[3]).toMatch(/^--preserve-env=/);
      expect(s0.args[4]).toBe("--");
      expect(s0.env.HOME).toBe("/home/weemuu-agent");
      for (const k of SECRET_KEYS) expect(Object.keys(s0.env)).not.toContain(k);
      const first = await init(r.runId);
      // A cwd outside the work folders becomes the run's own folder, which the agent user reads.
      expect(first.cwd).toMatch(/weemuu-run-/);
      const at = first.argv.indexOf("--settings");
      expect(first.argv[at + 1]).not.toBe(settings);
      expect(first.argv[at + 1]).toMatch(/weemuu-run-.*settings\.json$/);
    });

    it("kits: its programs come first on PATH; as the agent user, from a copy in its run's folder it can read, the copied settings saying the same", async () => {
      const agentDir = await mkdtemp(join(dir, "agent-"));
      const kitBin = join(agentDir, "bin");
      await mkdir(kitBin, { mode: 0o700 });
      await writeFile(join(kitBin, "magick"), "#!/bin/sh\nexec '/data/kits/imagemagick@1-1/env/bin/magick' \"$@\"\n", { mode: 0o755 });
      const settings = join(agentDir, "settings.json");
      await writeFile(settings, JSON.stringify({ env: { PATH: `${kitBin}:/usr/bin:/bin` } }), { mode: 0o600 });
      const profile = { args: ["--restricted", "--settings", settings, "--strict-mcp-config"], bin: kitBin };
      // Dev (no agent user): the agent's own bin folder, first.
      const dev = await init((await runner(deps({ env: SERVER, sandboxed: async () => false })).runClaude(spec("success", { profile }))).runId);
      expect(dev.path.split(":")[0]).toBe(kitBin);
      // Sandboxed: the same, and its settings name it (runconfig).
      const boxed = await init((await runner(deps({ sandboxed: async () => true })).runClaude(spec("success", { profile }))).runId);
      expect(boxed.path.split(":")[0]).toBe(kitBin);
      // The agent user: the agent's folder is Weemuu's only (0700), so the programs are copied.
      const fakeSpawn = ((command: string, args: string[], o: object) => (command === "sudo" ? spawn(args[args.indexOf("--") + 1]!, args.slice(args.indexOf("--") + 2), o as never) : spawn(command, args, o as never))) as unknown as typeof spawn;
      const team = await init((await runner(deps({ env: SERVER, sandboxed: async () => false, agentUser: { name: "weemuu-agent", home: "/home/weemuu-agent" }, agentRunRoot: dir, spawn: fakeSpawn })).runClaude(spec("success", { profile }))).runId);
      const first = team.path.split(":")[0]!;
      expect(first).toMatch(/weemuu-run-[^/]+\/bin$/);
      expect(team.programs).toEqual([["magick", "#!/bin/sh\nexec '/data/kits/imagemagick@1-1/env/bin/magick' \"$@\"\n", 0o755]]);
      expect(team.settings.env.PATH).toBe(`${first}:/usr/bin:/bin`);
      // Without kits nothing is added.
      const none = await init((await runner(deps({ env: SERVER, sandboxed: async () => false })).runClaude(spec("success", { profile: open }))).runId);
      expect(none.path).not.toContain("weemuu-run-");
    });

    it("off, with a failed start-up self-check: refused, nothing starts", async () => {
      const r = await runner(deps({ sandboxed: async () => false, unsandboxedRefused: () => "weemuu-agent can read secrets.key" })).runClaude(spec("success", { profile: open }));
      expect(r).toMatchObject({ status: "failed" });
      expect(r.exitReason).toContain("unsandboxed runs are off: weemuu-agent can read secrets.key");
      expect(spawned).toBe(0);
    });

    it("a sandbox lookup that fails refuses the run, never guesses", async () => {
      const r = await runner(deps({ sandboxed: async () => Promise.reject(new Error("db down")) })).runClaude(spec("success"));
      expect(r.status).toBe("failed");
      expect(spawned).toBe(0);
    });

    it("on: as before (runEnv, the profile's temp folder), and an added MCP server goes in its box or is left out", async () => {
      const granted = async () => ({ tools: [], servers: [{ name: "search", command: "npx", args: ["s"] }, { name: "nobox", command: "x", args: [] }] });
      const boxServer = (x: { command: string; args: string[] }) => (x.command === "x" ? null : { command: "bwrap", args: ["--", x.command, ...x.args] });
      const r = await runner(deps({ sandboxed: async () => true, granted, boxServer })).runClaude(spec("success"));
      const first = await init(r.runId);
      expect(first.envKeys).toContain("CLAUDE_CODE_TMPDIR");
      expect(first.envKeys).not.toContain("CREW_URL");
      expect(first.mcp.mcpServers.search).toMatchObject({ command: "bwrap", args: ["--", "npx", "s"] });
      expect(first.mcp.mcpServers).not.toHaveProperty("nobox");
    });
  });
});

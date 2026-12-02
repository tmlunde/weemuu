// The claude CLI as Weemuu calls it once, outside a run (runs/runner.ts has the runs): spawn it
// with the input on stdin, read its stream-json output (the reply, the cost, Weemuu's tool calls),
// check its version, and the clean env a one-off call gets.
import { execFile, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

/** The oldest claude CLI the runner's flags were checked with. Older ones are refused (setup says so). */
export const MIN_CLAUDE_VERSION = "2.1.327";

/**
 * The Claude Code version Weemuu installs where it installs one (scripts/agent-user.sh, for the agent
 * user; Setup's "Install for the team" line). At least MIN_CLAUDE_VERSION; upgrade on purpose.
 * tests/agent-user.test.ts checks agent-user.sh pins the same.
 */
export const CLAUDE_PIN = "2.1.334";

export type ToolCall = { tool: string; input: Record<string, unknown>; ok: boolean; result: unknown };

export interface ReplyOutput {
  text: string;
  isError: boolean;
  tools: ToolCall[];
  /** Any other tool the model tried; the CLI refuses them, but the log should say so. */
  otherTools: string[];
  costUsd: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
}

type Block = { type?: string; id?: string; name?: string; input?: unknown; tool_use_id?: string; is_error?: boolean; content?: unknown; text?: string };

const resultText = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((c: Block) => (c && c.type === "text" && typeof c.text === "string" ? c.text : "")).join("")
      : "";

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Reads claude's stream-json output: the final reply, the cost, and each call to the `known`
 * Weemuu tools with what Weemuu answered. Lines that aren't JSON are skipped.
 */
export function parseStream(stdout: string, known: readonly string[] = [], quiet: readonly string[] = []): ReplyOutput {
  const uses = new Map<string, { tool: ToolCall["tool"]; input: Record<string, unknown> }>();
  const tools: ToolCall[] = [];
  const out: ReplyOutput = { text: "", isError: true, tools, otherTools: [], costUsd: null, inputTokens: null, outputTokens: null };
  let sawResult = false;
  for (const line of stdout.split("\n")) {
    if (!line.trim()) continue;
    let m: { type?: string; message?: { content?: unknown }; result?: unknown; is_error?: unknown; subtype?: unknown; total_cost_usd?: unknown; usage?: Record<string, unknown> };
    try {
      m = JSON.parse(line);
    } catch {
      continue;
    }
    if (!m || typeof m !== "object") continue;
    const content = Array.isArray(m.message?.content) ? (m.message.content as Block[]) : [];
    if (m.type === "assistant") {
      for (const b of content) {
        const tool = known.find((t) => b?.type === "tool_use" && b.name === `mcp__crew__${t}`);
        if (tool && typeof b.id === "string") uses.set(b.id, { tool, input: b.input && typeof b.input === "object" ? (b.input as Record<string, unknown>) : {} });
        else if (b?.type === "tool_use" && typeof b.name === "string" && !quiet.includes(b.name)) out.otherTools.push(b.name.slice(0, 100));
      }
    } else if (m.type === "user") {
      for (const b of content) {
        const use = b?.type === "tool_result" && typeof b.tool_use_id === "string" ? uses.get(b.tool_use_id) : undefined;
        if (!use) continue;
        const text = resultText(b.content);
        let result: unknown;
        try {
          result = JSON.parse(text);
        } catch {
          result = null;
        }
        tools.push({ ...use, ok: b.is_error !== true && result !== null, result });
      }
    } else if (m.type === "result") {
      sawResult = true;
      out.text = typeof m.result === "string" ? m.result.trim() : "";
      out.isError = m.is_error === true || m.subtype !== "success";
      out.costUsd = num(m.total_cost_usd);
      const u = m.usage ?? {};
      const input = [u.input_tokens, u.cache_creation_input_tokens, u.cache_read_input_tokens].map(num);
      out.inputTokens = input.every((n) => n === null) ? null : input.reduce<number>((a, n) => a + (n ?? 0), 0);
      out.outputTokens = num(u.output_tokens);
    }
  }
  if (!sawResult) out.isError = true;
  return out;
}

export type ClaudeRun = (
  bin: string,
  args: string[],
  o: {
    input: string;
    cwd: string;
    timeoutMs: number;
    env: NodeJS.ProcessEnv;
    onLine?: (line: string) => void;
    /** Lines kept in `stdout`; others go only to onLine (live text deltas stay out of the cap). */
    keep?: (line: string) => boolean;
  },
) => Promise<{ stdout: string; code: number | null; timedOut: boolean }>;

export const MAX_OUTPUT = 4 * 1024 * 1024;

/**
 * Runs the CLI with the input on stdin. Its stderr is dropped: it may echo the prompt.
 * Past the timeout it gets SIGTERM, then SIGKILL after `killGraceMs`. Output past
 * `maxOutput` stops the process; what it wrote up to the cap is kept.
 */
export function createSpawn(o: { killGraceMs?: number; maxOutput?: number } = {}): ClaudeRun {
  const grace = o.killGraceMs ?? 5000;
  const max = o.maxOutput ?? MAX_OUTPUT;
  return (bin, args, r) =>
    new Promise((resolve, reject) => {
      const child = spawn(bin, args, { cwd: r.cwd, env: r.env, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
      let stdout = "";
      let partial = "";
      let timedOut = false;
      let killer: NodeJS.Timeout | null = null;
      const stop = () => {
        if (killer) return;
        child.kill("SIGTERM");
        killer = setTimeout(() => child.kill("SIGKILL"), grace);
      };
      const timer = setTimeout(() => {
        timedOut = true;
        stop();
      }, r.timeoutMs);
      const done = () => {
        clearTimeout(timer);
        if (killer) clearTimeout(killer);
      };
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (d: string) => {
        if (stdout.length >= max) return;
        if (r.onLine || r.keep) {
          const lines = (partial + d).split("\n");
          partial = lines.pop() ?? "";
          for (const l of lines) {
            if (!l.trim()) continue;
            r.onLine?.(l);
            if (r.keep && r.keep(l)) stdout += `${l}\n`;
          }
          if (!r.keep) stdout += d;
        } else stdout += d;
        if (stdout.length >= max) {
          stdout = stdout.slice(0, max);
          stop();
        }
      });
      child.on("error", (e) => {
        done();
        reject(e);
      });
      child.on("close", (code) => {
        done();
        if (r.keep && partial.trim() && r.keep(partial)) stdout += partial;
        resolve({ stdout, code, timedOut });
      });
      child.stdin.on("error", () => undefined);
      child.stdin.end(r.input);
    });
}

export const spawnClaude: ClaudeRun = createSpawn();

/** "2.1.327 (Claude Code)" -> [2, 1, 327]; null if it isn't a version. */
export function parseVersion(out: string): number[] | null {
  const m = /^\s*(\d+)\.(\d+)\.(\d+)/.exec(out);
  return m ? m.slice(1, 4).map(Number) : null;
}

export function atLeast(v: number[], min: string): boolean {
  const m = min.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (v[i] !== m[i]) return v[i]! > m[i]!;
  return true;
}

export type VersionRun = (bin: string, args: string[]) => Promise<{ stdout: string }>;
const defaultVersionRun: VersionRun = (bin, args) =>
  new Promise((resolve, reject) =>
    execFile(bin, args, { timeout: 10_000, maxBuffer: 64 * 1024, windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve({ stdout: String(stdout) }))),
  );

/** Why runs can't start because of the CLI. */
export type ClaudeNotReady = "claude_missing" | "claude_unknown" | "claude_too_old";

/**
 * Whether runs may start: the CLI is installed and at least MIN_CLAUDE_VERSION. Fails closed.
 * Also says the version it found, for setup's Claude step.
 */
export async function claudeReady(
  bin = "claude",
  run: VersionRun = defaultVersionRun,
): Promise<{ ok: true; version: string } | { ok: false; code: ClaudeNotReady; reason: string; version: string | null }> {
  let stdout: string;
  try {
    ({ stdout } = await run(bin, ["--version"]));
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT"
      ? { ok: false, code: "claude_missing", reason: "the claude CLI isn't installed", version: null }
      : { ok: false, code: "claude_unknown", reason: "the claude CLI didn't say its version", version: null };
  }
  const v = parseVersion(stdout);
  if (!v) return { ok: false, code: "claude_unknown", reason: "the claude CLI didn't say its version", version: null };
  const version = v.join(".");
  if (!atLeast(v, MIN_CLAUDE_VERSION)) return { ok: false, code: "claude_too_old", reason: `the claude CLI is ${version}, older than ${MIN_CLAUDE_VERSION}`, version };
  return { ok: true, version };
}

/**
 * Environment for a one-off claude call: enough for the CLI to find the owner's plan sign-in,
 * none of Weemuu's secrets. No ANTHROPIC_API_KEY, so it never bills the API instead of the plan.
 */
const PASS_ENV = ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TMPDIR", "TZ", "XDG_CONFIG_HOME", "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN", "SystemRoot", "APPDATA", "LOCALAPPDATA", "USERPROFILE"];
export function replyEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(PASS_ENV.filter((k) => env[k] !== undefined).map((k) => [k, env[k]]));
}

/** crew-agent-tools' entry point, in this repo. */
export const AGENT_TOOLS_MAIN = fileURLToPath(new URL("../../../../packages/agent-tools/src/main.ts", import.meta.url));

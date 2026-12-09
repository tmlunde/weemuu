// What one run of claude -p gets: its arguments, its MCP config with the run's own token, and
// its environment. Pure. The sandbox, deny lists and built-in tools come from the agent's run
// config (hire/runconfig.ts: --restricted, --tools, --settings, --strict-mcp-config); the
// runner adds the stream-json output, the model, the mode and the session, and points
// --mcp-config at this run's own file, so the token lives exactly as long as the run.
import type { RunConfig } from "../hire/runconfig.ts";
import { asksOwner, permissionMode, type AgentMode } from "./mode.ts";

/** The parts of hire/runconfig.ts's RunConfig a run uses; a chat-like run may pass only args. */
export type RunProfile = {
  args: readonly string[];
  env?: Readonly<Record<string, string>>;
  mcp?: Pick<RunConfig["mcp"], "mcpServers">;
  /** The agent's kit programs (runconfig's bin folder of small scripts): first on the run's PATH. */
  bin?: string | null;
};

export type McpServer = { command: string; args: string[] };

/** Flags the runner sets itself; a profile that sets one is refused, so it can't loosen the mode. */
const OWN_FLAGS = new Set(["--permission-prompt-tool", "--permission-prompts", "--disallowedTools", "--disallowed-tools", "--allowedTools", "--allowed-tools", "--plugin-dir", "-p", "--print", "--permission-mode", "--dangerously-skip-permissions", "--allow-dangerously-skip-permissions", "--resume", "--session-id", "--continue", "-c", "-r", "--model", "--output-format", "--system-prompt"]);

/** Weemuu's permission tool as Claude Code names it: the crew MCP server's permission. */
export const PROMPT_TOOL = "mcp__crew__permission";

export function claudeArgs(o: {
  profile: RunProfile;
  mcpConfigPath: string;
  model: string;
  mode: AgentMode;
  system?: string;
  session: { id: string; resume: boolean };
  /** The agent's skills as a plugin folder (skills.ts mountSkills): Claude Code's Skill tool reads them. */
  pluginDir?: string | null;
  /**
   * Tools the owner granted this agent on Tools (part 8): its agent tools (mcp__crew__<name>) and
   * MCP servers (mcp__<server>), allowed without an ask, like the run's built-ins.
   */
  granted?: readonly string[];
  /**
   * The run has Weemuu's permission tool (agent-tools names.ts permission): what its allow list
   * neither allows nor denies is asked there (lean/command-asks.ts), not refused in silence
   * (docs/plans/stuck-work.md §3, §9). Only in the modes that ask (mode.ts ASKING_MODES): never in
   * plan (it would let plan mode act) or auto (no asks).
   */
  promptTool?: boolean;
}): string[] {
  const own = o.profile.args.filter((a) => OWN_FLAGS.has(a.split("=")[0]!));
  if (own.length) throw new Error(`The run profile sets ${own.join(", ")}, which only the runner sets`);
  // The profile's --mcp-config (the agent's file, without a token) becomes this run's file.
  const at = o.profile.args.indexOf("--mcp-config");
  if (o.profile.args.filter((a) => a.startsWith("--mcp-config")).length > 1 || o.profile.args.some((a) => a.startsWith("--mcp-config="))) throw new Error("The run profile names more than one MCP config");
  if (at !== -1 && at + 1 >= o.profile.args.length) throw new Error("The run profile's --mcp-config has no file");
  let profile = at === -1 ? [...o.profile.args, "--mcp-config", o.mcpConfigPath] : o.profile.args.map((a, i) => (i === at + 1 ? o.mcpConfigPath : a));
  // With skills, a named tool list gets the Skill tool (only reads the mounted SKILL.md files).
  const tools = profile.indexOf("--tools");
  if (o.pluginDir && tools !== -1 && tools + 1 < profile.length) profile = profile.map((a, i) => (i === tools + 1 ? [...a.split(",").filter(Boolean), "Skill"].join(",") : a));
  const allowed = [...(o.pluginDir ? ["Skill"] : []), ...(o.granted ?? [])];
  return [
    "-p",
    "--output-format",
    "stream-json",
    "--verbose",
    "--model",
    o.model,
    ...(o.system ? ["--system-prompt", o.system] : []),
    ...profile,
    ...(profile.includes("--strict-mcp-config") ? [] : ["--strict-mcp-config"]),
    ...(o.pluginDir ? ["--plugin-dir", o.pluginDir] : []),
    ...(allowed.length ? ["--allowedTools", allowed.join(",")] : []),
    "--permission-mode",
    permissionMode(o.mode),
    ...(o.promptTool && asksOwner(o.mode) ? ["--permission-prompt-tool", PROMPT_TOOL] : []),
    o.session.resume ? "--resume" : "--session-id",
    o.session.id,
  ];
}

/**
 * This run's MCP config: Weemuu's agent tools, limited to `tools`, with the run's token.
 * crew-agent-tools reads it as WEEMUU_RUN_TOKEN (packages/agent-tools/src/main.ts) and sends it
 * as the bearer; runs/identify.ts takes it only while the run is open.
 */
export function runMcpConfig(o: { server: McpServer; crewUrl: string; token: string; tools: readonly string[]; servers?: readonly GrantedServer[] }) {
  const extra = Object.fromEntries((o.servers ?? []).filter((x) => x.name !== "crew").map((x) => [x.name, { type: "stdio", command: x.command, args: [...x.args] }]));
  return {
    mcpServers: {
      ...extra,
      crew: { type: "stdio", command: o.server.command, args: o.server.args, env: { CREW_URL: o.crewUrl, WEEMUU_RUN_TOKEN: o.token, CREW_TOOLS: o.tools.join(",") } },
    },
  };
}

/** An MCP server the owner added on Tools and granted this agent (lean.tool kind mcp): no env, so no secret. */
export type GrantedServer = { name: string; command: string; args: readonly string[] };

/**
 * The run's environment: enough for claude to find the owner's plan sign-in and nothing of
 * Weemuu's secrets. No ANTHROPIC_API_KEY (a run never bills the API instead of the plan) and
 * no run token: that is only in the MCP server's own environment.
 */
const PASS_ENV = ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TMPDIR", "TZ", "XDG_CONFIG_HOME", "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN"];
export function runEnv(env: NodeJS.ProcessEnv, profile: RunProfile): NodeJS.ProcessEnv {
  return { ...Object.fromEntries(PASS_ENV.filter((k) => env[k] !== undefined).map((k) => [k, env[k]])), ...(profile.env ?? {}) };
}

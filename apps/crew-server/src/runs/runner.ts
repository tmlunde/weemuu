// The one Claude runner (lean spec §4.1): every claude -p
// a Weemuu runs (tasks, chats, trials, describe, mapping, lead answers, asking a teammate)
// starts here.
//   1. A paused Weemuu doesn't run: checked before the spawn, its run is a closed "stopped" row
//      with exit reason "paused". There is no budget;
//      each run's cost is still recorded, and Claude's own usage limit is its stop line.
//   2. The run gets its own token for Weemuu's agent tools: only its sha256 is stored (run
//      .token_hash), the token itself is only in this run's MCP config, in a private temp
//      folder, and the hash is cleared when the run ends, however it ends.
//   3. claude -p runs with the agent's run profile (hire/runconfig.ts: sandbox, deny lists,
//      --restricted), its skills as a plugin, its personality and values in the system prompt,
//      the mode as --permission-mode, stream-json out; the prompt goes on stdin.
//      Its stdout goes to run_log as it comes; its stderr is only read for a sign-in refusal
//      (it may echo the prompt).
//   4. The result message gives the cost, the tokens and the session; a run without one has
//      cost_known = false. A sign-in refusal calls onSignedOut.
//   4b. Tools the owner granted the agent on Tools (lean.tool_grant, part 8) join the run's
//      built-ins: its granted agent tools join CREW_TOOLS (only names in LEAN_GRANTABLE_TOOLS),
//      its granted MCP servers join the MCP config, and both are allowed without an ask. A grant
//      lookup that fails gives the run its built-ins only. Active lessons (lean.lesson) for the
//      run's project and every project go into the system prompt, with the agent's way of
//      thinking, the owner's culture, the project's design system and the house rule (skills.ts).
//   4c. The owner's sandbox switch per Weemuu (agent.sandbox, default off). On: as
//      before, its profile's OS sandbox, as Weemuu's user with runEnv; its added MCP servers boxed
//      (agent-user.ts boxServer). Off: as the agent OS user (CREW_AGENT_USER, through sudo) or, unset,
//      the current user, with agentEnv's clean env either way; its private folder (MCP config,
//      settings, skills) is readable by that user, and a cwd outside the work folders becomes that
//      folder. A failed start-up self-check, or a sandbox lookup that fails, refuses the run.
//   4e. Kits: a profile with a bin folder (hire/runconfig.ts: the programs of the
//      kits the agent has, each a small script naming the program's full path) puts it first on the
//      run's PATH. The agent user can't read the agent's own folder (Weemuu's, 0700), so its run gets
//      a copy in its run's folder, and its copied settings name that copy; the kits themselves are
//      in <data>/kits, which scripts/agent-user.sh lets it read and run, never write.
//   4d. Claude keeps its sessions per OS user, so a session made under the other sandbox setting
//      (run.sandboxed of its newest run) can't be resumed: the run starts a fresh session instead,
//      with the spec's freshPrompt (the whole context) when it has one, and says so (freshSession),
//      so its thread can say "started fresh". A sign-in refusal names whose sign-in it was: the
//      agent user's own (CREW_AGENT_USER, "team") or Weemuu's ("server").
//   5. stop(): SIGINT to the process group (claude writes its result), SIGTERM after the grace
//      (10 s), SIGKILL after twice that. A restart marks runs left open "lost" (markLost); their
//      left-over claude processes are stopped by runs/leftovers.ts (pid and command line checked).
//   6. A turn's result ends the run (not a resumed session's repeated one, num_turns 0, nor one
//      followed by more work): claude -p stays alive while a command it put in the background runs
//      (a web server never ends), so once its result is in, it has AFTER_RESULT_MS to exit by itself;
//      then it is stopped as in 5, and the run is still done, as its result said. What it left
//      running as the agent user is stopped by the run's marker (stopLeftovers), also when a child
//      that still holds claude's output keeps "close" from coming.
import { spawn as nodeSpawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmod, copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { basename, dirname, join } from "node:path";
import { isInside } from "@workforce/shared/sandbox";
import { agentEnv, asAgentUser, runMarker, stopLeftovers, type AgentUser, type Server, type SignInOf } from "./agent-user.ts";
import { LEAN_GRANTABLE_TOOLS } from "@workforce/agent-tools/names";
import { claudeArgs, runEnv, runMcpConfig, type GrantedServer, type McpServer, type RunProfile } from "./args.ts";
import { mintToken } from "./identify.ts";
import type { AgentMode } from "./mode.ts";
import { mountSkills, systemPrompt, type PromptCompany } from "./skills.ts";
import type { RunEnd, RunKind, RunStatus, RunStore } from "./store.ts";
import { signedOut, StreamReader } from "./stream.ts";

export interface RunAgent {
  id: string;
  mode: AgentMode;
  model: string | null;
  /** Said in the system prompt after the run's own (skills.ts systemPrompt). */
  personality?: string | null;
  values?: string | null;
  /** Skill names from the library (skills.ts), mounted into the run as Claude Code skills. */
  skills?: readonly string[];
}

export interface RunSpec {
  agent: RunAgent;
  kind: RunKind;
  prompt: string;
  system?: string;
  cwd: string;
  /** The claude session to resume, or to start under this id; a fresh id when left out. */
  session?: { id: string; resume: boolean };
  /** The prompt for when the session can't be resumed and starts fresh (4d); the prompt otherwise. */
  freshPrompt?: string;
  /** Weemuu's agent tools this run may call (CREW_TOOLS); the lists are in agent-tools/names.ts. */
  tools: readonly string[];
  /** The agent's run profile: hire/runconfig.ts's args, env and MCP server. */
  profile: RunProfile;
  limits: { timeoutMs: number; maxLogBytes?: number };
  /** A chat's own mode; the agent's otherwise. */
  mode?: AgentMode;
  taskId?: string;
  stepId?: string;
  chatId?: string;
  /** The project the run works for: its lessons join every project's. */
  projectId?: string | null;
  /**
   * Sees each stdout chunk as it comes (a chat's live reply, lean/chats.ts). It only reads: the
   * run's log, end and token are the runner's either way, and a throw here is ignored.
   */
  onOutput?: (chunk: string) => void;
  /**
   * Files a person sent (lean/chat-files.ts, docs/plans/attachments.md): copied into the run's own
   * folder's attachments/, which is added for Read (--add-dir, and Read among --tools when the
   * profile names its tools). "@ATTACHMENTS@" in the prompt becomes that folder's path.
   */
  attachments?: readonly { from: string; name: string }[];
}

/** Where a run's attachments are, said in its prompt (runner.ts puts the real path in). */
export const ATTACHMENTS_TOKEN = "@ATTACHMENTS@";

/** A profile's args with a folder Read may read: --add-dir, and Read added to an explicit --tools list. */
export function withReadFolder(args: readonly string[], folder: string): string[] {
  const out = [...args];
  const at = out.indexOf("--tools");
  if (at !== -1 && at + 1 < out.length) {
    const list = out[at + 1]!.split(",").map((x) => x.trim()).filter(Boolean);
    if (!list.includes("Read")) out[at + 1] = [...list, "Read"].join(",");
  }
  return [...out, "--add-dir", folder];
}

export interface RunResult {
  runId: string;
  status: Exclude<RunStatus, "running" | "lost">;
  exitReason: string;
  costUsd: number | null;
  costKnown: boolean;
  tokensIn: number | null;
  tokensOut: number | null;
  sessionId: string | null;
  signedOut: boolean;
  /** Whose sign-in Claude refused: the agent user's own ("team") or Weemuu's ("server"). */
  signedOutAs?: SignInOf | null;
  /** Its claude wasn't found: whose (the agent user's, "team", or Weemuu's own, "server") and that OS user; else null. */
  notInstalled?: { as: SignInOf; user: string } | null;
  /** The new session's id when the run started fresh, its old one made under the other sandbox setting (4d). */
  freshSession?: string | null;
}


/** sudo's words when the command its sudoers line names isn't there ("sudo: /home/a/.local/bin/claude: command not found"). */
export const NOT_FOUND_BY_SUDO = /^sudo: [^\n]*: command not found$/m;
const currentUser = (): string => {
  try {
    return userInfo().username;
  } catch {
    return "this server's user";
  }
};

export interface RunnerDeps {
  /** Stops what a finished run left running as the agent user (agent-user.ts stopLeftovers); a fake in tests. */
  stopLeftovers?: (user: string, marker: string) => Promise<void>;
  /** How long claude may stay alive after its result (AFTER_RESULT_MS); shorter in tests. */
  afterResultMs?: number;
  store: RunStore;
  /** Whether the agent is paused now (a hire before Go live runs only its trial task). */
  paused: (agent: RunAgent, kind: RunKind) => Promise<boolean>;
  /** Claude refused the run for its sign-in: setup and Home say "Sign in again". */
  onSignedOut: (who: SignInOf) => void;
  /** What a sign-in refusal looks like (setup/claude.ts AUTH_REFUSED). */
  authRefused: RegExp;
  bin: string;
  defaultModel: string;
  crewUrl: string;
  /** Weemuu's agent-tools MCP server; a profile's own (runconfig's mcp) wins. */
  mcpServer: McpServer;
  env?: NodeJS.ProcessEnv;
  /** The tools the owner granted this agent on Tools (lean/tools.ts granted). Left out: none. */
  granted?: (agentId: string) => Promise<{ tools: readonly string[]; servers: readonly GrantedServer[] }>;
  /** The active lessons for a project and every project (lean/lessons.ts forRun). Left out: none. */
  lessons?: (projectId: string | null) => Promise<readonly string[]>;
  /** The agent's way, the culture and the project's design system (lean/company.ts forRun). Left out: none. */
  company?: (agentId: string, projectId: string | null) => Promise<PromptCompany>;
  /** Where each run's private folder (its MCP config) goes. */
  tmpRoot?: string;
  /** The agent's sandbox switch (agent.sandbox). Left out: on, as before. A throw refuses the run. */
  sandboxed?: (agentId: string) => Promise<boolean>;
  /** CREW_AGENT_USER: unsandboxed runs start as this user through sudo. Left out: the current user. */
  agentUser?: AgentUser | null;
  /** Why unsandboxed runs are refused now (the start-up self-check failed), or null. */
  unsandboxedRefused?: () => string | null;
  /** With agentUser: where its runs' private folders go (the agent user may read it; agent-user.sh). */
  agentRunRoot?: string;
  /** With agentUser: the folders it may work in; a cwd elsewhere becomes the run's own folder. */
  workRoots?: readonly string[];
  /** An added MCP server boxed for a sandboxed run, or null where it can't be (then it's left out). */
  boxServer?: (s: Server, o: { cwd: string; tmp: string }) => Server | null;
  /**
   * Something that follows a run while it lives (lean/solidcraft-view.ts: shows each stage of a part
   * in a read-only SolidCraft window). Called once its process is up; what it returns is called when
   * the run ends, however it ends. An observer never changes the run: a throw is ignored.
   */
  watch?: (run: { runId: string; agentId: string; cwd: string }) => (() => void) | void;
  spawn?: typeof nodeSpawn;
  /** SIGINT → SIGTERM after this, SIGKILL after twice this. 10 s. */
  graceMs?: number;
  now?: () => number;
}

export const GRACE_MS = 10_000;
/** How long claude may stay alive after its result before Weemuu ends it (runner step 6). */
export const AFTER_RESULT_MS = 20_000;
/** The exit reason of a run its Weemuu's pause held back (lean/chat-reply.ts stopOf: "paused"). */
export const PAUSED = "paused";
export const MAX_LOG_BYTES = 8 * 1024 * 1024;

/** A picture a run looked at (a screenshot it read) comes back in claude's output as base64, near a
 *  megabyte each: the log keeps a short mark in its place, so a run that looks at its work doesn't
 *  pass the cap. Long base64 strings only; text is kept as it was. */
const PICTURE = /"(data|base64)":"[A-Za-z0-9+/=]{1024,}"/g;
export const PICTURE_MARK = "[a picture, left out of the log]";
export function withoutPictures(lines: string): string {
  return lines.includes('"data":"') || lines.includes('"base64":"') ? lines.replace(PICTURE, `"$1":"${PICTURE_MARK}"`) : lines;
}

type Live = { child: ChildProcessWithoutNullStreams; stopping: string | null; timers: NodeJS.Timeout[]; afterResult: "waiting" | "ending" | null };

export function runner(d: RunnerDeps) {
  const live = new Map<string, Live>();
  const grace = d.graceMs ?? GRACE_MS;
  const afterResultMs = d.afterResultMs ?? AFTER_RESULT_MS;
  const now = d.now ?? Date.now;
  const spawn = d.spawn ?? nodeSpawn;

  /** Runs that started through sudo: signals go to sudo alone, which relays them to claude. */
  const viaSudo = new WeakSet<ChildProcessWithoutNullStreams>();
  const signal = (child: ChildProcessWithoutNullStreams, sig: NodeJS.Signals) => {
    try {
      if (child.pid && viaSudo.has(child)) process.kill(child.pid, sig);
      else if (child.pid) process.kill(-child.pid, sig);
    } catch {
      // Gone already, or no group of its own: the child itself.
      try {
        child.kill(sig);
      } catch {
        /* gone */
      }
    }
  };

  function stop(runId: string, why: string): boolean {
    const r = live.get(runId);
    if (!r) return false;
    // Already being ended after its result (step 6): it is done, not stopped.
    if (r.stopping || r.afterResult === "ending") return true;
    r.stopping = why;
    signal(r.child, "SIGINT");
    r.timers.push(setTimeout(() => signal(r.child, "SIGTERM"), grace), setTimeout(() => signal(r.child, "SIGKILL"), grace * 2));
    return true;
  }

  async function start(spec: RunSpec): Promise<{ runId: string; done: Promise<RunResult> }> {
    const model = spec.agent.model ?? d.defaultModel;
    const where = { agentId: spec.agent.id, kind: spec.kind, taskId: spec.taskId ?? null, stepId: spec.stepId ?? null, chatId: spec.chatId ?? null, cwd: spec.cwd, model };

    // 1. A paused Weemuu, before anything starts.
    if (await d.paused(spec.agent, spec.kind)) {
      const runId = await d.store.refused(where, PAUSED);
      const result: RunResult = { runId, status: "stopped", exitReason: PAUSED, costUsd: 0, costKnown: true, tokensIn: null, tokensOut: null, sessionId: null, signedOut: false };
      return { runId, done: Promise.resolve(result) };
    }

    // 4c. The sandbox switch: a lookup that fails refuses the run below, never guesses.
    let boxed: boolean | null = null;
    let lookup: Error | null = null;
    try {
      boxed = d.sandboxed ? await d.sandboxed(spec.agent.id) : true;
    } catch (e) {
      lookup = e as Error;
    }
    // 4d. A session made under the other sandbox setting starts fresh; one no run speaks for resumes.
    let session = spec.session ?? { id: randomUUID(), resume: false };
    let prompt = spec.prompt;
    let freshSession: string | null = null;
    if (session.resume && boxed !== null && d.store.sessionSandboxed) {
      const was = await d.store.sessionSandboxed(session.id).catch(() => null);
      if (was !== null && was !== boxed) {
        session = { id: randomUUID(), resume: false };
        prompt = spec.freshPrompt ?? spec.prompt;
        freshSession = session.id;
      }
    }

    // 2. The run's token and its row (busy if a task run is open), then its private MCP config.
    const { token, hash } = mintToken();
    // The run's mode is on its row: the SSH broker reads it (plan runs only read on servers).
    const mode = spec.mode ?? spec.agent.mode;
    const runId = await d.store.open({ ...where, sessionId: session.id, tokenHash: hash, mode, sandboxed: boxed });
    const started = now();
    let dir: string | null = null;
    let asTeam = false;
    let missingFor: { as: SignInOf; user: string } | null = null;
    /** The agent user and the run's marker, for what it leaves running (stopLeftovers). */
    let leftovers: { user: string; marker: string } | null = null;
    const end = async (e: Omit<RunEnd, "durationMs" | "model"> & { model?: string | null }, out = false): Promise<RunResult> => {
      await d.store.finish(runId, { ...e, model: e.model ?? null, durationMs: now() - started });
      if (dir) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      if (leftovers) await (d.stopLeftovers ?? stopLeftovers)(leftovers.user, leftovers.marker).catch(() => undefined);
      if (out) {
        try {
          d.onSignedOut(asTeam ? "team" : "server");
        } catch {
          /* the run's end is recorded either way */
        }
      }
      return { runId, status: e.status as RunResult["status"], exitReason: e.exitReason, costUsd: e.costUsd, costKnown: e.costKnown, tokensIn: e.tokensIn, tokensOut: e.tokensOut, sessionId: e.sessionId, signedOut: out, signedOutAs: out ? (asTeam ? "team" : "server") : null, notInstalled: missingFor, freshSession };
    };
    const failed = (why: string) => end({ status: "failed", exitReason: why, costUsd: null, costKnown: false, tokensIn: null, tokensOut: null, sessionId: null });

    let child: ChildProcessWithoutNullStreams;
    let sudo = false;
    let runsAs: string | null = null;
    try {
      if (lookup || boxed === null) throw lookup ?? new Error("no sandbox setting");
      const refused = boxed ? null : (d.unsandboxedRefused?.() ?? null);
      if (refused) throw new Error(`unsandboxed runs are off: ${refused}`);
      const user = boxed ? null : (d.agentUser ?? null);
      asTeam = !!user;
      runsAs = user?.name ?? null;
      dir = await mkdtemp(join((user ? d.agentRunRoot : null) ?? d.tmpRoot ?? tmpdir(), "weemuu-run-"));
      // The agent user reads its run's folder through the group/ACL scripts/agent-user.sh sets.
      if (user) await chmod(dir, 0o750);
      const mcpPath = join(dir, "mcp.json");
      const server = spec.profile.mcp?.mcpServers.crew ?? d.mcpServer;
      // The owner's grants: a failed lookup gives none (the built-ins only), never more.
      // A coffee run (small talk) gets its built-ins only, never the agent's grants.
      const grants = d.granted && spec.kind !== "coffee" ? await d.granted(spec.agent.id).catch(() => ({ tools: [], servers: [] })) : { tools: [], servers: [] };
      const grantable: readonly string[] = LEAN_GRANTABLE_TOOLS;
      const extra = [...new Set(grants.tools)].filter((t) => grantable.includes(t) && !spec.tools.includes(t));
      const named = grants.servers.filter((x) => /^[a-z][a-z0-9_-]{1,39}$/.test(x.name) && x.name !== "crew");
      // Sandboxed: each added server in a box of its own, or left out where none can run.
      const cwd = user && !(d.workRoots ?? []).some((r) => isInside(spec.cwd, r)) ? dir : spec.cwd;
      const servers = boxed && d.boxServer ? named.flatMap((x) => {
        const b = d.boxServer!({ command: x.command, args: [...x.args] }, { cwd, tmp: dir! });
        return b ? [{ name: x.name, ...b }] : [];
      }) : named;
      const tools = [...spec.tools, ...extra];
      await writeFile(mcpPath, JSON.stringify(runMcpConfig({ server: { command: server.command, args: [...server.args] }, crewUrl: d.crewUrl, token, tools, servers })), { mode: user ? 0o640 : 0o600 });
      const pluginDir = await mountSkills(dir, spec.agent.skills ?? []);
      // The agent user can't read Weemuu's own files: the profile's settings file goes in the run's folder.
      let profile = spec.profile;
      // The person's files for this turn, in the run's own folder (the agent user reads it, agent-user.sh).
      if (spec.attachments?.length) {
        const folder = join(dir, "attachments");
        await mkdir(folder, { mode: 0o750 });
        await chmod(folder, 0o750);
        for (const f of spec.attachments) {
          const to = join(folder, basename(f.name));
          await copyFile(f.from, to);
          await chmod(to, 0o640);
        }
        profile = { ...profile, args: withReadFolder(profile.args, folder) };
        prompt = prompt.split(ATTACHMENTS_TOKEN).join(folder);
      }
      // 4e. The kits' programs: as the agent user, a copy it can read, in its run's folder.
      let kitBin = profile.bin ?? null;
      if (user && kitBin) {
        const copyBin = join(dir, "bin");
        await mkdir(copyBin, { mode: 0o750 });
        await chmod(copyBin, 0o750);
        for (const name of await readdir(kitBin)) {
          await copyFile(join(kitBin, name), join(copyBin, name));
          await chmod(join(copyBin, name), 0o755);
        }
        kitBin = copyBin;
      }
      const at = profile.args.indexOf("--settings");
      if (user && at !== -1 && at + 1 < profile.args.length) {
        const copy = join(dir, "settings.json");
        const from = profile.args[at + 1]!;
        if (kitBin && profile.bin && kitBin !== profile.bin) {
          const parsed = JSON.parse(await readFile(from, "utf8")) as { env?: { PATH?: string } };
          if (typeof parsed.env?.PATH === "string") parsed.env.PATH = parsed.env.PATH.split(":").map((p) => (p === profile.bin ? kitBin! : p)).join(":");
          await writeFile(copy, JSON.stringify(parsed, null, 2), { mode: 0o640 });
        } else await copyFile(from, copy);
        await chmod(copy, 0o640);
        profile = { ...profile, args: profile.args.map((a, i) => (i === at + 1 ? copy : a)) };
      }
      const withKits = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => (kitBin ? { ...env, PATH: [kitBin, ...(env.PATH ?? "").split(":").filter((p) => p && p !== kitBin)].join(":") } : env);
      const lessons = d.lessons ? await d.lessons(spec.projectId ?? null).catch(() => []) : [];
      // How it thinks, the culture and its project's design system (lean/company.ts); a failed read adds none.
      const co = d.company ? await d.company(spec.agent.id, spec.projectId ?? null).catch(() => null) : null;
      const system = systemPrompt(spec.system, spec.agent, lessons, { ...(co ?? {}), designTool: spec.tools.includes("read_design_system") });
      const granted = [...extra.map((t) => `mcp__crew__${t}`), ...servers.map((x) => `mcp__${x.name}`)];
      const args = claudeArgs({ profile, mcpConfigPath: mcpPath, model, mode, session, pluginDir, granted, promptTool: tools.includes("permission"), ...(system ? { system } : {}) });
      if (boxed) {
        child = spawn(d.bin, args, { cwd: spec.cwd, env: withKits(runEnv(d.env ?? process.env, spec.profile)), detached: true, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
      } else {
        // Its own clean env, built from nothing; as the agent user through sudo, which keeps only these names.
        const env = withKits(agentEnv({ env: d.env ?? process.env, crewUrl: d.crewUrl, user, nodeDir: dirname(process.execPath), ...(profile.env ? { profile: profile.env } : {}) })) as Record<string, string>;
        // Its marker, which every process it starts carries: what is left of them goes when it ends.
        const marker = user && dir ? runMarker(dir) : null;
        if (user && marker) {
          env.WEEMUU_RUN = marker;
          leftovers = { user: user.name, marker };
        }
        const run = user ? asAgentUser(user, user.claude ?? d.bin, args, env) : { command: d.bin, args };
        sudo = !!user;
        child = spawn(run.command, run.args, { cwd, env, detached: true, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
      }
    } catch (e) {
      return { runId, done: failed(`didn't start: ${(e as Error).message}`) };
    }

    // 3. The process: stdout to run_log and the reader, stderr's tail kept for the sign-in check.
    if (sudo) viaSudo.add(child);
    const entry: Live = { child, stopping: null, timers: [], afterResult: null };
    live.set(runId, entry);
    let unwatch: (() => void) | void = undefined;
    try {
      unwatch = d.watch?.({ runId, agentId: spec.agent.id, cwd: spec.cwd });
    } catch {
      /* an observer never changes the run */
    }
    // Its pid is saved while the listeners below are already on: a claude (or sudo) that ends at once
    // would otherwise end before them, its stderr dropped and its "close" missed (seen on Linux).
    const pidSaved = child.pid ? d.store.setPid(runId, child.pid).catch(() => undefined) : Promise.resolve();
    const reader = new StreamReader();
    let afterResultTimer: NodeJS.Timeout | undefined;
    const maxLog = spec.limits.maxLogBytes ?? MAX_LOG_BYTES;
    let seq = 0;
    let bytes = 0;
    let writes: Promise<void> = Promise.resolve();
    // The log is written a whole line at a time, so a picture's line can be shortened (withoutPictures).
    let held = "";
    const log = (text: string, atEnd = false) => {
      if (!text || bytes >= maxLog) return;
      bytes += Buffer.byteLength(text);
      const n = seq++;
      writes = writes.then(() => d.store.append(runId, n, "stdout", text)).catch(() => undefined);
      if (bytes >= maxLog && !atEnd) stop(runId, "its output passed the cap");
    };
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      reader.push(chunk);
      // 6. A turn's result is in: claude has afterResultMs to exit, then it is ended (still done).
      // Work after it (a resumed session's repeated result comes first) calls the wait off.
      if (entry.afterResult === "waiting" && !reader.out.turnEnded) {
        clearTimeout(afterResultTimer);
        entry.afterResult = null;
      }
      if (reader.out.turnEnded && entry.afterResult === null) {
        entry.afterResult = "waiting";
        entry.timers.push(
          (afterResultTimer = setTimeout(() => {
            if (entry.stopping || !live.has(runId)) return;
            entry.afterResult = "ending";
            signal(child, "SIGINT");
            entry.timers.push(
              setTimeout(() => signal(child, "SIGTERM"), grace),
              setTimeout(() => signal(child, "SIGKILL"), grace * 2),
              // A child of its that still holds claude's output would keep "close" away: stop what
              // the run left, by its marker, so the pipe closes and the run's end is written.
              setTimeout(() => {
                if (leftovers) void (d.stopLeftovers ?? stopLeftovers)(leftovers.user, leftovers.marker).catch(() => undefined);
              }, grace * 2 + 1000),
            );
          }, afterResultMs)),
        );
      }
      try {
        spec.onOutput?.(chunk);
      } catch {
        /* an observer never changes the run */
      }
      held += chunk;
      const cut = held.lastIndexOf("\n");
      if (cut >= 0) {
        log(withoutPictures(held.slice(0, cut + 1)));
        held = held.slice(cut + 1);
      }
      // A line with no end in sight is written as it is, so nothing waits past the cap in memory.
      if (held.length > maxLog) {
        log(held);
        held = "";
      }
    });
    child.stderr.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-8192);
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(prompt);
    entry.timers.push(setTimeout(() => stop(runId, "it ran past its time limit"), spec.limits.timeoutMs));

    // 4. The end, once: from "close", or from "error" when it never started.
    const done = new Promise<RunResult>((resolve, reject) => {
      let settled = false;
      const finish = (code: number | null, sig: NodeJS.Signals | null, startError?: Error) => {
        if (settled) return;
        settled = true;
        log(withoutPictures(held), true);
        held = "";
        for (const t of entry.timers) clearTimeout(t);
        live.delete(runId);
        try {
          unwatch?.();
        } catch {
          /* an observer never changes the run */
        }
        const o = reader.end();
        // Its claude isn't there: not found here (ENOENT), or sudo saying so for the agent user's.
        const missing = !o.sawResult && (sudo ? NOT_FOUND_BY_SUDO.test(stderr) : (startError as NodeJS.ErrnoException | undefined)?.code === "ENOENT");
        if (missing) missingFor = sudo && runsAs ? { as: "team", user: runsAs } : { as: "server", user: currentUser() };
        const out = !missing && !startError && signedOut(o, stderr, code, d.authRefused);
        // Ended by Weemuu after its result (step 6): its exit code is the signal's, the run is done.
        const ok = o.sawResult && !o.isError && (code === 0 || (entry.afterResult === "ending" && !entry.stopping));
        const exit = code !== null ? `exit ${code}` : `signal ${sig ?? "unknown"}`;
        const status: RunEnd["status"] = startError ? "failed" : entry.stopping ? "stopped" : ok ? "done" : "failed";
        const exitReason = missing
          ? `didn't start: Claude Code isn't installed for ${missingFor?.user}`
          : startError
          ? `didn't start: ${startError.message}`
          : entry.stopping
            ? `stopped: ${entry.stopping}`
            : out
              ? "Claude is signed out"
              : !o.sawResult
                ? `no result (${exit})`
                : o.isError
                  ? `error: ${o.subtype ?? "unknown"}`
                  : code !== 0 && entry.afterResult !== "ending"
                    ? exit
                    : "done";
        pidSaved
          .then(() => writes)
          .then(() =>
            end(
              { status, exitReason, costUsd: o.costUsd, costKnown: o.sawResult && o.costUsd !== null, tokensIn: o.tokensIn, tokensOut: o.tokensOut, sessionId: o.sessionId, model: o.model },
              out,
            ),
          )
          .then(resolve, reject);
      };
      child.on("error", (e) => finish(null, null, e));
      child.on("close", (code, sig) => finish(code, sig));
    });
    await pidSaved;
    return { runId, done };
  }

  return {
    /** Starts a run; `done` settles when it has ended and its row is closed. */
    start,
    /** Starts a run and waits for its end. */
    async runClaude(spec: RunSpec): Promise<RunResult> {
      return (await start(spec)).done;
    },
    stop,
    /** Runs this process holds open now. */
    live: () => [...live.keys()],
    /** Start-up, before any run: runs left open by a restart are lost, their tokens revoked. */
    markLost: () => d.store.markLost(),
  };
}

export type Runner = ReturnType<typeof runner>;

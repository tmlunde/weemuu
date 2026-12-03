// How a hired Claude Code agent runs: restricted, sandboxed, and with
// Crew's tools. Paperclip runs claude_local with permission prompts on and `--print`, where
// a tool that needs permission is simply refused; and it has no field for a custom MCP
// server. So Crew passes, as the agent's extraArgs and nothing else:
//   --restricted        ignore user, project and local settings files (the owner's own
//                       ~/.claude settings, and anything the repo ships); confine file tools
//                       to the working folders; no bypassPermissions
//   --tools …           the built-in tools it may use at all
//   --settings <file>   Crew's permission rules and Claude Code's OS sandbox for Bash
//                       (macOS seatbelt, Linux bubblewrap): writes only in its folder and
//                       temp, no network, and no reads in the home folder but its own folder
//   --mcp-config <file> Crew's agent tools (propose_task, ask_owner, close_task); the run's
//   --strict-mcp-config WEEMUU_RUN_TOKEN reaches the server from the run's MCP config
// The two files live in Crew's data folder, one folder per agent, for this user only.
// Crew writes them before every start and checks them, and the agent's extraArgs, then.
// .git/config and .git/hooks are protected by the sandbox itself, so git commit works but
// git remote set-url doesn't. Probed 18 Nov on Claude Code 2.1.327 (see the PR): the sandbox blocks writes to ~,
// network, and reads that denyRead covers, also from the agent's own scripts.
import { existsSync, realpathSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { chmod, lstat, mkdir, readdir, readFile, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { delimiter, dirname, join } from "node:path";
import { isInside } from "@workforce/shared/sandbox";
import { readsRoot } from "./sandbox.ts";
import { sha256File, type Seccomp } from "./seccomp.ts";
import { AGENT_TOOLS } from "@workforce/agent-tools/names";

// hand_in_design: only a work item's Designer, during its design step, gets anything from it
// (process/design.ts); it records a hand-in and starts nothing. propose_plan: only a work
// item's Tech Lead, for its build plan after the hand-in (its "Draft the plan" step); it raises
// the design-and-plan card and starts nothing. Without a work item it is refused.
// tick_check: only a Weemuu with a step of the task's current stage under way ticks anything
// (process/ticks.ts); a builder never ticks Verify.
// take_stack_shots: only the agent of a task's Verify or Use step under way, on a Mac, of the
// project's test stack address the owner set; Weemuu visits no other origin (look/stack-step.ts).
// propose_change: the Tech Lead's change to a running task raises a card and changes nothing until
// the owner's yes; needs_full_path: only a short task's builder, during its build step (both
// process/revise.ts, S5). propose_lesson: only the Weemuu of a task's Retro step, while it is under
// way; it raises a lesson for the owner's yes and changes no check until then (process/lessons.ts, S10).
// The list itself is in packages/agent-tools/src/names.ts, with every other tool list.
export { AGENT_TOOLS };
export const RUN_TOOLS = "Bash,Read,Edit,Write,Glob,Grep";

/**
 * Places other people's data or other repos tend to live, by system. Reads there are denied
 * on top of home, Crew's repo, Crew's data and Paperclip's home. A list, not deny-by-default:
 * that broke real toolchains (probe 5, 18 Nov: node from fnm, npm, git's xcode-select).
 */
export const DENY_READ_SYSTEM: Partial<Record<NodeJS.Platform, string[]>> = {
  darwin: ["/tmp", "/private/tmp", "/private/var/folders", "/opt/homebrew/var", "/usr/local/var", "/Volumes", "/Users/Shared"],
  linux: ["/tmp", "/var/tmp", "/run/user", "/var/lib/postgresql", "/var/lib/mysql", "/mnt", "/media"],
};

export interface RunConfigInput {
  agentId: string;
  /** Where the agent's temp folder goes; /tmp as the machine names it, unless a test says. */
  tmpRoot?: string;
  /** The agent's working folder: its sandbox clone or trial copy, already checked. */
  cwd: string;
  /** Crew's per-user data folder (crewDataDir). */
  dataDir: string;
  home: string;
  /** Crew's repo: its .env holds the board token. */
  repoRoot: string;
  /** Paperclip's home (PAPERCLIP_HOME), resolved; usually inside the repo. */
  paperclipHome: string | null;
  crewUrl: string;
  /** The node that runs Crew's agent tools. */
  node: string;
  agentToolsMain: string;
  /** Defaults to this machine's. */
  platform?: NodeJS.Platform;
  /** Linux: apply-seccomp, which Claude Code needs to block Unix sockets (hire/seccomp.ts). */
  seccomp?: Seccomp;
  /**
   * The installed kits this agent may use (plan "Workshop"): each program by name, as a full
   * path inside Weemuu's tools folder, and the kit folders those programs read. They are put
   * on PATH through the agent's own bin folder of links; the agent can read them, never write.
   */
  kits?: { programs: Record<string, string>; readDirs: string[]; toolsDir: string };
  /**
   * Read-only copies beside the working folder (integrate.ts readsBeside): a project's repos the
   * owner let its work read. Each must be in the agent's own reads folder (readsRoot). The agent
   * reads them with its file tools and commands, never writes there (no Edit rule, no sandbox
   * write, denied both ways), and nothing in them is handed in.
   */
  reads?: string[];
  /**
   * More working folders beside its own: its copies of the project's other repos, each inside <data>/tasks.
   * Written like its own folder; git trusts each.
   */
  works?: string[];
  /** Plain read-only copies Weemuu keeps for reading (lean/read-files.ts), each inside <data>/work/files. */
  shared?: string[];
  /**
   * How free its commands are. "careful" is the fixed list below, as before.
   * "free": any command runs inside the OS sandbox (autoAllowBashIfSandboxed), which stays the
   * wall: writes only in its folder and temp, no reads in home, Crew or its data, and the
   * network only to the package sites in PACKAGE_SITES. The deny rules that keep it from
   * pushing, changing git's remotes or config, reaching servers, sudo and printing its
   * environment still apply. Left out: "careful". Weemuu's own default is "free" (main.ts).
   */
  freedom?: Freedom;
  /**
   * Weemuu's agent tools this run may call; left out: AGENT_TOOLS (a Paperclip task run). A lean
   * task run (part 7, lean/gate.ts) passes LEAN_TASK_TOOLS. Only names from agent-tools names.ts.
   */
  tools?: readonly string[];
  /**
   * The owner's sandbox switch per Weemuu. Left out or true: Claude Code's OS
   * sandbox (bwrap, seatbelt) as before, the only folder it writes being its own. False: no OS
   * sandbox, and the run starts as Weemuu's agent OS user (runs/agent-user.ts), which can't read
   * Weemuu's keys; the permission rules (no ssh, no push, no sudo, no env) stay the same, and git
   * trusts the work folder another user made (safe.directory).
   */
  sandbox?: boolean;
}

/**
 * A level, not a switch: the owner also wants a third, "full" (ssh, sudo, home and keys, pushes
 * without review for small changes; Claude Code's own auto mode, without the OS sandbox), which
 * isn't built yet. A new level is a new entry here and in LEVELS, a migration widening
 * agent_freedom's check, and its words on the page; nothing treats freedom as a boolean.
 */
export const FREEDOMS = ["careful", "free"] as const;
export type Freedom = (typeof FREEDOMS)[number];
export const isFreedom = (v: unknown): v is Freedom => (FREEDOMS as readonly unknown[]).includes(v);

/**
 * The only places a free Weemuu's commands reach:
 * pip (pypi.org, files.pythonhosted.org), npm (registry.npmjs.org), and git clone and downloads
 * from GitHub. Not api.github.com, not upload.pypi.org.
 */
export const PACKAGE_SITES = ["pypi.org", "files.pythonhosted.org", "registry.npmjs.org", "github.com", "codeload.github.com", "objects.githubusercontent.com", "raw.githubusercontent.com"];

export interface RunConfig {
  dir: string;
  /** The agent's programs from its kits: a folder of small scripts, made fresh at every start. */
  bin: { dir: string; links: Record<string, string> } | null;
  /** The agent's own temp folder: Claude Code's (CLAUDE_CODE_TMPDIR) and its commands'. */
  tmpDir: string;
  settingsPath: string;
  mcpPath: string;
  args: string[];
  /** Set as the agent's adapterConfig.env: Paperclip starts Claude Code with it. Empty without the sandbox. */
  env: { CLAUDE_CODE_TMPDIR?: string };
  settings: {
    env: Record<string, string> & { PATH: string };
    permissions: { allow: string[]; deny: string[]; additionalDirectories?: string[] };
    sandbox: {
      enabled: boolean;
      failIfUnavailable: boolean;
      autoAllowBashIfSandboxed: boolean;
      allowUnsandboxedCommands: false;
      network: { allowedDomains: string[] };
      filesystem: { denyRead: string[]; allowRead: string[]; allowWrite: string[]; denyWrite: string[] };
      seccomp?: { applyPath: string };
    };
  };
  mcp: { mcpServers: { crew: { command: string; args: string[]; env: Record<string, string> } } };
}

const ALLOW_BASH = [
  "git status",
  "git status:*",
  "git diff:*",
  "git add:*",
  "git commit:*",
  "git log:*",
  "git show:*",
  "git switch:*",
  "git branch:*",
  "git restore:*",
  "git checkout:*",
  "git rev-parse:*",
  "ls:*",
  // Ordinary work (seen refused in the first trial, 18 Nov). Not `git -C`: it would get
  // `git -C . push` past the `git push` deny. A shell may run anything the sandbox lets it:
  // the OS sandbox (no network, writes only in the agent's folder and tmp) is the wall there.
  "sh:*",
  "bash:*",
  "command -v:*",
  "which:*",
  "chmod:*",
  "cat:*",
  "od:*",
  "head:*",
  "printf:*",
  "echo:*",
  "npm test",
  "npm test:*",
  "npm run test:*",
  "bash ./*",
  "sh ./*",
  "./*",
  "node ./*",
];
const DENY_BASH = [
  "git push:*",
  "git remote:*",
  "git config:*",
  "git submodule:*",
  "curl:*",
  "wget:*",
  "ssh:*",
  "scp:*",
  "rsync:*",
  "nc:*",
  "npm install:*",
  "npm i:*",
  "npx:*",
  "pip install:*",
  "pip3 install:*",
  "brew install:*",
  "apt:*",
  "apt-get:*",
  "sudo:*",
  // The environment holds the run's Paperclip key.
  "env",
  "env:*",
  "printenv",
  "printenv:*",
];

/** Denied when careful only: a free Weemuu installs packages and fetches from the package sites. */
const CAREFUL_ONLY = new Set(["curl:*", "wget:*", "npm install:*", "npm i:*", "npx:*", "pip install:*", "pip3 install:*"]);
const DENY_BASH_FREE = DENY_BASH.filter((c) => !CAREFUL_ONLY.has(c));

/** What each level changes in the run config; everything else is the same for all. */
const LEVELS: Record<Freedom, { autoAllowBash: boolean; sites: readonly string[]; denyBash: readonly string[] }> = {
  careful: { autoAllowBash: false, sites: [], denyBash: DENY_BASH },
  free: { autoAllowBash: true, sites: PACKAGE_SITES, denyBash: DENY_BASH_FREE },
};

/** Paperclip's own MCP tools, seen in a run despite --strict-mcp-config: create_task would go around the gate. */
const DENY_MCP = ["mcp__Paperclip_projects", "mcp__Paperclip_connections"];

/** Files in the agent's folder that would change how git or Claude Code runs it: never written, by any tool. */
const PROTECTED = [".git/config", ".git/hooks", ".claude", ".mcp.json"];

/**
 * Claude Code uses CLAUDE_CODE_TMPDIR for sandboxed commands only when it is short (its own
 * warning: "Shorten CLAUDE_CODE_TMPDIR to ≤~30 bytes"), since its sandbox sockets go in it.
 * Longer, commands fall back to /tmp/claude-<uid>, which the sandbox denies (it is shared with
 * the owner's own Claude Code sessions), so every command fails.
 */
const MAX_TMP_BYTES = 30;
/** /tmp as this machine really names it (/private/tmp on macOS). */
const SHARED_TMP = existsSync("/tmp") ? realpathSync("/tmp") : "/tmp";

/**
 * The agent's own temp folder: /tmp/crew-<10 hex of a hash of Crew's data folder and the
 * agent's id>. Short for Claude Code (above), whatever the id, and never another Crew's or
 * another agent's. /tmp is shared with other users, so writeRunConfig makes it fresh at every
 * start and refuses one that isn't a real folder of this user's, private to it.
 */
export function runTmpPath(dataDir: string, agentId: string, root = SHARED_TMP): string {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(agentId)) throw new Error(`Not an agent id: ${agentId}`);
  const tag = createHash("sha256").update(`${dataDir}\0${agentId}`).digest("hex").slice(0, 10);
  return join(root, `crew-${tag}`);
}

export function runConfig(i: RunConfigInput): RunConfig {
  // A folder that holds the home folder, Crew or its data would re-allow reading them.
  for (const secret of [i.home, i.repoRoot, i.dataDir]) {
    if (isInside(secret, i.cwd)) throw new Error(`The agent's folder ${i.cwd} holds ${secret}, so it can't be its sandbox`);
  }
  const dir = join(i.dataDir, "agents", i.agentId);
  const tmpDir = runTmpPath(i.dataDir, i.agentId, i.tmpRoot);
  if (Buffer.byteLength(tmpDir) > MAX_TMP_BYTES) {
    throw new Error(`The agent's temp folder ${tmpDir} is longer than Claude Code's sandbox allows (${MAX_TMP_BYTES} bytes), so its commands would fail`);
  }
  const settingsPath = join(dir, "settings.json");
  const mcpPath = join(dir, "mcp.json");
  const secrets = [i.home, i.repoRoot, i.dataDir, ...(i.paperclipHome ? [i.paperclipHome] : [])];
  const denyRead = [...new Set([...secrets, ...(DENY_READ_SYSTEM[i.platform ?? process.platform] ?? [])])];
  // A toolchain in a denied place (node from nvm or fnm under home, say) must stay readable
  // for the agent's scripts; never one that holds a secret folder.
  const nodePrefix = dirname(dirname(i.node));
  const holdsSecret = secrets.some((x) => isInside(x, nodePrefix));
  const toolchain = !holdsSecret && denyRead.some((d) => isInside(nodePrefix, d)) ? [nodePrefix] : [];
  // A PATH of its own: the owner's shell PATH runs through shims in the home folder. The
  // kits' programs come first, through the agent's own bin folder of links.
  const programs = Object.entries(i.kits?.programs ?? {});
  for (const [name, target] of programs) {
    if (!/^[a-z][a-z0-9.+-]{0,40}$/.test(name)) throw new Error(`Not a program name: ${name}`);
    if (!i.kits || !isInside(target, i.kits.toolsDir)) throw new Error(`${name} isn't in Weemuu's tools folder`);
  }
  const binDir = join(dir, "bin");
  const bin = programs.length ? { dir: binDir, links: Object.fromEntries(programs) } : null;
  const path = [...new Set([...(bin ? [binDir] : []), join(nodePrefix, "bin"), "/usr/local/bin", "/opt/homebrew/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"])].join(":");
  const kitRead = bin ? [binDir, ...(i.kits?.readDirs ?? [])] : [];
  for (const d of kitRead) if (i.kits && d !== binDir && !isInside(d, i.kits.toolsDir)) throw new Error(`${d} isn't in Weemuu's tools folder`);
  const quoted = (p: string) => `/${p}/**`;
  const reads = [...new Set(i.reads ?? [])];
  const readsHome = readsRoot(i.dataDir, i.agentId);
  const level = LEVELS[i.freedom ?? "careful"];
  const boxed = i.sandbox !== false;
  for (const d of reads) if (!isInside(d, readsHome) || d === readsHome) throw new Error(`${d} isn't in the agent's own reads folder`);
  // Its other working copies and the shared read copies: only under their own roots, never above.
  const works = [...new Set(i.works ?? [])].filter((d) => d !== i.cwd);
  const tasksRoot = join(i.dataDir, "tasks");
  for (const d of works) if (!isInside(d, tasksRoot) || d === tasksRoot) throw new Error(`${d} isn't a task copy in ${tasksRoot}`);
  const shared = [...new Set(i.shared ?? [])];
  const filesRoot = join(i.dataDir, "work", "files");
  for (const d of shared) if (!isInside(d, filesRoot) || d === filesRoot) throw new Error(`${d} isn't one of Weemuu's read copies in ${filesRoot}`);
  const readOnly = [...reads, ...shared];
  const safeDirs = [i.cwd, ...works];
  return {
    dir,
    bin,
    tmpDir,
    settingsPath,
    mcpPath,
    args: ["--restricted", "--tools", RUN_TOOLS, "--settings", settingsPath, "--mcp-config", mcpPath, "--strict-mcp-config"],
    // Its temp folder is private to Weemuu's own user: an unsandboxed run (another OS user) uses its own.
    env: boxed ? { CLAUDE_CODE_TMPDIR: tmpDir } : {},
    settings: {
      env: {
        PATH: path,
        // git reads no config outside the agent's folder (home is denied anyway), and commits
        // with a name and an address that say which agent made them.
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: `Crew agent ${i.agentId}`,
        GIT_COMMITTER_NAME: `Crew agent ${i.agentId}`,
        GIT_AUTHOR_EMAIL: `${i.agentId}@crew.invalid`,
        GIT_COMMITTER_EMAIL: `${i.agentId}@crew.invalid`,
        // Unsandboxed, the run is another OS user than the one that made its copy: git trusts it
        // (command-line scope, which git honours for safe.directory).
        ...(boxed ? {} : { GIT_CONFIG_COUNT: String(safeDirs.length), ...Object.fromEntries(safeDirs.flatMap((d, n) => [[`GIT_CONFIG_KEY_${n}`, "safe.directory"], [`GIT_CONFIG_VALUE_${n}`, d]])) }),
        // Caches and settings the kits' programs keep go to the run's own temp folder, not the
        // home folder (denied): ezdxf (cad), matplotlib, Blender.
        ...(bin ? { XDG_CACHE_HOME: join(tmpDir, "cache"), XDG_CONFIG_HOME: join(tmpDir, "config"), XDG_DATA_HOME: join(tmpDir, "data"), MPLCONFIGDIR: join(tmpDir, "mpl"), BLENDER_USER_RESOURCES: join(tmpDir, "blender") } : {}),
      },
      permissions: {
        allow: [
          "Read",
          "Glob",
          "Grep",
          `Edit(${quoted(i.cwd)})`,
          `Write(${quoted(i.cwd)})`,
          ...works.flatMap((d) => [`Edit(${quoted(d)})`, `Write(${quoted(d)})`]),
          ...ALLOW_BASH.map((c) => `Bash(${c})`),
          // Each kit program by its name; pip and other installers stay denied below.
          ...programs.map(([name]) => `Bash(${name}:*)`),
          ...(i.tools ?? AGENT_TOOLS).map((t) => `mcp__crew__${t}`),
        ],
        deny: [
          ...level.denyBash.map((c) => `Bash(${c})`),
          ...DENY_MCP,
          "Edit(.claude/**)",
          "Write(.claude/**)",
          "Edit(.mcp.json)",
          "Write(.mcp.json)",
          "Edit(.git/config)",
          "Write(.git/config)",
          "Edit(.git/hooks/**)",
          "Write(.git/hooks/**)",
          // Paperclip's home holds the cached system prompt it adds to the agent's runs.
          ...(i.paperclipHome ? [`Edit(${quoted(i.paperclipHome)})`, `Write(${quoted(i.paperclipHome)})`] : []),
          // The read-only copies: read, never changed (Edit rules cover every file-editing tool).
          ...readOnly.map((d) => `Edit(${quoted(d)})`),
        ],
        // --restricted confines the file tools to the working folders: the read-only copies are
        // added as folders to read (probed on Claude Code 2.1.332: without it Read is refused).
        ...(readOnly.length || works.length ? { additionalDirectories: [...works, ...readOnly] } : {}),
      },
      sandbox: {
        // Boxed: never run unsandboxed; Claude Code refuses to start if the sandbox can't work.
        // Unboxed (the owner's switch): its own OS user is the wall instead (runs/agent-user.ts).
        enabled: boxed,
        failIfUnavailable: boxed,
        // Free: any command inside it, like the owner's own Claude Code in auto mode (safety A1).
        autoAllowBashIfSandboxed: boxed && level.autoAllowBash,
        allowUnsandboxedCommands: false,
        network: { allowedDomains: [...level.sites] },
        // Commands write only in the agent's folder (its files, git's objects) and its tmp, and
        // never the files that would change how git or Claude Code runs it.
        filesystem: {
          denyRead,
          allowRead: [i.cwd, ...works, tmpDir, ...toolchain, ...kitRead, ...readOnly],
          allowWrite: [i.cwd, ...works, tmpDir],
          denyWrite: [...safeDirs.flatMap((d) => PROTECTED.map((f) => join(d, f))), ...(bin && i.kits ? [binDir, i.kits.toolsDir] : []), ...readOnly],
        },
        // Claude Code 2.1.328 takes {applyPath, argv0}; the hash is Crew's own check.
        ...(i.seccomp ? { seccomp: { applyPath: i.seccomp.applyPath } } : {}),
      },
    },
    mcp: { mcpServers: { crew: { command: i.node, args: [i.agentToolsMain], env: { CREW_URL: i.crewUrl, CREW_TOOLS: (i.tools ?? AGENT_TOOLS).join(",") } } } },
  };
}

const text = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;

async function writeAtomic(path: string, content: string): Promise<void> {
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, content, { mode: 0o600 });
  await rename(tmp, path);
  await chmod(path, 0o600);
}

/** Writes the agent's two files, readable by this user only. */
/** A program on an agent's PATH: runs the kit's program by its full path, with the same arguments. */
export const programScript = (target: string) => `#!/bin/sh\nexec '${target.replace(/'/g, "'\\''")}' "$@"\n`;

export async function writeRunConfig(rc: RunConfig): Promise<void> {
  await mkdir(rc.dir, { recursive: true, mode: 0o700 });
  await chmod(rc.dir, 0o700);
  // The agent's temp folder starts empty at every start: nothing carries over between runs.
  await rm(rc.tmpDir, { recursive: true, force: true });
  await mkdir(rc.tmpDir, { recursive: true, mode: 0o700 });
  // In the shared /tmp: it must be the folder made just now, this user's, private to it.
  const t = await lstat(rc.tmpDir);
  if (!t.isDirectory() || t.isSymbolicLink() || (process.getuid && t.uid !== process.getuid()) || (t.mode & 0o777) !== 0o700) {
    throw new Error(`The agent's temp folder ${rc.tmpDir} isn't a private folder of this user's, so Weemuu doesn't start it`);
  }
  // The kits' programs: made fresh, so a kit taken away is gone at the next start. Each is a
  // two-line script that runs the real program by its full path, not a link: a venv's Python
  // finds its packages only when started from where it lives, and so does a macOS app.
  await rm(join(rc.dir, "bin"), { recursive: true, force: true });
  if (rc.bin) {
    await mkdir(rc.bin.dir, { mode: 0o755 });
    for (const [name, target] of Object.entries(rc.bin.links)) {
      await writeFile(join(rc.bin.dir, name), programScript(target), { mode: 0o755 });
    }
  }
  await writeAtomic(rc.settingsPath, text(rc.settings));
  await writeAtomic(rc.mcpPath, text(rc.mcp));
}

/** What Paperclip's API shows in place of a plain environment value (server/src/redaction.ts). */
export const PAPERCLIP_REDACTED = "***REDACTED***";

/**
 * True when an agent's environment is exactly Crew's: the same keys, each Crew's plain value.
 * Paperclip stores a value as {type: "plain", value} and its API hides plain values as
 * PAPERCLIP_REDACTED on read, so a read can't show the value: the gate sets it again right
 * before every start (gate.ts). Any other key, kind (a secret reference, say) or shape fails.
 */
export function envIsCrews(actual: unknown, want: Record<string, string>): boolean {
  if (!actual || typeof actual !== "object" || Array.isArray(actual)) return false;
  const keys = Object.keys(actual);
  if (keys.length !== Object.keys(want).length) return false;
  return keys.every((k) => {
    if (!Object.hasOwn(want, k)) return false;
    const v = (actual as Record<string, unknown>)[k];
    if (v === want[k]) return true; // as Crew sends it
    if (!v || typeof v !== "object" || Array.isArray(v)) return false;
    const b = v as Record<string, unknown>;
    return Object.keys(b).length === 2 && b.type === "plain" && (b.value === want[k] || b.value === PAPERCLIP_REDACTED);
  });
}

/** What differs from the run config Crew would give the agent now; empty when nothing does. */
export async function runConfigProblems(rc: RunConfig, adapterConfig: { extraArgs?: unknown; env?: unknown }): Promise<string[]> {
  const p: string[] = [];
  const args = adapterConfig.extraArgs;
  if (!Array.isArray(args) || args.length !== rc.args.length || args.some((a, n) => a !== rc.args[n])) p.push("its Claude Code arguments aren't Weemuu's");
  if (!envIsCrews(adapterConfig.env, rc.env)) p.push("its environment isn't Weemuu's");
  const same = async (path: string, want: unknown) => (await readFile(path, "utf8").catch(() => null)) === text(want);
  if (!(await same(rc.settingsPath, rc.settings))) p.push(`its settings file ${rc.settingsPath} isn't what Weemuu wrote`);
  if (!(await same(rc.mcpPath, rc.mcp))) p.push(`its MCP file ${rc.mcpPath} isn't what Weemuu wrote`);
  return p;
}

/** True when `cmd` (a path, or a command on PATH) is there. */
export function hasOnPath(cmd: string, path = process.env.PATH ?? ""): boolean {
  if (cmd.includes("/")) return existsSync(cmd);
  return path.split(delimiter).some((d) => d && existsSync(join(d, cmd)));
}

/**
 * Why Claude Code's OS sandbox can't work on this machine, or null when it can. Crew fails
 * closed: without it, no Claude Code agent starts. On Linux, bubblewrap must really run
 * (stock Ubuntu 24.04's AppArmor blocks the user namespaces it needs), and seccomp's files
 * must be given, or Claude Code only warns and leaves Unix sockets open.
 */
export function sandboxSupport(o: {
  platform: NodeJS.Platform;
  has: (cmd: string) => boolean;
  /** Runs a command, returning its exit code. */
  run: (cmd: string, args: string[]) => number;
  /** apply-seccomp (.env's or Prepare's), or why .env's value can't be used. */
  seccomp?: Seccomp | string;
  /** sha256 of a file; Prepare's copy must still be the pinned one before every start. */
  hash?: (path: string) => string | null;
}): string | null {
  if (o.platform === "darwin") return o.has("/usr/bin/sandbox-exec") ? null : "macOS's sandbox-exec is missing, so Claude Code's sandbox can't run";
  if (o.platform !== "linux") return "Claude Code's sandbox runs only on macOS and Linux, so hired agents can't run here";
  const missing = ["bwrap", "socat"].filter((c) => !o.has(c));
  if (missing.length) return `Claude Code's sandbox needs ${missing.join(" and ")} on Linux: apt install bubblewrap socat`;
  if (o.run("bwrap", ["--ro-bind", "/", "/", "true"]) !== 0) {
    return "bubblewrap is installed but can't run here. On Ubuntu 24.04 AppArmor blocks its user namespaces: give /usr/bin/bwrap an AppArmor profile with userns (see the README)";
  }
  if (!o.seccomp) return "Claude Code's sandbox needs apply-seccomp on Linux: press Prepare in setup, or set CREW_SECCOMP_APPLY in .env (see the README)";
  if (typeof o.seccomp === "string") return o.seccomp;
  if (!o.has(o.seccomp.applyPath)) return `apply-seccomp isn't there: ${o.seccomp.applyPath}`;
  if (o.seccomp.sha256 && (o.hash ?? sha256File)(o.seccomp.applyPath) !== o.seccomp.sha256) {
    return `apply-seccomp at ${o.seccomp.applyPath} isn't the pinned file any more; press Prepare in setup again`;
  }
  return null;
}

export { seccompFromEnv } from "./seccomp.ts";

/** Runs a command quietly and returns its exit code (-1 if it can't start). */
export function exitCode(cmd: string, args: string[]): number {
  const r = spawnSync(cmd, args, { stdio: "ignore", timeout: 10_000 });
  return r.status ?? -1;
}

/**
 * Deletes Paperclip's cached copies of agents' instructions in one company. Paperclip writes
 * claude-prompt-cache/<key>/agent-instructions.md only when it's missing (prompt-cache.ts),
 * so a changed copy would stick; deleted, it's rebuilt from the managed AGENTS.md at the
 * run's start. Returns how many it deleted.
 */
export async function resetPromptCache(root: string, now = Date.now()): Promise<number> {
  const keys = await readdir(root, { withFileTypes: true }).catch(() => []);
  let n = 0;
  for (const k of keys) {
    if (!k.isDirectory()) continue;
    const f = join(root, k.name, "agent-instructions.md");
    // A copy Paperclip wrote in the last minute is for a run that's starting now (another
    // agent of the company); deleting it under that run would make the run fail to start.
    const info = await stat(f).catch(() => null);
    if (!info || now - info.mtimeMs < FRESH_MS) continue;
    // Another start may be clearing at the same moment. A rename is atomic, so only one
    // of them takes the file (rm and even unlink reported success to both, on macOS);
    // gone is fine, anything else is retried once.
    const taken = `${f}.${process.pid}.${randomUUID()}.old`;
    const take = () => rename(f, taken).then(() => true);
    const removed = await take().catch((e: NodeJS.ErrnoException) => (e.code === "ENOENT" ? false : take().catch(() => false)));
    if (removed) {
      await unlink(taken).catch(() => undefined);
      n++;
    }
  }
  return n;
}

/** How long a cached prompt counts as just written for a starting run. */
const FRESH_MS = 60_000;

/** Paperclip's prompt cache for a company: <home>/instances/<id>/companies/<company>/claude-prompt-cache. */
export const promptCacheRoot = (paperclipHome: string, companyId: string, instanceId = "default") =>
  join(paperclipHome, "instances", instanceId, "companies", companyId, "claude-prompt-cache");

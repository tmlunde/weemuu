// What a machine needs before `pnpm bootstrap` can do its work, checked up front so a
// missing tool shows up as one clear list instead of a failure halfway through setup.
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { delimiter } from "node:path";

export type Tool = {
  cmd: string;
  args: string[];
  /** required: bootstrap stops without it. optional: bootstrap warns and goes on. */
  need: "required" | "optional";
  why: string;
  install: { macos: string; ubuntu: string };
  /** Only checked on these systems. */
  only?: NodeJS.Platform[];
  /** On a server install (`--server`): skipped, or optional with another reason. */
  server?: "skip" | { why: string };
};

/** local: a developer machine. server: an install with scripts/install.sh, no hired agents yet. */
export type Mode = "local" | "server";

export const TOOLS: Tool[] = [
  {
    cmd: "git",
    args: ["--version"],
    need: "required",
    why: "clones and pushes the projects' repos",
    install: { macos: "brew install git", ubuntu: "sudo apt install git" },
  },
  {
    cmd: "pnpm",
    args: ["--version"],
    need: "required",
    why: "installs Weemuu's packages",
    install: { macos: "corepack enable pnpm", ubuntu: "corepack enable pnpm" },
  },
  {
    cmd: "gitleaks",
    args: ["version"],
    need: "optional",
    why: "needed by `pnpm check` (secret scan)",
    install: {
      macos: "brew install gitleaks",
      ubuntu: "download a release from https://github.com/gitleaks/gitleaks/releases (CI does the same)",
    },
    server: "skip",
  },
  {
    cmd: "claude",
    args: ["--version"],
    need: "optional",
    why: "needed for agents that use the Claude subscription; the seed agents don't",
    install: { macos: "curl -fsSL https://claude.ai/install.sh | bash", ubuntu: "curl -fsSL https://claude.ai/install.sh | bash" },
    server: { why: "needed for chat: each reply runs `claude -p` as this user (then run `claude` once to sign in)" },
  },
  // Claude Code's OS sandbox for hired agents' shell commands (bubblewrap on Linux; macOS
  // has sandbox-exec built in). crew-server starts no hired agent without it.
  {
    cmd: "bwrap",
    args: ["--version"],
    need: "optional",
    why: "needed for hiring: Claude Code's sandbox for agents' commands",
    install: { macos: "built into macOS", ubuntu: "sudo apt install bubblewrap" },
    only: ["linux"],
    server: { why: "needed for hiring later (Claude Code's sandbox); this install runs no hired agents" },
  },
  {
    cmd: "socat",
    args: ["-V"],
    need: "optional",
    why: "needed for hiring: Claude Code's sandbox uses it to cut agents off the network",
    install: { macos: "built into macOS", ubuntu: "sudo apt install socat" },
    only: ["linux"],
    server: { why: "needed for hiring later (Claude Code's sandbox); this install runs no hired agents" },
  },
  {
    cmd: "gh",
    args: ["--version"],
    need: "optional",
    why: "lets Claude Code open pull requests and read CI results; Weemuu itself doesn't use it",
    install: { macos: "brew install gh && gh auth login", ubuntu: "sudo apt install gh && gh auth login" },
    server: "skip",
  },
];

/** Runs a command and returns its first output line, or undefined if it isn't installed or fails. */
export type Probe = (cmd: string, args: string[]) => string | undefined;

/** PATH with ~/.local/bin, where Claude's official installer puts claude (the services have it too). */
export const userPath = (path = process.env.PATH ?? "", home = homedir(), sep = ":") =>
  path.split(sep).includes(`${home}/.local/bin`) ? path : `${home}/.local/bin${path ? `${sep}${path}` : ""}`;

const SAFE_SHIM_TOKEN = /^[a-zA-Z0-9._-]+$/;

export type ProbeExec = (
  cmd: string,
  args: readonly string[],
  opts: { encoding: "utf8"; env: NodeJS.ProcessEnv; shell?: boolean },
) => { error?: Error | undefined; status: number | null; stdout: string; stderr: string };

export function runProbe(
  cmd: string,
  args: string[],
  opts: { exec?: ProbeExec; platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv; home?: string; pathSep?: string } = {},
): string | undefined {
  const exec: ProbeExec = opts.exec ?? ((c, a, o) => spawnSync(c, a, o));
  const platform = opts.platform ?? process.platform;
  const baseEnv = opts.env ?? process.env;
  const pathSep = opts.pathSep ?? delimiter;
  const env = { ...baseEnv, PATH: userPath(baseEnv.PATH ?? "", opts.home ?? homedir(), pathSep) };

  let r = exec(cmd, args, { encoding: "utf8", env });
  // On Windows, package managers like pnpm are installed as .cmd shims, which spawnSync
  // reports as ENOENT without a shell; fall back only for simple alphanumeric tokens.
  if (
    platform === "win32" &&
    r.error &&
    (r.error as NodeJS.ErrnoException).code === "ENOENT" &&
    SAFE_SHIM_TOKEN.test(cmd) &&
    args.every((a) => SAFE_SHIM_TOKEN.test(a))
  ) {
    r = exec([cmd, ...args].join(" "), [], { encoding: "utf8", env, shell: true });
  }
  if (r.error || r.status !== 0) return undefined;
  return `${r.stdout}${r.stderr}`.trim().split("\n")[0] ?? "";
}

export const probe: Probe = (cmd, args) => runProbe(cmd, args);

export type Problem = { tool: Tool };
export type Report = { missing: Problem[]; warnings: Problem[] };

export function checkTools(run: Probe, tools: Tool[] = TOOLS, platform: NodeJS.Platform = process.platform, mode: Mode = "local"): Report {
  const report: Report = { missing: [], warnings: [] };
  for (const listed of tools) {
    if (listed.only && !listed.only.includes(platform)) continue;
    const onServer = mode === "server" ? listed.server : undefined;
    if (onServer === "skip") continue;
    const tool = onServer ? { ...listed, need: "optional" as const, why: onServer.why } : listed;
    if (run(tool.cmd, tool.args) !== undefined) continue;
    (tool.need === "required" ? report.missing : report.warnings).push({ tool });
  }
  return report;
}

export function formatReport(report: Report, platform: NodeJS.Platform = process.platform): string {
  const os = platform === "darwin" ? "macos" : "ubuntu";
  const line = ({ tool }: Problem) => `  ${tool.cmd}: ${tool.why}\n      install: ${tool.install[os]}`;
  const parts: string[] = [];
  if (report.missing.length) parts.push(`Missing, install these first:\n${report.missing.map(line).join("\n")}`);
  if (report.warnings.length) parts.push(`Optional, not found:\n${report.warnings.map(line).join("\n")}`);
  return parts.join("\n\n");
}

/** Checks a Postgres `server_version_num` (or the error from trying to read it). */
export function postgresProblem(version: number | Error): string | undefined {
  if (version instanceof Error) {
    return `Can't reach Postgres (${version.message}). Is it running, and are the *_DATABASE_URL lines in .env right?`;
  }
  const major = Math.floor(version / 10000);
  return major >= 16 ? undefined : `Postgres 16 or later is required, found ${major}.`;
}

export const PREREQS_USAGE = [
  "Checks this machine without changing anything.",
  "Usage: pnpm prereqs                                 tools for local development",
  "       pnpm prereqs --server [--ports 3290]         a server install (scripts/install.sh):",
  "         tools, memory, disk, ports, Postgres (from .env's CREW_DATABASE_URL), systemd user",
  "         mode, linger and the memory controller. Exit 2: an admin must run something first.",
].join("\n");

export type PrereqsArgs = {
  help: boolean;
  server: boolean;
  ports: number[];
};

const PORTS_ERROR = "--ports takes ports from 1024 to 65535, comma-separated";

/** Parses CLI arguments for `scripts/prereqs.ts`. */
export function parsePrereqsArgs(argv: string[]): PrereqsArgs {
  let help = false;
  let server = false;
  const ports: number[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--help") {
      help = true;
    } else if (arg === "--server") {
      server = true;
    } else if (arg === "--ports") {
      const value = argv[i + 1];
      if (value === undefined || value === "" || /^-[a-zA-Z-]/.test(value)) {
        throw new Error("--ports requires a comma-separated list of ports (1024-65535)");
      }
      i++;
      for (const part of value.split(",")) {
        if (!/^\d+$/.test(part)) throw new Error(PORTS_ERROR);
        const port = Number(part);
        if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error(PORTS_ERROR);
        ports.push(port);
      }
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { help, server, ports };
}

// How a Weemuu with its sandbox off runs. Keys never reach a Weemuu: sandboxed
// runs by the box, unsandboxed runs by their own OS user.
//   - CREW_AGENT_USER set (a server, scripts/agent-user.sh made it): claude (CREW_AGENT_CLAUDE, its
//     own install) starts as that user,
//     `sudo -n -u <user> --preserve-env=<the clean env's names> -- <claude> <args>`. The one
//     sudoers line lets Weemuu's own user run only claude and test as that user. It can't read the
//     vault's key, .env or anything else of Weemuu's (0600, Weemuu's user), and has no ssh keys:
//     servers go only through the ssh broker tool.
//   - Unset (dev on the owner's Mac): claude runs as the current user, with the same clean env.
//   - Either way the env is built from nothing (agentEnv): HOME, PATH, the locale, CREW_URL. No
//     vault key, DATABASE_URL, GitHub key or anything inherited; the run's token is only in its
//     MCP config, for Weemuu's agent tools.
//   - At start-up, with CREW_AGENT_USER set, checkAgentUser proves the user can't read the vault's
//     key or .env and has no ssh key, through `sudo -n -u <user> test`. A failed check refuses every
//     unsandboxed run (the runner's "didn't start"), and the log says why.
//   - MCP servers the owner added on Tools are claude's children, so they run as the same user with
//     the same env. With the sandbox on they are boxed (boxServer): bwrap on Linux, sandbox-exec on
//     macOS, with the home folder, Weemuu's repo and data hidden and an empty env.
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import { CLAUDE_PIN } from "./claude-cli.ts";

/** A Linux user name, nothing a shell or sudo could read as more. */
export const AGENT_USER_NAME = /^[a-z_][a-z0-9_-]{0,31}$/;

/** Whose Claude sign-in a run used: Weemuu's own user's ("server") or the agent user's own ("team"). */
export type SignInOf = "server" | "team";

/** `claude`: the agent user's own Claude Code (CREW_AGENT_CLAUDE), the path its sudoers line names. */
export type AgentUser = { name: string; home: string; claude?: string };

/** CREW_AGENT_USER (and CREW_AGENT_HOME, default /home/<user>), or null when unset. Throws on a bad value. */
export function agentUserFromEnv(env: Record<string, string | undefined>): AgentUser | null {
  const name = env.CREW_AGENT_USER?.trim();
  if (!name) return null;
  if (!AGENT_USER_NAME.test(name) || name === "root") throw new Error(`CREW_AGENT_USER must be a plain user name such as weemuu-agent, got "${name}"`);
  const home = env.CREW_AGENT_HOME?.trim() || `/home/${name}`;
  if (!home.startsWith("/")) throw new Error("CREW_AGENT_HOME must be a full path");
  const claude = env.CREW_AGENT_CLAUDE?.trim();
  if (claude && !claude.startsWith("/")) throw new Error("CREW_AGENT_CLAUDE must be a full path");
  return { name, home, ...(claude ? { claude } : {}) };
}

/** The PATH an unsandboxed run gets when it runs as the agent user: the system's, and the node that runs Weemuu. */
export const AGENT_PATH = ["/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"];

/** What an unsandboxed run's claude may take from Weemuu's own env as the current user: its sign-in, the locale. */
const SIGN_IN = ["CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN"];
const LOCALE = ["LANG", "LC_ALL", "TZ"];

/**
 * The whole env of an unsandboxed run, built from nothing. As the agent user: its own HOME (its own
 * Claude sign-in is there), a fixed PATH, the locale and CREW_URL. As the current user (dev): the
 * current HOME, PATH and Claude sign-in too, since that is the owner's own machine.
 */
export function agentEnv(o: { env: NodeJS.ProcessEnv; crewUrl: string; user: AgentUser | null; nodeDir?: string; profile?: Readonly<Record<string, string>> }): Record<string, string> {
  const pick = (keys: readonly string[]) => Object.fromEntries(keys.filter((k) => typeof o.env[k] === "string").map((k) => [k, o.env[k] as string]));
  const base: Record<string, string> = o.user
    ? { HOME: o.user.home, USER: o.user.name, LOGNAME: o.user.name, PATH: [...(o.nodeDir ? [o.nodeDir] : []), ...AGENT_PATH].join(":") }
    : { ...pick(["HOME", "USER", "LOGNAME", "PATH", "SHELL", "TMPDIR"]), ...pick(SIGN_IN) };
  return { ...base, ...pick(LOCALE), ...(o.profile ?? {}), CREW_URL: o.crewUrl };
}

/** claude as the agent user: sudo keeps only the clean env's names (the sudoers line has SETENV). */
export function asAgentUser(user: AgentUser, bin: string, args: readonly string[], env: Record<string, string>): { command: string; args: string[] } {
  const keep = Object.keys(env).filter((k) => /^[A-Z_][A-Z0-9_]*$/.test(k));
  return { command: "sudo", args: ["-n", "-u", user.name, ...(keep.length ? [`--preserve-env=${keep.join(",")}`] : []), "--", bin, ...args] };
}

/** Runs `sudo -n -u <user> test <flag> <path>` and returns its exit code; a fake in tests. */
export type SudoTest = (user: string, flag: "-e" | "-r" | "-x", path: string) => number;
const sudoTest: SudoTest = (user, flag, path) => spawnSync("sudo", ["-n", "-u", user, "test", flag, path], { stdio: "ignore", timeout: 10_000 }).status ?? -1;
/** The same `sudo -n -u <user> test`, without blocking (Setup's status asks it on every look). */
export type SudoTestAsync = (user: string, flag: "-e" | "-x", path: string) => Promise<number>;
export const sudoTestAsync: SudoTestAsync = (user, flag, path) =>
  new Promise((resolve) => {
    const child = spawn("sudo", ["-n", "-u", user, "test", flag, path], { stdio: "ignore", timeout: 10_000 });
    child.on("error", () => resolve(-1));
    child.on("exit", (code) => resolve(code ?? -1));
  });

/** The claude the agent user runs: CREW_AGENT_CLAUDE, else where the official installer puts it. */
export const agentClaude = (user: AgentUser): string => user.claude ?? join(user.home, ".local", "bin", "claude");

/**
 * The one line that installs the agent user's Claude Code, pinned (the same as scripts/agent-user.sh
 * step 5), for the owner to run on the server. Weemuu never runs it: installing as the agent user
 * needs root or a sudo right Weemuu doesn't use for this. No secret in it; the sign-in stays Setup's.
 */
export const teamInstallLine = (user: AgentUser): string =>
  `sudo -u ${user.name} -H /bin/bash -c 'set -o pipefail; cd && curl -fsSL https://claude.ai/install.sh | bash -s ${CLAUDE_PIN}'`;

export type AgentUserCheck = { ok: true } | { ok: false; why: string };

/**
 * The start-up self-check: sudo reaches the agent user (test -e / passes), the user can't read any
 * of `secrets` (Weemuu's vault key, .env), and its home holds no ssh key. Anything else fails.
 */
export function checkAgentUser(user: AgentUser, secrets: readonly string[], test: SudoTest = sudoTest): AgentUserCheck {
  if (test(user.name, "-e", "/") !== 0) return { ok: false, why: `sudo can't run as ${user.name}: run scripts/agent-user.sh as root (it adds the sudoers line)` };
  for (const f of secrets) {
    if (test(user.name, "-r", f) === 0) return { ok: false, why: `${user.name} can read ${f}: run scripts/agent-user.sh as root (it makes Weemuu's keys 0600)` };
  }
  for (const k of SSH_KEYS) {
    const f = join(user.home, ".ssh", k);
    if (test(user.name, "-e", f) === 0) return { ok: false, why: `${user.name} has an ssh key (${f}): servers go only through Weemuu's ssh tool; remove it` };
  }
  return { ok: true };
}
const SSH_KEYS = ["id_rsa", "id_ecdsa", "id_ed25519", "id_ecdsa_sk", "id_ed25519_sk", "id_dsa", "authorized_keys"];

export type Server = { command: string; args: string[] };

/**
 * An added MCP server inside a box, for a run with its sandbox on: its own empty env and, on Linux,
 * bwrap over a read-only / with the home folder, Weemuu's repo and data hidden (empty tmpfs) and
 * the work folder writable; on macOS, sandbox-exec denying reads and writes there. Null where
 * neither can run: the server is then left out of the run (fail closed).
 */
export function boxServer(s: Server, o: { platform: NodeJS.Platform; hidden: readonly string[]; cwd: string; tmp: string; has: (cmd: string) => boolean; path?: string }): Server | null {
  const env = ["/usr/bin/env", "-i", `PATH=${o.path ?? AGENT_PATH.join(":")}`, `HOME=${o.tmp}`, `TMPDIR=${o.tmp}`];
  if (o.platform === "linux") {
    if (!o.has("bwrap")) return null;
    const hide = o.hidden.flatMap((h) => ["--tmpfs", h]);
    return {
      command: "bwrap",
      args: ["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", ...hide, "--tmpfs", "/tmp", "--bind", o.cwd, o.cwd, "--bind", o.tmp, o.tmp, "--unshare-pid", "--die-with-parent", "--new-session", "--", ...env, s.command, ...s.args],
    };
  }
  if (o.platform === "darwin") {
    if (!o.has("/usr/bin/sandbox-exec")) return null;
    const q = (p: string) => `"${p.replace(/["\\]/g, "")}"`;
    const deny = o.hidden.map((h) => `(subpath ${q(h)})`).join(" ");
    const allow = [o.cwd, o.tmp].map((h) => `(subpath ${q(h)})`).join(" ");
    const profile = `(version 1)(allow default)(deny file-read* file-write* ${deny})(deny file-write* (subpath "/"))(allow file-read* file-write* ${allow})(allow file-write* (literal "/dev/null"))`;
    return { command: "/usr/bin/sandbox-exec", args: ["-p", profile, ...env, s.command, ...s.args] };
  }
  return null;
}

/**
 * What a run left running as the agent user (9 Dec: Kiko's runs left a headless Chrome, a static
 * server and vite preview up for hours): every process the run started carries its marker,
 * WEEMUU_RUN=<its run folder's name>, in its environment; when the run ends, those are stopped. Only
 * processes with that exact marker: another run's, or the agent user's own, never.
 */
export const LEFTOVERS_SCRIPT = 'm="WEEMUU_RUN=$1"; for p in "${2:-/proc}"/[0-9]*; do n="${p##*/}"; [ "$n" = "$$" ] && continue; { tr "\\0" "\\n" < "$p/environ"; } 2>/dev/null | grep -qxF "$m" && kill -TERM "$n" 2>/dev/null; done; exit 0';

export function runMarker(dir: string): string | null {
  const m = /(weemuu-run-[A-Za-z0-9]{6})$/.exec(dir);
  return m ? m[1]! : null;
}

/** Stops what the run with this marker left running, as the agent user (sudoers allows /bin/bash). */
export function stopLeftovers(user: string, marker: string): Promise<void> {
  if (!/^weemuu-run-[A-Za-z0-9]{6}$/.test(marker)) return Promise.resolve();
  return new Promise((resolve) => {
    const child = spawn("sudo", ["-n", "-u", user, "/bin/bash", "-c", LEFTOVERS_SCRIPT, "bash", marker], { stdio: "ignore", timeout: 20_000 });
    child.on("error", () => resolve());
    child.on("exit", () => resolve());
  });
}

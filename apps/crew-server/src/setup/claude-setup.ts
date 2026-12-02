// Setup's Claude step: install Claude Code as the server's own user (no root), and sign it
// in through the page. Sign-in runs `claude auth login`, which without a terminal prints a
// claude.com link and reads the code the owner gets there from stdin (the spike, 19 Nov).
// Crew hands the page the link only when it is one of Anthropic's sign-in pages, writes the
// code to the CLI's stdin once, and passes on none of the CLI's own text.
// The team's sign-in (CREW_AGENT_USER) is this same flow with `command` set: the CLI runs as the
// agent user through sudo with a clean env (wire/setup.ts), so its sign-in lands in that user's HOME.
import { spawn, type ChildProcess } from "node:child_process";
import { userInfo } from "node:os";
import { claudeReady, MIN_CLAUDE_VERSION } from "../runs/claude-cli.ts";
import type { ClaudeStatus } from "./claude.ts";

const LOGIN_HOSTS = new Set(["claude.com", "claude.ai", "platform.claude.com"]);
const URL_IN_TEXT = /https:\/\/[^\s"'<>]+/g;
/** What a pasted sign-in code looks like: base64url-ish, with a # between code and state. */
const CODE = /^[A-Za-z0-9_\-#.~]{8,512}$/;
const INSTALL = "curl -fsSL https://claude.ai/install.sh | bash";

/** A sign-in link the page may open: https, Anthropic's sign-in host, its OAuth path. */
export function loginUrl(text: string): string | null {
  for (const candidate of text.match(URL_IN_TEXT) ?? []) {
    let u: URL;
    try {
      u = new URL(candidate);
    } catch {
      continue;
    }
    if (u.protocol !== "https:" || u.username || u.password || u.port) continue;
    if (!LOGIN_HOSTS.has(u.hostname)) continue;
    if (!u.pathname.startsWith("/cai/oauth/") && !u.pathname.startsWith("/oauth/")) continue;
    return u.toString();
  }
  return null;
}

export type ClaudeSetupErrorCode =
  | "signed_in"
  | "installed"
  | "installing"
  | "updating"
  | "not_installed"
  | "no_login"
  | "code_rejected"
  | "login_unavailable"
  | "bad_input"
  | "root";

type Job = { state: "idle" | "running" | "restarting" | "failed"; error: string | null };

export class ClaudeSetupError extends Error {
  readonly code: ClaudeSetupErrorCode;
  constructor(code: ClaudeSetupErrorCode) {
    super(code);
    this.name = "ClaudeSetupError";
    this.code = code;
  }
}

export interface ClaudeSetupDeps {
  /** A fresh check (setup/claude.ts). */
  check: () => Promise<ClaudeStatus>;
  /** The CLI took a new sign-in (before the check that it worked). */
  onSignedIn?: () => void;
  platform?: NodeJS.Platform;
  /** The CLI; tests use a fake. */
  bin?: string;
  /** The installer's shell command; tests use a fake. */
  installCommand?: string;
  env?: NodeJS.ProcessEnv;
  /** How long to wait for the link, the code's answer, and the whole sign-in. */
  urlTimeoutMs?: number;
  codeTimeoutMs?: number;
  loginTimeoutMs?: number;
  installTimeoutMs?: number;
  /** The user Crew runs as, for the terminal fallback line. */
  user?: string;
  isRoot?: boolean;
  /** The CLI's version, and whether chats need a newer one (chat/reply.ts). */
  version?: () => Promise<{ version: string | null; tooOld: boolean }>;
  updateTimeoutMs?: number;
  /**
   * After an install or update that worked: true when crew-server restarts to pick it up
   * (chats were off because of the CLI).
   */
  onReady?: () => boolean;
  /** How to start the CLI with these args, when not as this user (the team's sign-in: sudo as the agent user). */
  command?: (args: string[]) => { command: string; args: string[] };
  /** The terminal fallback line, when not `ssh -t <user>@<host> claude`. */
  terminalLine?: (host: string) => string;
}

export function createClaudeSetup(deps: ClaudeSetupDeps) {
  const platform = deps.platform ?? process.platform;
  const bin = deps.bin ?? "claude";
  const env = { ...(deps.env ?? process.env), BROWSER: "/usr/bin/false" };
  const user = deps.user ?? userInfo().username;
  const isRoot = deps.isRoot ?? process.getuid?.() === 0;
  const version =
    deps.version ??
    (async () => {
      const r = await claudeReady(bin);
      return { version: r.version, tooOld: !r.ok && r.code === "claude_too_old" };
    });
  let install: Job = { state: "idle", error: null };
  let update: Job = { state: "idle", error: null };
  let login: { child: ChildProcess; timer: NodeJS.Timeout } | null = null;

  const stopLogin = () => {
    if (!login) return;
    clearTimeout(login.timer);
    login.child.kill();
    login = null;
  };

  const terminalLine = deps.terminalLine ?? ((host: string) => `ssh -t ${user}@${host} claude`);
  const done = (): Job => (deps.onReady?.() ? { state: "restarting", error: null } : { state: "idle", error: null });

  /** Runs a command as this user with a time limit; resolves with its exit code. */
  const runJob = (cmd: string, args: string[], timeoutMs: number) =>
    new Promise<number | null>((resolve) => {
      const child = spawn(cmd, args, { env, stdio: "ignore" });
      const timer = setTimeout(() => child.kill(), timeoutMs);
      child.on("error", () => {
        clearTimeout(timer);
        resolve(null);
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        resolve(code);
      });
    });

  return {
    async status(host: string) {
      const [c, v] = await Promise.all([deps.check(), version()]);
      return {
        ...c,
        version: v.version,
        minVersion: MIN_CLAUDE_VERSION,
        tooOld: v.tooOld && v.version ? { version: v.version, needs: MIN_CLAUDE_VERSION } : null,
        install,
        update,
        signIn: { mode: "relay" as const, terminalLine: terminalLine(host) },
        // On a Mac the CLI keeps its sign-in in the user's Keychain: signing in here
        // replaces this Mac user's own Claude Code sign-in.
        replacesOwnSignIn: platform === "darwin" && c.signedIn,
      };
    },

    async install() {
      if (isRoot) throw new ClaudeSetupError("root");
      if (install.state === "running") throw new ClaudeSetupError("installing");
      if ((await deps.check()).installed) throw new ClaudeSetupError("installed");
      install = { state: "running", error: null };
      void runJob("bash", ["-c", deps.installCommand ?? INSTALL], deps.installTimeoutMs ?? 5 * 60_000).then(async (code) => {
        install = code === 0 && (await deps.check()).installed ? done() : { state: "failed", error: "install_failed" };
      });
      return { install };
    },

    /** `claude update` as this user, when chats need a newer CLI. */
    async update() {
      if (isRoot) throw new ClaudeSetupError("root");
      if (update.state === "running") throw new ClaudeSetupError("updating");
      if (!(await deps.check()).installed) throw new ClaudeSetupError("not_installed");
      update = { state: "running", error: null };
      void runJob(bin, ["update"], deps.updateTimeoutMs ?? 5 * 60_000).then(async (code) => {
        update = code === 0 && !(await version()).tooOld ? done() : { state: "failed", error: "update_failed" };
      });
      return { update };
    },

    /** Starts a sign-in and returns the link for the owner to open. */
    async login(host: string): Promise<{ url: string }> {
      if ((await deps.check()).signedIn) throw new ClaudeSetupError("signed_in");
      stopLogin();
      const cmd = deps.command?.(["auth", "login"]) ?? { command: bin, args: ["auth", "login"] };
      const child = spawn(cmd.command, cmd.args, { env, stdio: ["pipe", "pipe", "pipe"] });
      const timer = setTimeout(stopLogin, deps.loginTimeoutMs ?? 10 * 60_000);
      login = { child, timer };
      child.stderr?.resume();
      child.on("exit", () => {
        if (login?.child === child) {
          clearTimeout(timer);
          login = null;
        }
      });
      const url = await new Promise<string | null>((resolve) => {
        let out = "";
        const give = setTimeout(() => resolve(null), deps.urlTimeoutMs ?? 15_000);
        child.on("error", () => resolve(null));
        child.on("exit", () => resolve(null));
        child.stdout?.on("data", (d: Buffer) => {
          if (out.length < 64 * 1024) out += String(d);
          const found = loginUrl(out);
          if (found) {
            clearTimeout(give);
            resolve(found);
          }
        });
      });
      if (!url) {
        if (login?.child === child) stopLogin();
        throw Object.assign(new ClaudeSetupError("login_unavailable"), { terminalLine: terminalLine(host) });
      }
      return { url };
    },

    /** Writes the owner's code to the running sign-in, once, and says whether it worked. */
    async code(raw: unknown): Promise<{ signedIn: true }> {
      const code = typeof raw === "string" ? raw.trim() : "";
      if (!CODE.test(code)) throw new ClaudeSetupError("bad_input");
      const current = login;
      if (!current || current.child.exitCode !== null || !current.child.stdin) throw new ClaudeSetupError("no_login");
      // This sign-in takes one code; another try starts a new sign-in.
      login = null;
      clearTimeout(current.timer);
      const exit = new Promise<number | null>((resolve) => {
        const give = setTimeout(() => {
          current.child.kill();
          resolve(null);
        }, deps.codeTimeoutMs ?? 30_000);
        current.child.on("exit", (c) => {
          clearTimeout(give);
          resolve(c);
        });
      });
      current.child.stdin.end(`${code}\n`);
      const status = await exit;
      if (status === 0) deps.onSignedIn?.();
      if (status !== 0 || !(await deps.check()).signedIn) throw new ClaudeSetupError("code_rejected");
      return { signedIn: true };
    },

    stop: stopLogin,
  };
}

export type ClaudeSetup = ReturnType<typeof createClaudeSetup>;

/** The team's Claude Code (CREW_AGENT_USER's own): installed or not, its version, signed in or not. */
export type TeamStatus = {
  installed: boolean;
  version: string | null;
  signedIn: boolean;
  ranOut: boolean;
  /** Only when it isn't installed: the one line the owner runs on the server (runs/agent-user.ts teamInstallLine). */
  installLine: string | null;
};

/** The team's sign-in (CREW_AGENT_USER's own): installed and signed in or not, and the same relayed sign-in as the agent user. */
export type ClaudeTeam = Pick<ClaudeSetup, "login" | "code"> & { status: () => Promise<TeamStatus> };

/**
 * The team's status, through only what its sudoers line allows: `test -x <its claude>` (is it
 * there), then `<its claude> --version` and `auth status`. When sudo can't reach the user at all
 * (`test -e /` fails), it doesn't say "not installed": the start-up self-check says why instead.
 */
export async function teamStatus(o: {
  user: string;
  claude: string;
  test: (user: string, flag: "-e" | "-x", path: string) => Promise<number>;
  check: () => Promise<ClaudeStatus>;
  version: () => Promise<string | null>;
  installLine: string;
}): Promise<TeamStatus> {
  const there = (await o.test(o.user, "-x", o.claude)) === 0;
  if (!there && (await o.test(o.user, "-e", "/")) === 0) return { installed: false, version: null, signedIn: false, ranOut: false, installLine: o.installLine };
  const [c, version] = await Promise.all([o.check(), o.version().catch(() => null)]);
  return { installed: true, version, signedIn: c.installed && c.signedIn, ranOut: c.ranOut === true, installLine: null };
}

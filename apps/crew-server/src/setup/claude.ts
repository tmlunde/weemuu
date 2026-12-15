// Is Claude Code installed on this machine and signed in? Runs `claude auth status --json`,
// which only reads. Only these facts leave this file: installed, signed in, run out, and the
// plan. The email, org, paths and tokens stay here.
//
// `auth status` alone isn't the truth: with an access token that ran out and no refresh token
// in ~/.claude/.credentials.json it still says loggedIn, and every run gets "401 OAuth access
// token is invalid" (earnest03, 20 Nov). So a token that ran out with nothing to renew it is
// signed out, and so is a CLI whose last chat reply was refused for its sign-in, until the
// sign-in changes (a new one in setup, or the credentials file is written again).
//
// The team's sign-in: with CREW_AGENT_USER set, unsandboxed runs are that user's, with its own
// Claude sign-in in its HOME. teamRun checks it the same way, as that user through the same sudo
// route and clean env as a run (runs/agent-user.ts). Weemuu can't read that user's credentials
// file, so a refusal there holds until a new team sign-in goes through setup.
import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { asAgentUser, type AgentUser, type SignInOf } from "../runs/agent-user.ts";

export type Run = (cmd: string, args: string[]) => Promise<{ stdout: string }>;

const TIMEOUT_MS = 10_000;

const execRun = (cmd: string, args: string[], env?: Record<string, string>) =>
  new Promise<{ stdout: string }>((resolve, reject) => {
    execFile(cmd, args, { timeout: TIMEOUT_MS, maxBuffer: 64 * 1024, windowsHide: true, ...(env ? { env } : {}) }, (err, stdout) => {
      // A signed-out CLI may exit non-zero but still print its JSON answer.
      if (err && !stdout) reject(err);
      else resolve({ stdout: String(stdout) });
    });
  });
const defaultRun: Run = (cmd, args) => execRun(cmd, args);

/** The CLI as the agent user: `sudo -n -u <user> --preserve-env=<env's names> -- <its claude> <args>`, with only `env`. */
export const teamRun = (user: AgentUser, env: Record<string, string>, exec: typeof execRun = execRun): Run => (cmd, args) => {
  const r = asAgentUser(user, user.claude ?? cmd, args, env);
  return exec(r.command, r.args, env);
};

/** No credentials file to read: the team's is the agent user's own. */
export const NO_CREDENTIALS: Credentials = { read: async () => null, mtime: async () => null };

/** The CLI's credentials file on Linux (on a Mac they're in the keychain, and there's no file). */
export const credentialsPath = (env: NodeJS.ProcessEnv = process.env) => join(env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), ".claude"), ".credentials.json");

export interface Credentials {
  /** The file's text, or null when there's none. */
  read(): Promise<string | null>;
  /** When it was last written (ms), or null. */
  mtime(): Promise<number | null>;
}

const fileCredentials = (path = credentialsPath()): Credentials => ({
  read: () => readFile(path, "utf8").catch(() => null),
  mtime: () => stat(path).then((s) => s.mtimeMs, () => null),
});

/** True when the file holds a Claude sign-in whose access token ran out and can't be renewed. */
export function ranOut(text: string | null, now: number): boolean {
  if (!text) return false;
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    return false;
  }
  const a = (o as { claudeAiOauth?: { expiresAt?: unknown; refreshToken?: unknown } } | null)?.claudeAiOauth;
  if (!a || typeof a !== "object") return false;
  const renewable = typeof a.refreshToken === "string" && a.refreshToken.trim() !== "";
  return typeof a.expiresAt === "number" && a.expiresAt < now && !renewable;
}

// A reply refused for its sign-in, per sign-in: the credentials file's time then.
const refused = new Map<SignInOf, { mtime: number | null }>();

/** Claude refused a run for its sign-in (a 401): it counts as signed out until the sign-in changes. */
export async function noteClaudeRefused(creds: Credentials = fileCredentials(), who: SignInOf = "server"): Promise<void> {
  refused.set(who, { mtime: await creds.mtime() });
}
/** A new sign-in went through. */
export function clearClaudeRefused(who: SignInOf = "server"): void {
  refused.delete(who);
}

/**
 * The owner hears once that a sign-in ran out, beside Home's banner: by Telegram when it is
 * set up. Again only after `everyMs` (a run refused each turn would say it every minute).
 */
export function signedOutNotice(send: (text: string) => Promise<boolean>, o: { publicUrl: () => string | null; now?: () => number; everyMs?: number }) {
  const told = new Map<SignInOf, number>();
  const now = o.now ?? Date.now;
  const every = o.everyMs ?? 6 * 3_600_000;
  return async (who: SignInOf): Promise<boolean> => {
    const last = told.get(who);
    if (last !== undefined && now() - last < every) return false;
    told.set(who, now());
    const where = o.publicUrl() ? `${o.publicUrl()!.replace(/\/+$/, "")}/setup.html#claude` : "Setup";
    const text = who === "team" ? `The team's Claude sign-in has run out, so the Weemuus can't work. Sign in again: ${where}` : `Weemuu's Claude sign-in has run out, so the Weemuus can't work. Sign in again: ${where}`;
    return send(text).catch(() => false);
  };
}

/** What a run's output says when Claude refused it for its sign-in. */
export const AUTH_REFUSED = /OAuth access token|OAuth token has expired|OAuth session expired|authentication_failed|authentication_error|Invalid API key|Please run \/login|\b401\b[^\n]{0,80}\b(auth|token|unauthori[sz]ed)/i;

export interface ClaudeStatus {
  installed: boolean;
  signedIn: boolean;
  /** Signed out because the sign-in ran out (or Claude refused it), though the CLI says logged in: "Sign in again". */
  ranOut?: boolean;
  /** "max", "pro" and so on, when signed in with a subscription. */
  plan?: string | null;
}

export async function checkClaude(run: Run = defaultRun, bin = "claude", o: { creds?: Credentials; now?: () => number; who?: SignInOf } = {}): Promise<ClaudeStatus> {
  const creds = o.creds ?? fileCredentials();
  let stdout: string;
  try {
    ({ stdout } = await run(bin, ["auth", "status", "--json"]));
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    // Not found: not installed. Anything else (a timeout, an old CLI without `auth status`): installed, state unknown.
    return { installed: code !== "ENOENT", signedIn: false, ranOut: false, plan: null };
  }
  let answer: unknown;
  try {
    answer = JSON.parse(stdout);
  } catch {
    return { installed: true, signedIn: false, ranOut: false, plan: null };
  }
  const a = (typeof answer === "object" && answer !== null ? answer : {}) as Record<string, unknown>;
  if (a.loggedIn !== true) return { installed: true, signedIn: false, ranOut: false, plan: null };
  // Logged in, says the CLI: unless its token ran out for good, or Claude refused it since.
  const now = (o.now ?? Date.now)();
  const who = o.who ?? "server";
  const was = refused.get(who);
  const stale = was !== undefined && was.mtime === (await creds.mtime());
  if (was && !stale) refused.delete(who);
  if (stale || ranOut(await creds.read(), now)) return { installed: true, signedIn: false, ranOut: true, plan: null };
  const plan = typeof a.subscriptionType === "string" && /^[a-z0-9_]{1,30}$/i.test(a.subscriptionType) ? a.subscriptionType : null;
  return { installed: true, signedIn: true, ranOut: false, plan };
}

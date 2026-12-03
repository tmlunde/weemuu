import { existsSync, realpathSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { agentUserFromEnv, type AgentUser } from "./runs/agent-user.ts";

/** The repo's root folder, which relative paths in .env start from. */
const REPO_ROOT = resolve(import.meta.dirname, "../../..");

export interface Config {
  host: string;
  port: number;
  /** Weemuu's database (CREW_DATABASE_URL): everything is kept there; main.ts stops without it. */
  databaseUrl: string | null;
  /** scrypt hash of the owner's password, set with `pnpm owner-password`. */
  ownerPasswordHash: string | null;
  cookieSecure: boolean;
  allowedOrigins: string[];
  /** Runs and one-off calls (Show, the map's proposal): CREW_LEAD_MODEL (Opus) and CREW_LEAD_TIMEOUT_MS (10 min). */
  lead: { model: string; timeoutMs: number };
  /** The coffee machine's short no-tools run (lean/coffee.ts): Haiku unless CREW_COFFEE_MODEL says otherwise. */
  coffeeModel: string;
  /** CREW_REPOS_DIR: when set, project repo folders must be inside it; null allows any but / and home. */
  reposDir: string | null;
  /** The built web app crew-server serves at / (CREW_WEB_DIR, a real path); null when it isn't built. */
  webDir: string | null;
  /**
   * CREW_AGENT_USER (and CREW_AGENT_HOME): the OS user a Weemuu with its sandbox off runs as, through
   * sudo (scripts/agent-user.sh sets it up). Unset: those runs are the current user's (dev).
   */
  agentUser: AgentUser | null;
  /** Where people open this Weemuu (CREW_PUBLIC_URL, else the one setup saved), such as https://team.example.com. */
  publicUrl: string | null;
  /**
   * weemuu.com's central sign-in (part 8b): CREW_ACCOUNT_URL (default https://weemuu.com) and
   * CREW_ACCOUNT_KEY, its public key (one line, apps/account's `pnpm account key`). Without the
   * key, nobody can come in through weemuu.com and invites are off.
   */
  account: { url: string; key: string | null };
  /** Which of the settings setup can save are set in .env instead (they win there). */
  setInEnv: { publicUrl: boolean; ownerPassword: boolean; allowedOrigins: boolean; cookieSecure: boolean };
}

type Env = Record<string, string | undefined>;

const DEFAULT_ORIGINS = "http://127.0.0.1:5173,http://localhost:5173";

interface LoadOptions {
  /** The settings setup saved in the database; a value in env wins over each. */
  instance?: { publicUrl: string | null };
  /** Where a relative CREW_WEB_DIR starts from. */
  root?: string;
  /** Whether a folder holds a built web app. */
  isBuilt?: (dir: string) => boolean;
}

const builtWeb = (dir: string) => existsSync(join(dir, "index.html"));

/** An origin with nothing after it (no path, query or user), or null. */
export function publicOrigin(text: string): string | null {
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return null;
  }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password || u.search || u.hash || (u.pathname !== "/" && u.pathname !== "")) return null;
  return u.origin;
}

export function loadConfig(env: Env, { root = REPO_ROOT, isBuilt = builtWeb, instance }: LoadOptions = {}): Config {
  const portText = env.CREW_PORT ?? "3200";
  const port = Number(portText);
  if (!/^\d+$/.test(portText) || port < 1 || port > 65535) {
    throw new Error(`CREW_PORT must be a port number (1-65535), got "${portText}"`);
  }
  const cookieSecureText = env.CREW_COOKIE_SECURE?.trim() ?? "";
  if (cookieSecureText !== "true" && cookieSecureText !== "false" && cookieSecureText !== "") {
    throw new Error(`CREW_COOKIE_SECURE must be true, false or empty, got "${cookieSecureText}"`);
  }
  const publicEnv = env.CREW_PUBLIC_URL?.trim() || "";
  if (publicEnv && !publicOrigin(publicEnv)) throw new Error(`CREW_PUBLIC_URL must be an address such as https://team.example.com, got "${publicEnv}"`);
  // A saved one that no longer parses is ignored rather than stopping the server.
  const publicUrl = publicEnv ? publicOrigin(publicEnv) : instance?.publicUrl ? publicOrigin(instance.publicUrl) : null;
  // The web app: apps/web/dist unless CREW_WEB_DIR says otherwise. Without a build (pnpm dev),
  // Vite serves the pages; a CREW_WEB_DIR that was set but isn't built is a mistake.
  const webText = env.CREW_WEB_DIR?.trim() || "apps/web/dist";
  const webPath = isAbsolute(webText) ? webText : resolve(root, webText);
  let webDir: string | null = null;
  if (isBuilt(webPath)) webDir = existsSync(webPath) ? realpathSync(webPath) : webPath;
  else if (env.CREW_WEB_DIR?.trim()) throw new Error(`CREW_WEB_DIR has no built web app (index.html) in "${webPath}". Run pnpm build first.`);
  const host = env.CREW_HOST ?? "127.0.0.1";
  // One port, one origin: when crew-server serves the pages, that origin is the default,
  // with the public address (setup's or CREW_PUBLIC_URL) in front of it.
  const served = `http://${host.includes(":") ? `[${host}]` : host}:${port}`;
  const originsText = env.CREW_ALLOWED_ORIGINS?.trim() || [publicUrl, webDir ? served : publicUrl ? null : DEFAULT_ORIGINS].filter(Boolean).join(",");
  const origins = originsText.split(",").map((o) => o.trim()).filter(Boolean);
  for (const o of origins) {
    if (!/^https?:\/\/[^/]+$/.test(o)) throw new Error(`CREW_ALLOWED_ORIGINS has a bad origin "${o}"`);
  }
  // Runs look before they answer: Opus and minutes.
  const leadModel = (env.CREW_LEAD_MODEL || "claude-opus-5-5").trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._[\]-]{0,99}$/.test(leadModel)) throw new Error(`CREW_LEAD_MODEL must be a model name or alias, got "${leadModel}"`);
  // The coffee machine's lines are small talk: the small, cheap model (docs/plans/coffee.md).
  const coffeeModel = (env.CREW_COFFEE_MODEL || "claude-haiku-5-5").trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._[\]-]{0,99}$/.test(coffeeModel)) throw new Error(`CREW_COFFEE_MODEL must be a model name or alias, got "${coffeeModel}"`);
  const leadTimeoutText = env.CREW_LEAD_TIMEOUT_MS || "600000";
  const leadTimeoutMs = Number(leadTimeoutText);
  if (!/^\d+$/.test(leadTimeoutText) || leadTimeoutMs < 1000) {
    throw new Error(`CREW_LEAD_TIMEOUT_MS must be a whole number of milliseconds, at least 1000, got "${leadTimeoutText}"`);
  }
  return {
    host,
    port,
    databaseUrl: env.CREW_DATABASE_URL || null,
    // Only .env's: the claim keeps the one set in the browser (claim.ts), and .env's wins.
    ownerPasswordHash: env.CREW_OWNER_PASSWORD_HASH || null,
    // Empty: secure exactly when the public address is https.
    cookieSecure: cookieSecureText ? cookieSecureText === "true" : publicUrl?.startsWith("https:") === true,
    allowedOrigins: origins,
    lead: { model: leadModel, timeoutMs: leadTimeoutMs },
    coffeeModel,
    reposDir: env.CREW_REPOS_DIR?.trim() || null,
    webDir,
    publicUrl,
    agentUser: agentUserFromEnv(env),
    account: accountFromEnv(env),
    setInEnv: {
      publicUrl: !!publicEnv,
      ownerPassword: !!env.CREW_OWNER_PASSWORD_HASH,
      allowedOrigins: !!env.CREW_ALLOWED_ORIGINS?.trim(),
      cookieSecure: !!cookieSecureText,
    },
  };
}

function accountFromEnv(env: Env): Config["account"] {
  const url = env.CREW_ACCOUNT_URL?.trim() || "https://weemuu.com";
  const origin = publicOrigin(url);
  if (!origin) throw new Error(`CREW_ACCOUNT_URL must be an address such as https://weemuu.com, got "${url}"`);
  const host = new URL(origin).hostname;
  if (!origin.startsWith("https:") && host !== "localhost" && host !== "127.0.0.1") throw new Error(`CREW_ACCOUNT_URL must be https (or localhost), got "${url}"`);
  const key = env.CREW_ACCOUNT_KEY?.trim() || null;
  if (key && !/^[A-Za-z0-9_-]{40,200}$/.test(key)) throw new Error("CREW_ACCOUNT_KEY must be weemuu.com's public key on one line");
  return { url: origin, key };
}

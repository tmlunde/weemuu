// weemuu.com's settings, from .env (part 8b). The one place the public address is set: Google's
// redirect URI and the passkeys' relying party come from it. A start-up check refuses an address
// that isn't https, unless it is this machine (dev).
import { audienceOf } from "@workforce/shared/signed-token";

type Env = Record<string, string | undefined>;

export interface AccountConfig {
  port: number;
  host: string;
  /** ACCOUNT_PUBLIC_URL: where people open it, such as https://weemuu.com. */
  publicUrl: string;
  /** Google sends people back here: <publicUrl>/auth/google/callback unless ACCOUNT_GOOGLE_REDIRECT says otherwise. */
  googleRedirect: string;
  /** Passkeys' relying party id: the public address's host unless ACCOUNT_RP_ID says otherwise. */
  rpId: string;
  databaseUrl: string | null;
  /** Holds the vault's key file (secrets.key, 0600). */
  dataDir: string;
  cookieSecure: boolean;
  /**
   * Dev only: ACCOUNT_FAKE_GOOGLE=<port> runs a stand-in for Google on this machine (dev/fake-google.ts)
   * and signs in through it. Refused unless the public address is this machine.
   */
  fakeGooglePort: number | null;
  /** Google's endpoints (fixed; the fake replaces them in dev). */
  google: { authorize: string; token: string; issuers: string[] };
  /** How email links go out: "log" writes them to the data folder's outbox (dev and tests). */
  mail: "log" | "off";
}

const local = (host: string) => host === "localhost" || host === "127.0.0.1" || host === "[::1]";

export function loadAccountConfig(env: Env = process.env): AccountConfig {
  const publicText = env.ACCOUNT_PUBLIC_URL?.trim() || "https://weemuu.com";
  const publicUrl = audienceOf(publicText);
  const host = new URL(publicUrl).hostname;
  if (!publicUrl.startsWith("https:") && !local(host)) throw new Error(`ACCOUNT_PUBLIC_URL must be https (or this machine), got "${publicText}"`);
  const googleRedirect = env.ACCOUNT_GOOGLE_REDIRECT?.trim() || `${publicUrl}/auth/google/callback`;
  const r = new URL(googleRedirect);
  if (r.protocol !== "https:" && !local(r.hostname)) throw new Error("ACCOUNT_GOOGLE_REDIRECT must be https (or this machine)");
  const port = Number(env.ACCOUNT_PORT || 4400);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("ACCOUNT_PORT must be a port number");
  const fake = env.ACCOUNT_FAKE_GOOGLE?.trim() ? Number(env.ACCOUNT_FAKE_GOOGLE) : null;
  if (fake !== null && (!Number.isInteger(fake) || !local(host))) throw new Error("ACCOUNT_FAKE_GOOGLE is for this machine only (a port, with a localhost ACCOUNT_PUBLIC_URL)");
  const mail = (env.ACCOUNT_MAIL?.trim() || "log") as AccountConfig["mail"];
  if (mail !== "log" && mail !== "off") throw new Error('ACCOUNT_MAIL must be "log" or "off"');
  if (mail === "log" && !local(host) && env.ACCOUNT_MAIL?.trim() !== "log") throw new Error('Email links need a mail sender on a real address: set ACCOUNT_MAIL=off until one is wired');
  return {
    port,
    host: env.ACCOUNT_HOST?.trim() || "127.0.0.1",
    publicUrl,
    googleRedirect,
    rpId: env.ACCOUNT_RP_ID?.trim() || host,
    databaseUrl: env.ACCOUNT_DATABASE_URL?.trim() || null,
    dataDir: env.ACCOUNT_DATA_DIR?.trim() || ".data/account",
    cookieSecure: publicUrl.startsWith("https:"),
    fakeGooglePort: fake,
    google: fake
      ? { authorize: `http://localhost:${fake}/authorize`, token: `http://localhost:${fake}/token`, issuers: [`http://localhost:${fake}`] }
      : { authorize: "https://accounts.google.com/o/oauth2/v2/auth", token: "https://oauth2.googleapis.com/token", issuers: ["https://accounts.google.com", "accounts.google.com"] },
    mail,
  };
}

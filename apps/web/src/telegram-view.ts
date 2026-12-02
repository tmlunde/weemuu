// Telegram on Connections (plan "Chat apps", 26 Nov): its state from GET /api/telegram, and the
// row and words the page shows. Pure, so it is tested.
import type { Row } from "./connections-view.ts";

export interface TelegramState {
  connected: boolean;
  bot: string | null;
  paired: { name: string | null } | null;
  pairLink: string | null;
  pairExpires: string | null;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

export function telegramFrom(b: unknown): TelegramState | null {
  if (!isObj(b) || typeof b.connected !== "boolean") return null;
  const paired = isObj(b.paired) ? { name: typeof b.paired.name === "string" ? b.paired.name : null } : null;
  const link = typeof b.pairLink === "string" && /^https:\/\/t\.me\/[A-Za-z0-9_]{3,64}\?start=[A-Za-z0-9]{16,40}$/.test(b.pairLink) ? b.pairLink : null;
  return { connected: b.connected, bot: typeof b.bot === "string" ? b.bot : null, paired, pairLink: link, pairExpires: typeof b.pairExpires === "string" ? b.pairExpires : null };
}

/** The row on Connections. */
export function telegramRow(t: TelegramState | null): Row {
  if (!t || !t.connected) return { icon: "T", name: "Telegram", detail: "Tells you when something waits; answer there", pill: { tone: "none", text: "Not connected" }, action: { kind: "connect", label: "Connect" } };
  if (!t.paired) return { icon: "T", name: "Telegram", detail: `@${t.bot}: open the link on your phone to finish`, pill: { tone: "testing", text: "Pair your phone" }, action: { kind: "open", label: "Open" } };
  return { icon: "T", name: "Telegram", detail: `@${t.bot}${t.paired.name ? ` · paired with ${t.paired.name}` : ""}`, pill: { tone: "ok", text: "Connected" }, action: { kind: "manage", label: "Manage" } };
}

export const BOTFATHER = "https://t.me/BotFather";

export const TELEGRAM_WHAT =
  "Weemuu tells you in Telegram when something waits for you. Plans, proposals and results can be approved or sent back right there; permissions are still given here. Messages hold a title and a name like PHO-12, never code or server details.";

/** Why a connect or a test didn't work, in plain words. */
export function telegramError(status: number, body: unknown): string {
  const m = isObj(body) && typeof body.message === "string" ? body.message : null;
  if (status === 0) return "Weemuu didn't answer. Check the connection and try again.";
  if (status === 401) return "You're signed out. Sign in again, then try once more.";
  return m ?? "That didn't work. Try again.";
}

/** Which of Telegram's three steps the owner is on: 1 make a bot, 2 tie it to the phone, 3 send a test. */
export function telegramStep(t: TelegramState | null): 1 | 2 | 3 {
  if (!t?.connected) return 1;
  return t.paired ? 3 : 2;
}

export const stepLine = (n: number) => `Step ${n} of 3`;

/** Access and state as one 13 px line under the title (review 2, conn-meta). */
export function telegramMeta(t: TelegramState | null): string {
  const state = !t?.connected ? "Not connected" : t.paired ? `Connected${t.paired.name ? ` to ${t.paired.name}` : ""}` : "Waiting for your phone";
  return `Reaches only your own chat · ${state}`;
}

/** The hero on Connections while Telegram isn't set up (review 2, conn-hero). */
export const TELEGRAM_HERO = {
  title: "Answer from your phone",
  text: "Connect Telegram and Weemuu tells you there when something waits. Plans, proposals and results can be answered right there.",
};

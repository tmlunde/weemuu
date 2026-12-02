// Telegram as a connection (lean spec §2: telegram_bot → connection kind telegram), for
// GET/POST/DELETE /api/telegram and POST /api/telegram/{pair,test}. Same rules as notify/telegram.ts:
//   connect  the owner pastes a BotFather token; Weemuu checks it (getMe) and seals it
//   pair     a one-time t.me/<bot>?start=<code> link, 10 minutes: whoever opens it in a private
//            chat is the owner. Read when the page asks for the state (getUpdates, no wait), so
//            pairing needs no loop; pushing items and their buttons come with Needs you (part 6)
//   test     one message to the paired chat
//   send     a plain message (Your week, Mondays): no buttons, no task names
//   notify   a new ask (lean/items.ts) to the paired chat, once: its title and who asks, never the
//            commands or code (bots aren't end-to-end encrypted). An Allow, a plan OK and the old
//            yes/no kinds get two buttons (Allow for this task / No, Yes / No); a question and a
//            design pick get Open in Weemuu only (their answers are words or pictures)
//   press    poll() reads the presses (getUpdates, long polling: outbound only, no public
//            address): it counts only from the paired account in its private chat, on a button
//            Weemuu signed (HMAC keyed from the bot's own token), and calls the one answer route
//            (items.answer, via Telegram, logged as such). A second press, or a press on an ask
//            answered elsewhere, changes nothing and says so. start() runs it until stop().
// Telegram's own words go to the log, never to the page.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { LeanConnections } from "./connections.ts";
import type { ItemView, LeanItems } from "./items.ts";
import { ItemError } from "./items.ts";

export const PAIR_MINUTES = 10;
const API = "https://api.telegram.org";

export class LeanTelegramError extends Error {
  readonly code: "bad_token" | "not_connected" | "unreachable" | "bad_input";
  constructor(code: LeanTelegramError["code"], message: string) {
    super(message);
    this.name = "LeanTelegramError";
    this.code = code;
  }
}

export interface TelegramState {
  connected: boolean;
  bot: string | null;
  paired: { name: string | null } | null;
  pairLink: string | null;
  pairExpires: string | null;
}

type Update = {
  update_id: number;
  message?: { from?: { id: number; first_name?: string; username?: string }; chat: { id: number; type: string }; text?: string };
  callback_query?: { id: string; from: { id: number }; message?: { message_id: number; chat: { id: number; type: string } }; data?: string };
};

/** Kinds answered with two buttons on Telegram; the rest open Weemuu. */
export const TELEGRAM_YES_NO: readonly string[] = ["access", "plan", "proposal", "result_to_review", "hire"];
const BUTTON = /^([yn])\|([0-9a-f-]{36})\|([0-9a-f]{16})$/;

/** The key buttons are signed with: from the bot's own sealed token, so nothing else is stored. */
const buttonKey = (token: string) => createHmac("sha256", token).update("weemuu-telegram-buttons").digest();
export const signButton = (token: string, choice: "y" | "n", itemId: string) => `${choice}|${itemId}|${createHmac("sha256", buttonKey(token)).update(`${choice}|${itemId}`).digest("hex").slice(0, 16)}`;
export function readButton(token: string, data: string): { choice: "yes" | "no"; itemId: string } | null {
  const m = BUTTON.exec(data);
  if (!m) return null;
  const want = Buffer.from(signButton(token, m[1] as "y" | "n", m[2]!).slice(-16));
  const got = Buffer.from(m[3]!);
  return want.length === got.length && timingSafeEqual(want, got) ? { choice: m[1] === "y" ? "yes" : "no", itemId: m[2]! } : null;
}

/** The message for a new ask: who asks, what, and where it was asked. No commands, no code. */
export function itemMessage(i: Pick<ItemView, "kind" | "title" | "agent" | "taskRef" | "chatTitle">): string {
  const lines = [i.title];
  const where = [i.taskRef, i.chatTitle ? `"${i.chatTitle}"` : null].filter(Boolean).join(" · ");
  if (where) lines.push(where);
  if (i.kind === "access") lines.push("Asked once for this task, then remembered until it's done. Reads never ask.");
  return lines.join("\n").slice(0, 1000);
}

export function createLeanTelegram(d: {
  connections: Pick<LeanConnections, "telegram" | "telegramConfig" | "addTelegram" | "removeTelegram">;
  /** Needs you's one answer route, for a press. */
  items?: Pick<LeanItems, "answer"> | null;
  /** Where people open Weemuu, for Open in Weemuu; null: no link. */
  publicUrl?: () => string | null;
  fetch?: typeof fetch;
  log?: (line: string) => void;
  now?: () => number;
}) {
  const f = d.fetch ?? fetch;
  const log = d.log ?? (() => undefined);
  const now = d.now ?? Date.now;

  async function call<T>(token: string, method: string, body: Record<string, unknown> = {}, ms = 15_000): Promise<T> {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
      const res = await f(`${API}/bot${token}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: ctrl.signal });
      const b = (await res.json().catch(() => null)) as { ok?: boolean; result?: T; description?: string } | null;
      if (!b?.ok) {
        log(`telegram: ${method} answered ${res.status}: ${(b?.description ?? "").slice(0, 200)}`);
        if (res.status === 401 || res.status === 404) throw new LeanTelegramError("bad_token", "Telegram doesn't know this bot's token any more. Connect it again.");
        throw new LeanTelegramError("unreachable", "Telegram didn't take that. Try again in a minute.");
      }
      return b.result as T;
    } catch (e) {
      if (e instanceof LeanTelegramError) throw e;
      throw new LeanTelegramError("unreachable", "Weemuu couldn't reach Telegram.");
    } finally {
      clearTimeout(t);
    }
  }

  const str = (v: unknown) => (typeof v === "string" && v ? v : null);

  /** Reads waiting updates once (no wait) and pairs on a /start with the live code. */
  async function readPairing(bot: NonNullable<Awaited<ReturnType<typeof d.connections.telegram>>>): Promise<void> {
    const code = str(bot.config.pairCode);
    const until = str(bot.config.pairExpires);
    if (!code || !until || Date.parse(until) <= now() || bot.config.ownerChatId) return;
    const offset = typeof bot.config.updateOffset === "number" ? bot.config.updateOffset : 0;
    const token = bot.token.reveal();
    const updates = await call<Update[]>(token, "getUpdates", { offset, timeout: 0, allowed_updates: ["message"] }).catch(() => [] as Update[]);
    let next = offset;
    for (const u of updates) {
      next = Math.max(next, u.update_id + 1);
      const m = u.message;
      const start = /^\/start\s+([A-Za-z0-9]{16,40})$/.exec(m?.text?.trim() ?? "");
      if (m && start && start[1] === code && m.chat.type === "private" && m.from) {
        await d.connections.telegramConfig(bot.id, { ownerUserId: String(m.from.id), ownerChatId: String(m.chat.id), ownerName: (m.from.first_name ?? m.from.username ?? "").slice(0, 80) || "", pairCode: null, pairExpires: null, updateOffset: next });
        await call(token, "sendMessage", { chat_id: m.chat.id, text: "Paired with Weemuu. I'll tell you here when something waits for you." }).catch(() => undefined);
        log("telegram: paired");
        return;
      }
    }
    if (next !== offset) await d.connections.telegramConfig(bot.id, { updateOffset: next });
  }

  async function state(): Promise<TelegramState> {
    const bot = await d.connections.telegram();
    if (!bot) return { connected: false, bot: null, paired: null, pairLink: null, pairExpires: null };
    const name = str(bot.config.bot);
    const code = str(bot.config.pairCode);
    const until = str(bot.config.pairExpires);
    const pairing = !bot.config.ownerChatId && code && until && Date.parse(until) > now();
    return {
      connected: true,
      bot: name,
      paired: bot.config.ownerChatId ? { name: str(bot.config.ownerName) } : null,
      pairLink: pairing ? `https://t.me/${name}?start=${code}` : null,
      pairExpires: pairing ? until : null,
    };
  }

  const pairPatch = () => ({ pairCode: randomBytes(12).toString("hex"), pairExpires: new Date(now() + PAIR_MINUTES * 60_000).toISOString(), ownerUserId: null, ownerChatId: null, ownerName: null });

  /** One press: checked, answered through the one route, the buttons taken off. */
  async function press(token: string, ownerUserId: string | null, q: NonNullable<Update["callback_query"]>): Promise<void> {
    const reply = (text: string) => call(token, "answerCallbackQuery", { callback_query_id: q.id, text: text.slice(0, 190) }).catch(() => undefined);
    if (!ownerUserId || String(q.from.id) !== ownerUserId || q.message?.chat.type !== "private") return void (await reply("Only Weemuu's owner can answer here."));
    const b = readButton(token, q.data ?? "");
    if (!b || !d.items) return void (await reply("Weemuu didn't recognise that button."));
    let text: string;
    try {
      const it = await d.items.answer(b.itemId, { choice: b.choice }, "telegram");
      text = it.kind === "access" ? (b.choice === "yes" ? "Allowed for this task." : "Said no.") : b.choice === "yes" ? "Yes, sent." : "No, sent.";
    } catch (e) {
      if (!(e instanceof ItemError)) throw e;
      text = e.code === "answered" ? "This was answered already. Nothing changed." : e.code === "not_found" ? "This ask is gone. Nothing changed." : "Weemuu couldn't take that. Answer it in Weemuu.";
    }
    await reply(text);
    if (q.message) await call(token, "editMessageReplyMarkup", { chat_id: q.message.chat.id, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => undefined);
  }

  let running = false;
  let stopped = false;

  /** Reads the presses (and a pairing) once; waits up to `waitS` seconds for one. */
  async function poll(waitS = 25): Promise<void> {
    const bot = await d.connections.telegram();
    if (!bot) return;
    const token = bot.token.reveal();
    const offset = typeof bot.config.updateOffset === "number" ? bot.config.updateOffset : 0;
    const updates = await call<Update[]>(token, "getUpdates", { offset, timeout: waitS, allowed_updates: ["message", "callback_query"] }, (waitS + 10) * 1000);
    let next = offset;
    for (const u of updates) {
      next = Math.max(next, u.update_id + 1);
      if (u.callback_query) await press(token, str(bot.config.ownerUserId), u.callback_query).catch((e: unknown) => log(`telegram: press failed: ${(e as Error).name}`));
    }
    if (next !== offset) await d.connections.telegramConfig(bot.id, { updateOffset: next });
  }

  return {
    poll,

    /** A new ask, told once to the paired chat. Nothing when Telegram isn't paired. */
    async notify(item: ItemView): Promise<void> {
      const bot = await d.connections.telegram();
      const chat = bot ? str(bot.config.ownerChatId) : null;
      if (!bot || !chat) return;
      const token = bot.token.reveal();
      const row: { text: string; callback_data?: string; url?: string }[] = [];
      if (TELEGRAM_YES_NO.includes(item.kind)) row.push({ text: item.kind === "access" ? "Allow for this task" : "Yes", callback_data: signButton(token, "y", item.id) }, { text: "No", callback_data: signButton(token, "n", item.id) });
      const base = d.publicUrl?.() ?? null;
      if (base && /^https?:\/\//.test(base)) row.push({ text: "Open in Weemuu", url: `${base.replace(/\/+$/, "")}/${item.chatId ? `chat.html?thread=${item.chatId}` : `queue.html#all/${item.id}`}` });
      await call(token, "sendMessage", { chat_id: Number(chat), text: itemMessage(item), ...(row.length ? { reply_markup: { inline_keyboard: [row] } } : {}) });
      log(`telegram: told the owner about ${item.kind}`);
    },

    /** A plain message to the paired chat (Your week, lean/company-numbers.ts weekly); false when not paired. */
    async send(text: string): Promise<boolean> {
      const bot = await d.connections.telegram();
      const chat = bot ? str(bot.config.ownerChatId) : null;
      if (!bot || !chat) return false;
      await call(bot.token.reveal(), "sendMessage", { chat_id: Number(chat), text: text.slice(0, 1000) });
      return true;
    },

    /** Long polling for presses until stop(); a failure waits a little and tries again. */
    start(): void {
      if (running) return;
      running = true;
      stopped = false;
      void (async () => {
        while (!stopped) {
          const bot = await d.connections.telegram().catch(() => null);
          if (!bot || !bot.config.ownerChatId) {
            await new Promise((r) => setTimeout(r, 15_000));
            continue;
          }
          await poll().catch(async () => new Promise((r) => setTimeout(r, 10_000)));
        }
        running = false;
      })();
    },
    stop(): void {
      stopped = true;
    },

    async status(): Promise<TelegramState> {
      const bot = await d.connections.telegram();
      if (bot) await readPairing(bot);
      return state();
    },

    /** The owner's bot token: checked with Telegram, sealed as the one telegram connection, then a pairing link. */
    async connect(raw: unknown): Promise<TelegramState> {
      const token = typeof raw === "string" ? raw.trim() : "";
      if (!/^\d{5,15}:[A-Za-z0-9_-]{30,60}$/.test(token)) throw new LeanTelegramError("bad_input", "That isn't a bot token. BotFather gives one like 123456789:AA… when you make a bot.");
      const me = await call<{ username?: string; is_bot?: boolean }>(token, "getMe").catch((e: unknown) => {
        throw e instanceof LeanTelegramError && e.code === "bad_token" ? new LeanTelegramError("bad_token", "Telegram doesn't know that token. Copy it again from BotFather.") : e;
      });
      if (!me.is_bot || !me.username || !/^[A-Za-z0-9_]{3,40}$/.test(me.username)) throw new LeanTelegramError("bad_token", "That token isn't a bot's.");
      await d.connections.removeTelegram();
      const id = await d.connections.addTelegram(`Telegram @${me.username}`, token, { bot: me.username });
      await d.connections.telegramConfig(id, { ...pairPatch(), updateOffset: 0 });
      log(`telegram: connected @${me.username}`);
      return state();
    },

    /** A new pairing link; unpairs whoever was paired. */
    async pair(): Promise<TelegramState> {
      const bot = await d.connections.telegram();
      if (!bot) throw new LeanTelegramError("not_connected", "Connect a bot first.");
      await d.connections.telegramConfig(bot.id, pairPatch());
      return state();
    },

    async test(): Promise<{ sent: true }> {
      const bot = await d.connections.telegram();
      const chat = bot ? str(bot.config.ownerChatId) : null;
      if (!bot || !chat) throw new LeanTelegramError("not_connected", "Pair your Telegram first.");
      await call(bot.token.reveal(), "sendMessage", { chat_id: Number(chat), text: "A test from Weemuu. This is where I'll tell you when something waits for you." });
      return { sent: true };
    },

    async disconnect(): Promise<{ done: true }> {
      await d.connections.removeTelegram();
      log("telegram: disconnected");
      return { done: true };
    },
  };
}

export type LeanTelegram = ReturnType<typeof createLeanTelegram>;

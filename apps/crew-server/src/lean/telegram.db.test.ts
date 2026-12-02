// Telegram for Needs you (lean/telegram.ts) with a fake Telegram: nothing is sent for real. A new
// ask is told once to the paired chat, with signed Allow/No (or Yes/No) buttons, never its
// commands; a press from the owner calls the one answer route; a forged button, a stranger's
// press or a second press changes nothing.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openVault } from "../connections/vault.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createLeanConnections } from "./connections.ts";
import { createItems } from "./items.ts";
import { createLeanTelegram, itemMessage, readButton, signButton } from "./telegram.ts";

const BOT = `123456789:${"A".repeat(35)}`;

describe.skipIf(!testDatabaseUrl)("Telegram for Needs you (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let dir: string;
  let sent: { method: string; body: Record<string, unknown> }[];
  let updates: unknown[];
  let telegram: ReturnType<typeof createLeanTelegram>;
  let items: ReturnType<typeof createItems>;
  let olli: string;
  let server: string;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    dir = mkdtempSync(join(tmpdir(), "tg-"));
    sent = [];
    updates = [];
    const connections = createLeanConnections({ pool: db.pool, schema: s, vault: openVault(join(dir, "vault")), roles: ["ops"] });
    const bot = await connections.addTelegram("Telegram @weemuu_test_bot", BOT, { bot: "weemuu_test_bot" });
    await connections.telegramConfig(bot, { ownerUserId: "42", ownerChatId: "42", ownerName: "Tor", updateOffset: 0 });
    olli = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('ops', 'Olli', 'live') RETURNING id`)).rows[0]!.id;
    server = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES (gen_random_uuid(), 'server', 'ssh', 'photon02', 'v1.000000000000.x') RETURNING id`)).rows[0]!.id;
    const fake = (async (url: string, init: { body: string }) => {
      const method = url.split("/").pop()!;
      sent.push({ method, body: JSON.parse(init.body) as Record<string, unknown> });
      const result = method === "getUpdates" ? updates : method === "sendMessage" ? { message_id: 5 } : true;
      return new Response(JSON.stringify({ ok: true, result }), { status: 200 });
    }) as unknown as typeof fetch;
    let tg: ReturnType<typeof createLeanTelegram> | null = null;
    items = createItems({ pool: db.pool, schema: s, notify: (i) => tg!.notify(i) });
    telegram = createLeanTelegram({ connections, items, publicUrl: () => "https://team.example.com", fetch: fake });
    tg = telegram;
  });
  afterEach(async () => {
    await db.drop();
    rmSync(dir, { recursive: true, force: true });
  });
  const until = async (f: () => boolean) => {
    for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 20));
  };
  const press = (data: string, from = 42, type = "private") => ({ update_id: Math.floor(Math.random() * 1e6), callback_query: { id: "cb", from: { id: from }, message: { message_id: 5, chat: { id: from, type } }, data } });

  it("buttons are signed with the bot's token; a forged or edited one is refused", () => {
    const b = signButton(BOT, "y", "00000000-0000-4000-8000-000000000001");
    expect(b.length).toBeLessThanOrEqual(64);
    expect(readButton(BOT, b)).toEqual({ choice: "yes", itemId: "00000000-0000-4000-8000-000000000001" });
    expect(readButton(BOT, `n${b.slice(1)}`)).toBeNull();
    expect(readButton(`${BOT}x`, b)).toBeNull();
    expect(itemMessage({ kind: "access", title: "Olli wants to make changes on server photon02 for this task", agent: null, taskRef: "PHS-41", chatTitle: "Pool size" })).toBe("Olli wants to make changes on server photon02 for this task\nPHS-41 · \"Pool size\"\nAsked once for this task, then remembered until it's done. Reads never ask.");
  });

  it("a new Allow ask is told once with Allow for this task / No, never its commands; the owner's press answers it", async () => {
    const { item } = await items.raiseAccess({ agentId: olli, runId: null, chatId: null, projectId: null, taskRef: "PHS-41", scope: "PHS-41", server: { id: server, label: "photon02" }, command: "cat /etc/secret.env | systemctl restart x" });
    await until(() => sent.some((x) => x.method === "sendMessage"));
    const msg = sent.find((x) => x.method === "sendMessage")!.body;
    expect(msg.chat_id).toBe(42);
    expect(JSON.stringify(msg)).not.toContain("systemctl");
    const row = (msg.reply_markup as { inline_keyboard: { text: string; callback_data?: string; url?: string }[][] }).inline_keyboard[0]!;
    expect(row.map((b) => b.text)).toEqual(["Allow for this task", "No", "Open in Weemuu"]);
    expect(row[2]!.url).toBe(`https://team.example.com/queue.html#all/${item.id}`);
    // A stranger's press, and a forged button, change nothing.
    updates = [press(row[0]!.callback_data!, 99), press(`y|${item.id}|0000000000000000`)];
    await telegram.poll(0);
    expect((await items.get(item.id)).state).toBe("open");
    // The owner's press: answered through the one route, logged via Telegram, buttons taken off.
    updates = [press(row[0]!.callback_data!)];
    await telegram.poll(0);
    expect((await items.get(item.id)).state).toBe("yes");
    expect(await items.taskGrant(olli, server, "PHS-41")).toBe(true);
    expect((await db.pool.query(`SELECT details FROM audit_event WHERE action = 'item.answered'`)).rows[0].details).toMatchObject({ via: "telegram", choice: "yes" });
    expect(sent.filter((x) => x.method === "answerCallbackQuery").map((x) => x.body.text)).toEqual(["Only Weemuu's owner can answer here.", "Weemuu didn't recognise that button.", "Allowed for this task."]);
    expect(sent.some((x) => x.method === "editMessageReplyMarkup")).toBe(true);
    // A second press (No) after it was answered: nothing changes.
    updates = [press(row[1]!.callback_data!)];
    await telegram.poll(0);
    expect((await items.get(item.id)).state).toBe("yes");
    expect(sent.filter((x) => x.method === "answerCallbackQuery").at(-1)!.body.text).toBe("This was answered already. Nothing changed.");
  });

  it("a question gets Open in Weemuu only; nothing is told when Telegram isn't paired", async () => {
    await items.raise({ kind: "question", agentId: olli, title: "Which bucket?", payload: { options: ["a", "b"] } });
    await until(() => sent.some((x) => x.method === "sendMessage"));
    const row = (sent.find((x) => x.method === "sendMessage")!.body.reply_markup as { inline_keyboard: { text: string }[][] }).inline_keyboard[0]!;
    expect(row.map((b) => b.text)).toEqual(["Open in Weemuu"]);
    await db.pool.query(`UPDATE ${s}.connection SET config = config - 'ownerChatId' WHERE kind = 'telegram'`);
    const before = sent.length;
    await items.raise({ kind: "plan", agentId: olli, title: "Plan" });
    await new Promise((r) => setTimeout(r, 100));
    expect(sent.length).toBe(before);
  });

  it("send: a plain message to the paired chat, no buttons; false when not paired", async () => {
    expect(await telegram.send("Your week: 7 things shipped.\nQuality held.\nhttps://team.example.com/company.html#week")).toBe(true);
    const m = sent.find((x) => x.method === "sendMessage")!;
    expect(m.body).toEqual({ chat_id: 42, text: "Your week: 7 things shipped.\nQuality held.\nhttps://team.example.com/company.html#week" });
    await db.pool.query(`UPDATE ${s}.connection SET config = config - 'ownerChatId' WHERE kind = 'telegram'`);
    expect(await telegram.send("x")).toBe(false);
  });
});

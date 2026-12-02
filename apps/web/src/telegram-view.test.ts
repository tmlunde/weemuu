import { describe, expect, it } from "vitest";
import { telegramError, telegramFrom, telegramRow, type TelegramState } from "./telegram-view.ts";

describe("Telegram on Connections", () => {
  it("reads its state, and keeps only a real t.me pairing link", () => {
    expect(telegramFrom({ connected: true, bot: "weemuu_bot", paired: null, pairLink: "https://t.me/weemuu_bot?start=abcdefabcdefabcdef12", pairExpires: "t" })).toMatchObject({ pairLink: "https://t.me/weemuu_bot?start=abcdefabcdefabcdef12" });
    expect(telegramFrom({ connected: true, bot: "x", paired: null, pairLink: "javascript:alert(1)", pairExpires: null })!.pairLink).toBeNull();
    expect(telegramFrom(null)).toBeNull();
  });

  it("says where it stands in one row", () => {
    expect(telegramRow(null)).toMatchObject({ name: "Telegram", pill: { text: "Not connected" }, action: { kind: "connect" } });
    expect(telegramRow({ connected: true, bot: "weemuu_bot", paired: null, pairLink: null, pairExpires: null })).toMatchObject({ pill: { text: "Pair your phone" } });
    expect(telegramRow({ connected: true, bot: "weemuu_bot", paired: { name: "Ada" }, pairLink: null, pairExpires: null })).toMatchObject({ detail: "@weemuu_bot · paired with Ada", pill: { tone: "ok", text: "Connected" } });
  });

  it("says why it failed", () => {
    expect(telegramError(400, { message: "Telegram doesn't know that token." })).toBe("Telegram doesn't know that token.");
    expect(telegramError(0, null)).toMatch(/didn't answer/);
  });
});

describe("Telegram's three steps", () => {
  const t = (o: Partial<TelegramState>): TelegramState => ({ connected: true, bot: "weemuu_bot", paired: null, pairLink: null, pairExpires: null, ...o });
  it("puts the owner on the one step they are on, with access and state in one line", async () => {
    const { stepLine, telegramMeta, telegramStep } = await import("./telegram-view.ts");
    expect([telegramStep(null), telegramStep(t({ connected: false })), telegramStep(t({})), telegramStep(t({ paired: { name: "Ada" } }))]).toEqual([1, 1, 2, 3]);
    expect(stepLine(2)).toBe("Step 2 of 3");
    expect(telegramMeta(null)).toBe("Reaches only your own chat · Not connected");
    expect(telegramMeta(t({}))).toBe("Reaches only your own chat · Waiting for your phone");
    expect(telegramMeta(t({ paired: { name: "Ada" } }))).toBe("Reaches only your own chat · Connected to Ada");
  });
});

// Set up › Connections, Telegram (connections.ts): the hero at the top of the list, and the panel's
// three steps to pair the owner's bot.
import { button } from "@workforce/ui";
import { h } from "./spaces-parts.ts";
import { request } from "./request.ts";
import { TELEGRAM_HERO, stepLine, telegramMeta, telegramStep, BOTFATHER, TELEGRAM_WHAT, telegramError, telegramFrom } from "./telegram-view.ts";
import { main, page } from "./connections-shared.ts";
import { closePanel, panel, BACK, note, statusLine, say, secretInput, outLink, copyButton, form } from "./connections-panel-parts.ts";
import { draw } from "./connections-list.ts";

export let telegramTimer: ReturnType<typeof setTimeout> | null = null;

export const HERO_LATER = "weemuu.connections.telegramLater";

/** The one connection worth making, at the top while Telegram isn't set up; "Not now" puts it away for this browser. */
export function telegramHero(): HTMLElement | null {
  if (page.telegram?.connected) return null;
  let later = false;
  try {
    later = localStorage.getItem(HERO_LATER) === "1";
  } catch {
    // Storage blocked: the hero shows.
  }
  if (later) return null;
  const titleId = "conn-hero-title";
  const t = h("p", "t17 conn-hero__title", [TELEGRAM_HERO.title]);
  t.id = titleId;
  const box = h("section", "conn-hero", [
    h("span", "conn-row__icon conn-hero__icon", ["TG"]),
    h("div", "conn-hero__text", [t, h("p", "t15", [TELEGRAM_HERO.text])]),
    h("div", "conn-hero__acts", [
      button({ label: "Connect Telegram", href: "#telegram" }),
      button({
        label: "Not now",
        variant: "quiet",
        onClick: () => {
          try {
            localStorage.setItem(HERO_LATER, "1");
          } catch {
            // Storage blocked: it goes for this visit only.
          }
          box.remove();
          main.querySelector<HTMLElement>("h1")?.focus();
        },
      }),
    ]),
  ]);
  box.setAttribute("aria-labelledby", titleId);
  return box;
}

// ---- Telegram ---------------------------------------------------------------------------

export async function telegramCall(method: "POST" | "DELETE", path: string, body?: unknown): Promise<{ ok: boolean; message: string }> {
  const res = await request(path, { method, ...(body === undefined ? {} : { body }) });
  if (res.status >= 200 && res.status < 300) {
    const t = telegramFrom(res.body);
    if (t) page.telegram = t;
    return { ok: true, message: "" };
  }
  return { ok: false, message: telegramError(res.status, res.body) };
}

/** While the owner pairs: read the state every 3 s, and redraw once paired. */
export function watchPairing(): void {
  if (telegramTimer) clearTimeout(telegramTimer);
  telegramTimer = setTimeout(async () => {
    telegramTimer = null;
    if (location.hash !== "#telegram") return;
    const r = await request("/api/telegram");
    const t = r.status === 200 ? telegramFrom(r.body) : null;
    if (t?.paired) {
      page.telegram = t;
      page.flash = { text: `Paired${t.paired.name ? ` with ${t.paired.name}` : ""}. Send a test to see it.`, tone: "ok" };
      return draw();
    }
    watchPairing();
  }, 3000);
}

/** One step of Telegram's three, on screen alone: "Step n of 3", its title, then what to do. */
export function tgStep(n: number, title: string, children: Node[]): HTMLElement {
  const box = h("section", "conn-step", [h("p", "t13", [stepLine(n)]), h("h3", "t17 conn-step__title", [title]), ...children]);
  box.setAttribute("aria-label", `${stepLine(n)}: ${title}`);
  return box;
}

/** Telegram's panel: the meta line, what it does, then the one step the owner is on. */
export function telegramPanel(): HTMLDialogElement {
  const p = telegramSteps();
  p.querySelector(".conn-panel__head")?.after(h("p", "t13 conn-meta", [telegramMeta(page.telegram)]));
  return p;
}

export function telegramSteps(): HTMLDialogElement {
  const out = statusLine(true);
  const t = page.telegram;
  const step = telegramStep(t);
  if (!t?.connected) {
    const token = secretInput("Paste the bot's token");
    const steps = tgStep(1, "Make your bot", [
      h("p", "t15", ["In Telegram, open BotFather and send /newbot. Give it a name, such as \"Weemuu for Photon\". BotFather answers with a token: paste it here. Weemuu checks it with Telegram and keeps it sealed; no Weemuu agent ever sees it."]),
    ]);
    const f = form([token.box], "Check and connect", async () => {
      token.error.textContent = "";
      const v = token.control.value.trim();
      if (!v) return void (token.error.textContent = "Paste the token from BotFather.");
      const r = await telegramCall("POST", "/api/telegram", { token: v });
      token.control.value = "";
      if (!r.ok) return say(out, r.message, "needs");
      draw();
    });
    steps.append(h("div", "conn-buttons", [outLink("Open BotFather", BOTFATHER)]), f, out);
    return panel("Telegram", BACK, [note(TELEGRAM_WHAT, "setup__lead"), steps]);
  }
  if (!t.paired) {
    watchPairing();
    const link = t.pairLink;
    const children: Node[] = [h("p", "t15", [`@${t.bot} is connected. Now tie it to you: open this link on the phone where you use Telegram, and press Start.`])];
    if (link) children.push(h("div", "conn-buttons", [outLink("Open in Telegram", link), copyButton(() => link, "Copy the link", out)]), h("p", "t13", [`The link works once, until ${new Date(t.pairExpires!).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}. This page notices when you've pressed Start.`]), h("p", "t13", ["Waiting for your phone…"]));
    else children.push(note("The link ran out. Make a new one."));
    children.push(
      h("div", "conn-buttons", [
        button({ label: "Make a new link", variant: "quiet", onClick: async () => {
          const r = await telegramCall("POST", "/api/telegram/pair");
          if (!r.ok) return say(out, r.message, "needs");
          draw();
        } }),
      ]),
      out,
    );
    return panel("Telegram", BACK, [note(TELEGRAM_WHAT, "setup__lead"), tgStep(step, "Tie it to your phone", children)]);
  }
  const done = h("section", "conn-step conn-step--done", [h("h3", "t17 conn-step__title", ["Telegram is connected"]), h("p", "t15", ["Asks now reach your phone. You can still answer here."])]);
  done.hidden = true;
  const test = tgStep(step, "Send a test ask", [h("p", "t15", [`@${t.bot}${t.paired.name ? `, paired with ${t.paired.name}` : ""}. Send one test: when it arrives in Telegram, you're done.`])]);
  const children: Node[] = [
    note(TELEGRAM_WHAT, "setup__lead"),
    test,
    done,
    out,
    h("div", "conn-buttons", [
      button({ label: "Send a test", onClick: async () => {
        const r = await telegramCall("POST", "/api/telegram/test");
        say(out, r.ok ? "Sent. Look in Telegram." : r.message, r.ok ? "ok" : "needs");
        if (r.ok) {
          test.hidden = true;
          done.hidden = false;
        }
      } }),
      button({ label: "Pair another phone", variant: "quiet", onClick: async () => {
        const r = await telegramCall("POST", "/api/telegram/pair");
        if (!r.ok) return say(out, r.message, "needs");
        draw();
      } }),
      button({ label: "Disconnect", variant: "quiet", onClick: async () => {
        const r = await telegramCall("DELETE", "/api/telegram");
        if (!r.ok) return say(out, r.message, "needs");
        page.telegram = null;
        page.flash = { text: "Telegram is disconnected. Delete the bot in BotFather too, if you like.", tone: "ok" };
        closePanel();
      } }),
    ]),
  ];
  return panel("Telegram", BACK, children);
}

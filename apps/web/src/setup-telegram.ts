// Onboarding's Telegram (setup.ts; the canvas, "Connect Telegram"; plan, step 7). Phase 1 is the
// owner's own bot, guided in three lines: open BotFather and send /newbot, paste the token (Weemuu
// checks it with Telegram and keeps it sealed; no Weemuu sees it), open the pairing link and press
// Start. The same routes as Connections (/api/telegram, /pair). The one-click shared bot is phase 2.
import { actionPill } from "@workforce/ui";
import { request } from "./request.ts";
import { BOTFATHER, telegramError, telegramFrom, type TelegramState } from "./telegram-view.ts";
import { telegramDoneLine, telegramLines } from "./setup-flow-view.ts";
import { h, alertBox, messageOf, onLeave, progress, stopTimer } from "./setup-parts.ts";
import { actions, duuniFace, fieldBox, mono, okLine, rows, stepScreen } from "./setup-shell.ts";

async function call(method: "GET" | "POST", path: string, body?: unknown): Promise<{ ok: boolean; t: TelegramState | null; message: string }> {
  const res = await request(path, { method, ...(body === undefined ? {} : { body }) });
  return res.status >= 200 && res.status < 300 ? { ok: true, t: telegramFrom(res.body), message: "" } : { ok: false, t: null, message: telegramError(res.status, res.body) };
}

const outLink = (label: string, href: string) => {
  const a = actionPill({ label: `${label} ↗`, kind: "secondary", href });
  (a as HTMLAnchorElement).target = "_blank";
  (a as HTMLAnchorElement).rel = "noopener";
  return a;
};

/** The phone in the preview: what an ask looks like in Telegram. */
function phone(): HTMLElement {
  const who = h("span", "onb-phone__who", [duuniFace(20), h("b", "", ["Duuni needs your yes"])]);
  const btns = h("div", "onb-phone__btns", [h("span", "", ["Approve"]), h("span", "", ["Send back"]), h("span", "", ["Open"])]);
  btns.setAttribute("aria-hidden", "true");
  return h("div", "onb-phone onb-rise", [
    h("span", "onb-phone__top", ["Telegram · Weemuu"]),
    h("div", "onb-phone__msg", [who, h("span", "", [mono("PHO-15"), " Stream aperture uploads to disk · cap ", mono("$6")]), h("span", "onb-muted", ["Two steps. Nothing starts until you approve."])]),
    btns,
  ]);
}

export async function telegram(): Promise<void> {
  const first = await call("GET", "/api/telegram");
  const t = first.t;
  const alert = alertBox();
  if (!first.ok) alert.textContent = first.message;
  const done = () =>
    progress("telegram")
      .then(() => (location.hash = "#land"))
      .catch((e: unknown) => (alert.textContent = messageOf(e)));
  const redraw = () => {
    stopTimer();
    void telegram();
  };
  const lines = telegramLines(t);
  const line = (n: number, extra: Node[]) => {
    const l = lines[n - 1]!;
    const num = h("span", "onb-tg__n", [l.state === "done" ? "✓" : String(n)]);
    num.setAttribute("aria-hidden", "true");
    const li = h("li", `onb-tg__line is-${l.state}`, [num, h("div", "onb-tg__body", [h("span", "onb-tg__title", [l.title]), ...(l.state === "done" ? [] : extra)])]);
    if (l.state === "now") li.setAttribute("aria-current", "step");
    return li;
  };

  // 2: the token, checked with Telegram before it's kept.
  const token = h("input");
  token.type = "password";
  token.autocomplete = "off";
  token.spellcheck = false;
  token.placeholder = "123456:ABC-DEF…";
  token.classList.add("mono");
  const tokenField = fieldBox("tg-token", "The bot's token", token);
  const connect = actionPill({ label: "Connect", kind: "primary", type: "submit" }) as HTMLButtonElement;
  const tokenForm = h("form", "onb-codeform", [tokenField.box, connect]);
  tokenForm.noValidate = true;
  tokenForm.addEventListener("submit", (e) => {
    e.preventDefault();
    tokenField.error.textContent = "";
    const v = token.value.trim();
    if (!v) return void (tokenField.error.textContent = "Paste the token from BotFather.");
    connect.disabled = true;
    void call("POST", "/api/telegram", { token: v }).then((r) => {
      token.value = "";
      connect.disabled = false;
      if (!r.ok) return void (tokenField.error.textContent = r.message);
      redraw();
    });
  });

  // 3: the pairing link, once the bot is in; this page notices when Start was pressed.
  const pair: Node[] = [];
  if (t?.connected && !t.paired) {
    if (t.pairLink) {
      pair.push(h("div", "onb-chips", [outLink("Open in Telegram", t.pairLink)]), h("span", "onb-note", [`@${t.bot ?? "your bot"} is in. Open the link on the phone where you use Telegram, and press Start. This page moves on by itself.`]));
      let timer: ReturnType<typeof setTimeout> | null = null;
      const watch = () =>
        (timer = setTimeout(async () => {
          const r = await call("GET", "/api/telegram");
          if (r.t?.paired) return redraw();
          watch();
        }, 3000));
      watch();
      onLeave(() => timer && clearTimeout(timer));
    } else pair.push(h("span", "onb-note", ["The link ran out."]));
    pair.push(
      actionPill({
        label: "Make a new link",
        kind: "ghost",
        onClick: () =>
          void call("POST", "/api/telegram/pair").then((r) => {
            if (!r.ok) return void (alert.textContent = r.message);
            redraw();
          }),
      }),
    );
  }

  const body: Node[] = [
    rows([
      ["Only your turn", "A message when something waits for your yes. Nothing else."],
      ["Answer in the chat", "Approve, send back with a note, or open it in Weemuu."],
      ["Quiet at night", "22–07, unless something is about to break. Change it any time."],
    ]),
  ];
  if (t?.paired) body.push(okLine([telegramDoneLine(t)]), alert, actions([actionPill({ label: "Open Weemuu", kind: "primary", onClick: () => void done() })]));
  else {
    const steps = h("ol", "onb-tg", [line(1, [h("div", "onb-chips", [outLink("Open BotFather", BOTFATHER)])]), line(2, [tokenForm]), line(3, pair)]);
    steps.setAttribute("aria-label", "Connect your own bot");
    body.push(steps, h("p", "onb-small", ["Weemuu checks the token with Telegram and keeps it sealed on this server. No Weemuu ever sees it."]), alert, actions([actionPill({ label: "Skip", kind: "ghost", onClick: () => void done() })]));
  }
  stepScreen({ screen: "telegram", title: "Connect Telegram", lead: "Answer your Weemuus from your phone, without opening Weemuu.", body, preview: phone() });
}

// Your week (company.html#week; the canvas board SWeek): the last 7 days in the owner's time
// zone. One answer: how many things shipped and how many times the team needed the owner; one
// dot per ask per day (an open dot: outside the owner's hours); one line under (the open dot
// explained, one suggestion if a guard tripped, or Quality held). Quiet rows: What shipped, Your
// hours (Mon–Fri start–end and the time zone, PUT /api/company/settings), and the Monday message
// on Telegram (on by default). Day columns rise Monday to Sunday, 40 ms apart; the open dots
// last. Reduced motion: still. Text with h() only.
import { actionPill } from "@workforce/ui";
import { fold } from "./company-culture.ts";
import { heldLine, reduced } from "./numbers-parts.ts";
import { hoursText, isOwnerSettings, weekWords, type OwnerSettings, type WeekView } from "./numbers-view.ts";
import { request } from "./request.ts";
import { h } from "./work-parts.ts";

const zones = (): string[] => {
  try {
    return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("timeZone");
  } catch {
    return [];
  }
};

/** Your hours: start, end and the zone, saved together. */
function hoursForm(s: OwnerSettings, o: { say: (t: string) => void; onSaved: (s: OwnerSettings) => void }): HTMLElement {
  const select = (label: string, id: string, values: { v: string; text: string }[], now: string) => {
    const el = h("select", "wk-select");
    el.id = id;
    for (const x of values) {
      const opt = h("option", "", [x.text]);
      opt.value = x.v;
      opt.selected = x.v === now;
      el.append(opt);
    }
    const l = h("label", "wk-field", [h("span", "", [label]), el]);
    l.htmlFor = id;
    return { l, el };
  };
  const hour = (n: number) => ({ v: String(n), text: `${String(n).padStart(2, "0")}:00` });
  const start = select("From", "wk-start", Array.from({ length: 24 }, (_, i) => hour(i)), String(s.hours.start));
  const end = select("To", "wk-end", Array.from({ length: 24 }, (_, i) => hour(i + 1)), String(s.hours.end));
  const list = zones();
  const browser = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const current = s.timeZoneSaved ? s.timeZone : browser || s.timeZone;
  const zone = select("Time zone", "wk-zone", (list.includes(current) ? list : [current, ...list]).map((z) => ({ v: z, text: z.replace(/_/g, " ") })), current);
  const err = h("p", "co-err", []);
  err.setAttribute("role", "alert");
  err.hidden = true;
  const save = actionPill({
    label: "Save your hours",
    kind: "primary",
    big: true,
    onClick: () =>
      void (async () => {
        err.hidden = true;
        const r = await request("/api/company/settings", { method: "PUT", body: { hours: { start: Number(start.el.value), end: Number(end.el.value) }, timeZone: zone.el.value } });
        if (r.status !== 200 || !isOwnerSettings(r.body)) {
          err.textContent = r.status === 400 ? "Start before end, and a time zone Weemuu knows. Nothing changed." : "Weemuu couldn't save your hours right now. Nothing changed.";
          err.hidden = false;
          return;
        }
        o.say(`Saved: ${hoursText(r.body.hours)}, ${r.body.timeZone}.`);
        o.onSaved(r.body);
      })(),
  });
  return h("div", "wk-hours", [h("p", "", ["An ask outside these hours counts as after hours, and its dot is open."]), h("div", "wk-fields", [start.l, end.l]), zone.l, err, h("div", "co-acts", [save])]);
}

/** The Monday message's switch. */
function mondaySwitch(s: OwnerSettings, o: { say: (t: string) => void }): HTMLElement {
  let on = s.weekTelegram;
  const knob = h("span", "wk-switch__knob");
  const b = h("button", "wk-switch", [knob]) as HTMLButtonElement;
  b.type = "button";
  b.setAttribute("role", "switch");
  b.setAttribute("aria-checked", String(on));
  b.setAttribute("aria-labelledby", "wk-monday");
  const label = h("span", "cx-row__name", ["Monday on Telegram"]);
  label.id = "wk-monday";
  b.addEventListener("click", () =>
    void (async () => {
      const next = !on;
      const r = await request("/api/company/settings", { method: "PUT", body: { weekTelegram: next } });
      if (r.status !== 200 || !isOwnerSettings(r.body)) return o.say("Weemuu couldn't change it right now. Nothing changed.");
      on = r.body.weekTelegram;
      b.setAttribute("aria-checked", String(on));
      o.say(on ? "Your week comes on Telegram on Mondays at 08:00, when Telegram is connected." : "No Monday message on Telegram.");
    })(),
  );
  return h("div", "cx-row wk-monday", [h("span", "wk-monday__words", [label, h("span", "wk-hint", ["Mondays at 08:00, when Telegram is connected."])]), b]);
}

export function weekScreen(w: WeekView, s: OwnerSettings | null, o: { say: (t: string) => void; openHours?: boolean }): HTMLElement {
  const words = weekWords(w);
  const still = reduced();
  const fig = h("figure", `wk-days${still ? " wk-days--still" : ""}`);
  fig.setAttribute("role", "img");
  fig.setAttribute("aria-label", words.aria);
  words.days.forEach((d, i) => {
    const col = h("span", "wk-col", [...d.dots.map((x) => h("i", `wk-dot${x === "out" ? " wk-dot--out" : ""}`)), ...(d.more ? [h("span", "wk-more", [`+${d.more}`])] : [])]);
    col.style.setProperty("--i", String(i));
    fig.append(col);
  });
  for (const d of words.days) fig.append(h("span", "wk-letter", [d.letter]));
  const under: Node[] = [];
  if (words.line) under.push(h("p", "wk-line", [words.line]));
  if (words.guard) under.push(h("div", "wk-guard", [h("p", "wk-line", [words.guard.title]), actionPill({ label: words.guard.action.label, kind: "secondary", big: true, href: words.guard.action.href })]));
  else under.push(heldLine());
  const hero = h("section", "cx-hero", [h("div", "cx-say", [h("h1", "cx-h1", [words.h1]), h("p", "cx-sub", [words.sub])]), fig, h("div", "wk-under", under)]);
  hero.setAttribute("aria-label", "This week");
  const rows: HTMLElement[] = [
    fold(
      "What shipped",
      () => [
        w.shipped.length
          ? h(
              "ul",
              "cu-list wk-shipped",
              w.shipped.map((x) => {
                const a = h("a", "", [x.ref]);
                a.href = `/n.html?${encodeURIComponent(x.ref)}`;
                return h("li", "", [a, ` ${x.title}`]);
              }),
            )
          : h("p", "", ["Nothing shipped these seven days."]),
      ],
      { value: String(w.shipped.length) },
    ),
  ];
  if (s) {
    let settings = s;
    const value = () => `${hoursText(settings.hours)}`;
    const hoursRow = fold("Your hours", () => [hoursForm(settings, { say: o.say, onSaved: (n) => ((settings = n), (hoursRow.querySelector(".cx-row__value")!.textContent = value())) })], { value: value(), ...(o.openHours ? { open: true } : {}) });
    hoursRow.id = "week-hours";
    rows.push(hoursRow, mondaySwitch(s, o));
  }
  const nav = h("nav", "cx-rows", rows);
  nav.setAttribute("aria-label", "More");
  return h("div", "cx wk", [hero, nav]);
}

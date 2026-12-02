// The design-and-plan card's body (one fixed process, step 6; the board WeemuuProcess, section 3)
// and the design's full view (n.html?PHO-21#design, choice 6). design-card-view.ts says what they
// show; this draws them with textContent only. Weemuu's renders are PNGs it made; "Open full
// size" shows a handed-in file in a sandboxed frame the server serves with no network (S13).
import "./design-card.css";
import { actionPill } from "@workforce/ui";
import { h } from "./work-parts.ts";
import { answersBody, capText, planAsAnswered, rendersLine, sendBlock, sendLabel, sentLine, type CardAnswers, type DesignCard, type Render } from "./design-card-view.ts";

const lab = (t: string) => h("p", "dcard__lab", [t]);

/** A Yes / No (or Approve / Send back) pair, each a 44 px toggle with aria-pressed. */
export function pair(label: string, words: [string, string], value: () => string | null, keys: [string, string], set: (v: string) => void): HTMLElement {
  const g = h("span", "dcard__yn");
  g.setAttribute("role", "group");
  g.setAttribute("aria-label", label);
  const bs = words.map((w, i) => {
    const b = h("button", "dcard__ynb", [w]) as HTMLButtonElement;
    b.type = "button";
    b.addEventListener("click", () => set(keys[i]!));
    return b;
  });
  const sync = () => bs.forEach((b, i) => b.setAttribute("aria-pressed", String(value() === keys[i])));
  sync();
  g.append(...bs);
  (g as HTMLElement & { sync?: () => void }).sync = sync;
  return g;
}

function renderButton(r: Render, open: () => void): HTMLElement {
  const img = h("img", "dcard__img") as HTMLImageElement;
  img.src = r.url;
  img.alt = `Weemuu's render at ${r.label}`;
  img.loading = "lazy";
  const b = h("button", `dcard__render dcard__render--${r.width === 390 ? "phone" : "desk"}`, [img, h("span", "dcard__meta", [r.label])]) as HTMLButtonElement;
  b.type = "button";
  b.setAttribute("aria-label", `${r.label}, open full size`);
  b.addEventListener("click", open);
  return b;
}

/** Weemuu's renders of the first state, each opening the full view, the words under them and "Open full size". */
export function rendersBlock(c: DesignCard, open: () => void): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (c.renders.length) out.push(lab(`Weemuu's renders · journey 1, ${c.journeys[0]?.name ?? ""}`), h("div", "dcard__renders", c.renders.map((r) => renderButton(r, open))));
  out.push(h("div", "dcard__under", [h("span", "dcard__meta dcard__grow", [rendersLine(c)]), actionPill({ label: "Open full size", kind: "plain", onClick: open })]));
  return out;
}

/**
 * The answers to one card, shared by the card in the chat and the design's full view (the board:
 * "the same answers as on the card"). Kept for this tab in sessionStorage, so answers given in the
 * full view over the record are on the card in the chat; the server checks them all again at Send.
 */
const shared = new Map<string, { a: CardAnswers; seen: Set<() => void> }>();
const storeKey = (itemId: string) => `weemuu.card.${itemId}`;
export function answersFor(itemId: string | null): { a: CardAnswers; changed: () => void; watch: (f: () => void) => void } {
  if (!itemId) {
    const a: CardAnswers = { changes: {}, plan: null };
    return { a, changed: () => undefined, watch: () => undefined };
  }
  let e = shared.get(itemId);
  if (!e) {
    const a: CardAnswers = { changes: {}, plan: null };
    try {
      const raw = JSON.parse(sessionStorage.getItem(storeKey(itemId)) ?? "null") as { changes?: Record<string, unknown>; plan?: unknown } | null;
      for (const [n, v] of Object.entries(raw?.changes ?? {})) if (/^\d{1,2}$/.test(n) && (v === "yes" || v === "no")) a.changes[Number(n)] = v;
      if (raw?.plan === "approve" || raw?.plan === "send_back") a.plan = raw.plan;
    } catch {
      // No storage here (a private window): the answers live as long as the page.
    }
    e = { a, seen: new Set() };
    shared.set(itemId, e);
  }
  const entry = e;
  return {
    a: entry.a,
    changed: () => {
      try {
        sessionStorage.setItem(storeKey(itemId), JSON.stringify(entry.a));
      } catch {
        // As above.
      }
      for (const f of entry.seen) f();
    },
    watch: (f) => void entry.seen.add(f),
  };
}

export type CardHooks = {
  /** Posts the answers; resolves to null when sent, or the words of a refusal. */
  send: (body: ReturnType<typeof answersBody>) => Promise<string | null>;
  /** After a send: the thread keeps this line. */
  sent: (line: string) => void;
  openFull: () => void;
};

/** The card's body: renders, changes with Yes or No, the plan as answered, the live cap, the plan's answer and Send. */
export function designCardBody(c: DesignCard, hooks: CardHooks): HTMLElement[] {
  const share = answersFor(c.itemId);
  const a = share.a;
  let note = "";
  const syncs: (() => void)[] = [];
  const out: HTMLElement[] = [];
  out.push(...rendersBlock(c, hooks.openFull));

  out.push(h("p", "dcard__h", ["1 · The design: Yes or No per change"]));
  const steps = h("ol", "dcard__steps");
  const capNum = h("b", "dcard__cap", [capText(c.cap)]);
  capNum.setAttribute("aria-live", "polite");
  const send = actionPill({ label: sendLabel(c), kind: "your-turn", big: true }) as HTMLButtonElement;
  const left = h("span", "dcard__meta");
  left.setAttribute("aria-live", "polite");
  const alert = h("p", "dcard__alert");
  alert.setAttribute("role", "alert");
  const noteBox = h("textarea", "dcard__note") as HTMLTextAreaElement;
  noteBox.rows = 2;
  noteBox.maxLength = 1000;
  noteBox.setAttribute("aria-label", "What to change in the plan");
  noteBox.placeholder = "What to change in the plan";
  const noteWrap = h("div", "dcard__notewrap", [noteBox]);
  noteWrap.hidden = true;
  noteBox.addEventListener("input", () => {
    note = noteBox.value;
    redraw();
  });

  const redraw = () => {
    syncs.forEach((s) => s());
    const p = planAsAnswered(c, a);
    steps.replaceChildren(
      // Named as its task will be (PHO-21.1), as the board shows them.
      ...p.steps.map((s, i) =>
        h("li", s.dropped ? "dcard__step is-dropped" : "dcard__step", [
          h("span", "dcard__mono", [`${c.name}.${i + 1}`]),
          h("span", "", [s.forChange.length ? `${s.title} · for change ${s.forChange.join(", ")} · ${capText(s.costUsd)}` : s.title, ...(s.dropped ? [h("span", "dcard__sr", [" (dropped by your No)"])] : [])]),
          h("span", "dcard__meta", [`${s.who} · build`]),
        ]),
      ),
      h("li", "dcard__step", [h("span", "dcard__mono", ["then"]), h("span", "", [c.tail.map((t) => `${t.title} · ${t.who}`).join(", ") || "Use and Retro"]), h("span", "dcard__meta", ["every plan"])]),
    );
    capNum.textContent = capText(p.cap);
    const block = sendBlock(c, a, note);
    if (block) send.setAttribute("aria-disabled", "true");
    else send.removeAttribute("aria-disabled");
    left.textContent = block ?? "Ready to send";
    noteWrap.hidden = a.plan !== "send_back";
  };

  out.push(
    h(
      "ol",
      "dcard__chg",
      c.changes.map((x) => {
        const g = pair(`Change ${x.n}`, ["Yes", "No"], () => a.changes[x.n] ?? null, ["yes", "no"], (v) => {
          a.changes[x.n] = v as "yes" | "no";
          share.changed();
        });
        syncs.push((g as HTMLElement & { sync: () => void }).sync);
        return h("li", "", [h("span", "dcard__k", [String(x.n)]), h("span", "dcard__txt", [x.text]), g]);
      }),
    ),
  );
  out.push(h("p", "dcard__h", ["2 · The plan, as your answers make it"]), steps, h("p", "dcard__meta", ["Cap ", capNum, " · a No takes its steps' cost off"]));
  const planPair = pair("The plan", ["Approve", "Send back"], () => a.plan, ["approve", "send_back"], (v) => {
    a.plan = v as CardAnswers["plan"];
    share.changed();
  });
  syncs.push((planPair as HTMLElement & { sync: () => void }).sync);
  out.push(h("ol", "dcard__chg", [h("li", "", [h("span", "dcard__k", ["P"]), h("span", "dcard__txt", ["The plan"]), planPair])]), noteWrap);
  send.addEventListener("click", async () => {
    if (send.getAttribute("aria-disabled") === "true") return;
    send.setAttribute("aria-disabled", "true");
    const cap = planAsAnswered(c, a).cap;
    const err = await hooks.send(answersBody(a, note));
    if (err) {
      alert.textContent = err;
      redraw();
      return;
    }
    hooks.sent(sentLine(c, a, cap));
  });
  out.push(h("div", "dcard__acts", [send, left]), alert);
  // An answer given in the full view shows here at once.
  share.watch(() => {
    if (send.isConnected) redraw();
  });
  redraw();
  return out;
}

/**
 * The design's full view, over the page it opens from (choice 6): a journey and a width and theme
 * to pick, Weemuu's render (or the file itself, sandboxed, when there is no render), and the
 * changes. It pushes a history step and closes with ✕, Esc or Back.
 */
export function openDesignFull(c: DesignCard, o: { fromHistory?: boolean; where?: string } = {}): void {
  document.querySelector(".dfull")?.remove();
  const ret = document.activeElement as HTMLElement | null;
  let journey = 1;
  let view = c.renders[0] ? `${c.renders[0].width}-${c.renders[0].theme}` : "file";
  const frameBox = h("div", "dfull__frame");
  const caption = h("p", "dcard__meta");
  const chips = (label: string, items: { key: string; text: string }[], cur: () => string, pick: (k: string) => void) => {
    const g = h("div", "dfull__chips");
    g.setAttribute("role", "group");
    g.setAttribute("aria-label", label);
    const bs = items.map((it) => {
      const b = h("button", "dfull__chip", [it.text]) as HTMLButtonElement;
      b.type = "button";
      b.addEventListener("click", () => {
        pick(it.key);
        bs.forEach((x, i) => x.setAttribute("aria-pressed", String(items[i]!.key === cur())));
        draw();
      });
      b.setAttribute("aria-pressed", String(it.key === cur()));
      return b;
    });
    g.append(...bs);
    return g;
  };
  const draw = () => {
    const f = c.files.find((x) => x.journey === journey && x.renders.length) ?? c.files.find((x) => x.journey === journey) ?? c.files[0];
    if (!f) return void frameBox.replaceChildren(h("p", "dcard__meta", ["Nothing was handed in."]));
    const r = f.renders.find((x) => `${x.width}-${x.theme}` === view);
    if (r) {
      const img = h("img", "dfull__img") as HTMLImageElement;
      img.src = r.url;
      img.alt = `Weemuu's render of ${f.state} at ${r.label}`;
      frameBox.replaceChildren(img);
      caption.textContent = `Weemuu's render of ${f.state} at ${r.label}. The file itself opens below, in a sandboxed frame: no network, only for you.`;
    } else frameBox.replaceChildren();
    const frame = h("iframe", "dfull__iframe") as HTMLIFrameElement;
    frame.src = f.url;
    frame.title = `${c.name}, ${f.state}, the file as handed in`;
    // The server's CSP sandboxes it too; this keeps scripts off in the frame as well.
    frame.setAttribute("sandbox", "");
    frame.setAttribute("referrerpolicy", "no-referrer");
    frameBox.append(frame);
    if (!r) caption.textContent = `${c.renderNote ?? "No render of this state."} The file as handed in, in a sandboxed frame: no network, no scripts, only for you.`;
  };
  const close = h("button", "dfull__x", ["✕"]) as HTMLButtonElement;
  close.type = "button";
  close.setAttribute("aria-label", "Close the full view");
  const views = c.renders.map((r) => ({ key: `${r.width}-${r.theme}`, text: r.label }));
  const left = h("div", "dfull__left", [
    chips("Journey", c.journeys.map((j, i) => ({ key: String(i + 1), text: j.name })), () => String(journey), (k) => (journey = Number(k))),
    ...(views.length ? [chips("Width and theme", views, () => view, (k) => (view = k))] : []),
    frameBox,
    caption,
  ]);
  // While the card waits, each change takes its Yes or No here too: the same answers as on the card.
  const share = answersFor(c.itemId);
  const syncs: (() => void)[] = [];
  const rows = c.changes.map((x) => {
    if (!c.itemId) return h("li", "", [h("span", "dcard__k", [String(x.n)]), h("span", "", [x.text])]);
    const g = pair(`Change ${x.n}`, ["Yes", "No"], () => share.a.changes[x.n] ?? null, ["yes", "no"], (v) => {
      share.a.changes[x.n] = v as "yes" | "no";
      share.changed();
    });
    syncs.push((g as HTMLElement & { sync: () => void }).sync);
    return h("li", "", [h("span", "dcard__k", [String(x.n)]), h("span", "dcard__txt", [x.text]), g]);
  });
  share.watch(() => syncs.forEach((f) => f()));
  const right = h("div", "dfull__right", [
    h("p", "dfull__h", [`${c.changes.length} change${c.changes.length === 1 ? "" : "s"}`]),
    ...(c.itemId ? [h("p", "dcard__meta", [`The same answers as on the card. They go back to ${o.where ? `the ${o.where} chat` : "the project's chat"}.`])] : []),
    h("ol", c.itemId ? "dcard__chg" : "dcard__list", rows),
    h("p", "dcard__meta", [c.itemId ? "The plan's Approve is on the card. Close with ✕, Esc or Back." : "Answered. Close with ✕, Esc or Back."]),
  ]);
  const dlg = h("div", "dfull", [h("div", "dfull__top", [h("b", "dfull__title", [`${c.name} · the design`]), h("span", "dcard__meta dcard__grow", [`n.html?${c.name}#design`]), close]), h("div", "dfull__body", [left, right])]);
  dlg.setAttribute("role", "dialog");
  dlg.setAttribute("aria-modal", "true");
  dlg.setAttribute("aria-label", `${c.name}, the design, full size`);
  const shut = () => {
    dlg.remove();
    removeEventListener("popstate", onPop);
    document.removeEventListener("keydown", onKey);
    ret?.focus?.();
  };
  const onPop = () => shut();
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") close.click();
  };
  close.addEventListener("click", () => (location.hash === "#design" && !o.fromHistory ? history.back() : (shut(), history.replaceState(null, "", location.pathname + location.search))));
  if (!o.fromHistory) history.pushState({ design: c.name }, "", `${location.pathname}${location.search}#design`);
  addEventListener("popstate", onPop);
  document.addEventListener("keydown", onKey);
  document.body.append(dlg);
  draw();
  close.focus();
}

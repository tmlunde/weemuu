// Try <name> first (H4; the canvas's Audition board, inside Meet as the owner decided): a quiet row
// under the sample reply. Tapping it shows the brief, a calm working line ("Pikko is on it…"),
// then their answer (folded after four lines, Show all) and the verdict as one line under a small
// label. Try again stays quiet; Change something stays Meet's one field and Hire stays in the bar.
// crew-server runs it (POST /api/hires/try). Server text is written as text only.
import { avatar, button } from "@workforce/ui";
import type { Profile } from "./hire-meet-view.ts";
import { isTried, tryError, tryLabel, workingText, type Tried } from "./hire-try-view.ts";
import { h } from "./work-parts.ts";

type Request = (path: string, body?: unknown) => Promise<{ status: number; body: unknown }>;

export interface TryDeps {
  request: Request;
  /** The profile Meet shows now; null while drafting. */
  profile: () => Profile | null;
  colour: string | null;
  /** The role's brief (GET /api/hires choices), shown while the try runs; null from an older server. */
  brief: (role: string) => string | null;
  /** Meet keeps its change field still while a try runs. */
  busy: (on: boolean) => void;
}

export interface TryBox {
  el: HTMLElement;
  /** Labels and whether it may start now (Meet calls it from show()). */
  sync: (off: boolean) => void;
  /** The profile changed: the last try was someone else's. */
  reset: () => void;
}

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function tryBox(d: TryDeps): TryBox {
  let tried = false;
  let running = false;
  let off = false;
  const start = button({ label: "Try them first", variant: "quiet", onClick: () => void run() }) as HTMLButtonElement;
  start.classList.add("meet__try-start");
  const body = h("div", "meet__try-body");
  // The answer and verdict are read out when they arrive.
  body.setAttribute("aria-live", "polite");
  const status = h("p", "meet__try-status");
  status.setAttribute("role", "status");
  const el = h("section", "meet__try", [body, status, start]);

  function sync(o: boolean): void {
    off = o;
    const p = d.profile();
    el.hidden = !p;
    el.setAttribute("aria-label", `Try ${p?.name.trim() || "them"}`);
    start.textContent = tryLabel(p?.name ?? "", tried);
    start.disabled = off || running;
  }

  function briefBox(text: string): HTMLElement {
    return h("div", "meet__try-brief", [h("p", "meet__try-label", ["The brief"]), h("p", "meet__try-text", [text])]);
  }

  function answerRow(p: Profile, text: string): HTMLElement {
    const bubble = h("p", "meet__a meet__try-answer meet__try-answer--fold", [text]);
    bubble.id = "meet-try-answer";
    const more = h("button", "meet__try-more", ["Show all"]) as HTMLButtonElement;
    more.type = "button";
    more.hidden = true;
    more.setAttribute("aria-expanded", "false");
    more.setAttribute("aria-controls", bubble.id);
    more.addEventListener("click", () => {
      const open = bubble.classList.toggle("meet__try-answer--fold") === false;
      more.textContent = open ? "Show less" : "Show all";
      more.setAttribute("aria-expanded", String(open));
    });
    // Only when it is longer than four lines.
    requestAnimationFrame(() => (more.hidden = bubble.scrollHeight <= bubble.clientHeight + 1));
    const face = avatar({ name: p.name, role: p.role, id: `meet-${p.role}-try`, decorative: true, size: 32, colour: d.colour ?? undefined });
    return h("div", "meet__try-reply", [h("div", "meet__reply", [face, bubble]), more]);
  }

  function shown(p: Profile, t: Tried): void {
    const parts: HTMLElement[] = [briefBox(t.brief)];
    if (t.answer) parts.push(answerRow(p, t.answer));
    if (t.answer && t.verdict) {
      const v = h("div", "meet__verdict", [...(t.verdict.label ? [h("p", "meet__verdict-label", [t.verdict.label])] : []), h("p", "meet__verdict-line", [t.verdict.line])]);
      v.dataset.noticed = String(t.verdict.noticed);
      parts.push(v);
    }
    const done = h("div", `meet__try-done${calm() ? "" : " meet__try-done--in"}`, parts);
    body.replaceChildren(done);
  }

  async function run(): Promise<void> {
    const p = d.profile();
    if (!p || running || off) return;
    running = true;
    d.busy(true);
    sync(off);
    start.hidden = true;
    const brief = d.brief(p.role);
    body.replaceChildren(...(brief ? [briefBox(brief)] : []));
    status.textContent = workingText(p.name);
    const { status: st, body: res } = await d.request("/api/hires/try", { profile: p });
    running = false;
    tried = true;
    status.textContent = "";
    start.hidden = false;
    if (st === 200 && isTried(res) && res.answer) {
      shown(p, res);
    } else {
      const parts: HTMLElement[] = isTried(res) ? [briefBox(res.brief)] : [];
      body.replaceChildren(...parts, h("p", "meet__try-error", [tryError(st, res)]));
    }
    d.busy(false);
    sync(off);
  }

  function reset(): void {
    if (running) return;
    body.replaceChildren();
    status.textContent = "";
    sync(off);
  }

  return { el, sync, reset };
}

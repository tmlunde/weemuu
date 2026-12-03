// What a Weemuu always knows (H3): the five quiet rows (knows-view.ts), each opening on tap to the
// words its runs read. One open at a time. Text only, never HTML.
import { lineIcon, LINE_ICONS } from "@workforce/ui";
import { isKnows, isNotes, knowsRows, notesWords, noteWhere, type Knows, type OwnerNote } from "./knows-view.ts";
import { h } from "./work-parts.ts";

/** The rows inside a card, under "What <name> always knows". `open`: a row open at first. */
export function knowsCard(k: Knows, opts: { headingId: string; open?: string | null; level?: "h2" | "h3"; titleShown?: boolean } = { headingId: "knows" }): HTMLElement {
  // Under a row that already says it (a Weemuu's page), the title is for screen readers only.
  const title = h(opts.level ?? "h2", opts.titleShown === false ? "crew-sr" : "knows__title", [`What ${k.agent.name} always knows`]);
  title.id = opts.headingId;
  const rows = knowsRows(k).map((r) => {
    const panelId = `${opts.headingId}-${r.id}`;
    const chev = lineIcon(LINE_ICONS.chev, 16);
    chev.classList.add("knows__chev");
    const b = h("button", "knows__row", [h("span", "knows__name", [r.title]), ...(r.value ? [h("span", "knows__value", [r.value])] : []), chev]) as HTMLButtonElement;
    b.type = "button";
    b.setAttribute("aria-expanded", "false");
    b.setAttribute("aria-controls", panelId);
    b.dataset.part = r.id;
    const panel = h("div", "knows__panel", [h("p", "knows__text", [r.text]), ...(r.link ? [Object.assign(h("a", "knows__link", [r.link.text]), { href: r.link.href })] : [])]);
    panel.id = panelId;
    panel.hidden = true;
    return { b, panel, li: h("li", "knows__item", [b, panel]) };
  });
  const set = (open: HTMLButtonElement | null) => {
    for (const r of rows) {
      const on = r.b === open;
      r.b.setAttribute("aria-expanded", String(on));
      r.panel.hidden = !on;
    }
  };
  for (const r of rows) r.b.addEventListener("click", () => set(r.b.getAttribute("aria-expanded") === "true" ? null : r.b));
  if (opts.open) set(rows.find((r) => r.b.dataset.part === opts.open)?.b ?? null);
  const s = h("section", "knows", [title, h("ul", "knows__list", rows.map((r) => r.li))]);
  s.setAttribute("aria-labelledby", title.id);
  return s;
}

/** Reads GET /api/agents/:id/knows; null when it can't. */
export async function readKnows(agentId: string): Promise<Knows | null> {
  const res = await fetch(`/api/agents/${encodeURIComponent(agentId)}/knows`).catch(() => null);
  if (!res || res.status !== 200) return null;
  const body: unknown = await res.json().catch(() => null);
  return isKnows(body) ? body : null;
}

/**
 * What a Weemuu knows about you (coffee C3; the canvas's Knows board): the notes it keeps from coffee
 * chats, each with Forget (DELETE /api/agents/:id/notes/:noteId). Nothing when they can't be read.
 */
export async function notesCard(agent: { id: string; name: string }, headingId = "wm-notes"): Promise<HTMLElement | null> {
  const base = `/api/agents/${encodeURIComponent(agent.id)}/notes`;
  const res = await fetch(base).catch(() => null);
  const body: unknown = res && res.status === 200 ? await res.json().catch(() => null) : null;
  if (!isNotes(body)) return null;
  const title = h("h2", "knows__title", []);
  title.id = headingId;
  const count = h("p", "knows__count");
  const status = h("p", "knows__status");
  status.setAttribute("role", "status");
  const list = h("ul", "knows__notes");
  const box = h("section", "knows knows--notes", [title, count, h("p", "knows__lead", [notesWords(agent.name, 0).lead]), list, status]);
  box.setAttribute("aria-labelledby", headingId);
  const draw = (notes: OwnerNote[]) => {
    const w = notesWords(agent.name, notes.length);
    title.textContent = w.title;
    count.textContent = w.count;
    list.replaceChildren(
      ...(notes.length
        ? notes.map((n) => {
            const forget = h("button", "knows__forget", [lineIcon(LINE_ICONS.x, 14)]) as HTMLButtonElement;
            forget.type = "button";
            forget.setAttribute("aria-label", `Forget: ${n.text}`);
            forget.addEventListener("click", () =>
              void (async () => {
                const r = await fetch(`${base}/${encodeURIComponent(n.id)}`, { method: "DELETE" }).catch(() => null);
                const got: unknown = r && r.status === 200 ? await r.json().catch(() => null) : null;
                if (!isNotes(got)) return void (status.textContent = "Weemuu couldn't forget it right now. Nothing changed.");
                draw(got.notes);
                status.textContent = w.forgotten;
              })(),
            );
            return h("li", "knows__note", [h("span", "knows__note-words", [h("span", "knows__note-text", [n.text]), h("span", "knows__note-where", [noteWhere(n)])]), forget]);
          })
        : [h("li", "knows__empty", [w.empty])]),
    );
  };
  draw(body.notes);
  return box;
}

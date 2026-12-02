// What a Weemuu always knows (H3): the five quiet rows (knows-view.ts), each opening on tap to the
// words its runs read. One open at a time. Text only, never HTML.
import { lineIcon, LINE_ICONS } from "@workforce/ui";
import { isKnows, knowsRows, type Knows } from "./knows-view.ts";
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

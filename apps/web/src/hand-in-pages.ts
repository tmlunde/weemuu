// Weemuu's pictures of the pages a result hands in, on the result wherever it shows (the record,
// the review item's page, the task page), and one thumbnail on Needs you's card. "Open the page"
// shows the whole page in a sandboxed frame: the frame has no allow-same-origin and no
// allow-scripts, and the server serves it with script-src 'none' and no network (S13-results).
// hand-in-pages-view.ts says what they show; this draws them with textContent only.
import { actionPill } from "@workforce/ui";
import { fileName, pageCaption, pagesFrom, pagesHref, renderLabel, statusLine, thumbOf, type PageShot, type PagesStatus } from "./hand-in-pages-view.ts";
import { h } from "./work-parts.ts";

async function load(taskId: string): Promise<PagesStatus | null> {
  const res = await fetch(pagesHref(taskId)).catch(() => null);
  if (!res || res.status !== 200) return null;
  return pagesFrom(taskId, await res.json().catch(() => null));
}

/** While pictures are made: asked again every few seconds, for a few minutes at most. */
const POLL_MS = 4000;
const POLLS = 75;

/** The pages of a hand-in, with Weemuu's pictures of each and "Open the page". */
export function handInPagesView(taskId: string, count: number): HTMLElement {
  const box = h("div", "hpages");
  const line = h("p", "hpages__line setup__muted", [statusLine({ state: "making", pages: [], more: 0, note: null }, count) ?? ""]);
  line.setAttribute("aria-live", "polite");
  box.append(line);
  let tries = 0;
  const draw = (st: PagesStatus) => {
    const said = statusLine(st, count);
    const parts: HTMLElement[] = [];
    if (said) parts.push(h("p", "hpages__line setup__muted", [said]));
    for (const p of st.pages) parts.push(pageView(p));
    if (st.more) parts.push(h("p", "setup__muted", [`And ${st.more} more page${st.more === 1 ? "" : "s"} Weemuu doesn't picture.`]));
    box.replaceChildren(...parts);
  };
  const tick = async () => {
    if (tries > 0 && !box.isConnected) return;
    const st = await load(taskId);
    if (!st) return void box.replaceChildren(h("p", "hpages__line setup__muted", ["Weemuu couldn't read its pictures of these pages. Reload to try again."]));
    draw(st);
    if (st.state === "making" && ++tries < POLLS) setTimeout(() => void tick(), POLL_MS);
  };
  void tick();
  return box;
}

function pageView(p: PageShot): HTMLElement {
  const head = h("h4", "hpages__name", [h("span", "mono", [fileName(p.path)])]);
  head.title = p.path;
  const shots = h(
    "ul",
    "hpages__shots",
    p.renders.map((r) => {
      const img = h("img", `hpages__img hpages__img--${r.width === 390 ? "phone" : "desk"}`);
      img.src = r.url;
      img.alt = `Weemuu's picture of ${fileName(p.path)}, ${renderLabel(r).toLowerCase()}`;
      img.loading = "lazy";
      const a = h("a", "hpages__shot", [img, h("span", "hpages__label", [renderLabel(r)])]);
      a.href = r.url;
      a.target = "_blank";
      a.rel = "noopener";
      a.setAttribute("aria-label", `${fileName(p.path)}, ${renderLabel(r)}, full size (new tab)`);
      return h("li", `hpages__item hpages__item--${r.width === 390 ? "phone" : "desk"}`, [a]);
    }),
  );
  const open = actionPill({ label: "Open the page", kind: "plain", onClick: () => openPage(p) });
  open.setAttribute("aria-label", `Open the page ${fileName(p.path)}`);
  return h("div", "hpages__page", [head, ...(p.renders.length ? [shots] : []), ...pageCaption(p).map((t) => h("p", "hpages__cap setup__muted", [t])), h("div", "hpages__acts", [open])]);
}

/** The whole page over the screen, in a sandboxed frame, at phone or desktop width. */
export function openPage(p: Pick<PageShot, "path" | "open" | "scripts">): void {
  const ret = document.activeElement as HTMLElement | null;
  const frame = h("iframe", "hpage-full__frame") as HTMLIFrameElement;
  // No allow-scripts, no allow-same-origin: the page can't run anything or reach Weemuu.
  frame.setAttribute("sandbox", "");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.title = `${p.path}, as handed in`;
  frame.src = p.open;
  const box = h("div", "hpage-full__box", [frame]);
  let width: "phone" | "full" = "full";
  const chips = (["phone", "full"] as const).map((w) => {
    const b = h("button", "hpage-full__chip", [w === "phone" ? "Phone width" : "Full width"]) as HTMLButtonElement;
    b.type = "button";
    b.addEventListener("click", () => {
      width = w;
      sync();
    });
    return b;
  });
  const sync = () => {
    box.classList.toggle("hpage-full__box--phone", width === "phone");
    chips.forEach((b, i) => b.setAttribute("aria-pressed", String((i === 0 ? "phone" : "full") === width)));
  };
  const group = h("div", "hpage-full__chips", chips);
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Width");
  const close = h("button", "hpage-full__x", ["✕"]) as HTMLButtonElement;
  close.type = "button";
  close.setAttribute("aria-label", "Close the page");
  const note = `The page as handed in, in a sandboxed frame: no network, only for you.${p.scripts ? " Its own scripts don't run, so anything they draw is missing." : ""}`;
  const dlg = h("div", "hpage-full", [
    h("div", "hpage-full__top", [h("b", "hpage-full__title mono", [fileName(p.path)]), group, close]),
    h("p", "hpage-full__note", [note]),
    box,
  ]);
  dlg.setAttribute("role", "dialog");
  dlg.setAttribute("aria-modal", "true");
  dlg.setAttribute("aria-label", `${fileName(p.path)}, the whole page`);
  const shut = () => {
    dlg.remove();
    document.removeEventListener("keydown", onKey);
    ret?.focus?.();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") shut();
  };
  close.addEventListener("click", shut);
  document.addEventListener("keydown", onKey);
  sync();
  document.body.append(dlg);
  close.focus();
}

/** One of Weemuu's pictures of a result's pages, for a card (Needs you), or null when there is none yet. */
const thumbs = new Map<string, Promise<PagesStatus | null>>();
export async function handInThumbImg(taskId: string, className: string, decorative = false): Promise<HTMLImageElement | null> {
  // Kept once made, so a card drawn again doesn't ask again; asked again while they're made.
  let got = thumbs.get(taskId);
  if (!got) thumbs.set(taskId, (got = load(taskId)));
  const st = await got;
  if (st?.state !== "done") thumbs.delete(taskId);
  const t = thumbOf(st);
  if (!t) return null;
  const img = h("img", className);
  img.src = t.url;
  img.alt = decorative ? "" : t.alt;
  img.loading = "lazy";
  return img;
}

/** The thumbnail as a link to the record. */
export async function handInThumb(taskId: string, href: string): Promise<HTMLElement | null> {
  const img = await handInThumbImg(taskId, "hpages__thumb");
  if (!img) return null;
  const a = h("a", "hpages__thumblink", [img]);
  a.href = href;
  return a;
}

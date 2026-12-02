// The app's one history model (step 14), used by every page through the shell (nav.ts):
// - where you came from: each history entry gets an id in history.state, and the places this
//   tab has been are kept in sessionStorage (history-view.ts), so a back link can say and go to
//   the page you opened this one from, by the browser's own Back;
// - kept place: the scroll of every page is kept with its entry and put back when you return,
//   also when the page draws itself after loading;
// - selection in the address: picking something on a page (a tab, an ask, a server, a design)
//   uses replaceState through `select`, so it survives Back and reload but adds no history step;
// - layers: a dialog, Present or the drawer is one history step while it is open (pushState), so
//   Back closes it first. Closing it any other way takes that step back out.
// Storage is wrapped in try/catch: without it the app still works, back links go up instead.
import { arrive, backTo, cameFrom, emptyTrail, labelOf, parseTrail, update, type Place, type Trail } from "./history-view.ts";

export type { Place } from "./history-view.ts";

const KEY = "weemuu.trail";

type State = { wmId?: string; wmLayers?: number } & Record<string, unknown>;
const state = (): State => (history.state && typeof history.state === "object" ? (history.state as State) : {});

function read(): Trail {
  try {
    return parseTrail(sessionStorage.getItem(KEY));
  } catch {
    return emptyTrail();
  }
}
function write(t: Trail): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(t));
  } catch {
    // Blocked storage: back links go up instead of back.
  }
}

const urlNow = () => `${location.pathname}${location.search}${location.hash}`;
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`);

let trail: Trail = emptyTrail();
let started = false;

/** Brings the place on screen up to date in storage (its name, address or scroll). */
function patch(p: Partial<Omit<Place, "id">>): void {
  // Another page of this tab may have written since: read before writing.
  trail = update({ ...read(), at: trail.at }, p);
  write(trail);
}

/** Puts the scroll back once the page is tall enough, unless the owner scrolls first. */
function restoreScroll(y: number): void {
  if (y <= 0) return;
  let done = false;
  const stop = () => {
    done = true;
    ro.disconnect();
    for (const ev of ["wheel", "touchstart", "keydown", "pointerdown"]) removeEventListener(ev, stop, true);
  };
  const tryIt = () => {
    if (done) return;
    if (document.documentElement.scrollHeight - innerHeight >= y - 2) {
      scrollTo(0, y);
      if (Math.abs(scrollY - y) < 3) stop();
    }
  };
  const ro = new ResizeObserver(tryIt);
  ro.observe(document.body);
  for (const ev of ["wheel", "touchstart", "keydown", "pointerdown"]) addEventListener(ev, stop, { capture: true, passive: true });
  setTimeout(stop, 4000);
  tryIt();
}

/**
 * Starts the history model on this page. The shell calls it; it does nothing the second time.
 * A page that was left with a dialog open (a reload, or Back from the next page) steps back
 * over that dialog's history step, since the dialog isn't open any more.
 */
export function startHistory(): void {
  if (started) return;
  started = true;
  try {
    history.scrollRestoration = "manual";
  } catch {
    // Old browsers keep their own.
  }
  const s = state();
  const known = typeof s.wmId === "string" ? s.wmId : null;
  // A tab with no step before this one (a new tab, a link from Telegram) has nowhere to go back
  // to, even when the browser copied the opener's storage into it.
  const before = known || history.length > 1 ? read() : emptyTrail();
  const { trail: t, id } = arrive(before, { id: known, newId: newId(), url: urlNow(), label: labelOf(document.title) });
  trail = t;
  write(trail);
  if (id !== known || s.wmLayers) history.replaceState({ ...s, wmId: id, wmLayers: 0 }, "");
  const back = typeof s.wmLayers === "number" && s.wmLayers > 0 ? s.wmLayers : 0;
  if (back) history.go(-back);
  else if (known) restoreScroll(before.places.find((p) => p.id === known)?.y ?? 0);

  // The page's name follows its <title>, so the next page's back link says it.
  const name = () => patch({ label: labelOf(document.title) });
  const titleEl = document.querySelector("title") ?? document.head.appendChild(document.createElement("title"));
  new MutationObserver(name).observe(titleEl, { childList: true, characterData: true, subtree: true });
  let timer = 0;
  addEventListener(
    "scroll",
    () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => patch({ y: Math.round(scrollY) }), 150);
    },
    { passive: true },
  );
  addEventListener("pagehide", () => patch({ y: Math.round(scrollY), label: labelOf(document.title), url: urlNow() }));
  addEventListener("pageshow", (e) => {
    if (!e.persisted) return;
    // Back from another page into this one, kept whole by the browser: it is on screen again.
    trail = { ...read(), at: state().wmId ?? trail.at };
    write(trail);
    closeAllLayers();
  });
  addEventListener("popstate", onPop);
}

/**
 * Opens another page in place of this one (an old address that moved, a page that only
 * redirects): this page leaves the trail, so back links on the next page skip it, as the
 * browser's Back does.
 */
export function replaceTo(url: string): void {
  const t = read();
  const i = t.places.findIndex((p) => p.id === (state().wmId ?? trail.at));
  if (i >= 0) write({ places: t.places.filter((_, j) => j !== i), at: i > 0 ? t.places[i - 1]!.id : null });
  location.replace(url);
}

/** Where this page was opened from in this tab, or null. */
export const origin = (): Place | null => cameFrom(trail);

/**
 * Where "back" goes from this page: the place it was opened from (by the browser's Back, so
 * scroll, tabs and selection come back), else `up`, the page's own way up.
 */
export function backPlace(up: { url: string; label: string }): { url: string; label: string; history: boolean } {
  return backTo(trail, up);
}

/** Goes back: to where this page was opened from, or else to `up`. */
export function goBack(up: { url: string; label: string } | string): void {
  const u = typeof up === "string" ? { url: up, label: "" } : up;
  const b = backPlace(u);
  if (b.history) history.back();
  else location.assign(b.url);
}

/**
 * A back link: "‹ <where you came from>", or "‹ <up>" when the page was opened on its own. A
 * click goes back by the browser's Back; the href is the place itself (for a new tab or a copy).
 */
export function backLink(up: { url: string; label: string }, className = "back-link"): HTMLAnchorElement {
  const b = backPlace(up);
  const a = document.createElement("a");
  a.className = className;
  a.href = b.url;
  a.textContent = `‹ ${b.label}`;
  a.setAttribute("aria-label", `Back to ${b.label}`);
  a.addEventListener("click", (e) => {
    if (!b.history || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    history.back();
  });
  return a;
}

/**
 * Puts a selection in the address without a new history step (a tab, an ask, a server, a
 * design): Back still goes to the page before, and a reload or a Back into this page finds it.
 */
export function select(url: string): void {
  if (url === urlNow()) return;
  history.replaceState(state(), "", url);
  patch({ url: urlNow() });
}

// Layers: dialogs, Present and the drawer ---------------------------------------------------
type Layer = { close: () => void; closing: boolean };
const layers: Layer[] = [];
let leaving: string | null = null;

function onPop(): void {
  const depth = state().wmLayers ?? 0;
  while (layers.length > depth) {
    const l = layers.pop()!;
    l.closing = true;
    l.close();
  }
  if (!layers.length && leaving) {
    const to = leaving;
    leaving = null;
    location.assign(to);
  }
}

function closeAllLayers(): void {
  while (layers.length) {
    const l = layers.pop()!;
    l.closing = true;
    l.close();
  }
}

/**
 * Makes something that opens over the page one history step: Back closes it. `close` closes it
 * without touching history; the returned function is for when it was closed some other way
 * (Esc, ×, a click outside), and takes the step back out.
 */
export function layer(close: () => void): () => void {
  startHistory();
  const l: Layer = { close, closing: false };
  layers.push(l);
  history.pushState({ ...state(), wmLayers: layers.length }, "");
  return () => {
    if (l.closing) return;
    const i = layers.indexOf(l);
    if (i < 0) return;
    for (const above of layers.splice(i)) above.closing = true;
    const depth = state().wmLayers ?? 0;
    if (depth > i) history.go(-(depth - i));
  };
}

/** A <dialog> opened with showModal, as a layer: Back closes it, and closing it takes the step out. */
export function backCloses(d: HTMLDialogElement): void {
  const done = layer(() => {
    if (d.open) d.close();
  });
  d.addEventListener("close", done, { once: true });
}

/**
 * A link clicked inside an open layer (the drawer's rows, a link in a dialog): the layers' steps
 * come out of history first, then the link opens, so Back from there comes to this page and not
 * to a dialog that isn't open any more.
 */
function onLinkInLayer(e: MouseEvent): void {
  if (!layers.length || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin) return;
  if (u.pathname === location.pathname && u.search === location.search && u.hash) return;
  e.preventDefault();
  leave(`${u.pathname}${u.search}${u.hash}`);
}

/** Opens a page from inside an open layer (or from anywhere): the layers' steps come out first. */
export function leave(url: string): void {
  const depth = layers.length ? (state().wmLayers ?? layers.length) : 0;
  if (!depth) return location.assign(url);
  leaving = url;
  history.go(-depth);
}
addEventListener("click", onLinkInLayer);

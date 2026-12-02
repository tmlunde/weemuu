// One history model for the whole app (step 14, "Back and navigation on par with the best"):
// the places this tab has been, in the order the browser keeps them, so a back link can go to
// where you came from (with its scroll, tab and selection) instead of a fixed page. Pure, so it
// is tested; history.ts keeps it in sessionStorage and history.state.
import { sitePath as sharedSitePath } from "@workforce/shared/site-path";

/** One page this tab has shown: the history entry's id, its address (path only) and its name. */
export interface Place {
  id: string;
  url: string;
  label: string;
  /** Where the page was scrolled to when it was left. */
  y?: number;
}

export interface Trail {
  places: Place[];
  /** The id of the entry on screen now. */
  at: string | null;
}

/** The longest address a place in the trail may have. */
const TRAIL_MAX = 4000;

/** The most places kept: older ones fall off the front. */
export const MAX_PLACES = 60;

export const emptyTrail = (): Trail => ({ places: [], at: null });

/** A trail read back from storage, or an empty one when it isn't one. */
export function parseTrail(raw: string | null): Trail {
  try {
    const v = JSON.parse(raw ?? "null") as unknown;
    if (!v || typeof v !== "object") return emptyTrail();
    const t = v as { places?: unknown; at?: unknown };
    const places = Array.isArray(t.places)
      ? t.places.filter((p): p is Place => !!p && typeof p === "object" && typeof (p as Place).id === "string" && typeof (p as Place).url === "string" && sharedSitePath((p as Place).url, TRAIL_MAX) === (p as Place).url && typeof (p as Place).label === "string").slice(-MAX_PLACES)
      : [];
    return { places, at: typeof t.at === "string" && places.some((p) => p.id === t.at) ? t.at : null };
  } catch {
    return emptyTrail();
  }
}

/**
 * A page loads. With an entry id the browser kept (Back, Forward or a reload), that entry is on
 * screen again and only its address is brought up to date. Without one it is a new step: every
 * place after the one on screen is dropped (as the browser drops its forward list) and the new
 * place goes after it.
 */
export function arrive(t: Trail, entry: { id: string | null; newId: string; url: string; label: string }): { trail: Trail; id: string } {
  if (entry.id) {
    const i = t.places.findIndex((p) => p.id === entry.id);
    if (i >= 0) {
      const places = t.places.map((p, j) => (j === i ? { ...p, url: entry.url } : p));
      return { trail: { places, at: entry.id }, id: entry.id };
    }
  }
  const cur = t.at ? t.places.findIndex((p) => p.id === t.at) : -1;
  const kept = cur >= 0 ? t.places.slice(0, cur + 1) : t.places.slice();
  const places = [...kept, { id: entry.newId, url: entry.url, label: entry.label }].slice(-MAX_PLACES);
  return { trail: { places, at: entry.newId }, id: entry.newId };
}

/** The place on screen now. */
export const here = (t: Trail): Place | null => t.places.find((p) => p.id === t.at) ?? null;

/** The place before the one on screen: where this page was opened from. */
export function cameFrom(t: Trail): Place | null {
  const i = t.places.findIndex((p) => p.id === t.at);
  return i > 0 ? t.places[i - 1]! : null;
}

/** The place on screen with new details (its name, its address after a replaceState, its scroll). */
export function update(t: Trail, patch: Partial<Omit<Place, "id">>): Trail {
  return { ...t, places: t.places.map((p) => (p.id === t.at ? { ...p, ...patch } : p)) };
}

/** A page's name for back links: its <title> without " · Weemuu" and without a record's name. */
export function labelOf(title: string): string {
  const t = title.replace(/\s*·\s*Weemuu\s*$/, "").trim();
  return t || "Weemuu";
}

/** Same page, ignoring the hash and a record's own selection: so "back to X" from X isn't offered. */
const pageOf = (url: string) => url.split("#")[0]!;

/**
 * Where a back link goes. When the page was opened from another place in this tab, it goes back
 * there (by the browser's Back, so scroll and state come back) and says its name. Otherwise it
 * goes to the page's own way up (`up`), as a new step.
 */
export function backTo(t: Trail, up: { url: string; label: string }): { url: string; label: string; history: boolean } {
  const from = cameFrom(t);
  const me = here(t);
  if (from && (!me || pageOf(from.url) !== pageOf(me.url))) return { url: from.url, label: from.label, history: true };
  return { ...up, history: false };
}

/**
 * A path on this site, for a ?next= or a back link: the shared rule (@workforce/shared/site-path),
 * checked before and after the URL parser normalises it. Anything else is null, so nothing can
 * send the owner away.
 */
export const sitePath = (raw: string | null | undefined, max?: number): string | null => sharedSitePath(raw, max);

// The team's names for Find, the composer and for drawing sent messages' names (plan "@ mentions",
// step 3): GET /api/names, read once per page with the session cookie and kept in memory
// only, never in storage. A sign-out leaves the page, and the list with it.
import { buildIndex, type NameIndex } from "@workforce/shared/names-find";
import type { Listed } from "./mention-list.ts";
import { request } from "./request.ts";

export interface NameData {
  entries: Listed[];
  byId: Map<string, Listed>;
  ix: NameIndex;
}

let loading: Promise<NameData | null> | null = null;
let current: NameData | null = null;

/** The list if it has been read, for drawing; null before or without it. */
export const currentNames = (): NameData | null => current;

const isEntry = (e: unknown): e is Listed => {
  const o = e as Record<string, unknown> | null;
  return !!o && typeof o === "object" && typeof o.id === "string" && typeof o.kind === "string" && typeof o.name === "string" && Array.isArray(o.terms) && o.terms.every((t) => typeof t === "string") && (o.groupTerms === undefined || (Array.isArray(o.groupTerms) && o.groupTerms.every((t) => typeof t === "string")));
};

/** The team's names (GET /api/names), read once per page; null when they can't be read. */
export function loadNames(): Promise<NameData | null> {
  loading ??= request("/api/names")
    .then(({ status, body }) => (status === 200 ? body : null))
    .then((b) => {
      const o = b as { entries?: unknown; keys?: unknown } | null;
      if (!o || !Array.isArray(o.entries)) return null;
      const entries = o.entries.filter(isEntry);
      const keys = Array.isArray(o.keys) ? o.keys.filter((k): k is string => typeof k === "string") : [];
      current = { entries, byId: new Map(entries.map((e) => [e.id, e])), ix: buildIndex(entries, keys) };
      return current;
    })
    .catch(() => null);
  return loading;
}

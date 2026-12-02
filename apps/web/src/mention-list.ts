// The @ list's rows (plan "@ mentions", step 3; mentions choices 1 and 2): six groups in a fixed
// order, three per group, best first, by the one ranking in @workforce/shared/names-find. Records
// come from the server by prefix (GET /api/names/records), never from the page's list. Pure; the
// composer (names-composer.ts) draws it and opens it by the shared rule (`atQuery`), so an e-mail
// address never opens it.
import { atQuery, NAME_KINDS, rankNames, type NameEntry, type NameKind } from "@workforce/shared/names-find";
import type { ListedEntry } from "./found-line.ts";

export const GROUP_LABEL: Record<NameKind, string> = {
  project: "Projects",
  repo: "Repos on GitHub",
  server: "Servers",
  weemuu: "Weemuus",
  record: "Records",
  design: "Designs",
};

export type Listed = NameEntry & Omit<ListedEntry, "kind"> & { key?: string | null; status?: string };

export interface Row {
  id: string;
  /** What goes in the text, after "@". */
  name: string;
  what: string;
}

export interface Group {
  kind: NameKind;
  label: string;
  rows: Row[];
}

function whatOf(e: Listed): string {
  switch (e.kind) {
    case "project":
      return e.canRead === false ? `project${e.key ? ` · ${e.key}` : ""} · ${e.readYes ? "no clone yet" : "no read yes"}` : `project${e.key ? ` · ${e.key}` : ""}`;
    case "repo":
      return e.picked === false ? "not connected · not shared" : "not connected";
    case "server":
      return "server";
    case "weemuu":
      return [e.role, e.status && e.status !== "live" && e.status !== "asleep" ? e.status : ""].filter(Boolean).join(" · ");
    case "design":
      return "design";
    default:
      return "";
  }
}

/** The groups for what was typed after "@", in the list's order; records as the server found them. */
export function listGroups(entries: readonly Listed[], query: string, records: readonly { name: string; title: string }[] = [], per = 3): Group[] {
  const ranked = new Map(rankNames(entries, query, per).map((g) => [g.kind, g.entries as Listed[]]));
  const recs: Row[] = records.slice(0, per).map((r) => ({ id: `record:${r.name}`, name: r.name, what: r.title }));
  return NAME_KINDS.map((kind): Group => ({
    kind,
    label: GROUP_LABEL[kind],
    rows: kind === "record" ? recs : (ranked.get(kind) ?? []).map((e) => ({ id: e.id, name: e.name, what: whatOf(e) })),
  })).filter((g) => g.rows.length > 0);
}

/** Whether the list opens at the caret, and for what; a caret right after a picked name doesn't. */
export function listQuery(text: string, caret: number, rangeEnds: readonly number[]): { start: number; query: string } | null {
  if (rangeEnds.includes(caret)) return null;
  const q = atQuery(text, caret);
  // A name doesn't end in punctuation: "@Nobody?" is a finished word, and the list stays shut.
  return q && /^[\p{L}\p{N}_./-]*$/u.test(q.query) ? q : null;
}

/** The live region's words: "3 names, Photon Scan selected". */
export function listSays(groups: readonly Group[], selected: Row | null): string {
  const n = groups.reduce((s, g) => s + g.rows.length, 0);
  if (!n) return "No names match";
  return `${n} ${n === 1 ? "name" : "names"}${selected ? `, ${selected.name} selected` : ""}`;
}

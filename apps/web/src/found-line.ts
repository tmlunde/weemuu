// The found line above the composer (plan "@ mentions", step 3; mentions choices 4, 6, 7 and 43):
// what Weemuu found in the text, 300 ms after typing stops, in the language the owner writes.
// A picked or found name gets "✓ Photon Scan"; a repo that isn't a project says "not connected";
// a common word at a sentence's start is a grey "Vista?" that goes only if tapped; two things
// of the same rank, or a near miss, ask which one. × takes a name out (it isn't sent as a name).
// Pure: the composer (mention-list.ts) draws it.
import { findNames, type NameIndex } from "@workforce/shared/names-find";
import type { Range } from "./composer-names.ts";

/** What the owner's list says about a name (GET /api/names), as far as the found line needs it. */
export interface ListedEntry {
  id: string;
  kind: "project" | "repo" | "server" | "weemuu" | "record" | "design";
  name: string;
  canRead?: boolean;
  /** project: the read yes is given (canRead false with it: Weemuu has no clone yet). */
  readYes?: boolean;
  role?: string;
  picked?: boolean;
}

export type Lang = "en" | "no";

const NORWEGIAN = /(^|[^\p{L}])(er|og|ikke|jeg|det|på|med|som|hva|kan|du|skal|vi|en|ei|et|til|fra|nede|ferdig|hvordan|har|lag|lage|prosjektet|gjør|også|må|bør)(?=$|[^\p{L}])/giu;
/** Norwegian when it has æ ø å or at least two common Norwegian words; English otherwise. */
export function langOf(text: string): Lang {
  if (/[æøåÆØÅ]/.test(text)) return "no";
  return (text.match(NORWEGIAN)?.length ?? 0) >= 2 ? "no" : "en";
}

const WORDS = {
  en: { notConnected: "not connected", noRead: "no read yes", noClone: "no clone yet", server: "server", design: "design", which: "Which one?", meant: "Did you mean", none: "no such name", found: "Names found", more: (n: number) => `+${n}`, out: (n: string) => `Take out ${n}`, use: (n: string) => `Use ${n}` },
  no: { notConnected: "ikke koblet til", noRead: "uten lesetillatelse", noClone: "ikke klonet ennå", server: "server", design: "design", which: "Hvilken?", meant: "Mente du", none: "finnes ikke", found: "Navn funnet", more: (n: number) => `+${n}`, out: (n: string) => `Ta ut ${n}`, use: (n: string) => `Bruk ${n}` },
};
export const foundWords = (lang: Lang) => WORDS[lang];

export type FoundItem =
  /** A name: picked from the list (mapped) or found as typed. */
  | { type: "name"; key: string; start: number; end: number; said: string; id: string; name: string; note: string; mapped: boolean }
  /** A common word at a sentence's start: grey, sent only once tapped. */
  | { type: "maybe"; key: string; start: number; end: number; said: string; id: string; name: string }
  /** Two of one rank fit, or a near miss: the owner picks one. */
  | { type: "which"; key: string; start: number; end: number; said: string; ask: string; choices: { id: string; name: string; note: string }[] }
  /** An @word or a GitHub link that names nothing. */
  | { type: "none"; key: string; start: number; end: number; said: string; note: string };

function noteOf(e: ListedEntry | undefined, lang: Lang): string {
  const w = WORDS[lang];
  if (!e) return "";
  if (e.kind === "repo") return w.notConnected;
  if (e.kind === "project") return e.canRead === false ? (e.readYes ? w.noClone : w.noRead) : "";
  if (e.kind === "weemuu") return e.role ?? "";
  if (e.kind === "server") return w.server;
  if (e.kind === "design") return w.design;
  return "";
}

const recordName = (id: string) => id.slice("record:".length);

/**
 * The found line's items for the text, best first by place. `ranges` are the picked names;
 * `removed` the ids the owner took out with ×; `dismissed` the keys of questions waved away.
 */
export function foundItems(text: string, ix: NameIndex, byId: ReadonlyMap<string, ListedEntry>, ranges: readonly Range[], removed: ReadonlySet<string>, dismissed: ReadonlySet<string> = new Set(), lang: Lang = langOf(text)): FoundItem[] {
  const w = WORDS[lang];
  const nameOf = (id: string) => (id.startsWith("record:") ? recordName(id) : (byId.get(id)?.name ?? id));
  const out: FoundItem[] = [];
  for (const r of ranges) {
    if (removed.has(r.id)) continue;
    out.push({ type: "name", key: `id:${r.id}`, start: r.start, end: r.end, said: r.said, id: r.id, name: nameOf(r.id), note: noteOf(byId.get(r.id), lang), mapped: true });
  }
  for (const f of findNames(text, ix, { skip: ranges })) {
    const key = `at:${f.said.toLowerCase()}`;
    if (f.type === "unknown") {
      if (!dismissed.has(key)) out.push({ type: "none", key, start: f.start, end: f.end, said: f.said, note: w.none });
      continue;
    }
    const ids = f.ids.filter((id) => id.startsWith("record:") || byId.has(id));
    if (!ids.length) continue;
    if (f.type === "maybe") {
      if (ids.length === 1 && !removed.has(ids[0]!) && !dismissed.has(key)) out.push({ type: "maybe", key, start: f.start, end: f.end, said: f.said, id: ids[0]!, name: nameOf(ids[0]!) });
      continue;
    }
    if (f.type === "name" && ids.length === 1) {
      if (!removed.has(ids[0]!)) out.push({ type: "name", key: `id:${ids[0]}`, start: f.start, end: f.end, said: f.said, id: ids[0]!, name: nameOf(ids[0]!), note: noteOf(byId.get(ids[0]!), lang), mapped: false });
      continue;
    }
    if (dismissed.has(key)) continue;
    const choices = ids.slice(0, 3).map((id) => ({ id, name: nameOf(id), note: noteOf(byId.get(id), lang) }));
    out.push({ type: "which", key, start: f.start, end: f.end, said: f.said, ask: f.type === "guess" ? `${w.meant}` : w.which, choices });
  }
  // One row per name: a name typed twice shows once.
  const seen = new Set<string>();
  return out
    .sort((a, b) => a.start - b.start)
    .filter((i) => {
      if (seen.has(i.key)) return false;
      seen.add(i.key);
      return true;
    });
}

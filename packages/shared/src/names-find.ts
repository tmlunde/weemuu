// Names in text (plan "@ mentions", step 1; mentions choices 1, 2, 7, 18, 21, 43): one pure
// matcher for the browser's found line and the server's check on send, so the two can't drift.
// The server's check is the one that counts (apps/crew-server/src/names/check.ts): it resolves
// every id again from the database and trusts nothing the browser mapped.
//
// Nothing here reads the network or the clock. The list it matches against is the company's
// (names/list.ts on the server, GET /api/names/list in the browser).
import { COMMON_WORDS } from "./common-words.ts";

export { COMMON_WORDS };

/** The six groups of the @ list, in the order it shows them. */
export const NAME_KINDS = ["project", "repo", "server", "weemuu", "record", "design"] as const;
export type NameKind = (typeof NAME_KINDS)[number];

/**
 * One thing a name can stand for. `id` is `<kind>:<id>` (project:photon-scan, repo:example-org/photon-camera,
 * server:<uuid>, weemuu:<agent id>, record:PHO-12, design:<uuid>). `terms` are what the owner may
 * type for it: the name, repo names (owner/repo and repo), a group's name.
 */
export interface NameEntry {
  id: string;
  kind: NameKind;
  name: string;
  terms: string[];
  /** A project's key (PHO): it matches as typed in capitals, and its records are names. */
  key?: string | null;
  /**
   * Terms that stand for it only when nothing else does: the name of the group (brand) a project
   * is in. A project or a repo named that wins over a group; see `findNames`.
   */
  groupTerms?: string[];
}

/** Folds for matching, both ways: NFKC, lower case, æ→ae, ø→o, å→a and other marks dropped. */
export function fold(s: string): string {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/æ/g, "ae")
    .replace(/ø/g, "o")
    .replace(/’/g, "'")
    .normalize("NFD")
    .replace(/\p{M}+/gu, "");
}

/** A word: letters and digits, joined by single - _ . or /, with an 's after it. */
const WORD = /[\p{L}\p{N}]+(?:[-_./][\p{L}\p{N}]+)*(?:['’][sS](?![\p{L}\p{N}]))?/gu;
/** PHO-12, PHO-12.2, PHO-21.d1 (server names/names.ts NAME). */
const RECORD = /^([A-Za-z][A-Za-z0-9]{1,4})-(\d{1,6})(?:\.([dD]?)(\d{1,2}))?$/;
const URL_RE = /https?:\/\/[^\s<>()"']+/g;
const GITHUB = /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:\/(pull|issues)\/(\d{1,7}))?(?:[/?#].*)?$/;
/** An e-mail address: its @ never opens the list, and no name is found inside it. */
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+/gu;
const PROJECT_WORDS = new Set(["project", "prosjekt", "prosjektet", "repo", "repoet"]);
const MAX_WORDS = 6;

interface Token {
  start: number;
  end: number;
  raw: string;
  folded: string;
}

function tokens(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(WORD)) out.push({ start: m.index, end: m.index + m[0].length, raw: m[0], folded: fold(m[0]) });
  return out;
}

/** A term as the index keeps it: folded words joined by one space. */
const termKey = (s: string) =>
  tokens(s)
    .map((t) => t.folded.replace(/'s$/, ""))
    .join(" ");

/** A term's keys: example-org/photon-camera is also photon-camera, and both are also "photon camera". */
function variants(t: string): string[] {
  const k = termKey(t);
  const out = new Set([k]);
  if (k.includes("/")) out.add(k.slice(k.lastIndexOf("/") + 1));
  for (const x of [...out]) if (/[-_]/.test(x)) out.add(termKey(x.replace(/[-_]+/g, " ")));
  return [...out].filter(Boolean);
}

/** Norwegian and English endings, tried on a name's last word: Scan-prosjektet, Duunis, Scan's, prosjektene. */
function endings(w: string): { word: string; prosjekt: boolean }[] {
  const out = [{ word: w, prosjekt: false }];
  const add = (x: string, prosjekt = false) => {
    if (x.length >= 2 && !out.some((o) => o.word === x)) out.push({ word: x, prosjekt });
  };
  if (w.endsWith("-prosjektet")) add(w.slice(0, -"-prosjektet".length), true);
  if (w.endsWith("-prosjekt")) add(w.slice(0, -"-prosjekt".length), true);
  if (w.endsWith("'s")) add(w.slice(0, -2));
  for (const e of ["-ene", "-en", "-et", "-s", "ene", "en", "et", "s"]) if (w.endsWith(e) && w.length - e.length >= 3) add(w.slice(0, -e.length));
  return out;
}

/** A one-word name that is also a common word (Map, Hav, web, Vista). */
export function isCommonWord(term: string): boolean {
  const k = termKey(term);
  if (!k || k.includes(" ")) return false;
  return endings(k).some((e) => COMMON_WORDS.has(e.word));
}

export interface NameIndex {
  byId: Map<string, NameEntry>;
  /** term key → entry ids */
  terms: Map<string, string[]>;
  /** group term key → entry ids: looked up only when `terms` has nothing for the key */
  weak: Map<string, string[]>;
  /** project keys in capitals → the project's id */
  projectKeys: Map<string, string>;
  /** Keys in use (projects' and WEE): records are names only with these. */
  keys: Set<string>;
  /** trigram → one-word term keys, for did you mean */
  grams: Map<string, Set<string>>;
  maxWords: number;
}

const trigrams = (s: string) => {
  const p = ` ${s} `;
  const out = new Set<string>();
  for (let i = 0; i + 3 <= p.length; i++) out.add(p.slice(i, i + 3));
  return out;
};

/** Builds the index once per list; matching is then lookups only. */
export function buildIndex(entries: readonly NameEntry[], keys: readonly string[] = []): NameIndex {
  const ix: NameIndex = { byId: new Map(), terms: new Map(), weak: new Map(), projectKeys: new Map(), keys: new Set(keys.map((k) => k.toUpperCase())), grams: new Map(), maxWords: 1 };
  const put = (k: string, id: string, into = ix.terms) => {
    if (!k) return;
    const list = into.get(k);
    if (!list) into.set(k, [id]);
    else if (!list.includes(id)) list.push(id);
    const n = k.split(" ").length;
    if (n > ix.maxWords) ix.maxWords = Math.min(n, MAX_WORDS);
    if (n === 1 && k.length >= 4)
      for (const g of trigrams(k)) {
        const s = ix.grams.get(g) ?? new Set<string>();
        s.add(k);
        ix.grams.set(g, s);
      }
  };
  for (const e of entries) {
    ix.byId.set(e.id, e);
    for (const t of [e.name, ...e.terms]) for (const k of variants(t)) put(k, e.id);
    for (const t of e.groupTerms ?? []) for (const k of variants(t)) put(k, e.id, ix.weak);
    if (e.kind === "project" && e.key) {
      ix.projectKeys.set(e.key.toUpperCase(), e.id);
      ix.keys.add(e.key.toUpperCase());
    }
  }
  return ix;
}

/**
 * What the matcher found at one place in the text:
 * - `name`: one or more ids (more than one: the owner has to say which, as did you mean);
 * - `maybe`: a common word at a sentence's start (grey "Vista?"), sent only if tapped;
 * - `guess`: a name-like word that matches nothing exactly, with up to 3 near names;
 * - `unknown`: an @word or a GitHub link that matches nothing (no such name).
 */
export type Found =
  | { type: "name"; start: number; end: number; said: string; ids: string[]; repo?: string; ref?: { kind: "pull" | "issue"; number: number } }
  | { type: "maybe"; start: number; end: number; said: string; ids: string[] }
  | { type: "guess"; start: number; end: number; said: string; ids: string[] }
  | { type: "unknown"; start: number; end: number; said: string; repo?: string };

export interface FindOptions {
  /** Ranges already mapped by the composer: nothing is found inside them. */
  skip?: readonly { start: number; end: number }[];
}

function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length]!;
}

/** Up to 3 entries whose one-word terms are within 2 edits of a word of 5 letters or more. */
export function suggest(ix: NameIndex, word: string): string[] {
  const w = fold(word).replace(/'s$/, "");
  if (w.length < 5) return [];
  const seen = new Map<string, number>();
  for (const g of trigrams(w)) for (const t of ix.grams.get(g) ?? []) if (!seen.has(t)) seen.set(t, editDistance(w, t, 2));
  const close = [...seen].filter(([, d]) => d >= 1 && d <= 2).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
  const ids: string[] = [];
  for (const [t] of close) for (const id of [...(ix.terms.get(t) ?? []), ...(ix.weak.get(t) ?? [])]) if (!ids.includes(id) && ids.length < 3) ids.push(id);
  return ids;
}

/**
 * When one word names several things (28 Nov, live: photon-camera is a group, a project in it and
 * that project's repo): a project wins over a repo it owns, and a project or a repo wins over a
 * group (a group's terms are only looked up when nothing else has the word). Only two things of
 * the same rank are left for the owner to choose between ("Which one?").
 */
function preferred(ix: NameIndex, ids: string[]): string[] {
  const owned = new Set<string>();
  for (const id of ids) {
    const e = ix.byId.get(id);
    if (e?.kind === "project") for (const t of e.terms) if (t.includes("/")) owned.add(fold(t));
  }
  if (!owned.size) return ids;
  const out = ids.filter((id) => {
    const e = ix.byId.get(id);
    return !(e?.kind === "repo" && e.terms.some((t) => owned.has(fold(t))));
  });
  return out.length ? out : ids;
}

const isUpper = (c: string | undefined) => !!c && c !== c.toLowerCase() && c === c.toUpperCase();

/** Finds names in plain text (mentions choices 1, 7, 18, 43). */
export function findNames(text: string, ix: NameIndex, o: FindOptions = {}): Found[] {
  const out: Found[] = [];
  const masked: { start: number; end: number }[] = [...(o.skip ?? [])];
  const inMask = (s: number, e: number) => masked.some((m) => s < m.end && e > m.start);

  // GitHub links name their repo (and its pull request or issue); other links are left alone.
  for (const m of text.matchAll(URL_RE)) {
    const url = m[0].replace(/[.,;:!?]+$/, "");
    const span = { start: m.index, end: m.index + url.length };
    if (inMask(span.start, span.end)) continue;
    masked.push(span);
    const g = GITHUB.exec(url);
    if (!g) continue;
    const full = `${g[1]}/${g[2]}`;
    const ids = ix.terms.get(termKey(full)) ?? [];
    const ref = g[3] ? { kind: g[3] === "pull" ? ("pull" as const) : ("issue" as const), number: Number(g[4]) } : undefined;
    if (ids.length) out.push({ type: "name", ...span, said: url, repo: full, ids: [...ids], ...(ref ? { ref } : {}) });
    else out.push({ type: "unknown", ...span, said: url, repo: full });
  }
  for (const m of text.matchAll(EMAIL)) {
    const at = m[0].indexOf("@");
    if (at > 0) masked.push({ start: m.index, end: m.index + m[0].length });
  }

  const toks = tokens(text).filter((t) => !inMask(t.start, t.end));
  // A word repeated in a long message is guessed once.
  const guesses = new Map<string, string[]>();
  const atOf = (t: Token) => t.start > 0 && text[t.start - 1] === "@" && (t.start === 1 || /[\s(]/.test(text[t.start - 2]!));
  const sentenceStart = (t: Token) => {
    let i = t.start - 1;
    while (i >= 0 && /[\s@"'“«(\-–—*>]/.test(text[i]!)) i--;
    return i < 0 || /[.!?:\n]/.test(text[i]!);
  };
  const joined = (a: Token, b: Token) => /^[ \t]+$/.test(text.slice(a.end, b.start));

  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!;
    const at = atOf(t);
    const start = at ? t.start - 1 : t.start;
    const r = RECORD.exec(t.raw.replace(/['’]s$/i, ""));
    if (r) {
      const key = r[1]!.toUpperCase();
      if (ix.keys.has(key)) {
        const name = `${key}-${r[2]}${r[4] ? `.${r[3] ? "d" : ""}${r[4]}` : ""}`;
        out.push({ type: "name", start, end: t.end, said: text.slice(start, t.end), ids: [`record:${name}`] });
        continue;
      }
    }
    if (ix.projectKeys.has(t.raw) && t.raw === t.raw.toUpperCase()) {
      out.push({ type: "name", start, end: t.end, said: text.slice(start, t.end), ids: [ix.projectKeys.get(t.raw)!] });
      continue;
    }
    let hit: { n: number; ids: string[]; prosjekt: boolean; key: string } | null = null;
    for (let n = Math.min(ix.maxWords, toks.length - i); n >= 1 && !hit; n--) {
      const run = toks.slice(i, i + n);
      if (run.some((x, k) => k > 0 && !joined(run[k - 1]!, x))) continue;
      const head = run.slice(0, -1).map((x) => x.folded);
      for (const e of endings(run[n - 1]!.folded)) {
        const key = [...head, e.word].join(" ");
        const ids = ix.terms.has(key) ? preferred(ix, ix.terms.get(key)!) : ix.weak.get(key);
        if (ids) {
          hit = { n, ids, prosjekt: e.prosjekt, key };
          break;
        }
      }
    }
    if (hit) {
      const last = toks[i + hit.n - 1]!;
      const said = text.slice(start, last.end);
      // A common one-word name, or a design's title (Camera icons), needs @, "project" or a capital.
      const cautious = (hit.n === 1 && !hit.key.includes("-") && isCommonWord(hit.key)) || hit.ids.every((id) => ix.byId.get(id)?.kind === "design");
      if (cautious) {
        const prev = toks[i - 1];
        const afterProject = !!prev && joined(prev, t) && PROJECT_WORDS.has(prev.folded);
        if (at || afterProject || hit.prosjekt) out.push({ type: "name", start, end: last.end, said, ids: [...hit.ids] });
        else if (isUpper(t.raw[0]) && !sentenceStart(t)) out.push({ type: "name", start, end: last.end, said, ids: [...hit.ids] });
        else if (isUpper(t.raw[0])) out.push({ type: "maybe", start, end: last.end, said, ids: [...hit.ids] });
      } else out.push({ type: "name", start, end: last.end, said, ids: [...hit.ids] });
      i += hit.n - 1;
      continue;
    }
    // Did you mean: only a name-like word (a hyphen, a digit, a capital mid-sentence) or an @word.
    const nameLike = at || /[-\d]/.test(t.raw) || (isUpper(t.raw[0]) && !sentenceStart(t));
    if (!nameLike) continue;
    const folded = t.folded;
    let ids = guesses.get(folded);
    if (!ids) guesses.set(folded, (ids = suggest(ix, t.raw)));
    if (ids.length) out.push({ type: "guess", start, end: t.end, said: text.slice(start, t.end), ids });
    else if (at) out.push({ type: "unknown", start, end: t.end, said: text.slice(start, t.end) });
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * The @ word the caret is in, if the list should open: "@" at the start or after a space or "(",
 * never inside an e-mail address (ada@photon.example).
 */
export function atQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf("@");
  if (at < 0) return null;
  if (at > 0 && !/[\s(]/.test(before[at - 1]!)) return null;
  const query = before.slice(at + 1);
  if (query.length > 40 || /\s/.test(query)) return null;
  return { start: at, query };
}

const subsequence = (q: string, s: string) => {
  let i = 0;
  for (const c of s) if (c === q[i]) i++;
  return i === q.length;
};

/** How well an entry fits what was typed after @: 0 starts it, 1 starts a word or its key, 2 letters in order, 3 its group's name. */
export function rank(e: NameEntry, query: string): number | null {
  const q = fold(query);
  if (!q) return 0;
  let best: number | null = null;
  for (const t of [e.name, ...e.terms]) {
    const f = fold(t);
    const s = f.startsWith(q) ? 0 : f.split(/[\s\-_/.]+/).some((w) => w.startsWith(q)) ? 1 : subsequence(q, f) ? 2 : null;
    if (s !== null && (best === null || s < best)) best = s;
  }
  if (e.key && fold(e.key).startsWith(q) && (best === null || best > 1)) best = 1;
  // A group's name fits its projects only after their own names, keys and repos.
  if (best === null) for (const t of e.groupTerms ?? []) if (fold(t).startsWith(q) || subsequence(q, fold(t))) best = 3;
  return best;
}

/** The @ list: per group, the best `per` entries, best first (mentions choice 2). */
export function rankNames(entries: readonly NameEntry[], query: string, per = 3): { kind: NameKind; entries: NameEntry[] }[] {
  const scored = entries.map((e) => ({ e, s: rank(e, query) })).filter((x): x is { e: NameEntry; s: number } => x.s !== null);
  return NAME_KINDS.map((kind) => ({
    kind,
    entries: scored
      .filter((x) => x.e.kind === kind)
      .sort((a, b) => a.s - b.s || a.e.name.length - b.e.name.length || a.e.name.localeCompare(b.e.name))
      .slice(0, per)
      .map((x) => x.e),
  })).filter((g) => g.entries.length > 0);
}

/** Whether a range of the text still holds a name of this entry (the server's check of a mapped range). */
export function holdsName(said: string, e: NameEntry): boolean {
  const k = termKey(said.replace(/^@/, ""));
  if (!k) return false;
  if (e.kind === "record") return k === termKey(e.name);
  const all = new Set<string>([e.name, ...e.terms, ...(e.groupTerms ?? [])].flatMap(variants));
  if (e.key) all.add(fold(e.key));
  const words = k.split(" ");
  const head = words.slice(0, -1);
  return endings(words[words.length - 1]!).some((x) => all.has([...head, x.word].join(" ")));
}

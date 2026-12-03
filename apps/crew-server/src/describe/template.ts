// A project's description: the fixed template, the prompt and the strict read of the model's answer. Pure.
//
// The model writes only the words: what it is, who it helps, how it works (three steps at most),
// a plain line for each part it was shown, and up to three hard words explained. Where it lives
// and its parts (servers, web addresses, repos, API docs, database tables) come from the facts
// Weemuu gathered (facts.ts), so every link on the page is one Weemuu saw, never one the model
// wrote. An answer that leaves the template, runs long, or carries a link is refused, not trimmed.

/** What Weemuu knows about a project without any agent run; every id is one the model may name. */
export interface Facts {
  project: { id: string; name: string; about: string | null; brand: string | null };
  /** The repo's README opening (or, with none, its home page's title, headings and first words),
   *  only with the project's read yes; never shown on the page. */
  readme: string | null;
  /** How it runs, from Made of (lean/architecture-note.ts architectureSummary): where it is
   *  published, the outside services, the owner's own note and the keeper's explanation. */
  howItRuns?: string | null;
  repos: { id: string; repo: string; url: string; branch: string | null }[];
  servers: { id: string; label: string; runs: string[] }[];
  sites: { id: string; url: string }[];
  /** The architecture read's parts: services, sites and packages, as the view shows them. */
  parts: { kind: string; title: string; about: string | null }[];
  apis: { id: string; title: string; repo: string; file: string; docs: { url: string; from: "spec" | "code" } | null; docsPath: string | null }[];
  databases: { id: string; kind: string | null; repo: string; file: string; url: string | null; tables: { name: string; columns: string[] }[] }[];
  /** The architecture read it comes from: when, and how many repo files it read. */
  read: { at: string | null; files: number };
}

/** The words the model writes. `parts` keys are fact ids (r1, s1, w1, a1, d1). */
export interface DescriptionText {
  what: string;
  who: string;
  how: string[];
  parts: Record<string, string>;
  words: { word: string; means: string }[];
}

export const LIMITS = { what: 220, who: 160, step: 110, steps: 3, part: 100, words: 3, word: 30, means: 110, sentenceWords: 22 } as const;
export const NOT_FOUND = "Not found yet.";

export const SYSTEM = `You are the Tech Lead of the owner's software company. Describe one project so a
7-year-old understands it. You get JSON facts Weemuu read from the project's repos and servers.
Use only those facts. "howItRuns" says where it is published and, in the owner's own words, how it
runs: the owner's words are true. Never guess: if the facts can't tell you something, write "${NOT_FOUND}".
Plain short words. Short sentences (at most ${LIMITS.sentenceWords} words). No links, no markdown,
no code, no file names unless a fact names it. A hard word (API, database, server) is fine only if
you explain it in "words".
Answer with one JSON object only, no prose around it:
{"what": "<what it is: one or two short sentences, at most ${LIMITS.what} characters>",
 "who": "<who it helps: one short sentence, at most ${LIMITS.who} characters>",
 "how": ["<step 1>", "<step 2>", "<step 3>"],
 "parts": {"<fact id>": "<what that part does, one short sentence>"},
 "words": [{"word": "<a hard word you used>", "means": "<what it means, plainly>"}]}
"how" has 1 to ${LIMITS.steps} steps, each at most ${LIMITS.step} characters. "parts" may name only ids from the facts
(repos r…, servers s…, web addresses w…, APIs a…, databases d…), each line at most ${LIMITS.part} characters.
"words" has 0 to ${LIMITS.words} entries.`;

/** The facts as the model reads them: ids and words only, nothing it doesn't need. */
export function promptInput(f: Facts): string {
  return JSON.stringify({
    project: { name: f.project.name, about: f.project.about, mainProject: f.project.brand },
    readme: f.readme,
    howItRuns: f.howItRuns ?? null,
    repos: f.repos.map((r) => ({ id: r.id, repo: r.repo })),
    servers: f.servers.map((s) => ({ id: s.id, label: s.label, runs: s.runs })),
    webAddresses: f.sites.map((s) => ({ id: s.id, url: s.url })),
    parts: f.parts,
    apis: f.apis.map((a) => ({ id: a.id, title: a.title, repo: a.repo, docs: a.docs ? "found" : a.docsPath ? `at ${a.docsPath} on its web address` : "none found" })),
    databases: f.databases.map((d) => ({ id: d.id, kind: d.kind, repo: d.repo, tables: d.tables.map((t) => t.name) })),
  });
}

/** The JSON object in the model's text: bare, or in one fenced block. */
export function jsonOf(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1];
  const t = fenced ?? text;
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(t.slice(a, b + 1));
  } catch {
    return null;
  }
}

/** The ids the model may name in `parts`. */
export const factIds = (f: Facts): Set<string> => new Set([...f.repos, ...f.servers, ...f.sites, ...f.apis, ...f.databases].map((x) => x.id));

const KEYS = ["what", "who", "how", "parts", "words"];

/**
 * The model's answer, kept only when it follows the template: every field there and nothing
 * else, each line plain (no link, markdown or line break), within its length, sentences short,
 * and parts naming only the facts' ids. Returns why when it doesn't, for the log.
 */
export function readDescription(raw: unknown, facts: Facts): { ok: true; text: DescriptionText } | { ok: false; why: string } {
  const no = (why: string) => ({ ok: false as const, why });
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return no("not a JSON object");
  const o = raw as Record<string, unknown>;
  const extra = Object.keys(o).filter((k) => !KEYS.includes(k));
  if (extra.length) return no(`fields outside the template: ${extra.slice(0, 3).join(", ")}`);
  const line = (v: unknown, max: number, what: string): string | { why: string } => {
    if (typeof v !== "string") return { why: `${what} is missing` };
    const t = v.trim();
    if (!t) return { why: `${what} is empty` };
    if (t.length > max) return { why: `${what} is too long (${t.length} > ${max})` };
    if (/[\n\r<>`*#|[\]]/.test(t)) return { why: `${what} has markdown or a line break` };
    // A name like earnest.io is fine; an address to click is the page's, from the facts.
    if (/https?:\/\/|\bwww\./i.test(t)) return { why: `${what} has a link` };
    const long = t.split(/(?<=[.!?])\s+/).find((s) => s.split(/\s+/).filter(Boolean).length > LIMITS.sentenceWords);
    if (long) return { why: `${what} has a sentence over ${LIMITS.sentenceWords} words` };
    return t;
  };
  const what = line(o.what, LIMITS.what, "what");
  if (typeof what !== "string") return no(what.why);
  if (what.split(/(?<=[.!?])\s+/).filter(Boolean).length > 2) return no("what is more than two sentences");
  const who = line(o.who, LIMITS.who, "who");
  if (typeof who !== "string") return no(who.why);
  if (!Array.isArray(o.how) || o.how.length < 1 || o.how.length > LIMITS.steps) return no(`how needs 1 to ${LIMITS.steps} steps`);
  const how: string[] = [];
  for (const [i, s] of o.how.entries()) {
    const t = line(s, LIMITS.step, `step ${i + 1}`);
    if (typeof t !== "string") return no(t.why);
    how.push(t);
  }
  if (!o.parts || typeof o.parts !== "object" || Array.isArray(o.parts)) return no("parts is not an object");
  const ids = factIds(facts);
  const parts: Record<string, string> = {};
  for (const [k, v] of Object.entries(o.parts as Record<string, unknown>)) {
    if (!ids.has(k)) return no(`parts names ${k.slice(0, 20)}, which isn't in the facts`);
    const t = line(v, LIMITS.part, `part ${k}`);
    if (typeof t !== "string") return no(t.why);
    parts[k] = t;
  }
  if (!Array.isArray(o.words) || o.words.length > LIMITS.words) return no(`words needs 0 to ${LIMITS.words} entries`);
  const words: DescriptionText["words"] = [];
  for (const w of o.words) {
    const e = w && typeof w === "object" && !Array.isArray(w) ? (w as Record<string, unknown>) : null;
    if (!e || Object.keys(e).some((k) => k !== "word" && k !== "means")) return no("a word isn't {word, means}");
    const word = line(e.word, LIMITS.word, "a word");
    if (typeof word !== "string") return no(word.why);
    const means = line(e.means, LIMITS.means, `what ${word} means`);
    if (typeof means !== "string") return no(means.why);
    words.push({ word, means });
  }
  return { ok: true, text: { what, who, how, parts, words } };
}

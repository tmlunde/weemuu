// Show (plan "One window", 4; review 2 "show"): a project as four slides for a tech review, read
// inside Weemuu. Every number comes from Weemuu's own records (GET /api/projects/:id/show: the
// project and its status); nothing is made up. What only the owner can say (what the project is)
// is not a placeholder on a slide: the Tech Lead asks it once, above the deck, unless his written
// description already says it. Pure, so it is tested; show.ts puts it on the page with textContent only.
import { dayText, viewName, type ProjectDetail } from "./projects-view.ts";

/** What the slides read of a project (GET /api/projects/:id/show's project). */
export type ShowProject = Pick<ProjectDetail, "id" | "name" | "about" | "team" | "views" | "example">;

/** What Weemuu's example project is, said once under Show's title; null for the owner's own projects. */
export function exampleNote(p: Pick<ShowProject, "id" | "example">): { text: string; link: { label: string; href: string } } | null {
  if (!p.example) return null;
  return {
    text: "An example Weemuu made to show how a project is set up: a plain description, a design library with the Weemuus, and one done task with its plan, steps and thread on Work. It has no repo, so nothing here runs or reads anything.",
    link: { label: "Open its design library", href: `/project.html?id=${encodeURIComponent(p.id)}&view=designs` },
  };
}
import type { ProjectStatus } from "./status-line.ts";

export interface Slide {
  kicker: string;
  big: string;
  text: string;
  /** Short lines under the text, when the slide lists things. */
  lines: string[];
  /** What the slide is missing that only the owner can say; the page asks it as a question. */
  gap?: "about";
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** `described`: the Tech Lead's "What it is", for slide 1 when the owner hasn't said it. */
export function slides(p: ShowProject, s: ProjectStatus | null, described: string | null = null): Slide[] {
  const team = p.team.map((m) => (m.role ? `${m.name}, ${m.role}` : m.name));
  const made = p.views.map((v) => `${viewName(v.kind)}: ${plural(v.counts.real, "real one", "real ones")}${v.counts.progress ? `, ${v.counts.progress} in progress` : ""}`);
  const events = s?.events ?? [];
  const count = (kind: string) => events.filter((e) => e.kind === kind).length;
  const week = [
    count("started") ? plural(count("started"), "task started", "tasks started") : "",
    count("handed_in") ? plural(count("handed_in"), "task handed in", "tasks handed in") : "",
    count("plan_done") ? plural(count("plan_done"), "plan done", "plans done") : "",
    s?.month ? `${s.month.runs} of ${s.month.limit} runs this month, across the team` : "",
  ].filter(Boolean);
  return [
    p.about?.trim()
      ? { kicker: "What it is", big: p.name, text: p.about.trim(), lines: [] }
      : described?.trim()
        ? { kicker: "What it is", big: p.name, text: described.trim(), lines: [] }
        : { kicker: "What it is", big: p.name, text: "", lines: [], gap: "about" },
    {
      kicker: "Who builds it",
      big: team.length ? plural(team.length, "Weemuu", "Weemuus") : "No team yet",
      text: "Every change starts as a plan the owner says yes to. The team works on branches in a sandbox, never on a server and never with keys. Each step is logged, and only the owner merges.",
      lines: team,
    },
    {
      kicker: "How it fits together",
      big: made.length ? plural(p.views.length, "view", "views") : "Nothing drawn yet",
      text: made.length ? "Designs, architecture and data are kept by the team and read from the repos, so they stay current." : "Designs, the architecture and data show here once the team adds them.",
      lines: made,
    },
    {
      kicker: "The last 7 days",
      big: events.length ? plural(events.length, "thing happened", "things happened") : "A quiet week",
      text: s?.lastDone ? `Last done: ${s.lastDone.title}.` : "Nothing finished here yet.",
      lines: week,
    },
  ];
}

/** The one question before the review, when a slide has a gap: who asks, and what. */
export function gapQuestion(p: ShowProject, deck: Slide[]): { asker: { id: string; name: string; role: string | null } | null; title: string; text: string; placeholder: string; slide: number } | null {
  const at = deck.findIndex((d) => d.gap === "about");
  if (at < 0) return null;
  const asker = p.team.find((m) => m.role === "Tech Lead") ?? p.team[0] ?? null;
  return {
    asker,
    title: "One thing before the review",
    text: `What is ${p.name}, in a sentence or two? Slide ${at + 1} needs it.`,
    placeholder: "For example: scans old prints and turns them into albums a family can share",
    slide: at,
  };
}

/** "3 / 4": where Present is, in its corner. */
export const counterText = (i: number, n: number) => `${i + 1} / ${n}`;

/** What a key does in Present: move, leave, or nothing. Esc is the dialog's own. */
export function presentKey(key: string): 1 | -1 | 0 {
  if (key === "ArrowRight" || key === "ArrowDown" || key === "PageDown" || key === " ") return 1;
  if (key === "ArrowLeft" || key === "ArrowUp" || key === "PageUp") return -1;
  return 0;
}

/** Show's own page, for a project. */
export const showHref = (projectId: string) => `/show.html?id=${encodeURIComponent(projectId)}`;

// ---- The description: written by the Tech Lead from facts Weemuu read --------
// Mirrors crew-server's describe/service.ts DescriptionState (types aren't shared). The words are
// the model's; every link is from the facts Weemuu gathered, and only https ones are links.

export interface DescriptionText {
  what: string;
  who: string;
  how: string[];
  parts: Record<string, string>;
  words: { word: string; means: string }[];
}
export interface DescriptionFacts {
  repos: { id: string; repo: string; url: string }[];
  servers: { id: string; label: string; runs: string[] }[];
  sites: { id: string; url: string }[];
  apis: { id: string; title: string; docs: { url: string; from: "spec" | "code" } | null; docsPath: string | null }[];
  databases: { id: string; kind: string | null; url: string | null; tables: { name: string; columns: string[] }[] }[];
}
export interface Description {
  text: DescriptionText;
  facts: DescriptionFacts;
  writtenAt: string;
  readAt: string | null;
  writer: { id: string; name: string };
}
export interface DescriptionState {
  description: Description | null;
  writing: boolean;
  error: string | null;
  writer: { id: string; name: string } | null;
  off: "no_lead" | "chats_off" | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const arrOf = <T>(v: unknown, f: (x: unknown) => x is T): v is T[] => Array.isArray(v) && v.every(f);
const isWho = (v: unknown): v is { id: string; name: string } => isObj(v) && isStr(v.id) && isStr(v.name);

function isText(v: unknown): v is DescriptionText {
  return isObj(v) && isStr(v.what) && isStr(v.who) && arrOf(v.how, isStr) && isObj(v.parts) && Object.values(v.parts).every(isStr) && arrOf(v.words, (w): w is { word: string; means: string } => isObj(w) && isStr(w.word) && isStr(w.means));
}
function isFacts(v: unknown): v is DescriptionFacts {
  if (!isObj(v)) return false;
  const idd = (x: unknown): x is Record<string, unknown> => isObj(x) && isStr(x.id);
  return (
    arrOf(v.repos, (r): r is DescriptionFacts["repos"][number] => idd(r) && isStr(r.repo) && isStr(r.url)) &&
    arrOf(v.servers, (s): s is DescriptionFacts["servers"][number] => idd(s) && isStr(s.label) && arrOf(s.runs, isStr)) &&
    arrOf(v.sites, (s): s is DescriptionFacts["sites"][number] => idd(s) && isStr(s.url)) &&
    arrOf(v.apis, (a): a is DescriptionFacts["apis"][number] => idd(a) && isStr(a.title) && (a.docs === null || (isObj(a.docs) && isStr(a.docs.url))) && (a.docsPath === null || isStr(a.docsPath))) &&
    arrOf(v.databases, (d): d is DescriptionFacts["databases"][number] => idd(d) && (d.kind === null || isStr(d.kind)) && (d.url === null || isStr(d.url)) && arrOf(d.tables, (t): t is { name: string; columns: string[] } => isObj(t) && isStr(t.name) && arrOf(t.columns, isStr)))
  );
}

export function isDescriptionState(v: unknown): v is DescriptionState {
  if (!isObj(v) || typeof v.writing !== "boolean" || !(v.error === null || isStr(v.error)) || !(v.writer === null || isWho(v.writer)) || !(v.off === null || v.off === "no_lead" || v.off === "chats_off")) return false;
  const d = v.description;
  return d === null || (isObj(d) && isText(d.text) && isFacts(d.facts) && isStr(d.writtenAt) && (d.readAt === null || isStr(d.readAt)) && isWho(d.writer));
}

/** A link only when it's https; anything else shows as text. */
export const safeHref = (url: string | null | undefined): string | null => (url && /^https:\/\/[^\s"'<>]+$/.test(url) ? url : null);
const host = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");

export interface DescLine {
  /** The thing itself: a repo, a server, an address, an API, a database. */
  label: string;
  href: string | null;
  /** What it is or does, plainly. */
  note: string | null;
  /** A second link (an API's docs, a database's tables), or a plain "not found" line. */
  extra: { text: string; href: string | null } | null;
  /** A database's tables: "clip: id, at, post". */
  list: string[];
}
export interface DescSection {
  heading: "What it is" | "Who it helps" | "How it works" | "Where it lives" | "Its parts" | "Words to know";
  /** Plain sentences, or numbered steps for How it works. */
  text: string[];
  steps: boolean;
  lines: DescLine[];
}

export const MAX_TABLES_SHOWN = 8;
const line = (label: string, href: string | null, note: string | null, extra: DescLine["extra"] = null, list: string[] = []): DescLine => ({ label, href, note, extra, list });
const both = (...xs: (string | null | undefined)[]) => xs.filter(Boolean).join(" ") || null;

/** The template, filled: fixed headings, the model's words, and Weemuu's own links. */
export function descriptionSections(d: Description): DescSection[] {
  const { text: t, facts: f } = d;
  const part = (id: string) => t.parts[id] ?? null;
  const lives: DescLine[] = [
    ...f.servers.map((s) => line(`Server ${s.label}`, null, both(part(s.id), s.runs.length ? `Runs ${s.runs.join(", ")}.` : null))),
    ...f.sites.map((s) => line(host(s.url), safeHref(s.url), part(s.id) ?? "Its web address.")),
  ];
  const apis: DescLine[] = f.apis.length
    ? f.apis.map((a) => {
        const docs = a.docs && safeHref(a.docs.url);
        const extra = docs
          ? { text: a.docs!.from === "spec" ? "API docs (in the repo)" : "API docs", href: docs }
          : { text: a.docsPath ? `API docs: the code serves them at ${a.docsPath}, but no web address was found yet.` : "No API docs found.", href: null };
        return line(`API: ${a.title}`, null, part(a.id), extra);
      })
    : [line("API", null, null, { text: "No API found.", href: null })];
  const dbs: DescLine[] = f.databases.length
    ? f.databases.map((db) => {
        const shown = db.tables.slice(0, MAX_TABLES_SHOWN).map((x) => (x.columns.length ? `${x.name}: ${x.columns.join(", ")}` : x.name));
        if (db.tables.length > MAX_TABLES_SHOWN) shown.push(`and ${db.tables.length - MAX_TABLES_SHOWN} more`);
        const href = safeHref(db.url);
        const extra = href ? { text: db.tables.length ? "Its tables in the repo" : "Where it is in the repo", href } : db.tables.length ? null : { text: "No table list found.", href: null };
        return line(`Database: ${db.kind ?? "kind not found yet"}`, null, part(db.id), extra, shown);
      })
    : [line("Database", null, null, { text: "No database found.", href: null })];
  const repos = f.repos.map((r) => line(`Code: ${r.repo}`, safeHref(r.url), part(r.id) ?? "Its code, on GitHub."));
  return [
    { heading: "What it is", text: [t.what], steps: false, lines: [] },
    { heading: "Who it helps", text: [t.who], steps: false, lines: [] },
    { heading: "How it works", text: t.how, steps: true, lines: [] },
    { heading: "Where it lives", text: lives.length ? [] : ["No server or web address found yet."], steps: false, lines: lives },
    { heading: "Its parts", text: [], steps: false, lines: [...repos, ...apis, ...dbs] },
    ...(t.words.length ? [{ heading: "Words to know" as const, text: t.words.map((w) => `${w.word}: ${w.means}`), steps: false, lines: [] }] : []),
  ];
}

/** "Written by Duuni on 30 Nov, from the read of 30 Nov." */
export function bylineText(d: Description): string {
  return `Written by ${d.writer.name} on ${dayText(d.writtenAt)}${d.readAt ? `, from Weemuu's read of the project on ${dayText(d.readAt)}` : ""}.`;
}

/** What the card says besides the description: writing, why the last try failed, or why it can't. */
export function descriptionStatus(s: DescriptionState): { text: string | null; button: string | null } {
  const who = s.writer?.name ?? "The Tech Lead";
  const button = s.off || s.writing ? null : s.description ? "Write it again" : "Write it";
  if (s.writing) return { text: `${who} is writing it. It takes about a minute.`, button };
  if (s.error) return { text: s.error, button };
  if (s.off === "no_lead") return { text: s.description ? null : "No description yet. A Tech Lead writes it; hire one on Team.", button };
  if (s.off === "chats_off") return { text: s.description ? null : "No description yet. Claude isn't ready on this server, so it can't be written now.", button };
  return { text: s.description ? null : `No description yet. ${who} writes one after Weemuu reads the project, or now if you ask.`, button };
}

// The people on the project (project members, owner 1 Dec): GET /api/projects/:id/people. ------

export interface ProjectPerson {
  id: string;
  name: string;
  role: "admin" | "member";
  addedAt: string;
}
export interface ProjectPeople {
  people: ProjectPerson[];
  /** Team members not on it yet; empty unless whoever reads may change the list. */
  team: { id: string; name: string; role: "admin" | "member" }[];
  canEdit: boolean;
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isPersonRole = (v: unknown): v is "admin" | "member" => v === "admin" || v === "member";
export const isProjectPeople = (v: unknown): v is ProjectPeople =>
  isRec(v) &&
  typeof v.canEdit === "boolean" &&
  Array.isArray(v.people) &&
  v.people.every((p) => isRec(p) && typeof p.id === "string" && typeof p.name === "string" && isPersonRole(p.role) && typeof p.addedAt === "string") &&
  Array.isArray(v.team) &&
  v.team.every((p) => isRec(p) && typeof p.id === "string" && typeof p.name === "string" && isPersonRole(p.role));

/** The People section's words: what being on it means, and the line when no one is. */
export function peopleWords(p: ProjectPeople, project: string): { lead: string; empty: string | null; pick: string | null } {
  return {
    lead: `People on ${project} see its conversations and its tasks on Work.`,
    empty: p.people.length ? null : p.canEdit ? "No one from the team is on it yet. Add someone below." : "No one from the team is on it yet.",
    pick: !p.canEdit ? null : p.team.length ? "Add a person from the team" : "Everyone on the team is on it. Invite more people on Members.",
  };
}

/** "Member", "Admin". */
export const personRoleWord = (r: "admin" | "member"): string => (r === "admin" ? "Admin" : "Member");

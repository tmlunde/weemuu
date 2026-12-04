// Project spaces (plan, "Project spaces: one view per role"): the words and shapes of the
// Projects page and a project's views. Pure, so it is unit-tested; projects.ts and
// project.ts put it on the page with textContent only. Everything agent-written (titles,
// about, facts, sentences, urls) is data to show, never markup.
import type { CheckBy } from "./checks-view.ts";
import { isArchNote, isSite, type ArchNote, type Site } from "./arch-note-view.ts";
import { isAccessState, isLevel, type AccessState, type Level } from "./access-view.ts";
import { isRuns, type Runs } from "./map-view.ts";

export interface Person {
  id: string;
  name: string;
  role: string | null;
}

export type ItemState = "real" | "progress" | "retired";

export interface ViewSummary {
  kind: string;
  keeper: Person | null;
  counts: Record<ItemState, number>;
  summary: string;
  differs: number;
  waiting: number;
  checkedAt: string | null;
  refreshing: boolean;
}

export interface Project {
  id: string;
  name: string;
  about: string | null;
  brandId: string | null;
  /** The owner's local folder for this project, read by the architecture scan. */
  repoDir?: string | null;
  team: Person[];
  views: ViewSummary[];
  now: string | null;
}

export interface Brand {
  id: string;
  name: string;
  shared: string | null;
  projects: Project[];
}

export interface ProjectsList {
  brands: Brand[];
  projects: Project[];
}

export interface DesignItem {
  id: string;
  state: ItemState;
  kind: string;
  title: string;
  about: string | null;
  from: "project" | "brand";
  by: Person | null;
  createdAt: string;
  updatedAt: string;
  approvedAt: string | null;
  url: string | null;
  tasks: { id: string; title: string | null }[];
  replaces: string | null;
  replacedBy: string | null;
  waitingForYou: boolean;
  facts: { label: string; value: string }[];
  versions: { at: string; url: string | null; title: string }[];
  /** Read from the repo by Crew itself: the keeper can't change it, and it has no make-real. */
  fromRepo?: boolean;
  /** It has a picture, served by item id at /api/design-items/<id>/picture. */
  picture?: boolean;
  /** The picture is one the owner pasted, and can take off. */
  pasted?: boolean;
  /** What it connects to, read from the repo (architecture parts only). */
  links?: ItemLink[];
  /** The task hand-in it came from (library L1): its name, and its full view in Weemuu. */
  design?: { name: string; href: string } | null;
  /** The project it belongs to; null for a brand's item. */
  projectId?: string | null;
}

/**
 * One connection of an architecture part: `to` is the other part's id, or null for an end
 * outside the repo (a stub, not a part); `why` is the "<file>:<line>" that says so.
 */
export interface ItemLink {
  to: string | null;
  name: string;
  how: "needs" | "sends" | "uses";
  why: string;
  outside: boolean;
}

/** Any view's item: the same envelope for designs, architecture and data. */
export type ViewItem = DesignItem;

export interface Differ {
  id: string;
  itemId: string | null;
  sentence: string;
  raisedAt: string;
  source?: "repo" | "keeper";
}

export interface ViewDetail {
  project: { id: string; name: string; brand: { id: string; name: string } | null };
  kind: string;
  keeper: Person | null;
  checkedAt: string | null;
  refreshing: boolean;
  otherViews: string[];
  items: DesignItem[];
  differs: Differ[];
  /** What the last repo scan read; partial when a limit stopped it. */
  sources?: { files: string[]; partial: boolean };
  /** When Weemuu last read the design library from the repo, and the merge it followed. */
  synced?: { at: string; after: string | null } | null;
  /** The brand's library, when this project is where it lives (the default Weemuu project); checked by library-view. */
  home?: unknown;
  /** The company's live designer, who drafts a library; null when none is hired. */
  designer?: Person | null;
  /** The project's access level (GET /api/projects/:id/made-of). */
  access?: Level;
  /** Architecture only: where each part runs, from the latest checks of the project's servers. */
  runs?: Runs;
  /** Architecture only: the codebases, main first, each with who keeps it (docs/plans/keepers.md). */
  /** checkBy/checkCmd: how Weemuu checks it before it merges (crew-server lean/checks.ts); older servers send none. */
  repos?: { id: string; fullName: string; keeper: { id: string; name: string } | null; checkBy?: CheckBy; checkCmd?: string | null }[];
  /** Architecture only: how the repo is published, as its files say (arch-note-view.ts). */
  site?: Site | null;
  /** Architecture only: the owner's words on how it runs and the keeper's explanation (arch-note-view.ts). */
  note?: ArchNote;
}

/** GET /api/projects/:id (and PATCH): one project, with its level, repos, servers, team and view counts. */
export interface ProjectDetail {
  id: string;
  name: string;
  key: string | null;
  about: string | null;
  brand: { id: string; name: string } | null;
  brandId: string | null;
  access: AccessState;
  repos: { fullName: string; position: number; cloned: boolean }[];
  servers: { id: string; label: string }[];
  team: Person[];
  views: { kind: string; counts: Record<ItemState, number> }[];
  /** Weemuu's example project (crew-server lean/example.ts): no repo, Off, there to show the way. */
  example?: boolean;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

export function isProjectsList(v: unknown): v is ProjectsList {
  return isObj(v) && Array.isArray(v.brands) && Array.isArray(v.projects);
}

/** Every project: those under a main project (brand) first, then those without one. GET
 *  /api/projects lists the two apart, so reading only `.projects` misses most of them. */
export const allProjects = (list: ProjectsList): Project[] => [...list.brands.flatMap((b) => b.projects), ...list.projects];

export function isViewDetail(v: unknown): v is ViewDetail {
  return (
    isObj(v) &&
    isObj(v.project) &&
    typeof v.project.id === "string" &&
    Array.isArray(v.items) &&
    Array.isArray(v.differs) &&
    Array.isArray(v.otherViews) &&
    (v.access === undefined || isLevel(v.access)) &&
    (v.runs === undefined || isRuns(v.runs)) &&
    (v.site === undefined || v.site === null || isSite(v.site)) &&
    (v.note === undefined || isArchNote(v.note)) &&
    (v.repos === undefined || (Array.isArray(v.repos) && v.repos.every((r) => isObj(r) && typeof r.id === "string" && typeof r.fullName === "string" && (r.keeper === null || (isObj(r.keeper) && typeof r.keeper.id === "string" && typeof r.keeper.name === "string")))))
  );
}

const isStr = (v: unknown): v is string => typeof v === "string";
const isCount = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0;

/** A role id in words: "tech_lead" → "Tech Lead"; words stay as they are. */
export function roleText(role: string | null): string | null {
  if (!role) return role;
  return role.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** The project as Show and the chat's column draw it: roles in words. */
export const shownProject = (p: ProjectDetail): ProjectDetail => ({ ...p, team: p.team.map((m) => ({ ...m, role: roleText(m.role) })) });

export function isProjectDetail(v: unknown): v is ProjectDetail {
  return (
    isObj(v) &&
    isStr(v.id) &&
    isStr(v.name) &&
    (v.key === null || isStr(v.key)) &&
    (v.about === null || isStr(v.about)) &&
    (v.brand === null || (isObj(v.brand) && isStr(v.brand.id) && isStr(v.brand.name))) &&
    (v.brandId === null || isStr(v.brandId)) &&
    isAccessState(v.access) &&
    Array.isArray(v.repos) &&
    v.repos.every((r) => isObj(r) && isStr(r.fullName) && typeof r.position === "number" && typeof r.cloned === "boolean") &&
    Array.isArray(v.servers) &&
    v.servers.every((x) => isObj(x) && isStr(x.id) && isStr(x.label)) &&
    Array.isArray(v.team) &&
    v.team.every((m) => isObj(m) && isStr(m.id) && isStr(m.name) && (m.role === null || isStr(m.role))) &&
    Array.isArray(v.views) &&
    v.views.every((x) => isObj(x) && isStr(x.kind) && isObj(x.counts) && isCount(x.counts.real) && isCount(x.counts.progress) && isCount(x.counts.retired)) &&
    (v.example === undefined || typeof v.example === "boolean")
  );
}

// ---- Projects page ----

export interface Group {
  id: string;
  name: string;
  /** A brand groups projects; a project with no brand stands alone as a product. */
  kind: "Brand" | "Product";
  shared: string | null;
  mark: string;
  projects: Project[];
}

const markOf = (name: string) => name.trim().charAt(0).toUpperCase() || "?";

export function groupsOf(list: ProjectsList): Group[] {
  return [
    ...list.brands.map((b): Group => ({ id: `brand-${b.id}`, name: b.name, kind: "Brand", shared: b.shared, mark: markOf(b.name), projects: b.projects })),
    ...list.projects.map((p): Group => ({ id: `project-${p.id}`, name: p.name, kind: "Product", shared: null, mark: markOf(p.name), projects: [p] })),
  ];
}

const VIEW_NAMES: Record<string, string> = { designs: "Design library", architecture: "Architecture", data: "Data & models", docs: "Docs" };
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const viewName = (kind: string): string => VIEW_NAMES[kind] ?? capital(kind.replace(/-/g, " "));

export const viewHref = (projectId: string, kind: string): string => `/project.html?id=${encodeURIComponent(projectId)}&view=${encodeURIComponent(kind)}`;

/** The project and the view the address names; no view means Made of's own first choice (FIRST_VIEWS). */
export function viewParams(search: string): { id: string | null; view: string | null } {
  const p = new URLSearchParams(search);
  return { id: p.get("id") || null, view: p.get("view") || null };
}

/** Made of opens on Architecture as the design does, or the design library when the project has no architecture view. */
export const FIRST_VIEWS = ["architecture", "designs"] as const;

export type Tone = "ok" | "warn" | "quiet";

const IN_ORDER: Record<string, string> = { designs: "Current", architecture: "Matches", data: "Fresh" };

/** The short flag on a view's row: what differs, what waits, or that it's in order. */
export function flagFor(v: ViewSummary): { tone: Tone; text: string } {
  if (v.differs > 0) return { tone: "warn", text: `${v.differs} ${v.differs === 1 ? "differs" : "differ"}` };
  if (v.waiting > 0) return { tone: "warn", text: `${v.waiting} to review` };
  if (v.refreshing) return { tone: "quiet", text: "Checking now" };
  if (!v.checkedAt) return { tone: "quiet", text: "Not checked yet" };
  return { tone: "ok", text: IN_ORDER[v.kind] ?? "Up to date" };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "12 Nov", in the viewer's own time zone. */
export function dayText(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function checkedText(at: string | null, refreshing: boolean, now: Date = new Date()): string {
  if (refreshing) return "Checking now.";
  if (!at) return "Not checked yet.";
  const mins = Math.floor((now.getTime() - new Date(at).getTime()) / 60_000);
  if (mins < 1) return "Checked just now.";
  if (mins < 60) return `Checked ${mins} min ago.`;
  if (mins < 24 * 60) return `Checked ${Math.floor(mins / 60)} h ago.`;
  return `Checked ${dayText(at)}.`;
}

export function projectsError(status: number): { text: string; signIn: boolean } {
  if (status === 401) return { text: "Sign in to see your projects.", signIn: true };
  if (status === 503) return { text: "Projects are off until setup is finished. Finish it in Set up.", signIn: false };
  if (status === 0) return { text: "Can't reach crew-server. Is it running?", signIn: false };
  return { text: `Couldn't load your projects (error ${status}). Try again in a moment.`, signIn: false };
}

export function viewError(status: number, code: string | null): { text: string; signIn: boolean } {
  if (status === 404 && code === "view_not_found") return { text: "This project doesn't have this view.", signIn: false };
  if (status === 404 && code === "project_not_found") return { text: "This project doesn't exist.", signIn: false };
  if (status === 404) return { text: "This project doesn't exist, or doesn't have this view.", signIn: false };
  if (status === 401) return { text: "Sign in to see this project.", signIn: true };
  if (status === 503 || status === 0) return projectsError(status);
  return { text: `Couldn't load this view (error ${status}). Try again in a moment.`, signIn: false };
}

// ---- A project's view ----

export function viewTabs(d: ViewDetail, boards = false): { kind: string; label: string; href: string; current: boolean }[] {
  const kinds = [d.kind, ...d.otherViews.filter((k) => k !== d.kind)];
  // The design's tab row: Architecture · Design library, then the views still to come.
  const order = ["architecture", "designs", "data", "docs"];
  const rank = (k: string) => (order.includes(k) ? order.indexOf(k) : order.length);
  const tabs = kinds.sort((a, b) => rank(a) - rank(b)).map((kind) => ({ kind, label: viewName(kind), href: viewHref(d.project.id, kind), current: kind === d.kind && !boards }));
  // Boards (docs/plans/boards.md §6): what the team made for this project, after the views.
  return [...tabs, { kind: "boards", label: "Boards", href: `/project.html?id=${encodeURIComponent(d.project.id)}&view=boards`, current: boards }];
}

const KIND_NAMES: Record<string, [string, string]> = {
  prototype: ["Prototype", "Prototypes"],
  screen: ["Screen", "Screens"],
  "design-system": ["Design system", "Design systems"],
  brand: ["Brand", "Brand"],
  deck: ["Deck", "Decks"],
  exploration: ["Exploration", "Explorations"],
  logo: ["Logo", "Logos"],
};

/** A design kind in words. Kinds are free lowercase words, so unknown ones are just tidied. */
export function kindName(kind: string, plural = false): string {
  const known = KIND_NAMES[kind];
  if (known) return known[plural ? 1 : 0];
  return capital(kind.replace(/-/g, " "));
}

export function kindFilters(items: DesignItem[], current: string): { kind: string; label: string; on: boolean }[] {
  const kinds = [...new Set(items.map((i) => i.kind))];
  if (kinds.length < 2) return [];
  return [{ kind: "all", label: "All", on: current === "all" }, ...kinds.map((k) => ({ kind: k, label: kindName(k, true), on: current === k }))];
}

const SHELVES: [ItemState, string, string][] = [
  ["real", "The real ones", "What gets built. One per kind."],
  ["progress", "In progress", "Not approved yet."],
  ["retired", "Retired", "Kept so old links still work."],
];

export function shelves(items: DesignItem[], kind: string): { state: ItemState; title: string; hint: string; items: DesignItem[] }[] {
  const shown = items.filter((i) => kind === "all" || i.kind === kind);
  return SHELVES.map(([state, title, hint]) => ({ state, title, hint, items: shown.filter((i) => i.state === state) })).filter((s) => s.items.length > 0);
}

/** The item in the side panel: the owner's pick, else what waits for them, else the first real one. */
export function pickedItem(items: DesignItem[], id: string | null): DesignItem | null {
  return items.find((i) => i.id === id) ?? items.find((i) => i.waitingForYou) ?? items.find((i) => i.state === "real") ?? items[0] ?? null;
}

export function badgeFor(i: DesignItem): { tone: "real" | "progress" | "retired" | "waiting"; text: string } {
  if (i.waitingForYou) return { tone: "waiting", text: "Waiting for you" };
  if (i.state === "real") return { tone: "real", text: "The real one" };
  if (i.state === "progress") return { tone: "progress", text: "In progress" };
  return { tone: "retired", text: "Retired" };
}

/** The line under a tile's title. */
export function itemMeta(i: DesignItem, brand: string | null): string {
  if (i.from === "brand") return brand ? `From the ${brand} brand` : "From the brand";
  if (i.state === "retired" && i.replacedBy) return `Replaced ${dayText(i.updatedAt)}`;
  return [i.by?.name, dayText(i.updatedAt)].filter(Boolean).join(" · ");
}

export function itemFacts(i: DesignItem, all: DesignItem[], brand: string | null): { label: string; value: string }[] {
  const title = (id: string) => all.find((x) => x.id === id)?.title ?? "an older item";
  const rows: { label: string; value: string }[] = [];
  if (i.from === "brand") rows.push({ label: "Lives in", value: brand ? `${brand} brand` : "The brand" });
  if (i.approvedAt) rows.push({ label: "Approved", value: dayText(i.approvedAt) });
  if (i.tasks.length) rows.push({ label: "Tasks", value: i.tasks.map((t) => t.title ?? `task ${t.id}`).join(", ") });
  if (i.replaces) rows.push({ label: "Replaces", value: title(i.replaces) });
  if (i.replacedBy) rows.push({ label: "Replaced by", value: title(i.replacedBy) });
  if (i.versions.length) rows.push({ label: "Earlier versions", value: i.versions.map((v) => v.title).join(", ") });
  return [...rows, ...i.facts];
}

/** Only https links are followed; anything else is shown as no link at all. */
export function safeUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

// The shell's sidebar, kept apart from the DOM so it can be tested (docs/plans/simple-nav.md:
// Work · Projects · More). In order: Work (with the yellow count: Needs you is Work's Your turn),
// then a folding Projects section (a + on its head opens New project) with each brand's group,
// its projects and its Design library, then Team (the team's faces) and Company (the owner's
// only), then a folding Setup section with Connections, Servers, Tools, Lessons (with a yellow dot
// while a lesson waits for the owner's yes) and Members. Part 8b: an admin's Setup holds Members
// only; a member has no Setup and no count. Chat is not in it: a project's talk is in the project,
// and every conversation is in More and ⌘K. Every fold is kept per viewer; a folded group with
// something waiting shows one yellow dot. On a phone a bottom bar (PHONE_TABS) stands in for it.
// Each project row shows how alive it is (tierOf: working now, waits for you, recent, earlier,
// quiet) without ever changing its place; quiet ones fold into Quiet at the end of Projects.

export type NavId = "home" | "chats" | "queue" | "work" | "projects" | "team" | "company" | "tools" | "servers" | "connections" | "setup" | "library" | "budgets" | "lessons" | "members" | "more";

/** Who is signed in (GET /api/shell's me.role, part 8b). */
export type Role = "owner" | "admin" | "member";

/** The line icons, by name; nav.ts draws them. */
export type IconName = "needs" | "chat" | "work" | "team" | "company" | "connections" | "servers" | "tools" | "budgets" | "lessons" | "members" | "gear" | "folder";

export interface NavLink {
  id: NavId;
  href: string;
  label: string;
  icon: IconName;
}

/** The row at the top: Work, where the owner's turn is. */
export const TOP_LINKS: readonly NavLink[] = [{ id: "work", href: "/work.html", label: "Work", icon: "work" }];

/** The rows under Projects: the team and the company. */
export const LOWER_LINKS: readonly NavLink[] = [
  { id: "team", href: "/team.html", label: "Team", icon: "team" },
  // The culture, how the owner thinks and the team's ways: the owner's only.
  { id: "company", href: "/company.html", label: "Company", icon: "company" },
];

/** Every conversation (chat.html): in More and ⌘K, no longer a sidebar row. */
export const CONVERSATIONS_LINK: NavLink = { id: "chats", href: "/chat.html", label: "Conversations", icon: "chat" };

/** The phone's bottom bar: Work, Projects (All projects) and More. */
export type PhoneTab = "work" | "projects" | "more";
export const PHONE_TABS: readonly { id: PhoneTab; href: string; label: string; icon: IconName | "more" }[] = [
  { id: "work", href: "/work.html", label: "Work", icon: "work" },
  { id: "projects", href: "/", label: "Projects", icon: "folder" },
  { id: "more", href: "/more.html", label: "More", icon: "more" },
];

/** Which of the bottom bar's tabs a page belongs to: Work's own; a project, a library and All projects are Projects; the rest More. */
export function phoneTabOf(current: NavId, projectId: string | null): PhoneTab {
  if (projectId || current === "projects" || current === "home" || current === "library") return "projects";
  return current === "work" || current === "queue" ? "work" : "more";
}

/** More's rows on a phone: Team, Company, Conversations, then Setup's pages, as the sidebar shows them for this role. */
export function moreModel(role: Role, lessonWaits = false): { main: NavLink[]; setup: (NavLink & { dot: string | null })[] } {
  const may = navFor(role);
  return {
    main: [...LOWER_LINKS.filter((l) => may.top(l.id)), CONVERSATIONS_LINK],
    setup: SETUP_LINKS.filter((l) => may.setup(l.id)).map((l) => ({ ...l, dot: l.id === "lessons" && lessonWaits ? "a lesson waits for your yes" : null })),
  };
}

/** What Setup opens. */
export const SETUP_LINKS: readonly NavLink[] = [
  { id: "connections", href: "/connections.html", label: "Connections", icon: "connections" },
  { id: "servers", href: "/servers.html", label: "Servers", icon: "servers" },
  { id: "tools", href: "/tools.html", label: "Tools", icon: "tools" },
  { id: "lessons", href: "/lessons.html", label: "Lessons", icon: "lessons" },
  { id: "members", href: "/members.html", label: "Members", icon: "members" },
];

/** What a page is called in its header row. */
export const PAGE_TITLES: Record<NavId, string> = {
  home: "All projects",
  queue: "Work",
  chats: "Chat",
  work: "Work",
  team: "Team",
  company: "Company",
  projects: "Projects",
  tools: "Tools",
  servers: "Servers",
  connections: "Connections",
  setup: "Setup",
  library: "Design library",
  budgets: "Budgets",
  lessons: "Lessons",
  members: "Members",
  more: "More",
};

/** The count on Work and the bottom bar: nothing when nothing waits or the count is unknown. */
export function badgeText(n: number | null): string | null {
  if (n === null || n <= 0) return null;
  return n > 99 ? "99+" : String(n);
}

/** Whether GET /api/queue's waiting items hold a lesson (the Lessons row's yellow dot). */
export function lessonWaiting(status: number, body: unknown): boolean | null {
  if (status !== 200 || typeof body !== "object" || body === null) return null;
  const items = (body as { items?: unknown }).items;
  return Array.isArray(items) ? items.some((i) => typeof i === "object" && i !== null && (i as { kind?: unknown }).kind === "lesson") : null;
}

/** How many items GET /api/queue returned, or null if it didn't answer with a list. */
export function waitingCount(status: number, body: unknown): number | null {
  if (status !== 200 || typeof body !== "object" || body === null) return null;
  const items = (body as { items?: unknown }).items;
  return Array.isArray(items) ? items.length : null;
}

/** needs: something waits for the owner. moving: someone works on it. resting: neither. unknown: not read. */
export type TabState = "needs" | "moving" | "resting" | "unknown";

/** Where a project opens: its thread with the team and its artifacts beside it. */
/** A project opens on its Conversations (part 5: the old Chat tab). */
export const projectHref = (id: string) => `/conversations.html?id=${encodeURIComponent(id)}`;
/** A main project's design library (a placeholder page for now). */
export const libraryHref = (brandId: string) => `/library.html?brand=${encodeURIComponent(brandId)}`;

const STATE_TEXT: Record<TabState, string> = { needs: "needs you", moving: "moving", resting: "resting", unknown: "" };

/** A project's state from GET /api/projects/<id>/status; unknown when it can't be read. */
export function tabState(status: unknown): TabState {
  if (typeof status !== "object" || status === null) return "unknown";
  const s = status as { waiting?: { count?: unknown }; doing?: unknown };
  if (typeof s.waiting?.count !== "number" || !Array.isArray(s.doing)) return "unknown";
  if (s.waiting.count > 0) return "needs";
  return s.doing.length > 0 ? "moving" : "resting";
}

/** GET /api/project-states → each project's state; anything else is left out, so it shows unknown. */
export function statesOf(body: unknown): Record<string, TabState> {
  const raw = (body as { states?: unknown } | null)?.states;
  if (typeof raw !== "object" || raw === null) return {};
  const out: Record<string, TabState> = {};
  for (const [id, v] of Object.entries(raw)) if (v === "needs" || v === "moving" || v === "resting") out[id] = v;
  return out;
}

const named = (p: unknown): p is { id: string; name: string } =>
  typeof p === "object" && p !== null && typeof (p as { id?: unknown }).id === "string" && typeof (p as { name?: unknown }).name === "string";

function looseProjects(status: number, body: unknown): { id: string; name: string }[] | null {
  if (status !== 200 || typeof body !== "object" || body === null) return null;
  const list = (body as { projects?: unknown }).projects;
  if (!Array.isArray(list)) return null;
  return list.filter(named).map((p) => ({ id: p.id, name: p.name }));
}

/** A main project with its projects; "Other" (id "") holds projects without one. */
export interface NavGroup {
  id: string;
  name: string;
  projects: { id: string; name: string }[];
}

function brandGroups(body: unknown): NavGroup[] {
  const raw = (body as { brands?: unknown }).brands;
  return (Array.isArray(raw) ? raw : [])
    .filter(named)
    .map((b) => {
      const ps = (b as { projects?: unknown }).projects;
      return { id: b.id, name: b.name, projects: (Array.isArray(ps) ? ps : []).filter(named).map((p) => ({ id: p.id, name: p.name })) };
    });
}

/** GET /api/projects as a flat list: those under a main project first, or null if it didn't answer with a list. */
export function projectList(status: number, body: unknown): { id: string; name: string }[] | null {
  const loose = looseProjects(status, body);
  if (!loose) return null;
  return [...brandGroups(body).flatMap((x) => x.projects), ...loose];
}

/** GET /api/projects grouped: each main project (with or without projects), and the loose ones. */
export function navGroups(status: number, body: unknown): { groups: NavGroup[]; loose: { id: string; name: string }[] } | null {
  const loose = looseProjects(status, body);
  if (!loose) return null;
  return { groups: brandGroups(body), loose };
}

/** The sidebar's groups: each main project, then Other when some projects have none. */
export function sideGroups(g: { groups: NavGroup[]; loose: { id: string; name: string }[] }): NavGroup[] {
  return g.loose.length ? [...g.groups, { id: "", name: "Other", projects: g.loose }] : g.groups;
}

/** A group's state: needs you if any project does, else moving if any moves, else resting. */
export function groupState(projects: { id: string }[], states: Record<string, TabState>): TabState {
  const s = projects.map((p) => states[p.id] ?? "unknown");
  if (s.includes("needs")) return "needs";
  if (s.includes("moving")) return "moving";
  return s.includes("resting") ? "resting" : "unknown";
}

// Activity: who works where now, what waits, how long since anything happened --------------

/** Up to this many days since anything happened, a project is recent (a solid dot). */
export const RECENT_DAYS = 7;
/** More than this many days, it is quiet: it folds into Quiet at the end of Projects. In between: earlier (a ring). */
export const QUIET_DAYS = 28;
const DAY = 86_400_000;

/** How alive a project is: someone works there now, a card waits for you, or how long since anything happened. */
export type Tier = "now" | "waits" | "recent" | "earlier" | "quiet";

/** A project's activity as GET /api/shell sends it (crew-server lean/shell.ts ShellProject). */
export interface Activity {
  working: { agentId: string; since: string }[];
  waiting: number;
  lastActiveAt: string | null;
}

/** One project's activity from the shell or the cache, or null when it isn't one. */
export function activityOf(v: unknown): Activity | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as { working?: unknown; waiting?: unknown; lastActiveAt?: unknown };
  if (!Array.isArray(o.working) || typeof o.waiting !== "number" || !Number.isInteger(o.waiting) || o.waiting < 0) return null;
  if (o.lastActiveAt !== null && (typeof o.lastActiveAt !== "string" || Number.isNaN(Date.parse(o.lastActiveAt)))) return null;
  const working = o.working.filter((w): w is { agentId: string; since: string } => typeof w === "object" && w !== null && typeof (w as { agentId?: unknown }).agentId === "string" && typeof (w as { since?: unknown }).since === "string" && !Number.isNaN(Date.parse((w as { since: string }).since)));
  return { working: working.map((w) => ({ agentId: w.agentId, since: w.since })), waiting: o.waiting, lastActiveAt: o.lastActiveAt };
}

/**
 * Working now beats waits for you, which beats the time since anything happened: up to
 * RECENT_DAYS recent, up to QUIET_DAYS earlier, then quiet. Nothing known (null) is earlier,
 * never quiet: a project isn't folded away on a guess.
 */
export function tierOf(a: Activity, now: number): Tier {
  if (a.working.length) return "now";
  if (a.waiting > 0) return "waits";
  if (a.lastActiveAt === null) return "earlier";
  const days = (now - Date.parse(a.lastActiveAt)) / DAY;
  return days <= RECENT_DAYS ? "recent" : days <= QUIET_DAYS ? "earlier" : "quiet";
}

const unit = (ms: number): [number, "minute" | "hour" | "day" | "week"] => {
  const m = Math.max(0, ms) / 60_000;
  if (m < 60) return [Math.round(m), "minute"];
  if (m < 1440) return [Math.round(m / 60), "hour"];
  // Days up to the quiet line (so "16 days ago" reads as earlier, not "2 weeks"), weeks after.
  if (m < (QUIET_DAYS + 1) * 1440) return [Math.round(m / 1440), "day"];
  return [Math.round(m / (7 * 1440)), "week"];
};
const SHORT = { minute: "min", hour: "h", day: "d", week: "wk" } as const;

/** How long ago, short, for the row's hover: "now", "12 min", "3 h", "4 d", "5 wk". */
export function agoShort(ms: number): string {
  if (ms < 60_000) return "now";
  const [n, u] = unit(ms);
  return `${n} ${SHORT[u]}`;
}

/** How long ago, in words: "just now", "1 hour ago", "16 days ago", "5 weeks ago". */
export function agoLong(ms: number): string {
  if (ms < 60_000) return "just now";
  const [n, u] = unit(ms);
  return `${n} ${u}${n === 1 ? "" : "s"} ago`;
}

const and = (names: string[]) => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** What a screen reader hears after the project's name: "Duuni working now", "waits for you, 1 card", "quiet, last active 5 weeks ago". */
export function rowSaid(a: Activity, tier: Tier, names: string[], now: number): string {
  const cards = (n: number) => `${n} card${n === 1 ? "" : "s"}`;
  if (tier === "now") return `${and(names)} working now${a.waiting ? `, and ${cards(a.waiting)} waiting for you` : ""}`;
  if (tier === "waits") return `waits for you, ${cards(a.waiting)}`;
  if (a.lastActiveAt === null) return "no activity yet";
  const ago = agoLong(now - Date.parse(a.lastActiveAt));
  return tier === "quiet" ? `quiet, last active ${ago}` : `active ${ago}`;
}

/** What the row shows on hover (and always in Quiet): who and for how long, or how long since. */
export function rowAgo(a: Activity, tier: Tier, names: string[], now: number): string | null {
  if (tier === "now") {
    const since = Math.min(...a.working.map((w) => Date.parse(w.since)));
    return `${names.join(", ")} · ${agoShort(now - since)}`;
  }
  return a.lastActiveAt === null ? null : agoShort(now - Date.parse(a.lastActiveAt));
}

const uniqueFaces = <T extends { id: string }>(fs: T[]): T[] => fs.filter((f, n) => fs.findIndex((x) => x.id === f.id) === n);

/** What sits in Quiet: a project out of its brand, or a brand whose projects are all quiet, whole. */
export type QuietItem = { kind: "project"; project: SideProject } | { kind: "brand"; brand: SideBrand };

/** Quiet's fold key: folded unless the owner opened it. */
export const QUIET_FOLD = "quiet";

/**
 * What happened to a project between two reads of the shell, played once on its row:
 * enter (a run started: the face pops in), settle (the last run ended: the dot lands in that
 * Weemuu's colour), ask (a card came: the yellow dot hops), calm (the cards were answered).
 */
export type Moment = { kind: "enter" } | { kind: "settle"; agentId: string } | { kind: "ask" } | { kind: "calm" };

export function momentsOf(before: Record<string, Activity> | undefined, after: Record<string, Activity>): Record<string, Moment> {
  const out: Record<string, Moment> = {};
  if (!before) return out;
  for (const [id, a] of Object.entries(after)) {
    const b = before[id];
    if (!b) continue;
    if (!b.working.length && a.working.length) out[id] = { kind: "enter" };
    else if (b.working.length && !a.working.length) out[id] = { kind: "settle", agentId: (b.working.find((w) => !a.working.some((x) => x.agentId === w.agentId)) ?? b.working[0]!).agentId };
    else if (a.waiting > b.waiting) out[id] = { kind: "ask" };
    else if (b.waiting > 0 && a.waiting === 0 && !a.working.length) out[id] = { kind: "calm" };
  }
  return out;
}

// Folding -------------------------------------------------------------------------------

/** true = folded. Keys: "projects", "setup", and "brand:<id>" ("brand:" is Other). Open by default. */
export type FoldState = Record<string, boolean>;

/** Where the fold is kept: per viewer, in localStorage. */
export const foldStorageKey = (viewer: string) => `weemuu.fold.${viewer || "owner"}`;
export const brandFoldKey = (brandId: string) => `brand:${brandId}`;

/** The stored fold, or nothing folded when it is missing or not ours. */
export function parseFold(raw: string | null): FoldState {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== "object" || v === null || Array.isArray(v)) return {};
    const out: FoldState = {};
    for (const [k, b] of Object.entries(v)) if (typeof b === "boolean" && k.length <= 200) out[k] = b;
    return out;
  } catch {
    return {};
  }
}

export function toggleFold(fold: FoldState, key: string): FoldState {
  return { ...fold, [key]: !fold[key] };
}

// The model -----------------------------------------------------------------------------

export interface TeamFace {
  id: string;
  name: string;
  role: string;
  status: "waiting" | "working" | "asleep";
}

export interface SideRow extends NavLink {
  current: boolean;
  /** The yellow count (Work's, the owner's turn). */
  badge: string | null;
  /** A yellow dot and what it says: Lessons while a lesson waits for the owner's yes. */
  dot: string | null;
  /** The team's faces, for the Team row: waiting first, then working, then the rest; four at most. */
  faces: { id: string; name: string; role: string; state: "needs" | "think" | "idle" | "asleep" }[];
}

export interface SideProject {
  id: string;
  name: string;
  href: string;
  state: TabState;
  /** Heard after the name: "Duuni working now", "quiet, last active 5 weeks ago"; the state's word when the shell sent no activity. */
  said: string;
  current: boolean;
  /** How alive it is (tierOf); null when the shell sent no activity (an old cache): then the state's dot. */
  tier: Tier | null;
  /** Working now: the faces of the Weemuus working there, two at most. */
  faces: { id: string; name: string; role: string }[];
  /** Working now and a card waits there too: a small yellow dot on the face. */
  alsoWaits: boolean;
  /** Shown on hover: "Duuni · 12 min", "3 h", "5 wk"; null when nothing is known. */
  ago: string | null;
}

export interface SideBrand {
  id: string;
  name: string;
  foldKey: string;
  folded: boolean;
  /** Something in it waits for the owner. */
  waiting: boolean;
  /** One yellow dot: folded with something waiting. */
  dot: boolean;
  /** Folded: the faces of whoever works inside, three at most. */
  faces: { id: string; name: string; role: string }[];
  projects: SideProject[];
  /** The brand's design library (change 15), marked when it is the page on screen; null without a brand. */
  library: { href: string; current: boolean } | null;
}

export interface SideModel {
  top: SideRow[];
  /** Team and Company, under Projects. */
  lower: SideRow[];
  /** The Projects section: open until folded. */
  projectsFolded: boolean;
  groups: SideBrand[];
  /**
   * Quiet (nothing for more than QUIET_DAYS): its projects, out of their brands, at the end of
   * Projects, folded until opened; a brand whose projects are all quiet comes whole, with its
   * library. Null when nothing is quiet.
   */
  quiet: { folded: boolean; count: number; items: QuietItem[] } | null;
  /** No projects at all yet. */
  empty: boolean;
  /** The Setup section: open on its own pages, else as the owner left it (open at first, as the design). */
  setup: { folded: boolean; current: boolean; rows: SideRow[] };
}

export interface SideInput {
  current: NavId;
  /** The open project (?id= on a project page), or null. */
  projectId: string | null;
  /** The brand whose library is on screen (library.html?brand=), or null. */
  brandId?: string | null;
  waiting: number | null;
  /** A lesson waits for the owner's yes (a waiting queue item of kind lesson). */
  lessonWaits?: boolean;
  groups: NavGroup[];
  states: Record<string, TabState>;
  /** Each project's activity (GET /api/shell), by id; a project without one shows its state's dot. */
  activity?: Record<string, Activity>;
  /** The clock, in ms (Date.now()); given so the model is pure. */
  now?: number;
  team: TeamFace[];
  fold: FoldState;
  /** Who is signed in; the owner until the shell says otherwise. */
  role?: Role;
}

/** What each role's nav shows (part 8b): the owner everything; an admin no Company and only Members in Setup; a member neither. Only the owner has a count on Work. */
export function navFor(role: Role): { top: (id: NavId) => boolean; setup: (id: NavId) => boolean } {
  if (role === "owner") return { top: () => true, setup: () => true };
  return { top: (id) => id !== "company", setup: (id) => role === "admin" && id === "members" };
}

/** The faces on the Team row: whoever waits first, then who works, then the rest; four at most. */
export function teamFaces(team: TeamFace[]): SideRow["faces"] {
  const rank = (m: TeamFace) => (m.status === "waiting" ? 0 : m.status === "working" ? 1 : 2);
  return [...team]
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 4)
    .map((m) => ({ id: m.id, name: m.name, role: m.role, state: m.status === "waiting" ? "needs" : m.status === "working" ? "think" : "idle" }));
}

export function sideModel(i: SideInput): SideModel {
  const row = (l: NavLink): SideRow => ({
    ...l,
    // On a project's page (its Work tab, a record of it) the project is the place marked, once.
    current: l.id === i.current && !i.projectId,
    badge: l.id === "work" && (i.role ?? "owner") === "owner" ? badgeText(i.waiting) : null,
    dot: l.id === "lessons" && i.lessonWaits ? "a lesson waits for your yes" : null,
    faces: l.id === "team" ? teamFaces(i.team) : [],
  });
  const now = i.now ?? Date.now();
  const names = new Map(i.team.map((m) => [m.id, m]));
  const sideProject = (p: { id: string; name: string }): SideProject => {
    const state = i.states[p.id] ?? "unknown";
    const a = i.activity?.[p.id];
    const base = { id: p.id, name: p.name, href: projectHref(p.id), state, current: p.id === i.projectId };
    if (!a) return { ...base, said: STATE_TEXT[state], tier: null, faces: [], alsoWaits: false, ago: null };
    const tier = tierOf(a, now);
    const faces = a.working.map((w) => names.get(w.agentId) ?? { id: w.agentId, name: "A Weemuu", role: "" }).map((m) => ({ id: m.id, name: m.name, role: m.role }));
    return { ...base, said: rowSaid(a, tier, faces.map((f) => f.name), now), tier, faces: faces.slice(0, 2), alsoWaits: tier === "now" && a.waiting > 0, ago: rowAgo(a, tier, faces.map((f) => f.name), now) };
  };
  const all = i.groups.map((g): SideBrand => {
    const key = brandFoldKey(g.id);
    const folded = i.fold[key] === true;
    const projects = g.projects.map(sideProject);
    const waiting = projects.some((p) => p.state === "needs" || (i.activity?.[p.id]?.waiting ?? 0) > 0);
    const faces = folded ? uniqueFaces(projects.flatMap((p) => p.faces)).slice(0, 3) : [];
    return {
      id: g.id,
      name: g.name,
      foldKey: key,
      folded,
      waiting,
      dot: folded && waiting,
      faces,
      projects,
      library: g.id ? { href: libraryHref(g.id), current: i.current === "library" && i.brandId === g.id } : null,
    };
  });
  // Quiet: out of their brands, at the end; never the project (or library) on screen.
  const isQuiet = (p: SideProject) => p.tier === "quiet" && !p.current;
  const items: QuietItem[] = [];
  const groups: SideBrand[] = [];
  for (const g of all) {
    const quiet = g.projects.filter(isQuiet);
    if (!quiet.length) groups.push(g);
    else if (quiet.length === g.projects.length && g.id && !g.library?.current) items.push({ kind: "brand", brand: { ...g, folded: false, dot: false, faces: [] } });
    else {
      groups.push({ ...g, projects: g.projects.filter((p) => !isQuiet(p)) });
      items.push(...quiet.map((project) => ({ kind: "project" as const, project })));
    }
  }
  const count = items.reduce((n, x) => n + (x.kind === "brand" ? x.brand.projects.length : 1), 0);
  const may = navFor(i.role ?? "owner");
  const rows = SETUP_LINKS.filter((l) => may.setup(l.id)).map(row);
  const inSetup = rows.some((r) => r.current);
  const here = !!i.projectId || i.current === "library";
  return {
    top: TOP_LINKS.filter((l) => may.top(l.id)).map(row),
    lower: LOWER_LINKS.filter((l) => may.top(l.id)).map(row),
    // Projects opens by itself on a project's page or a library; elsewhere as the owner left it.
    projectsFolded: here ? false : i.fold.projects === true,
    groups,
    // Folded until the owner opens it.
    quiet: count ? { folded: i.fold[QUIET_FOLD] !== false, count, items } : null,
    empty: all.every((g) => !g.projects.length),
    // Setup opens by itself on its own pages; elsewhere it stays as the owner left it. The design
    // shows it open, so Connections, Servers, Tools and Budgets are in sight on a first visit.
    setup: { folded: inSetup ? false : i.fold.setup === true, current: inSetup, rows },
  };
}

/** The header row: the page's name, and on a project's page its main project before it. */
export function pageHead(current: NavId, projectId: string | null, groups: NavGroup[], brandId: string | null = null): { crumb: string | null; title: string } {
  if (projectId) {
    const g = groups.find((x) => x.projects.some((p) => p.id === projectId));
    const p = g?.projects.find((x) => x.id === projectId);
    if (p) return { crumb: g!.id ? g!.name : null, title: p.name };
  }
  if (current === "library" && brandId) {
    const g = groups.find((x) => x.id === brandId);
    if (g) return { crumb: g.name, title: "Design library" };
  }
  return { crumb: null, title: PAGE_TITLES[current] };
}

// The cache: the nav's data in sessionStorage, so it doesn't flash between pages ------------

export const NAV_CACHE_KEY = "weemuu.nav";

export interface NavCache {
  projects: { groups: NavGroup[]; loose: { id: string; name: string }[] } | null;
  states: Record<string, TabState>;
  waiting: number | null;
  team: TeamFace[];
  lessonWaits: boolean;
  /** Who is signed in (part 8b); the owner until the shell says otherwise. */
  role?: Role;
  /** The faces the owner gave Weemuus, by id (GET /api/shell): set before any face is drawn, so a saved colour is right on first paint. */
  faces?: Record<string, { colour: string; ears: string }>;
  /** How each Weemuu thinks, by id (GET /api/shell): how its face moves, from first paint. */
  ways?: Record<string, Way>;
  /** The voices picked for Weemuus, by id (GET /api/shell): how each sounds in chat; the UI kit checks each. */
  voices?: Record<string, unknown>;
  /** Each project's activity (GET /api/shell), by id: the rows' states from first paint, and what changed since. */
  activity?: Record<string, Activity>;
}

/** Projects' activity by id: only well-formed ones. */
export function activitiesOf(v: unknown): Record<string, Activity> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return {};
  const out: Record<string, Activity> = {};
  for (const [id, x] of Object.entries(v as Record<string, unknown>)) {
    const a = activityOf(x);
    if (a) out[id] = a;
  }
  return out;
}

/** The voices picked for Weemuus, by id: only objects (the UI kit's voiceOf checks their numbers). */
export function voicesOf(v: unknown): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return {};
  const out: Record<string, unknown> = {};
  for (const [id, x] of Object.entries(v as Record<string, unknown>)) if (x && typeof x === "object" && !Array.isArray(x)) out[id] = x;
  return out;
}

/** How a Weemuu thinks (culture.ts): how its face moves. */
export type Way = "explorer" | "maker" | "finisher" | "skeptic";
const WAY_WORDS: readonly string[] = ["explorer", "maker", "finisher", "skeptic"];

/** Only the four ways, by id. */
export function waysOf(v: unknown): Record<string, Way> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return {};
  const out: Record<string, Way> = {};
  for (const [id, w] of Object.entries(v as Record<string, unknown>)) if (typeof w === "string" && WAY_WORDS.includes(w)) out[id] = w as Way;
  return out;
}

/** Only faces with a #RRGGBB colour and an ears word, by id. */
export function facesOf(v: unknown): Record<string, { colour: string; ears: string }> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return {};
  const out: Record<string, { colour: string; ears: string }> = {};
  for (const [id, f] of Object.entries(v as Record<string, unknown>)) {
    const x = f as { colour?: unknown; ears?: unknown } | null;
    if (x && typeof x.colour === "string" && /^#[0-9a-f]{6}$/i.test(x.colour) && typeof x.ears === "string" && /^[a-z]{1,10}$/.test(x.ears)) out[id] = { colour: x.colour, ears: x.ears };
  }
  return out;
}

export const emptyCache = (): NavCache => ({ projects: null, states: {}, waiting: null, team: [], lessonWaits: false });

/** The cached nav data, or an empty one when it is missing or not ours. */
export function parseCache(raw: string | null): NavCache {
  if (!raw) return emptyCache();
  try {
    const v = JSON.parse(raw) as Partial<NavCache> | null;
    if (typeof v !== "object" || v === null) return emptyCache();
    const p = v.projects;
    const projects =
      p && Array.isArray(p.groups) && Array.isArray(p.loose)
        ? { groups: p.groups.filter(named).map((g) => ({ id: g.id, name: g.name, projects: (Array.isArray(g.projects) ? g.projects : []).filter(named).map((x) => ({ id: x.id, name: x.name })) })), loose: p.loose.filter(named).map((x) => ({ id: x.id, name: x.name })) }
        : null;
    return {
      projects,
      states: statesOf({ states: v.states }),
      waiting: typeof v.waiting === "number" && v.waiting >= 0 ? v.waiting : null,
      team: teamOf({ members: v.team }),
      lessonWaits: v.lessonWaits === true,
      ...(v.role === "admin" || v.role === "member" ? { role: v.role } : {}),
      ...(v.faces ? { faces: facesOf(v.faces) } : {}),
      ...(v.ways ? { ways: waysOf(v.ways) } : {}),
      ...(v.voices ? { voices: voicesOf(v.voices) } : {}),
      ...(v.activity ? { activity: activitiesOf(v.activity) } : {}),
    };
  } catch {
    return emptyCache();
  }
}

/** GET /api/shell (crew-server lean/shell.ts): everything the nav draws, in one answer. */
export interface ShellData {
  projects: { groups: NavGroup[]; loose: { id: string; name: string }[] };
  states: Record<string, TabState>;
  waiting: number;
  lessonWaits: boolean;
  team: TeamFace[];
  /** The faces the owner gave Weemuus, by agent id. */
  faces: Record<string, { colour: string; ears: string }>;
  /** How each Weemuu thinks, by agent id: how its face moves. */
  ways: Record<string, Way>;
  /** The voices picked for Weemuus, by agent id (none for one that has its own). */
  voices: Record<string, unknown>;
  rulesOff: number;
  mapWaiting: { open: number; lead: string | null } | null;
  /** Who is signed in (me.role); the owner when the shell doesn't say. */
  role: Role;
  /** Each project's activity, by id (left out for a project the shell sent none for). */
  activity: Record<string, Activity>;
}

/** GET /api/shell's answer for the nav, or null when it didn't answer with one. */
export function shellOf(status: number, body: unknown): ShellData | null {
  const projects = navGroups(status, body);
  if (!projects) return null;
  const b = body as { brands?: unknown; projects?: unknown; waiting?: unknown; lessonWaits?: unknown; team?: unknown; rulesOff?: unknown; mapWaiting?: unknown; me?: { role?: unknown } };
  const states: Record<string, TabState> = {};
  const activity: Record<string, Activity> = {};
  for (const p of [...(Array.isArray(b.brands) ? b.brands : []).flatMap((x) => (Array.isArray((x as { projects?: unknown })?.projects) ? ((x as { projects: unknown[] }).projects) : [])), ...(b.projects as unknown[])]) {
    const o = p as { id?: unknown; state?: unknown } | null;
    if (o && typeof o.id === "string" && (o.state === "needs" || o.state === "moving" || o.state === "resting")) states[o.id] = o.state;
    const a = activityOf(p);
    if (o && typeof o.id === "string" && a) activity[o.id] = a;
  }
  const faces: ShellData["faces"] = {};
  for (const m of Array.isArray(b.team) ? b.team : []) {
    const f = (m as { face?: unknown } | null)?.face as { colour?: unknown; ears?: unknown } | null | undefined;
    const id = (m as { id?: unknown } | null)?.id;
    if (typeof id === "string" && f && typeof f.colour === "string" && typeof f.ears === "string") faces[id] = { colour: f.colour, ears: f.ears };
  }
  const ways = waysOf(Object.fromEntries((Array.isArray(b.team) ? b.team : []).map((m) => [(m as { id?: unknown } | null)?.id, (m as { way?: unknown } | null)?.way]).filter(([id]) => typeof id === "string")));
  const voices = voicesOf(Object.fromEntries((Array.isArray(b.team) ? b.team : []).map((m) => [(m as { id?: unknown } | null)?.id, (m as { voice?: unknown } | null)?.voice]).filter(([id]) => typeof id === "string")));
  const map = b.mapWaiting as { open?: unknown; lead?: unknown } | null | undefined;
  return {
    projects,
    states,
    waiting: typeof b.waiting === "number" && b.waiting >= 0 ? b.waiting : 0,
    lessonWaits: b.lessonWaits === true,
    team: teamOf({ members: b.team }),
    faces,
    ways,
    voices,
    rulesOff: typeof b.rulesOff === "number" && Number.isInteger(b.rulesOff) && b.rulesOff >= 0 ? b.rulesOff : 0,
    mapWaiting: map && typeof map.open === "number" && (map.lead === null || typeof map.lead === "string") ? { open: map.open, lead: map.lead } : null,
    role: b.me?.role === "admin" || b.me?.role === "member" ? b.me.role : "owner",
    activity,
  };
}

/** GET /api/team's members, as the nav needs them. */
export function teamOf(body: unknown): TeamFace[] {
  const list = (body as { members?: unknown } | null)?.members;
  if (!Array.isArray(list)) return [];
  return list
    .filter((m): m is TeamFace => named(m) && typeof (m as { role?: unknown }).role === "string" && ["waiting", "working", "asleep"].includes((m as { status?: unknown }).status as string))
    .map((m) => ({ id: m.id, name: m.name, role: m.role, status: m.status }));
}

/**
 * Who "Tell" talks to, in words: the team's own Tech Lead by name, or "the Tech Lead" while the
 * team isn't read or has none (the dialog then offers to hire one). Never a made-up name.
 */
export function tellWho(lead: { name: string } | null): string {
  return lead ? lead.name : "the Tech Lead";
}

/** The Tech Lead, whom Tell talks to: by role, else the one called Duuni. */
export function leadOf(team: TeamFace[]): TeamFace | null {
  const role = (r: string) => r.trim().toLowerCase().replace(/[_\s]+/g, " ");
  return team.find((m) => role(m.role) === "tech lead") ?? team.find((m) => m.name.trim().toLowerCase() === "duuni") ?? null;
}

// Keys ----------------------------------------------------------------------------------

/** A key press the shell answers: ⌘K finds, C tells Duuni, G then N goes to Work (Your turn). */
export type ShellKey = "palette" | "tell" | "go" | "needs" | null;

export function shellKey(e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; typing: boolean }, afterG: boolean): ShellKey {
  if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") return "palette";
  if (e.typing || e.metaKey || e.ctrlKey || e.altKey) return null;
  const k = e.key.toLowerCase();
  if (afterG && k === "n") return "needs";
  if (k === "g") return "go";
  if (k === "c") return "tell";
  return null;
}

// Map my servers (plan "Terminal feel", M5; design "Map & decide"): the Tech Lead's proposed
// projects, grouped under the owner's main projects, as a board to shape and keep or leave out.
// Pure, so it is tested; map-servers.ts puts it on the page. GET /api/map-servers.

export interface Proposed {
  key: string;
  brand: string;
  name: string;
  about: string | null;
  repos: string[];
  servers: { id: string; label: string; dirs: string[] }[];
  sites: string[];
  why: string;
  sure: boolean;
  evidence: { k: string; v: string }[];
  /** A project there is already, to be placed under the main project; nothing is made. */
  move?: { projectId: string } | null;
}
export interface MapState {
  phase: "idle" | "surveying" | "thinking" | "ready" | "failed";
  error: string | null;
  lead: { id: string; name: string } | null;
  servers: { id: string; label: string; surveying: boolean; error: string | null; folders: number; sites: number }[];
  proposal: {
    id: string;
    at: string;
    brands: string[];
    summary: string;
    projects: Proposed[];
    unplaced: { repos: string[]; running: { server: string; what: string }[] };
    created: { key: string; projectId: string | null; error: string | null }[] | null;
  } | null;
}

export function isMapState(x: unknown): x is MapState {
  const s = x as MapState | null;
  return !!s && typeof s.phase === "string" && Array.isArray(s.servers) && (s.proposal === null || (typeof s.proposal === "object" && Array.isArray(s.proposal.projects)));
}

/** The owner's main projects from what they typed: "Photon, earnest.io and Greenleaf". */
export function brandsFrom(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(/,|\band\b|\n/)) {
    const t = part.trim();
    if (t && !out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t);
  }
  return out.slice(0, 8);
}

/** Each server's line while it is read: "Reading…", "4 folders · 2 web addresses", or why not. */
export function serverLine(s: MapState["servers"][number]): { text: string; tone: "busy" | "ok" | "bad" } {
  if (s.surveying) return { text: "Reading what runs…", tone: "busy" };
  if (s.error) return { text: s.error, tone: "bad" };
  return { text: `${s.folders} folder${s.folders === 1 ? "" : "s"} · ${s.sites} web address${s.sites === 1 ? "" : "es"}`, tone: "ok" };
}

export interface Group {
  brand: string;
  projects: Proposed[];
}
/** The projects under each main project, in the order the owner named them. */
export function groups(p: NonNullable<MapState["proposal"]>): Group[] {
  return p.brands.map((b) => ({ brand: b, projects: p.projects.filter((x) => x.brand === b) })).filter((g) => g.projects.length);
}

/** The sentence over the board, as the board shows it: what runs (ticked), what comes from a repo alone (unticked), and the rest. */
export function foundText(b: Board): string {
  const { running, githubOnly } = split(b);
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  const mains = new Set(running.map((x) => x.brand)).size;
  const placed = running.filter((x) => x.fixed).length;
  const guesses = running.filter((x) => x.sure === "guess").length;
  const parts = [running.length ? `${running.length} running on your servers, under ${n(mains, "main one", "main ones")}, ticked.` : "Nothing I read on your servers matches a repo yet."];
  if (placed) parts.push(`${placed === 1 ? "One is a project" : `${placed} are projects`} you have already: ${placed === 1 ? "it's" : "they're"} placed, not made.`);
  if (guesses) parts.push(`${guesses === 1 ? "One is a guess" : `${guesses} are guesses`}, from names alone.`);
  if (githubOnly.length) parts.push(`${githubOnly.length} more ${githubOnly.length === 1 ? "comes" : "come"} from repos that don't run on a server I read: below, unticked.`);
  const noRepo = b.running.length;
  const tray = reposIn(b, TRAY).length;
  const rest = [noRepo ? `${n(noRepo, "thing runs", "things run")} with no repo` : "", tray ? `${n(tray, "repo", "repos")} I couldn't place` : ""].filter(Boolean);
  if (rest.length) parts.push(`${rest.join(", and ")}.`.replace(/^./, (c) => c.toUpperCase()));
  return parts.join(" ");
}

/** The button: "Create 11 projects", "Create 11 projects, place 3", "Place 3 projects". */
export function createLabel(n: number, moves = 0): string {
  const ps = (k: number) => `${k} project${k === 1 ? "" : "s"}`;
  if (n && moves) return `Create ${ps(n)}, place ${moves}`;
  if (n) return `Create ${ps(n)}`;
  return moves ? `Place ${ps(moves)}` : "Keep at least one";
}

// The board (onboarding's landing, plan step 9, and Map my servers; the canvas's drag and drop): each repo is a chip in
// one project, or in "Couldn't place". The owner drags a chip to another project, onto a main
// project's "New project" to make one from it, or back to the tray; without a mouse, tap the chip,
// then Move here. Undo takes the last move back. Create sends the kept projects with the owner's
// edits (POST /api/map-servers/create: keys, repos, add). A project there is already is only placed.

export const TRAY = "none";
export type Sure = "sure" | "guess" | "here" | "new";
export interface BoardProject {
  key: string;
  brand: string;
  name: string;
  /** Where it runs: its servers and web addresses, or "no server yet · from your repo". */
  where: string;
  sure: Sure;
  /** A project there is already: placed under its main project, its repos as they are. */
  fixed: boolean;
  /** Runs on a server Duuni read (a service, a folder or a web address), or is a project already. */
  runs: boolean;
}
export interface Move {
  repo: string;
  from: string;
  to: string;
  /** Set when the move made a new project, so Undo takes it away again. */
  made?: string;
}
export interface Board {
  brands: string[];
  projects: BoardProject[];
  /** Each repo's project key, or TRAY. */
  at: Record<string, string>;
  off: Record<string, true>;
  /** Names the owner typed: a project's by key, a main project's by the name Duuni gave it. */
  names: Record<string, string>;
  brandNames: Record<string, string>;
  moved: Move | null;
  running: { server: string; what: string }[];
  /** The repos each proposed project came with, to tell the owner's edits apart. */
  first: Record<string, string[]>;
  /** Organise projects: each main project's name by its id (the proposal keys them by name). */
  labels?: Record<string, string>;
  /** Organise projects: projects whose repos can't leave now, and why (open work, a refresh). */
  locked?: Record<string, string>;
  /** Organise projects: projects no repo may go into now (the read yes, open work). */
  closed?: Record<string, true>;
  /** Organise projects: projects hidden (saved, or hidden on the board and not saved yet). */
  hidden?: Record<string, true>;
}

/** owner/name → name, as the chips show it. */
export const shortRepo = (r: string) => r.split("/").pop() ?? r;

export function whereLine(p: Pick<Proposed, "servers" | "sites" | "move">): string {
  if (p.move) return "already a project";
  const parts = [...p.servers.map((s) => s.label), ...p.sites];
  return parts.length ? parts.slice(0, 3).join(" · ") : "not running on a server I can read";
}

/** Runs on a server Duuni read: a service or folder there, or a web address; a project already counts. */
export const runsOn = (p: Pick<Proposed, "servers" | "sites" | "move">) => !!p.move || p.servers.length > 0 || p.sites.length > 0;

export function boardFrom(p: NonNullable<MapState["proposal"]>): Board {
  const at: Record<string, string> = {};
  const first: Record<string, string[]> = {};
  const projects = groups(p).flatMap((g) => g.projects);
  for (const x of projects) {
    first[x.key] = [...x.repos];
    for (const r of x.repos) at[r] = x.key;
  }
  for (const r of p.unplaced.repos) if (!at[r]) at[r] = TRAY;
  return {
    brands: groups(p).map((g) => g.brand).concat(p.brands.filter((b) => !projects.some((x) => x.brand === b))),
    projects: projects.map((x) => ({ key: x.key, brand: x.brand, name: x.name, where: whereLine(x), sure: x.move ? "here" : x.sure ? "sure" : "guess", fixed: !!x.move, runs: runsOn(x) })),
    at,
    // What runs is ticked; a project from a repo alone waits for the owner's tick.
    off: Object.fromEntries(projects.filter((x) => !runsOn(x)).map((x) => [x.key, true] as const)),
    names: {},
    brandNames: {},
    moved: null,
    running: p.unplaced.running,
    first,
  };
}

export const reposIn = (b: Board, key: string) => Object.keys(b.at).filter((r) => b.at[r] === key);
const fixedOf = (b: Board, key: string) => b.projects.find((p) => p.key === key)?.fixed ?? false;

/** The most repos one project takes (the server's MAX_REPOS_EACH). */
export const REPOS_EACH = 5;

/** May this repo go to `to`? Not out of or into a project there is already, not where it is, not into a full one, a locked or a closed one. */
export function canMove(b: Board, repo: string | null, to: string): boolean {
  if (!repo || !(repo in b.at)) return false;
  const from = b.at[repo]!;
  const full = to !== TRAY && reposIn(b, to).length >= REPOS_EACH;
  if (b.locked?.[from] || b.closed?.[to]) return false;
  return from !== to && !full && !fixedOf(b, from) && !fixedOf(b, to) && (to === TRAY || b.projects.some((p) => p.key === to));
}

/** Organise projects: a project under another main project (not one there is already, not to where it is). */
export function moveProject(b: Board, key: string, brand: string): Board {
  const p = b.projects.find((x) => x.key === key);
  if (!p || p.fixed || p.brand === brand || !b.brands.includes(brand)) return b;
  return { ...b, projects: b.projects.map((x) => (x.key === key ? { ...x, brand } : x)) };
}

export function moveRepo(b: Board, repo: string, to: string): Board {
  if (!canMove(b, repo, to)) return b;
  return { ...b, at: { ...b.at, [repo]: to }, moved: { repo, from: b.at[repo]!, to } };
}

/** A new project from a repo, under a main project: named after the repo, rename it once it's made. */
export function newProject(b: Board, repo: string, brand: string): Board {
  if (!repo || !(repo in b.at) || fixedOf(b, b.at[repo]!) || !b.brands.includes(brand)) return b;
  let n = b.projects.filter((p) => p.key.startsWith("n")).length + 1;
  while (b.projects.some((p) => p.key === `n${n}`)) n++;
  const key = `n${n}`;
  const project: BoardProject = { key, brand, name: shortRepo(repo), where: "no server yet · from your repo", sure: "new", fixed: false, runs: false };
  return { ...b, projects: [...b.projects, project], at: { ...b.at, [repo]: key }, moved: { repo, from: b.at[repo]!, to: key, made: key } };
}

export function undo(b: Board): Board {
  const m = b.moved;
  if (!m) return b;
  return { ...b, at: { ...b.at, [m.repo]: m.from }, projects: m.made ? b.projects.filter((p) => p.key !== m.made) : b.projects, moved: null };
}

export function toggle(b: Board, key: string): Board {
  const off = { ...b.off };
  if (off[key]) delete off[key];
  else off[key] = true;
  return { ...b, off };
}

export const chosenCount = (b: Board) => b.projects.filter((p) => !b.off[p.key]).length;

/** A project's name as the owner sees it: theirs if they typed one. */
export const nameOf = (b: Board, key: string) => b.names[key] ?? b.projects.find((p) => p.key === key)?.name ?? key;
/** A main project's name as the owner sees it. */
export const brandName = (b: Board, brand: string) => b.brandNames[brand] ?? b.labels?.[brand] ?? brand;

/** A name the owner typed, tidied; null when it can't be one (empty, too long, markup). */
export function cleanName(text: string): string | null {
  const t = text.trim().replace(/\s+/g, " ");
  return t && t.length <= 60 && !/[<>]/.test(t) ? t : null;
}

/** Rename a project (not one there is already). Typing its first name again drops the rename. */
export function rename(b: Board, key: string, text: string): Board {
  const p = b.projects.find((x) => x.key === key);
  const name = cleanName(text);
  if (!p || p.fixed || !name) return b;
  if (p.sure === "new") return { ...b, projects: b.projects.map((x) => (x.key === key ? { ...x, name } : x)) };
  const names = { ...b.names };
  if (name === p.name) delete names[key];
  else names[key] = name;
  return { ...b, names };
}

/** Rename a main project; not to another main project's name. */
export function renameBrand(b: Board, brand: string, text: string): Board {
  const name = cleanName(text);
  if (!name || !b.brands.includes(brand)) return b;
  if (b.brands.some((x) => x !== brand && brandName(b, x).toLowerCase() === name.toLowerCase())) return b;
  const brandNames = { ...b.brandNames };
  if (name === (b.labels?.[brand] ?? brand)) delete brandNames[brand];
  else brandNames[brand] = name;
  return { ...b, brandNames };
}

/** What Create sends: the kept proposed projects, the repos the owner changed, and the new ones. */
export function createBody(
  b: Board,
  proposalId: string,
): { proposalId: string; keys: string[]; repos?: Record<string, string[]>; add?: { brand: string; name: string; repos: string[] }[]; names?: Record<string, string>; brandNames?: Record<string, string> } {
  const kept = b.projects.filter((p) => !b.off[p.key]);
  const keys = kept.filter((p) => p.sure !== "new").map((p) => p.key);
  const repos: Record<string, string[]> = {};
  for (const p of kept) {
    if (p.sure === "new" || p.fixed) continue;
    const now = reposIn(b, p.key);
    const was = b.first[p.key] ?? [];
    if (now.length !== was.length || now.some((r) => !was.includes(r))) repos[p.key] = now;
  }
  const add = kept.filter((p) => p.sure === "new").map((p) => ({ brand: p.brand, name: p.name, repos: reposIn(b, p.key) }));
  const names = Object.fromEntries(Object.entries(b.names).filter(([k]) => keys.includes(k)));
  return {
    proposalId,
    keys,
    ...(Object.keys(repos).length ? { repos } : {}),
    ...(add.length ? { add } : {}),
    ...(Object.keys(names).length ? { names } : {}),
    ...(Object.keys(b.brandNames).length ? { brandNames: b.brandNames } : {}),
  };
}

/** The line under the board after a move, with Undo next to it. */
export function movedText(b: Board): { verb: string; repo: string; tail: string } | null {
  const m = b.moved;
  if (!m) return null;
  if (m.made) {
    const brand = b.projects.find((p) => p.key === m.made)?.brand;
    return { verb: "Made a new project from", repo: shortRepo(m.repo), tail: `, under ${brand ? brandName(b, brand) : "it"}. Tap its name to rename it.` };
  }
  const to = m.to === TRAY ? "Couldn't place" : b.projects.some((p) => p.key === m.to) ? nameOf(b, m.to) : "it";
  return { verb: "Moved", repo: shortRepo(m.repo), tail: ` to ${to}.` };
}

export const dragHint = (picked: string | null) =>
  picked ? `Moving ${shortRepo(picked)}: tap Move here on a project, or tap it again to cancel` : "Drag a repo to another project · or tap it, then Move here";

/** A main project's "New project" target, as the drag or the picked chip makes it. */
export function newLabel(brand: string, o: { hot: boolean; picked: string | null; live: boolean }): string {
  if (o.hot) return `Drop to make a new ${brand} project`;
  if (o.picked) return `New ${brand} project with ${shortRepo(o.picked)}`;
  if (o.live) return `New ${brand} project`;
  return "New project · drop a repo here";
}

export const SURE_WORDS: Record<Sure, string> = { sure: "sure", guess: "a guess", here: "already here", new: "new" };

/** Duuni's message over the board, once he has settled: the count in bold, then what waits for a tick. */
export function landingText(b: Board, first: string): { lead: string; count: string; rest: string } {
  const { running, githubOnly } = split(b);
  const groupsN = new Set(running.map((p) => p.brand)).size;
  const guesses = running.filter((p) => p.sure === "guess").length;
  const more = githubOnly.length
    ? ` ${githubOnly.length} more ${githubOnly.length === 1 ? "comes" : "come"} from repos that don't run on a server I read: they're below, unticked, for you to pick.`
    : "";
  const sure = running.length && guesses ? ` ${guesses === 1 ? "One is a guess" : `${guesses} are guesses`}.` : "";
  return {
    lead: `Welcome, ${first}. While you set up, I read your code and your servers. Here's what runs, as projects: `,
    count: running.length ? `${running.length} under ${groupsN} main ${groupsN === 1 ? "one" : "ones"}` : "nothing yet",
    rest: `.${sure}${more} Tap a name to rename it, drag a repo to move it.`,
  };
}

/** The tray's line: what's in it, from the proposal. */
export function trayText(b: Board): string {
  return reposIn(b, TRAY).length ? "Repos that don't run anywhere I can read, and that I couldn't place. Drag one into a project, or leave it here." : "Drag a repo here to leave it out.";
}

/** The board's two parts: what runs on a server Duuni read, and projects from a repo alone. */
export function split(b: Board): { running: BoardProject[]; githubOnly: BoardProject[] } {
  return { running: b.projects.filter((p) => p.runs), githubOnly: b.projects.filter((p) => !p.runs) };
}

// Organise projects: the
// company's projects as they are, on Map my servers' board (map-servers-view.ts, project-board.ts),
// grouped under their main projects with their repos as chips. The owner moves repos, renames, and
// puts projects under another main project; Undo takes the last change back; Save sends them all
// at once (POST /api/organise) and the server applies all or none. Pure, so it is tested.
import { isLevel, LEVEL_NAMES, type Level } from "./access-view.ts";
import { brandName, nameOf, shortRepo, type Board } from "./map-servers-view.ts";

export interface OrganiseProject {
  id: string;
  name: string;
  brandId: string | null;
  repos: string[];
  readYes: boolean;
  /** The project's access level (Off, Read, Work, Ship). A repo never moves into a project at a higher one. */
  access: Level;
  busy: string | null;
  fixed: boolean;
  /** Hidden by the owner: out of the nav, Home, search and the chat pickers, kept whole. */
  hidden: boolean;
  /** Why it can't be hidden now (open work; repos while not Off); null when it can. */
  mayHide: string | null;
}
export interface OrganiseState {
  brands: { id: string; name: string; fixed: boolean }[];
  projects: OrganiseProject[];
  map: { open: number; lead: string | null };
  /** After a Save that changed repos: each project's architecture re-read, started or skipped and why. */
  rereads?: { projectId: string; name: string; started: boolean; why: string | null }[];
}
export type MapWaiting = OrganiseState["map"];

const isStr = (v: unknown): v is string => typeof v === "string";
function isProject(x: unknown): x is OrganiseProject {
  const p = x as OrganiseProject | null;
  return !!p && isStr(p.id) && isStr(p.name) && (p.brandId === null || isStr(p.brandId)) && Array.isArray(p.repos) && p.repos.every(isStr) && typeof p.readYes === "boolean" && isLevel(p.access) && (p.busy === null || isStr(p.busy)) && typeof p.fixed === "boolean" && typeof p.hidden === "boolean" && (p.mayHide === null || isStr(p.mayHide));
}
export function isMapWaiting(x: unknown): x is MapWaiting {
  const m = x as MapWaiting | null;
  return !!m && typeof m.open === "number" && (m.lead === null || isStr(m.lead));
}
export function isOrganiseState(x: unknown): x is OrganiseState {
  const s = x as OrganiseState | null;
  return !!s && Array.isArray(s.brands) && s.brands.every((b) => !!b && isStr(b.id) && isStr(b.name) && typeof b.fixed === "boolean") && Array.isArray(s.projects) && s.projects.every(isProject) && isMapWaiting(s.map) && (s.rereads === undefined || (Array.isArray(s.rereads) && s.rereads.every((r) => !!r && isStr(r.projectId) && isStr(r.name) && typeof r.started === "boolean" && (r.why === null || isStr(r.why)))));
}

const listOf = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** What Save says: "Saved." and, when repos moved, which projects' architecture Weemuu reads again and which not, why. */
/** Why Save was refused, in the server's words (409 would_widen names the repo and both levels). */
export function refusedText(status: number, body: unknown): string {
  const b = body as { error?: unknown; message?: unknown } | null;
  const m = typeof b?.message === "string" && b.message.trim() ? b.message.trim() : null;
  if (b?.error === "would_widen") return m ?? "A repo can't move into a project where the team may do more with it. Lower that project's level first.";
  if (status === 0) return "Weemuu can't reach its server right now. Try again in a moment.";
  if (status === 401) return "You're signed out. Sign in and try again.";
  return m ?? "Weemuu couldn't save them. Try again.";
}

export function savedText(s: Pick<OrganiseState, "rereads">): string {
  const r = s.rereads ?? [];
  const on = r.filter((x) => x.started).map((x) => x.name);
  const off = r.filter((x) => !x.started);
  const parts = ["Saved."];
  if (on.length) parts.push(`Weemuu is reading the architecture of ${listOf(on)} again, from ${on.length === 1 ? "its" : "their"} repos as they are now (free, no agent).`);
  for (const x of off) parts.push(`Not ${x.name}: ${x.why ?? "it can't be read now."}`);
  return parts.join(" ");
}

/** The group for projects with no main project ("-" is never a brand id: those start with a letter or digit). */
export const NO_BRAND = "-";
export const NO_BRAND_NAME = "No main project";

/** A main project added on the board, not saved yet: "new-1", "new-2" (a brand id is a uuid). */
export const isNewBrand = (id: string) => /^new-\d{1,3}$/.test(id);

/** "+ New main project": an empty group at the top, named "New main project" (then 2, 3…) until renamed. */
export function addBrand(b: Board): Board {
  let n = 1;
  while (b.brands.includes(`new-${n}`)) n++;
  const key = `new-${n}`;
  const taken = (t: string) => b.brands.some((x) => brandName(b, x).toLowerCase() === t.toLowerCase());
  let label = "New main project";
  for (let i = 2; taken(label); i++) label = `New main project ${i}`;
  return { ...b, brands: [key, ...b.brands], labels: { ...(b.labels ?? {}), [key]: label } };
}

/** The board of the projects as they are: one chip per repo, Weemuu's own project fixed. */
export function boardOf(s: OrganiseState): Board {
  const at: Record<string, string> = {};
  const first: Record<string, string[]> = {};
  const locked: Record<string, string> = {};
  const closed: Record<string, true> = {};
  for (const p of s.projects) {
    first[p.id] = [...p.repos];
    for (const r of p.repos) at[r] = p.id;
    if (p.busy) locked[p.id] = p.busy;
    if (p.busy) closed[p.id] = true;
  }
  const loose = s.projects.some((p) => p.brandId === null || !s.brands.some((b) => b.id === p.brandId));
  // The owner's main projects first, Weemuu's own last, then the projects with none.
  const brands = [...s.brands.filter((b) => !b.fixed), ...s.brands.filter((b) => b.fixed)];
  return {
    brands: [...brands.map((b) => b.id), ...(loose ? [NO_BRAND] : [])],
    projects: s.projects.map((p) => ({
      key: p.id,
      brand: p.brandId && s.brands.some((b) => b.id === p.brandId) ? p.brandId : NO_BRAND,
      name: p.name,
      where: whereText(p),
      sure: "here",
      fixed: p.fixed,
      runs: true,
    })),
    at,
    off: {},
    names: {},
    brandNames: {},
    moved: null,
    running: [],
    first,
    labels: { ...Object.fromEntries(s.brands.map((b) => [b.id, b.name])), [NO_BRAND]: NO_BRAND_NAME },
    locked,
    closed,
    hidden: Object.fromEntries(s.projects.filter((p) => p.hidden).map((p) => [p.id, true as const])),
  };
}

/** Hide a project, or show it again, on the board (saved with the rest). */
export function setHidden(b: Board, key: string, hide: boolean): Board {
  const hidden = { ...(b.hidden ?? {}) };
  if (hide) hidden[key] = true;
  else delete hidden[key];
  return { ...b, hidden };
}

/** Why Hide can't go through for a project now, or null. Moving its repos out on the board counts. */
export function hideRefusal(s: OrganiseState, b: Board, key: string): string | null {
  const p = s.projects.find((x) => x.id === key);
  if (!p?.mayHide) return null;
  if (p.busy || /open work/.test(p.mayHide)) return p.mayHide;
  return Object.values(b.at).includes(key) ? p.mayHide : null;
}

/** The quiet line after a project's name: its repos, and what keeps repos in or out. */
export function whereText(p: Pick<OrganiseProject, "repos" | "access" | "busy" | "fixed">): string {
  if (p.fixed) return "Weemuu's own look";
  const n = `${p.repos.length} repo${p.repos.length === 1 ? "" : "s"}`;
  if (p.busy) return `${n} · work going on`;
  return `${n} · ${LEVEL_NAMES[p.access]}`;
}

/** Why a project takes no repo now, said once under it when the owner has a repo picked; null when it does. */
export function closedText(s: OrganiseState, key: string): string | null {
  const p = s.projects.find((x) => x.id === key);
  if (!p || p.fixed) return null;
  if (p.busy) return p.busy;
  return null;
}

export interface SaveBody {
  moves?: { repo: string; to: string }[];
  names?: Record<string, string>;
  brandNames?: Record<string, string>;
  brands?: Record<string, string | null>;
  /** Main projects to make, by their board key; `brands` may put a project under one. */
  newBrands?: Record<string, string>;
  /** Projects to hide (true) or show again (false). */
  hidden?: Record<string, boolean>;
}

/** What Save sends: only what differs from the projects as they are. */
export function changes(s: OrganiseState, b: Board): SaveBody {
  const moves = Object.keys(b.at)
    .filter((r) => !(b.first[b.at[r]!] ?? []).includes(r))
    .map((r) => ({ repo: r, to: b.at[r]! }));
  const names = Object.fromEntries(Object.entries(b.names).filter(([k, v]) => s.projects.find((p) => p.id === k)?.name !== v));
  const brandNames = Object.fromEntries(Object.entries(b.brandNames).filter(([k, v]) => k !== NO_BRAND && !isNewBrand(k) && s.brands.find((x) => x.id === k)?.name !== v));
  const newBrands = Object.fromEntries(b.brands.filter(isNewBrand).map((k) => [k, brandName(b, k)]));
  const brands: Record<string, string | null> = {};
  for (const p of b.projects) {
    const was = s.projects.find((x) => x.id === p.key);
    if (!was) continue;
    const now = p.brand === NO_BRAND ? null : p.brand;
    const before = was.brandId && s.brands.some((x) => x.id === was.brandId) ? was.brandId : null;
    if (now !== before) brands[p.key] = now;
  }
  const hidden: Record<string, boolean> = {};
  for (const p of s.projects) if (!!b.hidden?.[p.id] !== p.hidden) hidden[p.id] = !!b.hidden?.[p.id];
  return {
    ...(moves.length ? { moves } : {}),
    ...(Object.keys(names).length ? { names } : {}),
    ...(Object.keys(brandNames).length ? { brandNames } : {}),
    ...(Object.keys(brands).length ? { brands } : {}),
    ...(Object.keys(newBrands).length ? { newBrands } : {}),
    ...(Object.keys(hidden).length ? { hidden } : {}),
  };
}

export const changeCount = (body: SaveBody) =>
  (body.moves?.length ?? 0) + Object.keys(body.names ?? {}).length + Object.keys(body.brandNames ?? {}).length + Object.keys(body.brands ?? {}).length + Object.keys(body.newBrands ?? {}).length + Object.keys(body.hidden ?? {}).length;

/** The button: "Save 3 changes", or "Nothing to save". */
export const saveLabel = (n: number, busy = false) => (busy ? "Saving…" : n ? `Save ${n} change${n === 1 ? "" : "s"}` : "Nothing to save");

/** The owner's changes so far, the last one first to undo. */
export interface Draft {
  board: Board;
  past: { board: Board; text: string }[];
}
export const draftOf = (b: Board): Draft => ({ board: b, past: [] });

/** Keep a change, with the words for its Undo line; a board that didn't change is no change. */
export function apply(d: Draft, next: Board): Draft {
  if (next === d.board) return d;
  const text = describe(d.board, next);
  return text ? { board: next, past: [...d.past, { board: d.board, text }] } : { ...d, board: next };
}

export function undoLast(d: Draft): Draft {
  const last = d.past[d.past.length - 1];
  return last ? { board: last.board, past: d.past.slice(0, -1) } : d;
}

/** The last change, in words: "Moved photon-map to Photon lens." */
export function describe(a: Board, b: Board): string | null {
  const hid = b.projects.find((p) => !!a.hidden?.[p.key] !== !!b.hidden?.[p.key]);
  if (hid) return b.hidden?.[hid.key] ? `Hid ${nameOf(b, hid.key)}.` : `Showed ${nameOf(b, hid.key)} again.`;
  const added = b.brands.find((x) => !a.brands.includes(x));
  if (added) return `Added the main project ${brandName(b, added)}.`;
  const repo = Object.keys(b.at).find((r) => a.at[r] !== b.at[r]);
  if (repo) return `Moved ${shortRepo(repo)} to ${nameOf(b, b.at[repo]!)}.`;
  const placed = b.projects.find((p) => a.projects.find((x) => x.key === p.key)?.brand !== p.brand);
  if (placed) return `Put ${nameOf(b, placed.key)} under ${brandName(b, placed.brand)}.`;
  const renamed = b.projects.find((p) => nameOf(a, p.key) !== nameOf(b, p.key));
  if (renamed) return `Renamed ${nameOf(a, renamed.key)} to ${nameOf(b, renamed.key)}.`;
  const brand = b.brands.find((x) => brandName(a, x) !== brandName(b, x));
  if (brand) return `Renamed the main project ${brandName(a, brand)} to ${brandName(b, brand)}.`;
  return null;
}

/** The line at the top when Map my servers' proposal waits; null when none does. */
export function mapLine(m: MapWaiting): { lead: string; link: string } | null {
  if (!m.open) return null;
  const who = m.lead ?? "The Tech Lead";
  return { lead: `${who}'s map of your servers waits: ${m.open} proposed project${m.open === 1 ? "" : "s"}. `, link: `Review ${m.lead ? `${m.lead}'s` : "the"} map` };
}

/** The sidebar's link to it: "Review Duuni's map (17)", or null when nothing waits. */
export function mapLinkText(m: MapWaiting | null): string | null {
  if (!m?.open) return null;
  return `Review ${m.lead ? `${m.lead}'s` : "the"} map (${m.open})`;
}

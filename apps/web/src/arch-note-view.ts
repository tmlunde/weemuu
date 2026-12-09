// Made of › Architecture, how it runs (crew-server lean/architecture-note.ts, spaces/static-site.ts):
// the shapes of the architecture view's `site` (how the repo is published, as its files say) and
// `note` (the owner's own words and the keeper's explanation), checked before use, and the words
// the page says about them. Pure: no DOM; project.ts draws it.

export type HostKind = "github_pages" | "vercel" | "netlify" | "cloudflare" | "fly" | "amplify";
export interface Hosting {
  host: HostKind;
  name: string;
  domain: string | null;
  branch: string | null;
  build: string | null;
  from: string[];
  sure: boolean;
}
export interface Outside {
  name: string;
  what: string;
}
export interface Site {
  hosting: Hosting | null;
  services: Outside[];
}
export type Fallback = "signed_out" | "failed" | "no_team" | "paused";
export interface Explained {
  text: string | null;
  parts: { name: string; what: string }[];
  links: { from: string; to: string; what: string }[];
  runs: { where: string; needsServer: boolean } | null;
  questions: string[];
  by: { id: string; name: string } | null;
  note: string;
  at: string;
  runId: string | null;
  fallback: Fallback | null;
}
export interface ArchNote {
  text: string | null;
  at: string | null;
  explained: Explained | null;
  explaining: boolean;
  /** Who explains a note: the view's keeper, else the Tech Lead; null when there is no one. */
  who?: { id: string; name: string } | null;
}

export const MAX_NOTE = 500;
const FALLBACKS: readonly Fallback[] = ["signed_out", "failed", "no_team", "paused"];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const strOrNull = (v: unknown): v is string | null => v === null || isStr(v);
const strs = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);
const isWho = (v: unknown) => v === null || (isObj(v) && isStr(v.id) && isStr(v.name));

const isHosting = (v: unknown): v is Hosting => isObj(v) && isStr(v.host) && isStr(v.name) && strOrNull(v.domain) && strOrNull(v.branch) && strOrNull(v.build) && strs(v.from) && typeof v.sure === "boolean";

export function isSite(v: unknown): v is Site {
  return isObj(v) && (v.hosting === null || isHosting(v.hosting)) && Array.isArray(v.services) && v.services.every((s) => isObj(s) && isStr(s.name) && isStr(s.what));
}

const isExplained = (v: unknown): v is Explained =>
  isObj(v) &&
  strOrNull(v.text) &&
  Array.isArray(v.parts) &&
  v.parts.every((p) => isObj(p) && isStr(p.name) && isStr(p.what)) &&
  Array.isArray(v.links) &&
  v.links.every((l) => isObj(l) && isStr(l.from) && isStr(l.to) && isStr(l.what)) &&
  (v.runs === null || (isObj(v.runs) && isStr(v.runs.where) && typeof v.runs.needsServer === "boolean")) &&
  strs(v.questions) &&
  isWho(v.by) &&
  isStr(v.note) &&
  (v.fallback === null || (isStr(v.fallback) && (FALLBACKS as readonly string[]).includes(v.fallback)));

export function isArchNote(v: unknown): v is ArchNote {
  return isObj(v) && strOrNull(v.text) && strOrNull(v.at) && (v.explained === null || isExplained(v.explained)) && typeof v.explaining === "boolean" && (v.who === undefined || isWho(v.who));
}

/** "GitHub Pages → example.com (from main)": where a site published from git runs. */
export function whereLine(h: Hosting): string {
  const at = h.domain ? ` → ${h.domain}` : "";
  return `${h.name}${at}${h.branch ? ` (from ${h.branch})` : ""}`;
}

/** The quiet line under it: no server, and how Weemuu knows. */
export function whereWhy(h: Hosting): string {
  if (h.sure) return `No server needed: it runs from git. ${h.from.join(" and ")} says so.`;
  return `No server needed: it runs from git. Weemuu guessed ${h.name} from ${h.from.join(" and ")} and no build step.`;
}

/** "Outside services: table booking (booking.example.com), fonts (Google Fonts)." */
export function servicesLine(services: readonly Outside[]): string | null {
  if (!services.length) return null;
  return `Outside services: ${services.map((s) => `${s.what} (${s.name})`).join(", ")}.`;
}

/** The note's explanation, when it explains the note on the page (an older one doesn't). */
export const current = (n: ArchNote | undefined): Explained | null => (n?.text && n.explained && n.explained.note === n.text ? n.explained : null);

/** The name the field and the hero speak of: who explained, else who would, else the Tech Lead. */
export const explainer = (n: ArchNote | undefined, keeper: { name: string } | null): string => current(n)?.by?.name ?? n?.who?.name ?? keeper?.name ?? "the Tech Lead";

/** Why only the note shows, in one line. */
export function fallbackWords(f: Fallback, name: string): string {
  if (f === "signed_out") return `Claude is signed out, so ${name} couldn't explain it yet. Sign in again in Setup, then save again.`;
  if (f === "paused") return `${name} is paused, so your note stands as you wrote it.`;
  if (f === "no_team") return "No one keeps this view and there's no Tech Lead to explain it yet. Your note stands as you wrote it.";
  return `${name} couldn't explain it this time. Your note stands as you wrote it; save again to retry.`;
}

/**
 * Whether the field "Tell <name> how it runs" is open: when the owner is changing it, or the read
 * found little (no part and no host) and there is no note yet. Otherwise it is one quiet button.
 */
export function fieldOpen(o: { owner: boolean; editing: boolean; parts: number; site: Site | null | undefined; note: ArchNote | undefined }): boolean {
  if (!o.owner) return false;
  if (o.editing) return true;
  return !o.note?.text && !o.parts && !o.site?.hosting;
}

/** One sentence for a failed save. */
export function noteError(status: number): string {
  if (status === 0) return "Weemuu can't reach its server right now. Try again.";
  if (status === 401) return "You're signed out. Sign in and try again.";
  if (status === 403) return "Only the owner can say how a project runs.";
  if (status === 400) return `Say it in at most ${MAX_NOTE} characters.`;
  if (status === 404) return "Weemuu can't find this project any more.";
  return "It didn't save. Try again.";
}

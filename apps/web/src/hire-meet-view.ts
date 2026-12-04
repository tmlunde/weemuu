// What Meet <name> shows (H2; the design canvas's Meet-Isa and Meet-Kooti boards), kept apart
// from the DOM. Shapes are crew-server's POST /api/hires/draft and /sample (lean/hire-draft.ts).
import { isWay, WAY_NAMES, type RoleChoice, type Way } from "./hire-view.ts";

export const MAX_DRAFT_PERSONALITY = 900;
export const MAX_CARES = 200;
export const MAX_SENTENCE = 300;
export const MAX_CHANGE = 200;

export interface Profile {
  name: string;
  role: string;
  way: Way;
  personality: string;
  cares: string;
  inspiredBy: string | null;
}
export type Fallback = "signed_out" | "failed" | "no_team" | "paused";
export interface Drafted {
  profile: Profile;
  fallback: Fallback | null;
}
export interface Sampled {
  question: string;
  reply: string | null;
  fallback: Fallback | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isStr = (v: unknown): v is string => typeof v === "string";
export const isFallback = (v: unknown): v is Fallback | null => v === null || v === "signed_out" || v === "failed" || v === "no_team" || v === "paused";

export const isProfile = (v: unknown): v is Profile =>
  isObj(v) && isStr(v.name) && isStr(v.role) && isWay(v.way) && isStr(v.personality) && isStr(v.cares) && (v.inspiredBy === null || isStr(v.inspiredBy));
export const isDrafted = (v: unknown): v is Drafted => isObj(v) && isProfile(v.profile) && isFallback(v.fallback);
export const isSampled = (v: unknown): v is Sampled => isObj(v) && isStr(v.question) && (v.reply === null || isStr(v.reply)) && isFallback(v.fallback);

/** Where Meet starts: a role (Who's next?'s name and way), or the owner's one sentence. */
export type MeetFrom = { kind: "role"; role: string; name: string; way: Way | null } | { kind: "describe"; sentence: string };

/** The request body for a first draft; `run: false` asks for the role's defaults only. */
export function draftBody(from: MeetFrom, run = true): Record<string, unknown> {
  if (from.kind === "describe") return { describe: from.sentence };
  return { role: from.role, name: from.name, ...(from.way ? { way: from.way } : {}), ...(run ? {} : { run: false }) };
}

/** The role's defaults when crew-server can't be asked: the template's own lines, before the worker model's. */
export function localDefaults(c: RoleChoice, name: string, way: Way | null): Profile {
  const lines = c.personality.split("\n");
  const cut = lines.findIndex((l) => l.startsWith("You work like Claude Code") || l.startsWith("You work only in"));
  const own = (cut > 0 ? lines.slice(0, cut) : lines.slice(0, 3)).join("\n").replaceAll("{name}", name);
  return { name, role: c.id, way: way ?? c.way ?? "maker", personality: own.slice(0, MAX_DRAFT_PERSONALITY), cares: "", inspiredBy: null };
}

/** "Designer · Explorer". */
export const roleWay = (label: string, way: Way) => `${label} · ${WAY_NAMES[way]}`;

/** What Meet says when the draft is the defaults (or a change didn't take). */
export function fallbackText(f: Fallback | null, o: { change?: boolean } = {}): string | null {
  if (!f) return null;
  if (f === "signed_out") return o.change ? "Claude isn't connected, so nothing changed." : "Claude isn't connected. The role's defaults are ready.";
  return o.change ? "Weemuu couldn't change it just now. Nothing changed." : "Weemuu couldn't draft just now. The role's defaults are ready.";
}

/** A refusal from the draft routes: crew-server's own words (the per-minute cap, a bad field), else the calm line. */
export function draftError(status: number, body: unknown, change = false): string {
  const b = isObj(body) ? body : {};
  if ((status === 429 || status === 400) && isStr(b.message) && b.message.trim()) return b.message;
  if (status === 401) return "You're signed out. Sign in and try again.";
  return change ? "Weemuu couldn't change it just now. Nothing changed." : "Weemuu couldn't draft just now. The role's defaults are ready.";
}

/** The POST /api/hires body for a drafted profile: what they care about goes in as values. */
export function hireBody(p: Profile, face: { colour: string; ears: string } | null, voice: object | null = null): Record<string, unknown> {
  return { role: p.role, name: p.name.trim(), personality: p.personality.trim(), way: p.way, values: p.cares.trim(), ...(face ? { face } : {}), ...(voice ? { voice } : {}) };
}

/** "Inspired by Otto Neurath, but Isa is their own person." */
export const inspiredText = (p: Profile) => (p.inspiredBy ? `Inspired by ${p.inspiredBy}, but ${p.name} is their own person.` : null);

/** Bob, the easter egg (crew-server lean/bob.ts): any Weemuu named Bob falls asleep and does nothing. */
export const isBob = (name: string | null | undefined): boolean => (name ?? "").trim().toLowerCase() === "bob";
export const BOB_NOTE = "Bob is special: he falls asleep and does nothing. He costs nothing, takes no tasks, and has an excuse for everything.";

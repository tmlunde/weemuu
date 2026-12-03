// What the home page says once the owner is signed in, kept apart from the DOM so it can
// be tested. Shapes match crew-server's GET /api/home (lean/shell.ts) and GET /api/setup/state.
import { teamNames, type QueueItem } from "./queue-view.ts";
import { isProjectStatus, type ProjectStatus } from "./status-line.ts";
import { sitePath } from "@workforce/shared/site-path";
import { coffeeOf, weatherOf, type Coffee, type HomeWeather } from "./coffee-view.ts";

const codeOf = (body: unknown): unknown => (typeof body === "object" && body !== null ? (body as { error?: unknown }).error : undefined);
/** GET /api/home (crew-server lean/shell.ts): Home in one answer. */
export interface HomeData {
  needs: QueueItem[];
  /** The team's names by id, for who asks. */
  names: Map<string, string>;
  /** example: Weemuu's example project (crew-server lean/example.ts), not one of the owner's own. */
  projects: { id: string; name: string; example?: boolean }[];
  statuses: Record<string, ProjectStatus | null>;
  /** GET /api/setup/state's body, for setupNotes; null when it couldn't be read. */
  setup: unknown;
  /** GET /api/setup/readiness's body, for the Prepare card; null when it couldn't be read. */
  readiness: unknown;
  /** The team as Home has it, with each one's way (the coffee machine's mugs). */
  team: HomeMember[];
  /** The coffee machine (coffee-view.ts): today's one or two lines; null on a quiet day. */
  coffee: Coffee | null;
  /** The owner's weather from earnest.io (coffee-view.ts weatherOf); null without it. */
  weather: HomeWeather | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** GET /api/home's answer, or null when it didn't answer with one. Bad parts are left out. */
export function homeOf(status: number, body: unknown): HomeData | null {
  if (status !== 200 || !isObj(body) || !Array.isArray(body.needs) || !Array.isArray(body.projects)) return null;
  const needs = (body.needs as unknown[]).filter((i): i is QueueItem => isObj(i) && typeof i.id === "string" && typeof i.title === "string" && typeof i.kind === "string" && i.status === "waiting");
  const projects: HomeData["projects"] = [];
  const statuses: HomeData["statuses"] = {};
  for (const p of body.projects as unknown[]) {
    if (!isObj(p) || typeof p.id !== "string" || typeof p.name !== "string") continue;
    projects.push(p.example === true ? { id: p.id, name: p.name, example: true } : { id: p.id, name: p.name });
    statuses[p.id] = isProjectStatus(p.status) ? p.status : null;
  }
  return { needs, names: teamNames({ members: body.team }), projects, statuses, setup: body.setup ?? null, readiness: body.readiness ?? null, coffee: coffeeOf(body.coffee), weather: weatherOf(body.weather), team: teamOf(body.team) };
}

export interface HomeMember {
  id: string;
  name: string;
  role: string;
  way: "explorer" | "maker" | "finisher" | "skeptic" | null;
}

const WAYS: readonly string[] = ["explorer", "maker", "finisher", "skeptic"];

/** GET /api/home's team, those that fit. */
export function teamOf(v: unknown): HomeMember[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((m) => (isObj(m) && typeof m.id === "string" && typeof m.name === "string" && m.name.trim() ? [{ id: m.id, name: m.name.trim(), role: typeof m.role === "string" ? m.role : "", way: WAYS.includes(m.way as string) ? (m.way as HomeMember["way"]) : null }] : []));
}

/** The line under the summary when Home couldn't be read. */
export const HOME_UNREAD = "Weemuu couldn't read what needs you right now.";

/**
 * Where to go after signing in: the ?next= path a page sent the owner from, if it is a path on
 * this site (the shared rule, checked before and after normalising), else null.
 */
export const nextPath = (search: string): string | null => sitePath(new URLSearchParams(search).get("next"));

/** The sign-in link from a page: back to this page and its hash afterwards. */
export const signInHref = (loc: { pathname: string; search: string; hash: string }) => `/?next=${encodeURIComponent(`${loc.pathname}${loc.search}${loc.hash}`)}`;


const STEP_NAMES: Record<string, string> = { name: "naming your Weemuu", you: "telling your Weemuus who you are", claude: "connecting Claude", github: "connecting GitHub", servers: "connecting your servers", telegram: "connecting Telegram" };

/**
 * What Home says about setup, from GET /api/setup/state: Claude signed out comes first (chats
 * pause and the Weemuus wait), then a setup that isn't finished. Nothing when all is well.
 * neverConnected: Claude was never signed in here (the Claude step isn't done), so the words
 * are "Connect Claude", not "Sign in again". An unfinished setup whose next step is Claude is
 * said by the Claude banner alone, not by a second card.
 */
export function setupNotes(status: number, body: unknown): { claudeOut: boolean; ranOut: boolean; neverConnected: boolean; unfinished: { text: string; href: string } | null } {
  const none = { claudeOut: false, ranOut: false, neverConnected: false, unfinished: null };
  if (status !== 200 || typeof body !== "object" || body === null) return none;
  const s = body as { signedIn?: unknown; next?: unknown; steps?: { claude?: unknown }; claude?: { installed?: unknown; signedIn?: unknown; ranOut?: unknown } };
  if (s.signedIn !== true) return none;
  const claudeOut = s.claude?.signedIn === false;
  const ranOut = claudeOut && s.claude?.ranOut === true;
  const neverConnected = claudeOut && !ranOut && !s.steps?.claude;
  const next = typeof s.next === "string" && s.next in STEP_NAMES && !(claudeOut && s.next === "claude") ? s.next : null;
  return { claudeOut, ranOut, neverConnected, unfinished: next ? { text: `Setup isn't finished. Next is ${STEP_NAMES[next]}.`, href: `/setup.html#${next}` } : null };
}

/** The Claude banner on Home, Chats and a chat: never connected, ran out, or signed out. */
export function claudeOutWords(ranOut: boolean, neverConnected = false): { title: string; text: string; button: string } {
  if (neverConnected) return { title: "Claude isn't connected yet", text: "Your Weemuus think with Claude. Connect it, and they can chat and work.", button: "Connect Claude" };
  return ranOut
    ? { title: "Claude's sign-in ran out", text: "Chats are paused and your Weemuus are waiting. Nothing is lost. Sign in again to carry on.", button: "Sign in again" }
    : { title: "Claude is signed out", text: "Chats are paused and your Weemuus are waiting. Nothing is lost.", button: "Sign in again" };
}

/** Before anyone has claimed this Weemuu, every route but setup answers 403 not_claimed. */
export const notClaimed = (status: number, body: unknown) => status === 403 && codeOf(body) === "not_claimed";

/**
 * The welcome card on Home (part 8b, A-3): shown once, when weemuu.com has just handed a new
 * member or admin here (?welcome=1). Never for the owner, who set the team up.
 */
export function welcomeOf(search: string, session: unknown): { title: string; text: string } | null {
  if (new URLSearchParams(search).get("welcome") !== "1" || !isObj(session)) return null;
  const role = session.role;
  if (role !== "member" && role !== "admin") return null;
  const first = typeof session.name === "string" ? session.name.trim().split(/\s+/)[0] : "";
  return {
    title: first ? `Welcome to the team, ${first}.` : "Welcome to the team.",
    text: `You're on it as ${role === "admin" ? "an Admin" : "a Member"}. These are the Weemuus you work with.`,
  };
}

/** Who is signed in, from GET /api/session (part 8b); the owner when it doesn't say. */
export function roleOf(session: unknown): "owner" | "admin" | "member" {
  const r = isObj(session) ? session.role : null;
  return r === "admin" || r === "member" ? r : "owner";
}

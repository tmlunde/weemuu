// The server's routes: app.ts tries these in order after the sign-in
// check (who-may.ts says what a member may reach); a path none answers is a 404. Each part adds
// its routes in wire/lean.ts (lean spec §3).
import { HttpError, handled, NEXT, sendJson, type PlainRoute } from "../http-core.ts";
import type { IncomingMessage } from "node:http";
import type { Home, Names, Shell, ShellReader } from "./shell.ts";
import { whoOf, type Who } from "./who-may.ts";

export interface LeanDeps {
  shell: Pick<ShellReader, "shell" | "home" | "names">;
  /** The projects someone is on; null: every one (the owner). lean/people.ts. */
  projectsOf?: (who: Who) => Promise<Set<string> | null>;
}

/** GET only; anything else on a lean path is 405. `passOn`: a query this route doesn't answer (a 404). */
function get(path: string, read: (req: IncomingMessage) => Promise<unknown>, passOn: string[] = []): PlainRoute {
  return (req, res, p) =>
    handled(async () => {
      if (p !== path) return NEXT;
      const q = new URL(req.url ?? "/", "http://localhost").searchParams;
      if (passOn.some((k) => q.has(k))) return NEXT;
      if ((req.method ?? "GET") !== "GET") throw new HttpError(405, "method_not_allowed");
      return sendJson(res, 200, await read(req));
    });
}

/**
 * Part 1, every page: the nav, Home and Find. /api/names?task=|plan= (an old id to its PHO-12
 * name) is a 404: a task is found by its ref (GET /api/names/:ref, lean/work-routes.ts).
 * Someone who isn't the owner gets the projects they are on only (who-may.ts projectWhere).
 */
export function leanRoutes(d: LeanDeps): PlainRoute[] {
  const mine = async (req: IncomingMessage) => (d.projectsOf ? d.projectsOf(whoOf(req)) : whoOf(req).role === "owner" ? null : new Set<string>());
  return [
    get("/api/shell", async (req) => shellFor(whoOf(req), await d.shell.shell(), await mine(req))),
    get("/api/home", async (req) => homeFor(whoOf(req), await d.shell.home(), await mine(req))),
    get("/api/names", async (req) => namesFor(await d.shell.names(), await mine(req)), ["task", "plan"]),
  ];
}

/**
 * The nav for whoever asks (part 8b): `me` says their role, so the web hides what they can't
 * open. Someone who isn't the owner can't answer Needs you, lessons or the map's proposal, so
 * no count of them; their projects show no Needs-you state; only the projects they are on
 * (`mine`), and only the brands with one of those.
 */
export function shellFor(who: Who & { name?: string }, s: Shell, mine: Set<string> | null = null): Shell & { me: { role: Who["role"] } } {
  if (who.role === "owner") return { ...s, me: { role: "owner" } };
  // Their projects show no Needs-you state or count; who works there and when it last moved stay.
  const calm = (p: Shell["projects"][number]) => ({ ...p, state: p.state === "needs" ? (p.working.length ? ("moving" as const) : ("resting" as const)) : p.state, waiting: 0 });
  const on = (p: { id: string }) => !!mine?.has(p.id);
  return {
    ...s,
    brands: s.brands.map((b) => ({ ...b, projects: b.projects.filter(on).map(calm) })).filter((b) => b.projects.length > 0),
    projects: s.projects.filter(on).map(calm),
    waiting: 0,
    lessonWaits: false,
    mapWaiting: null,
    rulesOff: 0,
    team: s.team.map((m) => ({ ...m, status: m.status === "waiting" ? ("asleep" as const) : m.status })),
    me: { role: who.role },
  };
}

/** Home for whoever asks: someone who isn't the owner sees no asks, no setup and no readiness, and the projects they are on. */
export function homeFor(who: Who, h: Home, mine: Set<string> | null = null): Home {
  if (who.role === "owner") return h;
  return {
    ...h,
    needs: [],
    team: h.team.map((m) => ({ ...m, status: m.status === "waiting" ? ("asleep" as const) : m.status })),
    projects: h.projects.filter((p) => !!mine?.has(p.id)).map((p) => ({ ...p, status: { ...p.status, waiting: { count: 0, first: null }, waitingItems: [] } })),
    setup: null,
    readiness: null,
    // The coffee machine: only lines whose facts are all from a project they are on.
    coffee: coffeeFor(h.coffee, mine),
    // The owner's city and weather are the owner's.
    weather: null,
  };
}

const coffeeFor = (c: Home["coffee"], mine: Set<string> | null): Home["coffee"] => {
  const lines = c?.lines.filter((l) => l.projectId !== null && !!mine?.has(l.projectId)) ?? [];
  return c && lines.length ? { ...c, lines } : null;
};

/** Find and the @ list: the projects whoever asks is on (null: every one), and the team. */
export function namesFor(n: Names, mine: Set<string> | null): Names {
  if (!mine) return n;
  const entries = n.entries.filter((e) => e.kind !== "project" || mine.has(e.id.replace(/^project:/, "")));
  return { entries, keys: n.keys.filter((k) => entries.some((e) => e.kind === "project" && e.key === k)) };
}

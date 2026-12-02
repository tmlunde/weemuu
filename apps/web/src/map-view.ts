// Where it runs (lean spec §1: map.html folded into Made of › Architecture, the "runs" section of
// GET /api/projects/:id/made-of?view=architecture): which checked server runs which part, from the
// repo and the servers' read-only checks. It flags what runs but the repo doesn't know, what the
// repo has but nothing runs, and deploys behind main. Pure, so it is tested; project.ts draws it.
import { checkedWords, SERVICE_STATES, serviceWords, type ServiceState } from "./servers-view.ts";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const strOrNull = (v: unknown): v is string | null => v === null || isStr(v);
const numOrNull = (v: unknown): v is number | null => v === null || (typeof v === "number" && Number.isFinite(v));
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => isStr(v) && (list as readonly string[]).includes(v);

export const MAP_ISSUES = ["not_in_repo", "missing", "behind_main"] as const;
export type MapIssue = (typeof MAP_ISSUES)[number];
export interface MapPart {
  name: string;
  fromRepo: boolean;
  server: { id: string; label: string } | null;
  service: string | null;
  state: ServiceState;
  deploy: { commit: string | null; behindMain: number | null; path?: string } | null;
  issue: MapIssue | null;
  /** The repo file that names this part, like deploy/compose.yml. */
  declaredIn?: string | null;
}
export interface ServerMap {
  projectId: string;
  checkedAt: string | null;
  parts: MapPart[];
}

const isPart = (v: unknown): v is MapPart =>
  isObj(v) &&
  isStr(v.name) &&
  typeof v.fromRepo === "boolean" &&
  (v.server === null || (isObj(v.server) && isStr(v.server.id) && isStr(v.server.label))) &&
  strOrNull(v.service) &&
  oneOf(SERVICE_STATES, v.state) &&
  (v.deploy === null || (isObj(v.deploy) && strOrNull(v.deploy.commit) && numOrNull(v.deploy.behindMain))) &&
  (v.issue === null || oneOf(MAP_ISSUES, v.issue)) &&
  (v.declaredIn === undefined || strOrNull(v.declaredIn));

export function isServerMap(v: unknown): v is ServerMap {
  return isObj(v) && isStr(v.projectId) && strOrNull(v.checkedAt) && Array.isArray(v.parts) && v.parts.every(isPart);
}

/** What's wrong with one part of the map, in a sentence; null when it matches. */
export function issueWords(p: MapPart): string | null {
  const where = p.server ? ` on ${p.server.label}` : "";
  if (p.issue === "not_in_repo") return `${p.service ?? p.name} runs${where}, but the repo doesn't mention it, so a redeploy won't bring it back.`;
  if (p.issue === "missing") return `The repo has ${p.name}, but no checked server runs it.`;
  if (p.issue === "behind_main") {
    const n = p.deploy?.behindMain;
    return `${p.name}${where} is ${n ? `${n} commit${n === 1 ? "" : "s"}` : ""} behind main.`.replace(" is  behind", " is behind");
  }
  return null;
}

/** The map grouped by server, with the parts no server runs last. */
export function mapByServer(m: ServerMap): { server: { id: string; label: string } | null; parts: MapPart[] }[] {
  const groups = new Map<string, { server: { id: string; label: string } | null; parts: MapPart[] }>();
  for (const p of m.parts) {
    const key = p.server?.id ?? "";
    const g = groups.get(key) ?? { server: p.server, parts: [] };
    g.parts.push(p);
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => (a.server ? (b.server ? a.server.label.localeCompare(b.server.label) : -1) : 1));
}

/** The map's headline: everything matches, or how many things differ. */
export function mapHeadline(m: ServerMap): string {
  if (!m.checkedAt) return "No server is checked yet for this project.";
  const n = m.parts.filter((p) => p.issue).length;
  return n === 0 ? "Everything matches the repo." : `${n} thing${n === 1 ? "" : "s"} differ${n === 1 ? "s" : ""} from the repo.`;
}

/** The architecture's "runs": the map, and the servers it was read from, with when each was checked. */
export interface Runs extends ServerMap {
  servers: { id: string; label: string; checkedAt: string | null }[];
}

export function isRuns(v: unknown): v is Runs {
  if (!isServerMap(v)) return false;
  const servers = (v as unknown as { servers?: unknown }).servers;
  return Array.isArray(servers) && servers.every((x) => isObj(x) && isStr(x.id) && isStr(x.label) && strOrNull(x.checkedAt));
}

/** One part's row, in words: its pill, the deploy line, where the repo declares it, and what's wrong. */
export function partWords(p: MapPart): { runsAs: string | null; notInRepo: boolean; pill: { text: string; tone: "ok" | "warn" | "failed" | "none" }; deploy: string | null; declaredIn: string | null; issue: string | null } {
  // Before any check, a part's state is unknown: "Not checked", never missing.
  const w = p.issue === "missing" ? { text: "Not running", tone: "failed" as const } : serviceWords({ state: p.state, restarts24h: null });
  const deploy = p.deploy?.commit ? `${p.deploy.commit.slice(0, 7)}${p.deploy.behindMain ? ` · ${p.deploy.behindMain} behind main` : p.deploy.behindMain === 0 ? " · up to date" : ""}` : null;
  return {
    runsAs: p.service && p.service !== p.name ? p.service : null,
    notInRepo: !p.fromRepo,
    pill: p.issue ? { text: p.issue === "behind_main" ? "Behind main" : p.issue === "not_in_repo" ? "Differs" : w.text, tone: p.issue === "missing" ? "failed" : "warn" } : w,
    deploy: deploy && p.issue !== "behind_main" ? `Deploy ${deploy}` : null,
    declaredIn: p.declaredIn ?? null,
    issue: issueWords(p),
  };
}

/** The line over the map: when the servers were checked. */
export const runsChecked = (r: Pick<ServerMap, "checkedAt">): string => checkedWords(r.checkedAt);

/** Where to link this project's servers, when nothing is mapped yet. */
export const linkServersHref = (projectId: string) => `/new-project.html#servers/${encodeURIComponent(projectId)}`;

/** The section's own address on Made of (what map.html now opens). */
export const runsHref = (projectId: string) => `/project.html?id=${encodeURIComponent(projectId)}&view=architecture#runs`;

/** The words the map ends with. */
export const RUNS_NOTE = "This map is read only. Every Weemuu may read these servers through the read-only checks; changing one needs the write grant you give it, and never happens in Plan mode. Every command is logged. pm2 apps aren't checked yet.";
export const RUNS_EMPTY = { title: "Nothing to map yet.", text: "Link this project's servers with Check this server on, then check them. The map fills in from the repo and those checks." };

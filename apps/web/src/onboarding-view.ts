// Projects › New project (lean spec §1 new-project): the shapes crew-server sends, checked before
// use, and what the wizard says about them. Pure: no DOM.
//
// The owner picks 1 to 5 repos, names the project, picks its access level (Off, Read, Work, Ship;
// Read by default: the owner's press on Create is the level's yes) and, if they like, who keeps
// its views. Then the servers it runs on. Weemuu clones and scans by itself, with no agent; while
// the project is Off, nothing reads it and the clone waits, saying so.
import type { Level } from "./access-view.ts";

export const MAX_REPOS = 5;

export const STEP_IDS = ["clone", "scan", "servers", "server_map"] as const;
export type StepId = (typeof STEP_IDS)[number];
export const STEP_STATES = ["todo", "running", "done", "failed"] as const;
export type StepState = (typeof STEP_STATES)[number];

export interface OnboardingStep {
  id: StepId;
  state: StepState;
  reason: string | null;
  /** When the step last changed. */
  at: string | null;
}

export interface Onboarding {
  projectId: string;
  steps: OnboardingStep[];
  /** crew-server's own path for the project. */
  projectHref?: string;
  /** The project's repos, the main one first. */
  repos?: string[];
  /** Design files the scan found in the repos. */
  designFiles?: number | null;
  /** Who keeps each view, when the owner picked someone. */
  keepers?: { architecture?: Keeper | null; designs?: Keeper | null };
}
export interface Keeper {
  agentId: string;
  name: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isKeeper = (v: unknown) => v === undefined || v === null || (isObj(v) && isStr(v.agentId) && isStr(v.name));
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => isStr(v) && (list as readonly string[]).includes(v);

export function isOnboarding(v: unknown): v is Onboarding {
  return (
    isObj(v) &&
    isStr(v.projectId) &&
    Array.isArray(v.steps) &&
    v.steps.every((s) => isObj(s) && oneOf(STEP_IDS, s.id) && oneOf(STEP_STATES, s.state) && (s.reason === null || isStr(s.reason)) && (s.at === null || isStr(s.at))) &&
    (v.projectHref === undefined || isStr(v.projectHref)) &&
    (v.designFiles === undefined || v.designFiles === null || (typeof v.designFiles === "number" && Number.isInteger(v.designFiles) && v.designFiles >= 0)) &&
    (v.repos === undefined || (Array.isArray(v.repos) && v.repos.every(isStr))) &&
    (v.keepers === undefined || (isObj(v.keepers) && isKeeper(v.keepers.architecture) && isKeeper(v.keepers.designs)))
  );
}

/** POST /api/projects answers 201 {projectId, onboarding}. */
export function asOnboarded(v: unknown): { projectId: string; onboarding: Onboarding } | null {
  return isObj(v) && isStr(v.projectId) && isOnboarding(v.onboarding) ? { projectId: v.projectId, onboarding: v.onboarding } : null;
}

/** What POST /api/projects takes. */
export interface CreateBody {
  connectionId: string;
  repos: string[];
  name: string;
  brandId?: string;
  keepers?: { architecture?: string; designs?: string };
  access: Level;
  /** Picked repos that come through another GitHub connection than connectionId (a token for repos on other accounts). */
  repoConnections?: Record<string, string>;
}

/** The body for Create: keepers only when picked, the main project only when there is one. */
export function createBody(o: { connectionId: string; repos: string[]; name: string; brandId: string; architecture: string; designs: string; access: Level; via?: Record<string, string> }): CreateBody {
  const keepers = { ...(o.architecture ? { architecture: o.architecture } : {}), ...(o.designs ? { designs: o.designs } : {}) };
  const other = Object.fromEntries(o.repos.filter((r) => o.via?.[r] && o.via[r] !== o.connectionId).map((r) => [r, o.via![r]!]));
  return { connectionId: o.connectionId, repos: o.repos, name: o.name.trim(), ...(o.brandId ? { brandId: o.brandId } : {}), ...(Object.keys(keepers).length ? { keepers } : {}), access: o.access, ...(Object.keys(other).length ? { repoConnections: other } : {}) };
}

/**
 * The repos of every GitHub connection as one list, each with the connection it comes through:
 * the app's first, then a token's (repos on other accounts). A repo both can see is listed once,
 * through the one that shares it with Weemuu, else the first.
 */
export function mergeRepos<R extends { fullName: string; allowed?: boolean }>(lists: { connectionId: string; repos: R[] }[]): (R & { connectionId: string })[] {
  const out = new Map<string, R & { connectionId: string }>();
  for (const l of lists)
    for (const r of l.repos) {
      const k = r.fullName.toLowerCase();
      const had = out.get(k);
      if (!had || (!had.allowed && r.allowed)) out.set(k, { ...r, connectionId: l.connectionId });
    }
  return [...out.values()];
}

/** The project's page in this app, whatever path crew-server names. */
export const projectPage = (projectId: string) => `/project.html?id=${encodeURIComponent(projectId)}&view=architecture`;
/** Made of › Architecture › Where it runs. */
export const runsPage = (projectId: string) => `${projectPage(projectId)}#runs`;

/** A Weemuu on the team (GET /api/shell's team: role in words). */
export interface TeamMember {
  id: string;
  name: string;
  role: string;
}

/** Who can keep a view: everyone on the team (the shell lists no one who has left). */
export function keeperChoices(team: TeamMember[]): { agentId: string; name: string; role: string }[] {
  return team.map((m) => ({ agentId: m.id, name: m.name, role: m.role }));
}

const roleKey = (r: string) => r.trim().toLowerCase().replace(/[_\s]+/g, " ");
/** The first Weemuu with this role ("tech_lead" or "Tech Lead"), for the keeper's default. */
export function defaultKeeper(choices: ReturnType<typeof keeperChoices>, role: string): string | null {
  return choices.find((c) => roleKey(c.role) === roleKey(role))?.agentId ?? null;
}

/** A project name from the first repo: "brightframe/reports-api" → "Forecast api". */
export function nameFromRepo(fullName: string): string {
  const base = fullName.split("/").pop() ?? "";
  const words = base.replace(/[-_.]+/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "";
}

// ---- Servers ------------------------------------------------------------------------------

/** One linked server as GET/PUT /api/projects/:id/servers gives it. Who may do what there is per Weemuu, in Connections. */
export interface LinkedServer {
  connection: { id: string; label: string; config: { host?: string; port?: number; user?: string }; status: string; kind: "server" };
  checks: boolean;
  deployDirs: string[];
}
export interface LinkedServers {
  servers: LinkedServer[];
  suggestions: { host: string; user: string | null; sources: string[] }[];
}

export function isLinkedServers(v: unknown): v is LinkedServers {
  return (
    isObj(v) &&
    Array.isArray(v.servers) &&
    v.servers.every((x) => isObj(x) && isObj(x.connection) && isStr(x.connection.id) && isStr(x.connection.label) && isObj(x.connection.config) && isStr(x.connection.status) && typeof x.checks === "boolean" && Array.isArray(x.deployDirs) && x.deployDirs.every(isStr)) &&
    Array.isArray(v.suggestions) &&
    v.suggestions.every((x) => isObj(x) && isStr(x.host) && (x.user === null || isStr(x.user)) && Array.isArray(x.sources) && x.sources.every(isStr))
  );
}

/** The one plain line where the per-role levels were. */
export const SERVER_RIGHTS = "Who may do what on a server is set per Weemuu, in Connections.";

// ---- Under way ----------------------------------------------------------------------------

const STEP_LABELS: Record<StepId, string> = {
  clone: "Copy the repos from GitHub",
  scan: "Read the repos' structure",
  servers: "Servers",
  server_map: "Map what runs where on the servers",
};

/** One line per step: what it is, how it stands, and why when it failed or waits. */
export function stepLine(s: OnboardingStep): { label: string; state: string; tone: "ok" | "testing" | "failed" | "none"; reason: string | null } {
  const label = STEP_LABELS[s.id];
  // Done with a reason: not needed (a site that runs from git has no server to link or map).
  if (s.state === "done") return s.reason ? { label, state: "Not needed", tone: "none", reason: s.reason } : { label, state: "Done", tone: "ok", reason: null };
  if (s.state === "running") return { label, state: "Working…", tone: "testing", reason: null };
  if (s.state === "failed") return { label, state: "Didn't work", tone: "failed", reason: s.reason ?? "It stopped. Retry to carry on." };
  if (s.id === "servers") return { label, state: "Skipped", tone: "none", reason: "Link servers any time from the project." };
  if (s.id === "server_map" && !s.reason) return { label, state: "Not yet", tone: "none", reason: "Tick Check this server on a linked server, and Weemuu maps what runs there." };
  return { label, state: "Not yet", tone: "none", reason: s.reason };
}

/** Where onboarding stands as a whole: Off waits for a higher level; done once the repos are copied and read. */
export function overall(o: Onboarding): "working" | "off" | "failed" | "done" {
  const by = new Map(o.steps.map((s) => [s.id, s]));
  if (o.steps.some((s) => s.state === "failed")) return "failed";
  if (o.steps.some((s) => s.state === "running")) return "working";
  if (by.get("clone")?.state === "done" && by.get("scan")?.state === "done") return "done";
  const waiting = by.get("clone")?.state !== "done" ? by.get("clone") : by.get("scan");
  if (waiting?.state === "todo" && waiting.reason) return "off";
  return "working";
}

export const OVERALL_WORDS: Record<ReturnType<typeof overall>, string> = {
  working: "Working on it. This page checks every few seconds.",
  off: "The project is Off: nobody reads it. Set it to Read or more on its page, and this goes on by itself.",
  failed: "A step didn't work. The reason is beside it; retry carries on from there and never copies twice.",
  done: "Done. Weemuu has copied and read the repos, with no agent: the architecture and the design library are in Made of.",
};

const CODE_WORDS: Record<string, string> = {
  not_github: "Connect GitHub first, in Connections.",
  not_found: "Weemuu can't find that any more. Start again from Projects › New project.",
  project_not_found: "Weemuu can't find that project any more.",
};
const FIELD_WORDS: Record<string, string> = {
  repos: `Pick 1 to ${MAX_REPOS} repos.`,
  name: "Give the project a name.",
  access: "Pick Off, Read, Work or Ship.",
  brandId: "That main project isn't there any more. Pick another, or none.",
  connectionId: "Pick a server from Connections.",
  deployDirs: "Deploy folders are full paths like /srv/reports-api, at most 10 per server.",
  servers: "At most 20 servers.",
  checks: "Tick or untick Check this server, then save again.",
};

/** One sentence for an onboarding error. A refusal's own message (a repo in another project) comes first. */
export function onboardingError(status: number, body: unknown): string {
  if (status === 0) return "Weemuu can't reach its server right now. Check that Weemuu is running, then try again.";
  if (status === 401) return "You're signed out. Sign in and try again.";
  const b = isObj(body) ? body : {};
  const code = isStr(b.error) ? b.error : null;
  if (code === "bad_input") return (isStr(b.field) && FIELD_WORDS[b.field]) || "Check what you entered.";
  if (isStr(b.message) && b.message.trim()) return b.message.trim().slice(0, 300);
  if (code && CODE_WORDS[code]) return CODE_WORDS[code];
  if (code === "repo_taken") return "One of the repos is in another project already.";
  return "That didn't work. Try again.";
}

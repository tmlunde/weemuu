// What the Servers page shows of a server's checks (plan "Real use" (b)): the shapes, how many are
// kept, the schedules and services read from a snapshot. lean/servers.ts runs the checks.
import { gitEnv, runGit } from "../hire/copygit.ts";
import type { ConnectionView } from "../connections/store.ts";
import type { Flags, Snapshot } from "./snapshot.ts";
import type { Survey } from "./survey.ts";

export const KEEP_SURVEYS = 5;
export interface SurveyEntry {
  id: string;
  label: string;
  surveying: boolean;
  error: string | null;
  survey: Survey | null;
}

export const KEEP_CHECKS = 30;
export const SCHEDULES = [1, 6, 24] as const;

export type ServiceState = "running" | "restarting" | "stopped" | "unknown";
export interface ServerService {
  name: string;
  kind: "systemd" | "docker";
  state: ServiceState;
  detail: string | null;
  restarts24h: number | null;
  group: "app" | "infra" | "system";
  /** Stopped by design, and why (docs/plans/servers.md §2): it never counts as something to fix. */
  fine?: string | null;
}
export interface ServerDeploy {
  path: string;
  repo: string | null;
  branch: string | null;
  commit: string | null;
  behindMain: number | null;
  at: string | null;
  reason: string | null;
}
type Use = { usedPct: number; used: number; total: number };
export interface ServerEntry {
  connection: ConnectionView;
  checkedAt: string | null;
  checking: boolean;
  error: string | null;
  memory: Use | null;
  disk: Use | null;
  load: { one: number; five: number; fifteen: number } | null;
  services: ServerService[];
  /** Null when Docker isn't there or can't be read; checks.docker says why. */
  containersReadable: boolean;
  deploys: ServerDeploy[];
  flags: Flags | null;
  access: "read_only" | "full" | null;
  schedule: { everyHours: number | null };
  checks: Snapshot["checks"];
  /**
   * The projects linked to this server (step 14, change 3), each with what of it runs here (from
   * its map) and the addresses it serves (its architecture's sites). Read from Weemuu's database.
   */
  projects: ServerProject[];
}

export interface ServerProject {
  id: string;
  name: string;
  /** The services of this project running on this server, by unit or container name. */
  services: string[];
  /** https:// addresses the project's sites serve (nginx server_name, Caddy site names). */
  urls: string[];
}

/** "app.photon.example, photon.example" from a site's Serves fact, as https:// addresses; no localhost, wildcards or ports. */
export function siteUrls(serves: string): string[] {
  return serves
    .split(/[\s,]+/)
    .map((x) => x.trim().toLowerCase())
    .filter((x) => /^(?=.{4,200}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(x) && !x.endsWith(".local") && !x.endsWith(".internal"))
    .map((x) => `https://${x}`);
}

export class CheckError extends Error {
  readonly code: "checking" | "not_server" | "not_pinned";
  constructor(code: CheckError["code"]) {
    super(code);
    this.name = "CheckError";
    this.code = code;
  }
}


/**
 * Why a stopped unit is fine, or null: one that ran and exited cleanly (a oneshot such as ufw, or a
 * wrapper such as postgresql whose instance runs), or one a timer starts (certbot).
 */
export function fineWhy(active: string, sub: string, timer: string | null): string | null {
  if (active === "active" && sub === "exited") return "It ran once and finished, as it should.";
  if (timer && (active === "inactive" || (active === "active" && sub === "exited"))) return `It runs from ${timer} and stops between runs.`;
  return null;
}

function unitState(active: string, sub: string): { state: ServiceState; detail: string | null } {
  if (active === "active" && sub === "running") return { state: "running", detail: null };
  if (sub === "auto-restart" || active === "activating" || active === "reloading") return { state: "restarting", detail: sub };
  if (active === "failed") return { state: "stopped", detail: "failed" };
  if (active === "active" && sub === "exited") return { state: "stopped", detail: "ran once and finished" };
  if (active === "inactive") return { state: "stopped", detail: null };
  return { state: "unknown", detail: `${active} ${sub}` };
}
const containerState = (s: string): ServiceState => (s === "running" ? "running" : s === "restarting" ? "restarting" : ["exited", "created", "dead", "paused", "removing"].includes(s) ? "stopped" : "unknown");

/** The services a server's card shows: every loaded unit but the OS's own (unless failed), and every container. */
export function servicesOf(s: Snapshot): ServerService[] {
  const out: ServerService[] = [];
  const timerOf = new Map((s.timers ?? []).map((t) => [t.activates, t.timer]));
  for (const u of s.units) {
    if (u.load !== "loaded" || (u.group === "system" && u.active !== "failed")) continue;
    const st = unitState(u.active, u.sub);
    const fine = st.state === "stopped" ? fineWhy(u.active, u.sub, timerOf.get(u.unit) ?? null) : null;
    out.push({ name: u.unit.replace(/\.service$/, ""), kind: "systemd", ...st, restarts24h: null, group: u.group, ...(fine ? { fine } : {}) });
  }
  for (const c of s.containers ?? []) out.push({ name: c.name, kind: "docker", state: containerState(c.state), detail: c.status || null, restarts24h: null, group: "app" });
  return out;
}

/** How many commits a deploy is behind the clone's branch, in Weemuu's own clone; null if unknown. */
export async function behindIn(cloneDir: string, commit: string): Promise<number | null> {
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(commit)) return null;
  const has = await runGit(["-C", cloneDir, "cat-file", "-e", `${commit}^{commit}`], { cwd: cloneDir, env: gitEnv(), timeout: 10_000 });
  if (has.code !== 0) return null;
  const r = await runGit(["-C", cloneDir, "rev-list", "--count", `${commit}..HEAD`], { cwd: cloneDir, env: gitEnv(), timeout: 10_000 });
  const n = r.code === 0 ? Number(r.out.trim()) : NaN;
  return Number.isInteger(n) && n >= 0 ? n : null;
}

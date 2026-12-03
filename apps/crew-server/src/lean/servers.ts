// The Servers page and Map my servers' surveys over the lean tables (migration 090): the same
// read-only checks as servermap/service.ts (servermap/checks.ts withServer: the pinned host key,
// the fixed list, 20 s and 256 KB a call), kept as lean.server_check rows of kind check or survey.
// Looking reads the database only; Check now runs in the background, one at a time per server.
// What a project of the server runs there (from its repos' parts) comes with part 3's made-of.
// This server (provider local): the machine Weemuu runs on, added by the owner with
// one press (addThis); the same lines run here as Weemuu's own user (withLocal), no key, no ssh.
// No probe for it: the access card is about an ssh key, and it has none.
// "Let Weemuus use this server": PATCH {agentsMayUse}, the owner's only; it turns
// on only while the agent OS user is set up (CREW_AGENT_USER, past the start-up self-check), since
// the broker runs this server's commands as that user and never as Weemuu's own.
import { hostname } from "node:os";
import type pg from "pg";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";
import { parseHost, parsePort, parseUser } from "../connections/servers.ts";
import { ConnectionError } from "../connections/store.ts";
import { FIXED, withLocal, withServer, type CheckResult, type Exec } from "../servermap/checks.ts";
import { parseDockerPs, parseSystemctl } from "../servermap/parse.ts";
import { CheckError, KEEP_CHECKS, KEEP_SURVEYS, SCHEDULES, servicesOf, type ServerEntry, type ServerProject, type SurveyEntry } from "../servermap/service.ts";
import { accessOf, takeSnapshot, type Flags, type Snapshot } from "../servermap/snapshot.ts";
import { takeSurvey, type Survey } from "../servermap/survey.ts";
import { isIssueKey, issuesOf, MAX_SETTLED, newIssues, settledOf, type Issue } from "../servermap/issues.ts";
import { LOCAL_PROVIDER, type LeanConnections, type LeanConnectionView } from "./connections.ts";

type Trigger = "owner" | "test" | "schedule" | "map";

export interface LeanServersDeps {
  pool: pg.Pool;
  schema: string;
  connections: Pick<LeanConnections, "get" | "list" | "forOwner" | "updateConfig" | "addLocal" | "setAgentsMayUse">;
  /**
   * The agent OS user this server's commands would run as (CREW_AGENT_USER), and whether it is
   * ready (set, and the start-up self-check passed). Missing: none.
   */
  agentUser?: () => { name: string | null; ready: boolean };
  exec?: Exec;
  /** This machine's name, for this server's label (os.hostname()). */
  hostname?: () => string;
  now?: () => Date;
  log?: (line: string) => void;
}

/** This server's label: "This server" and the machine's name, held to the label's rules. */
export function localLabel(host: string): string {
  const name = host.replace(/[^A-Za-z0-9._-]+/g, "").replace(/^[._-]+/, "").slice(0, 60);
  return name ? `This server · ${name}` : "This server";
}

const isLocal = (c: LeanConnectionView) => c.kind === "server" && c.provider === LOCAL_PROVIDER;

/** Turning on "Let Weemuus use this server" without a ready agent user. */
export class LocalAgentsError extends Error {
  readonly code = "no_agent_user";
  constructor() {
    super("no_agent_user");
    this.name = "LocalAgentsError";
  }
}
/** What the owner reads when the switch can't turn on. */
export const NO_AGENT_USER = "Set up the agent user first (scripts/agent-user.sh): without it, commands would run as Weemuu itself, which holds every key.";

const use = (used: number, total: number) => (total > 0 ? { usedPct: Math.round((used / total) * 1000) / 10, used, total } : null);

export function createLeanServers(deps: LeanServersDeps) {
  const { pool, connections } = deps;
  const s = deps.schema;
  const now = deps.now ?? (() => new Date());
  const running = new Map<string, Promise<void>>();
  const errors = new Map<string, string>();
  const surveying = new Map<string, Promise<void>>();
  const surveyErrors = new Map<string, string>();

  async function server(id: string): Promise<LeanConnectionView> {
    const c = await connections.get(id).catch((e: unknown) => {
      throw e instanceof ConnectionError && e.code === "not_found" ? new CheckError("not_server") : e;
    });
    if (c.kind !== "server") throw new CheckError("not_server");
    return c;
  }

  function address(c: LeanConnectionView) {
    const host = parseHost(c.config.host);
    const user = parseUser(c.config.user);
    const port = parsePort(c.config.port);
    const knownHosts = typeof c.config.knownHosts === "string" ? c.config.knownHosts : "";
    if (!host || !user || !port) throw new ConnectionError("bad_input", "host");
    if (!knownHosts) throw new CheckError("not_pinned");
    return { address: { host, port, user }, knownHosts };
  }

  /** Stores one read and logs it, in one transaction; keeps the last KEEP_CHECKS checks and KEEP_SURVEYS surveys. */
  async function keep(c: LeanConnectionView, kind: "check" | "survey", trigger: Trigger, at: string, ok: boolean, body: unknown, e: Omit<NewEntry, "at" | "targetType" | "targetId" | "runId" | "taskId" | "decision" | "source" | "sourceId" | "agentId">): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`INSERT INTO ${s}.server_check (server_id, at, kind, ok, trigger, snapshot) VALUES ($1, $2, $3, $4, $5, $6)`, [c.id, at, kind, ok, trigger, JSON.stringify(body)]);
      await client.query(`DELETE FROM ${s}.server_check WHERE server_id = $1 AND kind = $2 AND id NOT IN (SELECT id FROM ${s}.server_check WHERE server_id = $1 AND kind = $2 ORDER BY at DESC, id DESC LIMIT $3)`, [c.id, kind, kind === "check" ? KEEP_CHECKS : KEEP_SURVEYS]);
      await appendInTransaction(client, [{ ...e, at, agentId: null, runId: null, taskId: null, targetType: "connection", targetId: c.id, decision: null, source: "crew", sourceId: null }]);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  const last = async <T>(id: string, kind: "check" | "survey") => (await pool.query<{ snapshot: T }>(`SELECT snapshot FROM ${s}.server_check WHERE server_id = $1 AND kind = $2 ORDER BY at DESC, id DESC LIMIT 1`, [id, kind])).rows[0]?.snapshot ?? null;

  /** The folders to read: each linked project's deploy folders. */
  async function deployDirs(id: string): Promise<{ dir: string; projectId: string }[]> {
    const r = await pool.query<{ project_id: string; deploy_dirs: string[] }>(`SELECT project_id, deploy_dirs FROM ${s}.project_server WHERE server_id = $1 ORDER BY added_at`, [id]);
    return r.rows.flatMap((x) => x.deploy_dirs.map((dir) => ({ dir, projectId: x.project_id })));
  }

  /**
   * A session of checks on one server: this server's run here (withLocal: never a key, never
   * forOwner), any other over ssh with its key and pinned host key.
   */
  async function session<T>(c: LeanConnectionView, purpose: string, f: (run: (line: string) => Promise<CheckResult>) => Promise<T>): Promise<T> {
    const exec = deps.exec ? { exec: deps.exec } : {};
    if (isLocal(c)) return withLocal(exec, f);
    const { address: a, knownHosts } = address(c);
    const { secret } = await connections.forOwner(c.id, purpose);
    return withServer({ key: secret, address: a, knownHosts, ...exec }, f);
  }

  /** Who reads what a check found (wired after the threads exist); null: nobody, as in tests. */
  let look: ((c: LeanConnectionView, issues: Issue[]) => Promise<string | null>) | null = null;
  const setLook = (f: typeof look) => void (look = f);

  /**
   * After a check that found something new, the lead Weemuu reads it, once per problem
   * (docs/plans/servers.md §3; no issue, no run). The keys handed over are kept on
   * the connection, so a scheduled check doesn't start a run for the same problem again.
   */
  async function handOver(c: LeanConnectionView, snap: Snapshot): Promise<void> {
    if (!snap.ok) return;
    const settled = settledOf(c);
    const found = issuesOf(snap).filter((i) => !settled.includes(i.key));
    const looked = Array.isArray(c.config.looked) ? (c.config.looked as string[]) : [];
    const fresh = newIssues(found, looked);
    const keys = found.map((i) => i.key);
    // The thread it was handed over in, so the Servers page links to it instead of asking again.
    const chat = fresh.length && look ? await look(c, fresh).catch((e: unknown) => (deps.log?.(`server look failed: ${(e as Error).name}`), null)) : null;
    if (chat || keys.length !== looked.length || keys.some((k) => !looked.includes(k))) await connections.updateConfig(c.id, { looked: keys, ...(chat ? { lookChat: chat } : {}) });
  }

  /** One problem is fine (on) or not any more: config.settled, never handed over or counted again. */
  async function settle(c: LeanConnectionView, key: unknown, fine: boolean): Promise<LeanConnectionView> {
    if (!isIssueKey(key)) throw new ConnectionError("bad_input", "settle");
    const now = settledOf(c);
    const next = fine ? [...now.filter((k) => k !== key), key].slice(-MAX_SETTLED) : now.filter((k) => k !== key);
    return connections.updateConfig(c.id, { settled: next.length ? next : null });
  }

  async function runOnce(c: LeanConnectionView, trigger: Trigger): Promise<Snapshot> {
    const dirs = (await deployDirs(c.id)).map((d) => d.dir);
    const snap = await session(c, trigger === "schedule" ? "scheduled check" : "check what runs", (run) => takeSnapshot(run, { deployDirs: dirs, probe: trigger !== "schedule" && !isLocal(c), now }));
    const apps = servicesOf(snap).filter((x) => x.group === "app");
    await keep(c, "check", trigger, snap.at, snap.ok, snap, {
      actorType: trigger === "schedule" ? "system" : "owner",
      actorId: trigger === "schedule" ? "crew-server-checks" : "owner",
      action: "server.checked",
      summary: snap.ok ? `Checked ${c.label}: ${apps.length} app service${apps.length === 1 ? "" : "s"}` : `Couldn't check ${c.label}`,
      details: { trigger, ok: snap.ok, forced: snap.forced, checks: Object.fromEntries(Object.entries(snap.checks).map(([k, v]) => [k, v.ok])) },
    });
    if (snap.flags) await connections.updateConfig(c.id, { flags: { ...snap.flags }, access: accessOf(snap.flags) });
    await handOver(c, snap);
    return snap;
  }

  function start(c: LeanConnectionView, trigger: Trigger): Promise<void> {
    if (running.has(c.id)) throw new CheckError("checking");
    errors.delete(c.id);
    const p = runOnce(c, trigger)
      .then((snap) => {
        if (!snap.ok) errors.set(c.id, Object.values(snap.checks).find((x) => x.reason)?.reason ?? "The server didn't answer any check.");
      })
      .catch((e: unknown) => {
        const lastTest = (c.status === "failed" || c.status === "expired") && c.statusReason ? c.statusReason : null;
        errors.set(c.id, e instanceof CheckError && e.code === "not_pinned" ? (lastTest ?? "Press Test first, so Weemuu knows this server's host key.") : "Weemuu couldn't check this server.");
      })
      .finally(() => running.delete(c.id));
    running.set(c.id, p);
    return p;
  }

  async function surveyOnce(c: LeanConnectionView): Promise<Survey> {
    const survey = await session(c, "map my servers", async (run) => {
      const units = await run(FIXED.systemctl);
      const docker = await run(FIXED.docker);
      return takeSurvey(run, { units: units.ok ? parseSystemctl(units.out) : [], containers: docker.ok ? parseDockerPs(docker.out) : null, now });
    });
    await keep(c, "survey", "map", survey.at, survey.ok, survey, {
      actorType: "owner",
      actorId: "owner",
      action: "server.surveyed",
      summary: survey.ok ? `Mapped ${c.label}: ${survey.folders.length} folder${survey.folders.length === 1 ? "" : "s"}, ${survey.sites.length} web address${survey.sites.length === 1 ? "" : "es"}` : `Couldn't map ${c.label}`,
      details: { ok: survey.ok, folders: survey.folders.length, sites: survey.sites.length },
    });
    return survey;
  }

  function startSurvey(c: LeanConnectionView): Promise<void> {
    if (surveying.has(c.id)) return surveying.get(c.id)!;
    surveyErrors.delete(c.id);
    const p = surveyOnce(c)
      .then((x) => {
        if (!x.ok) surveyErrors.set(c.id, x.gaps[0]?.reason ?? "The server didn't answer.");
      })
      .catch((e: unknown) => {
        surveyErrors.set(c.id, e instanceof CheckError && e.code === "not_pinned" ? "Press Test on this server first." : "Weemuu couldn't reach this server.");
      })
      .finally(() => surveying.delete(c.id));
    surveying.set(c.id, p);
    return p;
  }

  async function projectsOn(c: LeanConnectionView): Promise<ServerProject[]> {
    const r = await pool.query<{ id: string; name: string }>(`SELECT p.id, p.name FROM ${s}.project_server ps JOIN ${s}.project p ON p.id = ps.project_id WHERE ps.server_id = $1 ORDER BY p.name, p.id`, [c.id]);
    return r.rows.map((x) => ({ id: x.id, name: x.name, services: [], urls: [] }));
  }

  async function entry(c: LeanConnectionView): Promise<ServerEntry & { grants: LeanConnectionView["grants"]; agents: { mayUse: boolean; name: string | null; ready: boolean } | null }> {
    const snap = await last<Snapshot>(c.id, "check");
    const links = await deployDirs(c.id);
    const repoOf = new Map<string, string>();
    for (const projectId of new Set(links.map((l) => l.projectId))) {
      const r = (await pool.query<{ full_name: string }>(`SELECT full_name FROM ${s}.repo WHERE project_id = $1 ORDER BY position LIMIT 1`, [projectId])).rows[0];
      if (r) repoOf.set(projectId, r.full_name);
    }
    const root = snap?.disk.find((m) => m.mount === "/") ?? [...(snap?.disk ?? [])].sort((a, b) => b.sizeBytes - a.sizeBytes)[0];
    const flags = c.config.flags && typeof c.config.flags === "object" && !Array.isArray(c.config.flags) ? (c.config.flags as unknown as Flags) : null;
    return {
      connection: c,
      checkedAt: snap?.at ?? null,
      checking: running.has(c.id),
      error: errors.get(c.id) ?? null,
      memory: snap?.memory ? use(snap.memory.totalBytes - snap.memory.availableBytes, snap.memory.totalBytes) : null,
      disk: root ? use(root.usedBytes, root.sizeBytes) : null,
      load: snap?.load ?? null,
      services: snap ? servicesOf(snap) : [],
      containersReadable: snap !== null && snap.containers !== null,
      deploys: (snap?.deploys ?? []).map((d) => ({ path: d.dir, repo: repoOf.get(links.find((l) => l.dir === d.dir)?.projectId ?? "") ?? null, branch: d.ref ? d.ref.replace(/^refs\/heads\//, "") : null, commit: d.commit, behindMain: null, at: null, reason: d.reason })),
      flags,
      access: flags ? accessOf(flags) : null,
      schedule: { everyHours: typeof c.config.checkEveryHours === "number" ? c.config.checkEveryHours : null },
      checks: snap?.checks ?? {},
      projects: await projectsOn(c),
      grants: c.grants,
      // This server only: may Weemuus use it, as which user, and can that be turned on.
      agents: isLocal(c) ? { mayUse: c.config.agentsMayUse === true, ...(deps.agentUser?.() ?? { name: null, ready: false }) } : null,
    };
  }

  const servers = async () => (await connections.list()).filter((c) => c.kind === "server");

  return {
    setLook,
    /** An agent's say, through the server_fine tool: the same as the owner's (lean/task-tools.ts). */
    settle: async (id: string, key: unknown, fine: boolean) => entry(await settle(await server(id), key, fine)),
    /** Check now: the run goes on in the background (202). */
    async check(id: string): Promise<void> {
      void start(await server(id), "owner");
    },

    /**
     * POST /api/servers/this: this server, made on the owner's ask (or the one there is), and a
     * first check started in the background when it is new.
     */
    async addThis() {
      const { connection: c, created } = await connections.addLocal(localLabel((deps.hostname ?? hostname)()));
      if (created && !running.has(c.id)) void start(c, "owner");
      return { server: await entry(c), created };
    },

    /** After a Test that worked: a first check with the probe, waited for. */
    async afterTest(id: string): Promise<void> {
      const c = await server(id);
      if (!running.has(c.id)) await start(c, "test");
    },

    async list() {
      return Promise.all((await servers()).map(entry));
    },

    async get(id: string) {
      const c = await server(id);
      const h = await pool.query<{ at: Date; ok: boolean }>(`SELECT at, ok FROM ${s}.server_check WHERE server_id = $1 AND kind = 'check' ORDER BY at DESC, id DESC LIMIT $2`, [c.id, KEEP_CHECKS]);
      return { ...(await entry(c)), history: h.rows.map((r) => ({ at: r.at.toISOString(), ok: r.ok })) };
    },

    /**
     * PATCH /api/servers/:id {everyHours}: off (null), or every 1, 6 or 24 hours. {agentsMayUse}:
     * this server only, the owner's switch; on only with a ready agent user (LocalAgentsError).
     * {settle, fine}: one problem's key (stopped:<name>, disk, …) is fine, or not any more
     *.
     */
    async patch(id: string, body: Record<string, unknown>) {
      let c = await server(id);
      const keys = Object.keys(body);
      if ("settle" in body) {
        if (keys.some((k) => k !== "settle" && k !== "fine") || typeof body.fine !== "boolean") throw new ConnectionError("bad_input", "settle");
        return entry(await settle(c, body.settle, body.fine));
      }
      if (!keys.length || keys.some((k) => k !== "everyHours" && k !== "agentsMayUse")) throw new ConnectionError("bad_input", keys.find((k) => k !== "agentsMayUse") ?? "everyHours");
      if ("everyHours" in body) {
        const raw = body.everyHours;
        if (raw !== null && !(SCHEDULES as readonly unknown[]).includes(raw)) throw new ConnectionError("bad_input", "everyHours");
      }
      if ("agentsMayUse" in body) {
        const on = body.agentsMayUse;
        if (typeof on !== "boolean" || !isLocal(c)) throw new ConnectionError("bad_input", "agentsMayUse");
        if (on && !deps.agentUser?.().ready) throw new LocalAgentsError();
        c = await connections.setAgentsMayUse(c.id, on);
      }
      if ("everyHours" in body) c = await connections.updateConfig(c.id, { checkEveryHours: body.everyHours as number | null });
      return entry(c);
    },

    /** The schedule's tick: every server due starts a check (no probe). */
    async tick(): Promise<number> {
      let started = 0;
      for (const c of (await servers()).filter((x) => typeof x.config.checkEveryHours === "number")) {
        if (running.has(c.id)) continue;
        const at = (await pool.query<{ at: Date }>(`SELECT at FROM ${s}.server_check WHERE server_id = $1 AND kind = 'check' ORDER BY at DESC LIMIT 1`, [c.id])).rows[0]?.at;
        if (at && now().getTime() - at.getTime() < (c.config.checkEveryHours as number) * 3_600_000) continue;
        void start(c, "schedule").catch(() => undefined);
        started++;
      }
      return started;
    },

    /** Map my servers: every server's survey in the background. */
    async surveyAll(): Promise<number> {
      const all = await servers();
      for (const c of all) void startSurvey(c);
      return all.length;
    },

    async surveys(): Promise<SurveyEntry[]> {
      return Promise.all((await servers()).map(async (c) => ({ id: c.id, label: c.label, surveying: surveying.has(c.id), error: surveyErrors.get(c.id) ?? null, survey: await last<Survey>(c.id, "survey") })));
    },

    surveysIdle: async (): Promise<void> => void (await Promise.all([...surveying.values()])),
    idle: async (id: string): Promise<void> => void (await running.get(id)),
  };
}

export type LeanServers = ReturnType<typeof createLeanServers>;

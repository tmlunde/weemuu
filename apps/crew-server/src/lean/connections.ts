// Connections over the lean tables (migration 090), with the same rules and the same view as
// connections/store.ts, so connections/actions.ts and github-app.ts work over it unchanged:
//   - A secret goes in once, sealed by the vault (bound to "<id>:<kind>"), and no view has it.
//   - use()/usePaid() give a run its secret only when its role has a grant, every call logged.
//   - forOwner() is the owner's own Test, repo list or clone, logged as the owner's.
//   - Adding, grants, a new secret and removing are logged in the task log (audit_event).
// What changed from the old store: one connection table for every kind (github_app,
// github_token, api_key, server, telegram), one grant table for roles and agents, the picked
// repos in config.repos, no merge or no-CI switches (they become the project's access, part 3),
// and servers are granted per agent (read or write), which the SSH broker checks (src/broker/).
// The page keeps seeing kind github with provider github_app or github, as before.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import type { Secret } from "../secret.ts";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";
import { parseRepo } from "../connections/github.ts";
import { ConnectionError, CONNECTION_KINDS, CONNECTION_STATUSES, MAX_MONTHLY_CAP_USD, MAX_REPOS, monthStart, parseConfig, type ConfigValue, type ConnectionKind, type ConnectionStatus, type ConnectionView, type NewConnection, type RoleLevel, type Use } from "../connections/store.ts";
import { VaultError, type Vault } from "../connections/vault.ts";
import { awsKeyText, readAwsKey } from "../connections/amplify.ts";

export type DbKind = "github_app" | "github_token" | "api_key" | "server" | "telegram";
export type ServerLevel = "read" | "write";

/** The page's view, plus each agent's grant on a server. */
export interface LeanConnectionView extends ConnectionView {
  grants: { agentId: string; level: ServerLevel }[];
}

type Row = {
  id: string;
  kind: DbKind;
  provider: string;
  label: string;
  config: Record<string, ConfigValue>;
  /** NULL only for this server (provider local, migration 112): it has no key. */
  sealed_secret: string | null;
  hint: string | null;
  status: ConnectionStatus;
  status_reason: string | null;
  tested_at: Date | null;
  last_used_at: Date | null;
  created_at: Date;
  updated_at: Date;
  role_levels: Record<string, string> | null;
  agent_levels: Record<string, string> | null;
};

/**
 * "This server" (migration 112): the machine Weemuu runs on, checked as Weemuu's own user. An
 * agent's only once the owner turns on config.agentsMayUse (migration 113, setAgentsMayUse), and
 * then the broker runs its commands as the agent OS user, never as Weemuu's own.
 */
export const LOCAL_PROVIDER = "local";
const isLocal = (r: Pick<Row, "provider">) => r.provider === LOCAL_PROVIDER;
/** The owner's switch on this server: a real true only. */
const agentsMayUse = (r: Pick<Row, "provider" | "config">) => isLocal(r) && r.config.agentsMayUse === true;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PROVIDER = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const PLAIN = /^[^\p{Cc}]*$/u;
const plain = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length > 0 && t.length <= max && PLAIN.test(t) ? t : null;
};

/** The page's kind for a stored one. */
export const pageKind = (k: DbKind): ConnectionKind => (k === "github_app" || k === "github_token" ? "github" : k === "telegram" ? "api_key" : k);
const dbKind = (k: ConnectionKind, provider: string): DbKind => (k === "github" ? (provider === "github_app" ? "github_app" : "github_token") : k);
/**
 * Weemuu's own keys: crew-server alone calls with them (AWS Amplify: connections/amplify.ts,
 * lean/amplify.ts). No role is ever given one and no run ever gets one, whatever the grants say.
 */
export const WEEMUU_OWN_KEYS: ReadonlySet<string> = new Set(["amplify"]);
const ownKey = (provider: string) => WEEMUU_OWN_KEYS.has(provider);
/** Write is for a GitHub app only: its tokens are an hour long, for one repo, and only Weemuu holds them. */
const mayWrite = (k: DbKind) => k === "github_app";

export interface LeanConnectionsDeps {
  pool: pg.Pool;
  schema: string;
  vault: Vault;
  /** The role ids a connection may be given (hire/hire.ts HIRE_ROLES). */
  roles: readonly string[];
  now?: () => number;
}

export function createLeanConnections(deps: LeanConnectionsDeps) {
  const { pool, vault } = deps;
  const s = deps.schema;
  const now = deps.now ?? Date.now;
  const known = new Set(deps.roles);
  const bind = (id: string, kind: DbKind) => `${id}:${pageKind(kind)}`;
  const SELECT = `SELECT c.*,
      (SELECT json_object_agg(g.role, g.level) FROM ${s}."grant" g WHERE g.connection_id = c.id AND g.role IS NOT NULL AND g.project_id IS NULL) AS role_levels,
      (SELECT json_object_agg(g.agent_id, g.level) FROM ${s}."grant" g WHERE g.connection_id = c.id AND g.agent_id IS NOT NULL AND g.project_id IS NULL AND g.scope IS NULL) AS agent_levels
    FROM ${s}.connection c`;

  const view = (r: Row): LeanConnectionView => {
    const { repos, ...config } = r.config;
    const roleLevels = Object.fromEntries(Object.entries(r.role_levels ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, (v === "write" ? "write" : "read") as RoleLevel]));
    return {
      id: r.id,
      kind: pageKind(r.kind),
      provider: r.provider,
      label: r.label,
      config,
      roles: Object.keys(roleLevels),
      roleLevels,
      repos: Array.isArray(repos) ? repos : [],
      merging: {},
      noCi: {},
      secretHint: r.hint,
      status: r.status,
      statusReason: r.status_reason,
      readable: r.sealed_secret === null || r.sealed_secret.split(".")[1] === vault.keyId,
      testedAt: r.tested_at?.toISOString() ?? null,
      lastUsedAt: r.last_used_at?.toISOString() ?? null,
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
      grants: Object.entries(r.agent_levels ?? {}).map(([agentId, level]) => ({ agentId, level: (level === "write" ? "write" : "read") as ServerLevel })).sort((a, b) => (a.agentId < b.agentId ? -1 : 1)),
    };
  };

  const parseRoles = (raw: unknown, kind: DbKind): { role: string; level: RoleLevel }[] => {
    if (raw === undefined) return [];
    if (!Array.isArray(raw) || raw.length > 50) throw new ConnectionError("bad_input", "roles");
    const out = new Map<string, RoleLevel>();
    for (const g of raw as unknown[]) {
      const x = typeof g === "string" ? { role: g, level: "read" } : g && typeof g === "object" ? (g as { role?: unknown; level?: unknown }) : null;
      const level = x?.level ?? "read";
      if (!x || typeof x.role !== "string" || !known.has(x.role) || (level !== "read" && level !== "write")) throw new ConnectionError("bad_input", "roles");
      if (level === "write" && !mayWrite(kind)) throw new ConnectionError("bad_input", "roles");
      const before = out.get(x.role);
      if (before && (before !== level || typeof g !== "string")) throw new ConnectionError("bad_input", "roles");
      out.set(x.role, level);
    }
    return [...out].sort(([a], [b]) => (a < b ? -1 : 1)).map(([role, level]) => ({ role, level }));
  };
  const describe = (grants: { role: string; level: string }[]) => grants.map((g) => `${g.role} (${g.level})`).join(", ") || "none";
  // A secret of parts (an AWS key, JSON) keeps no hint: its last characters are the secret's.
  const hintFor = (kind: DbKind, secret: string): string | null => (kind !== "server" && secret.length >= 16 && !secret.startsWith("-----BEGIN") && !secret.startsWith("{") ? secret.slice(-4) : null);
  const parseSecret = (raw: unknown, provider = ""): string => {
    // An AWS key is its two parts, checked, kept as JSON with exactly those.
    if (provider === "amplify") {
      const k = readAwsKey(raw);
      if (!k) throw new ConnectionError("bad_input", "secret");
      return awsKeyText(k);
    }
    if (typeof raw !== "string" || !raw.trim()) throw new ConnectionError("bad_input", "secret");
    return raw.trim();
  };
  const id = (raw: string): string => {
    if (!UUID.test(raw)) throw new ConnectionError("not_found");
    return raw;
  };
  const seal = (secret: string, cid: string, kind: DbKind) => {
    try {
      return vault.seal(secret, bind(cid, kind));
    } catch (e) {
      if (e instanceof VaultError) throw new ConnectionError("bad_input", "secret");
      throw e;
    }
  };

  const entry = (action: string, c: { id: string; kind: DbKind; provider: string; label: string }, summary: string, details: Record<string, unknown> = {}, actor: Partial<NewEntry> = {}): NewEntry => ({
    at: new Date(now()).toISOString(),
    actorType: "owner",
    actorId: null,
    agentId: null,
    runId: null,
    taskId: null,
    action,
    targetType: "connection",
    targetId: c.id,
    summary,
    details: { kind: c.kind, provider: c.provider, label: c.label, ...details },
    decision: null,
    source: "crew",
    sourceId: null,
    ...actor,
  });

  async function inTx<T>(f: (c: pg.PoolClient) => Promise<{ result: T; log: NewEntry[] }>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { result, log } = await f(client);
      if (log.length) await appendInTransaction(client, log);
      await client.query("COMMIT");
      return result;
    } catch (e) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  /** One transaction, the row locked; `change` returns the log entries to append. */
  const withRow = <T>(rawId: string, change: (c: pg.PoolClient, row: Row) => Promise<{ result: T; log: NewEntry[] }>): Promise<T> =>
    inTx(async (c) => {
      const r = (await c.query<Row>(`${SELECT} WHERE c.id = $1 FOR UPDATE OF c`, [id(rawId)])).rows[0];
      if (!r) throw new ConnectionError("not_found");
      return change(c, r);
    });

  const reread = async (c: pg.PoolClient, cid: string) => view((await c.query<Row>(`${SELECT} WHERE c.id = $1`, [cid])).rows[0]!);
  const touch = (c: pg.PoolClient, cid: string) => c.query(`UPDATE ${s}.connection SET updated_at = $2 WHERE id = $1`, [cid, new Date(now())]);

  const openSealed = (r: Row): Secret => {
    if (r.sealed_secret === null || isLocal(r)) throw new ConnectionError("no_access");
    try {
      return vault.open(r.sealed_secret, bind(r.id, r.kind));
    } catch (e) {
      if (e instanceof VaultError) throw new ConnectionError("unreadable");
      throw e;
    }
  };

  const logAlone = async (e: NewEntry) => {
    await inTx(async () => ({ result: undefined, log: [e] })).catch(() => undefined);
  };

  async function insert(kind: DbKind, provider: string, rawLabel: unknown, rawSecret: unknown, rawConfig: unknown, rawRoles: unknown): Promise<LeanConnectionView> {
    if (!PROVIDER.test(provider)) throw new ConnectionError("bad_input", "provider");
    const label = plain(rawLabel, 80);
    if (!label) throw new ConnectionError("bad_input", "label");
    const secret = parseSecret(rawSecret, provider);
    const config = parseConfig(rawConfig, secret);
    const roles = parseRoles(rawRoles, kind);
    // Servers are given per agent (setGrants), never to a role; Weemuu's own keys to no one.
    if ((kind === "server" || kind === "telegram" || ownKey(provider)) && roles.length) throw new ConnectionError("bad_input", "roles");
    if (ownKey(provider) && kind !== "api_key") throw new ConnectionError("bad_input", "kind");
    const cid = randomUUID();
    const sealed = seal(secret, cid, kind);
    return inTx(async (c) => {
      const at = new Date(now());
      await c.query(`INSERT INTO ${s}.connection (id, kind, provider, label, config, sealed_secret, hint, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)`, [cid, kind, provider, label, JSON.stringify(config), sealed, hintFor(kind, secret), at]);
      for (const g of roles) await c.query(`INSERT INTO ${s}."grant" (connection_id, role, level, granted_at) VALUES ($1, $2, $3, $4)`, [cid, g.role, g.level, at]);
      return { result: await reread(c, cid), log: [entry("connection.added", { id: cid, kind, provider, label }, `Connected ${label}`, { roles: roles.map((g) => g.role), roleLevels: Object.fromEntries(roles.map((g) => [g.role, g.level])) })] };
    });
  }

  const roleAllowed = (r: Row, role: string) => r.kind !== "server" && r.kind !== "telegram" && !ownKey(r.provider) && known.has(role) && Object.hasOwn(r.role_levels ?? {}, role);

  return {
    async list(): Promise<LeanConnectionView[]> {
      return (await pool.query<Row>(`${SELECT} WHERE c.kind <> 'telegram' ORDER BY c.created_at, c.id`)).rows.map(view);
    },

    async get(rawId: string): Promise<LeanConnectionView> {
      const r = (await pool.query<Row>(`${SELECT} WHERE c.id = $1 AND c.kind <> 'telegram'`, [id(rawId)])).rows[0];
      if (!r) throw new ConnectionError("not_found");
      return view(r);
    },

    /** Refuses roles a connection of this kind can't take. Missing means none. */
    checkRoles(raw: unknown, kind: ConnectionKind, provider = ""): void {
      const roles = parseRoles(raw, dbKind(kind, provider));
      if (ownKey(provider) && roles.length) throw new ConnectionError("bad_input", "roles");
      if (kind === "server" && (raw !== undefined || roles.length)) throw new ConnectionError("bad_input", "roles");
    },

    async forRole(role: string, kind?: ConnectionKind): Promise<LeanConnectionView[]> {
      return (await this.list()).filter((c) => c.roles.includes(role) && (!kind || c.kind === kind));
    },

    async add(input: NewConnection): Promise<LeanConnectionView> {
      if (!CONNECTION_KINDS.includes(input.kind)) throw new ConnectionError("bad_input", "kind");
      if (typeof input.provider !== "string") throw new ConnectionError("bad_input", "provider");
      return insert(dbKind(input.kind, input.provider), input.provider, input.label, input.secret, input.config, input.roles);
    },

    /**
     * This server (migration 112): the one local server row, made on the owner's ask, with no
     * secret; the row there is when there is one already. `created` says which.
     */
    async addLocal(rawLabel: string): Promise<{ connection: LeanConnectionView; created: boolean }> {
      const label = plain(rawLabel, 80);
      if (!label) throw new ConnectionError("bad_input", "label");
      return inTx<{ connection: LeanConnectionView; created: boolean }>(async (c) => {
        const cid = randomUUID();
        const at = new Date(now());
        const r = await c.query(`INSERT INTO ${s}.connection (id, kind, provider, label, config, sealed_secret, hint, status, created_at, updated_at) VALUES ($1, 'server', '${LOCAL_PROVIDER}', $2, '{}'::jsonb, NULL, NULL, 'ok', $3, $3) ON CONFLICT (provider) WHERE provider = '${LOCAL_PROVIDER}' DO NOTHING`, [cid, label, at]);
        if (!r.rowCount) {
          const id = (await c.query<{ id: string }>(`SELECT id FROM ${s}.connection WHERE provider = '${LOCAL_PROVIDER}'`)).rows[0]!.id;
          return { result: { connection: await reread(c, id), created: false }, log: [] };
        }
        return { result: { connection: await reread(c, cid), created: true }, log: [entry("connection.added", { id: cid, kind: "server", provider: LOCAL_PROVIDER, label }, `Added ${label}`, { local: true })] };
      });
    },

    /** A Telegram bot (lean/telegram.ts): one per install. */
    async addTelegram(label: string, token: string, config: Record<string, ConfigValue>): Promise<string> {
      return (await insert("telegram", "telegram", label, token, config, undefined)).id;
    },

    async setRoles(rawId: string, rawRoles: unknown): Promise<LeanConnectionView> {
      if (!Array.isArray(rawRoles)) throw new ConnectionError("bad_input", "roles");
      return withRow(rawId, async (c, r) => {
        if (r.kind === "server" || r.kind === "telegram") throw new ConnectionError("bad_input", "roles");
        const roles = parseRoles(rawRoles, r.kind);
        if (ownKey(r.provider) && roles.length) throw new ConnectionError("bad_input", "roles");
        const before = r.role_levels ?? {};
        await c.query(`DELETE FROM ${s}."grant" WHERE connection_id = $1 AND role IS NOT NULL AND project_id IS NULL AND NOT (role = ANY($2::text[]))`, [r.id, roles.map((g) => g.role)]);
        for (const g of roles) {
          const u = await c.query(`UPDATE ${s}."grant" SET level = $3 WHERE connection_id = $1 AND role = $2 AND project_id IS NULL`, [r.id, g.role, g.level]);
          if (!u.rowCount) await c.query(`INSERT INTO ${s}."grant" (connection_id, role, level, granted_at) VALUES ($1, $2, $3, $4)`, [r.id, g.role, g.level, new Date(now())]);
        }
        await touch(c, r.id);
        const after = Object.fromEntries(roles.map((g) => [g.role, g.level]));
        const same = JSON.stringify(Object.entries(before).sort()) === JSON.stringify(Object.entries(after).sort());
        return { result: await reread(c, r.id), log: same ? [] : [entry("connection.roles", r, `Roles for ${r.label}: ${describe(roles)}`, { before, after })] };
      });
    },

    /**
     * Each agent's level on a server: read (the fixed read-only checks list) or write (any
     * command), through the SSH broker. The list replaces the one there was; an agent left out
     * has none. Logged with before and after.
     */
    async setGrants(rawId: string, raw: unknown, agentExists: (agentId: string) => Promise<boolean>): Promise<LeanConnectionView> {
      if (!Array.isArray(raw) || raw.length > 50) throw new ConnectionError("bad_input", "grants");
      const out = new Map<string, ServerLevel>();
      for (const g of raw as unknown[]) {
        const x = (g ?? {}) as { agentId?: unknown; level?: unknown };
        if (typeof x.agentId !== "string" || !UUID.test(x.agentId) || (x.level !== "read" && x.level !== "write") || out.has(x.agentId)) throw new ConnectionError("bad_input", "grants");
        if (!(await agentExists(x.agentId))) throw new ConnectionError("bad_input", "grants");
        out.set(x.agentId, x.level);
      }
      return withRow(rawId, async (c, r) => {
        // This server only while the owner lets Weemuus use it (migration 113 refuses the row too).
        if (r.kind !== "server" || (isLocal(r) && !agentsMayUse(r))) throw new ConnectionError("bad_input", "grants");
        const before = r.agent_levels ?? {};
        await c.query(`DELETE FROM ${s}."grant" WHERE connection_id = $1 AND agent_id IS NOT NULL AND project_id IS NULL AND scope IS NULL AND NOT (agent_id = ANY($2::uuid[]))`, [r.id, [...out.keys()]]);
        for (const [agentId, level] of out) {
          const u = await c.query(`UPDATE ${s}."grant" SET level = $3 WHERE connection_id = $1 AND agent_id = $2 AND project_id IS NULL AND scope IS NULL`, [r.id, agentId, level]);
          if (!u.rowCount) await c.query(`INSERT INTO ${s}."grant" (connection_id, agent_id, level, granted_at) VALUES ($1, $2, $3, $4)`, [r.id, agentId, level, new Date(now())]);
        }
        await touch(c, r.id);
        const after = Object.fromEntries(out);
        const same = JSON.stringify(Object.entries(before).sort()) === JSON.stringify(Object.entries(after).sort());
        const words = [...out].map(([a, l]) => `${a} (${l})`).join(", ") || "none";
        return { result: await reread(c, r.id), log: same ? [] : [entry("connection.grants", r, `Who may use ${r.label}: ${words}`, { before, after })] };
      });
    },

    /**
     * The owner's switch on this server: may Weemuus run commands on the machine
     * Weemuu runs on (as the agent OS user, through the broker)? Off takes every grant on it in the
     * same transaction (migration 113's trigger does too). Logged as the owner's, with when.
     */
    async setAgentsMayUse(rawId: string, on: boolean): Promise<LeanConnectionView> {
      if (typeof on !== "boolean") throw new ConnectionError("bad_input", "agentsMayUse");
      return withRow(rawId, async (c, r) => {
        if (!isLocal(r)) throw new ConnectionError("bad_input", "agentsMayUse");
        if (agentsMayUse(r) === on) return { result: view(r), log: [] };
        const removed = on ? 0 : ((await c.query(`DELETE FROM ${s}."grant" WHERE connection_id = $1`, [r.id])).rowCount ?? 0);
        await c.query(`UPDATE ${s}.connection SET config = jsonb_set(config, '{agentsMayUse}', $2::jsonb), updated_at = $3 WHERE id = $1`, [r.id, JSON.stringify(on), new Date(now())]);
        const log = on
          ? entry("connection.agents_allowed", r, `Weemuus may use ${r.label}, as the agent user`, { agentsMayUse: true })
          : entry("connection.agents_blocked", r, `Weemuus may no longer use ${r.label}`, { agentsMayUse: false, grantsRemoved: removed });
        return { result: await reread(c, r.id), log: [log] };
      });
    },

    /** The repos Weemuu may see through a GitHub connection, replacing the list; lower case. */
    async setRepos(rawId: string, raw: unknown): Promise<LeanConnectionView> {
      if (!Array.isArray(raw) || raw.length > MAX_REPOS) throw new ConnectionError("bad_input", "repos");
      const repos = new Set<string>();
      for (const x of raw as unknown[]) {
        const p = parseRepo(x);
        if (!p) throw new ConnectionError("bad_input", "repos");
        repos.add(p.fullName.toLowerCase());
      }
      const after = [...repos].sort();
      return withRow(rawId, async (c, r) => {
        if (r.kind !== "github_app" && r.kind !== "github_token") throw new ConnectionError("bad_input", "kind");
        const before = Array.isArray(r.config.repos) ? r.config.repos : [];
        await c.query(`UPDATE ${s}.connection SET config = config || jsonb_build_object('repos', $2::jsonb), updated_at = $3 WHERE id = $1`, [r.id, JSON.stringify(after), new Date(now())]);
        const same = before.length === after.length && before.every((x, i) => x === after[i]);
        return { result: await reread(c, r.id), log: same ? [] : [entry("connection.repos", r, `Repos for ${r.label}: ${after.join(", ") || "none"}`, { before, after })] };
      });
    },

    /** Merging is the project's access level now (Ship), never a switch on a connection. */
    async setMerge(): Promise<LeanConnectionView> {
      throw new ConnectionError("bad_input", "merge");
    },
    async setNoCi(): Promise<LeanConnectionView> {
      throw new ConnectionError("bad_input", "noCi");
    },

    async replaceSecret(rawId: string, rawSecret: unknown): Promise<LeanConnectionView> {
      return withRow(rawId, async (c, r) => {
        if (isLocal(r)) throw new ConnectionError("bad_input", "secret");
        const secret = parseSecret(rawSecret, r.provider);
        const sealed = seal(secret, r.id, r.kind);
        await c.query(`UPDATE ${s}.connection SET sealed_secret = $2, hint = $4, status = 'untested', status_reason = NULL, tested_at = NULL, updated_at = $3 WHERE id = $1`, [r.id, sealed, new Date(now()), hintFor(r.kind, secret)]);
        return { result: await reread(c, r.id), log: [entry("connection.secret_replaced", r, `New secret for ${r.label}`)] };
      });
    },

    async remove(rawId: string): Promise<void> {
      await withRow(rawId, async (c, r) => {
        await c.query(`DELETE FROM ${s}.connection WHERE id = $1`, [r.id]);
        return { result: undefined, log: [entry("connection.removed", r, `Removed ${r.label}`)] };
      });
    },

    async setStatus(rawId: string, status: ConnectionStatus, reason: string | null = null): Promise<LeanConnectionView> {
      if (!CONNECTION_STATUSES.includes(status)) throw new ConnectionError("bad_input", "status");
      const why = reason === null ? null : (plain(reason, 200) ?? null);
      return withRow(rawId, async (c, r) => {
        await c.query(`UPDATE ${s}.connection SET status = $2, status_reason = $3, tested_at = $4 WHERE id = $1`, [r.id, status, why, new Date(now())]);
        return { result: await reread(c, r.id), log: r.status === status ? [] : [entry("connection.status", r, `${r.label}: ${status}`, { before: r.status, after: status, reason: why })] };
      });
    },

    /** The secret for a run whose role has a grant on this connection; every call logged, refusals too. Never a server's. */
    async use(rawId: string, u: Use): Promise<{ secret: Secret; connection: LeanConnectionView }> {
      if (typeof u.role !== "string" || typeof u.agentId !== "string" || !u.agentId) throw new ConnectionError("no_access");
      const purpose = plain(u.purpose, 80) ?? "use";
      const actor: Partial<NewEntry> = { actorType: "agent", actorId: u.agentId, agentId: u.agentId, runId: u.runId ?? null, taskId: u.taskId ?? null };
      let refused = null as NewEntry | null;
      try {
        return await withRow(rawId, async (c, r) => {
          if (!roleAllowed(r, u.role)) {
            refused = entry("connection.refused", r, `${u.role} may not use ${r.label}`, { role: u.role, purpose }, actor);
            throw new ConnectionError("no_access");
          }
          const secret = openSealed(r);
          await c.query(`UPDATE ${s}.connection SET last_used_at = $2 WHERE id = $1`, [r.id, new Date(now())]);
          return { result: { secret, connection: await reread(c, r.id) }, log: [entry("connection.used", r, `${u.role} used ${r.label} (${purpose})`, { role: u.role, purpose }, actor)] };
        });
      } finally {
        if (refused) await logAlone(refused);
      }
    },

    async spentThisMonth(): Promise<Record<string, number>> {
      const { rows } = await pool.query<{ connection_id: string; usd: string }>(`SELECT connection_id, sum(usd)::text AS usd FROM ${s}.spend WHERE connection_id IS NOT NULL AND at >= $1 GROUP BY connection_id`, [monthStart(now())]);
      return Object.fromEntries(rows.map((r) => [r.connection_id, Number(r.usd)]));
    },

    async setCap(rawId: string, raw: unknown): Promise<LeanConnectionView> {
      if (raw !== null && (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0 || raw > MAX_MONTHLY_CAP_USD)) throw new ConnectionError("bad_input", "monthlyCapUsd");
      const cap = raw === null ? null : Math.round(raw * 100) / 100;
      return withRow(rawId, async (c, r) => {
        const { monthlyCapUsd: before, ...rest } = r.config;
        const next = cap === null ? rest : { ...rest, monthlyCapUsd: cap };
        await c.query(`UPDATE ${s}.connection SET config = $2, updated_at = $3 WHERE id = $1`, [r.id, JSON.stringify(next), new Date(now())]);
        return { result: await reread(c, r.id), log: (before ?? null) === cap ? [] : [entry("connection.cap", r, `Monthly cap for ${r.label}: ${cap === null ? "none" : `$${cap}`}`, { before: before ?? null, after: cap })] };
      });
    },

    /** One paid call under the monthly cap: the estimate reserved in the check's transaction, settled after. */
    async usePaid(rawId: string, u: Use, estimateUsd: number): Promise<{ secret: Secret; connection: LeanConnectionView; settle: (usd: number) => Promise<void> }> {
      if (typeof u.role !== "string" || typeof u.agentId !== "string" || !u.agentId) throw new ConnectionError("no_access");
      if (!Number.isFinite(estimateUsd) || estimateUsd < 0) throw new ConnectionError("bad_input", "estimate");
      const purpose = plain(u.purpose, 80) ?? "paid call";
      const actor: Partial<NewEntry> = { actorType: "agent", actorId: u.agentId, agentId: u.agentId, runId: u.runId ?? null, taskId: u.taskId ?? null };
      let refused = null as NewEntry | null;
      try {
        const out = await withRow(rawId, async (c, r) => {
          if (!roleAllowed(r, u.role)) {
            refused = entry("connection.refused", r, `${u.role} may not use ${r.label}`, { role: u.role, purpose }, actor);
            throw new ConnectionError("no_access");
          }
          const cap = typeof r.config.monthlyCapUsd === "number" ? r.config.monthlyCapUsd : null;
          if (cap === null) {
            refused = entry("connection.refused", r, `${r.label} has no monthly cap, so no paid calls`, { role: u.role, purpose }, actor);
            throw new ConnectionError("no_cap");
          }
          const spent = Number((await c.query<{ usd: string }>(`SELECT coalesce(sum(usd), 0)::text AS usd FROM ${s}.spend WHERE connection_id = $1 AND at >= $2`, [r.id, monthStart(now())])).rows[0]!.usd);
          if (spent + estimateUsd > cap) {
            refused = entry("connection.refused", r, `${r.label} is at its monthly cap ($${cap})`, { role: u.role, purpose, spentUsd: spent, estimateUsd, capUsd: cap }, actor);
            throw new ConnectionError("over_cap");
          }
          const secret = openSealed(r);
          const at = new Date(now());
          const agentId = UUID.test(u.agentId) ? u.agentId : null;
          const runId = u.runId && UUID.test(u.runId) ? u.runId : null;
          const spendId = (await c.query<{ id: string }>(`INSERT INTO ${s}.spend (connection_id, at, usd, purpose, role, agent_id, run_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, [r.id, at, estimateUsd, purpose, u.role, agentId, runId])).rows[0]!.id;
          await c.query(`UPDATE ${s}.connection SET last_used_at = $2 WHERE id = $1`, [r.id, at]);
          return { result: { secret, connection: await reread(c, r.id), spendId }, log: [entry("connection.used", r, `${u.role} used ${r.label} (${purpose}), up to $${estimateUsd}`, { role: u.role, purpose, estimateUsd }, actor)] };
        });
        const settle = async (usd: number) => {
          if (!Number.isFinite(usd) || usd < 0) throw new ConnectionError("bad_input", "usd");
          await pool.query(`UPDATE ${s}.spend SET usd = $2, settled = true WHERE id = $1 AND NOT settled`, [out.spendId, usd]);
        };
        return { secret: out.secret, connection: out.connection, settle };
      } finally {
        if (refused) await logAlone(refused);
      }
    },

    /** The secret for something the owner started (a Test, the repo list, a check): logged as the owner's. */
    async forOwner(rawId: string, purpose: string): Promise<{ secret: Secret; connection: LeanConnectionView }> {
      const what = plain(purpose, 80) ?? "use";
      return withRow(rawId, async (_c, r) => {
        // This server has no key: its checks run here (lean/servers.ts withLocal), never through this.
        if (isLocal(r)) throw new ConnectionError("no_access");
        return {
        result: { secret: openSealed(r), connection: view(r) },
        log: [entry(what === "test" ? "connection.tested" : "connection.owner_used", r, what === "test" ? `Tested ${r.label}` : `${r.label}: ${what}`, { purpose: what })],
        };
      });
    },

    /**
     * A server's key for the SSH broker (src/broker/), never for the agent: only for an agent with
     * a grant on that server. The broker logs the command itself; this marks the use.
     */
    async serverKey(rawId: string, agentId: string): Promise<{ secret: Secret | null; connection: LeanConnectionView; level: ServerLevel } | null> {
      if (!UUID.test(rawId) || !UUID.test(agentId)) return null;
      // This server (provider local) only once the owner lets Weemuus use it, and then with no
      // secret: the broker runs it as the agent OS user (broker/ssh.ts), never with a key.
      const r = (await pool.query<Row>(`${SELECT} WHERE c.id = $1 AND c.kind = 'server' AND (c.provider <> '${LOCAL_PROVIDER}' OR c.config -> 'agentsMayUse' = 'true'::jsonb)`, [rawId])).rows[0];
      // Every Weemuu may scan every known server: read is the default; a grant
      // only raises it to write. (A task-scoped write, an Allow for one task, is the broker's to read: lean/items.ts.)
      if (!r || (isLocal(r) && !agentsMayUse(r))) return null;
      const level: ServerLevel = r.agent_levels?.[agentId] === "write" ? "write" : "read";
      await pool.query(`UPDATE ${s}.connection SET last_used_at = $2 WHERE id = $1`, [r.id, new Date(now())]);
      return { secret: isLocal(r) ? null : openSealed(r), connection: view(r), level };
    },

    /** Merges non-secret details into the config; null takes one away. */
    async updateConfig(rawId: string, patch: Record<string, unknown>): Promise<LeanConnectionView> {
      return withRow(rawId, async (c, r) => {
        // agentsMayUse is setAgentsMayUse's alone: a patch never changes it.
        const { repos, agentsMayUse: mayUse, ...rest } = r.config;
        const merged: Record<string, unknown> = { ...rest, ...patch };
        for (const [k, v] of Object.entries(patch)) if (v === null) delete merged[k];
        delete merged.repos;
        delete merged.agentsMayUse;
        const next = { ...parseConfig(merged), ...(repos !== undefined ? { repos } : {}), ...(mayUse !== undefined ? { agentsMayUse: mayUse } : {}) };
        await c.query(`UPDATE ${s}.connection SET config = $2, updated_at = $3 WHERE id = $1`, [r.id, JSON.stringify(next), new Date(now())]);
        return { result: await reread(c, r.id), log: [] };
      });
    },

    /** The Telegram bot's row: its sealed token opened, and its config (lean/telegram.ts). */
    async telegram(): Promise<{ id: string; label: string; token: Secret; config: Record<string, ConfigValue> } | null> {
      const r = (await pool.query<Row>(`${SELECT} WHERE c.kind = 'telegram'`)).rows[0];
      return r ? { id: r.id, label: r.label, token: openSealed(r), config: r.config } : null;
    },

    /** Telegram's own state (pairing), merged without parseConfig's page checks; never a secret. */
    async telegramConfig(cid: string, patch: Record<string, ConfigValue | null>): Promise<void> {
      const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== null));
      const drop = Object.entries(patch).filter(([, v]) => v === null).map(([k]) => k);
      await pool.query(`UPDATE ${s}.connection SET config = (config || $2::jsonb) - $3::text[], updated_at = $4 WHERE id = $1 AND kind = 'telegram'`, [cid, JSON.stringify(clean), drop, new Date(now())]);
    },

    async removeTelegram(): Promise<void> {
      const r = (await pool.query<Row>(`${SELECT} WHERE c.kind = 'telegram'`)).rows[0];
      if (r) await this.remove(r.id);
    },
  };
}

export type LeanConnections = ReturnType<typeof createLeanConnections>;

// Kits on the lean server: programs a Weemuu may run in its task runs (CAD, See
// your work, Blender, ImageMagick…), from kits/kits.ts's pinned sources and locks.
//   Install   owner only, one at a time, in the background (kits/install.ts: <data>/kits, as
//             Weemuu's own user, never root; hashes checked), with its progress, Cancel and Remove.
//             The disk it needs is shown before. lean.kit_install keeps the state, size and why
//             it failed; the kit's folder and marker stay the truth for installed.
//   Who has   a Weemuu has a kit by its role (roles.ts profile.kits) unless the owner took it away,
//             or because the owner gave it (lean.kit_grant). A run gets the programs of the kits
//             its Weemuu has that are installed (forRun → hire/runconfig.ts kits); the next run
//             counts, never one in flight.
//   Asking    request_tool (a task run): a tool item in Needs you, "Feeni asks for Blender", with
//             Install (and give to Feeni) or Not now. The item's yes gives the kit (lean/items.ts,
//             in the answer's transaction); the install starts after it commits (approved).
// Every install, removal and change of who has a kit is written to the task log.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { rm, statfs } from "node:fs/promises";
import { join } from "node:path";
import type pg from "pg";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";
import { Cancelled, installed as installedOnDisk, installKit, kitDir, runKits, type Progress } from "../kits/install.ts";
import { CONDA_SUBDIR, KITS, OFFERED, supported, type KitId, type Platform } from "../kits/kits.ts";
import { roleById, type RoleDef } from "../roles.ts";

export class KitError extends Error {
  readonly code: "not_found" | "unsupported" | "busy" | "bad_input" | "no_space" | "not_installing";
  constructor(code: KitError["code"], message?: string) {
    super(message ?? code);
    this.name = "KitError";
    this.code = code;
  }
}

export type KitState = "unsupported" | "missing" | "installing" | "installed" | "failed";
export type Face = { colour: string; ears: string } | null;
export interface KitView {
  id: KitId;
  label: string;
  about: string;
  /** The programs it puts on a run's PATH here (or on Linux, where this machine has no build). */
  programs: string[];
  /** The version it is pinned to, read from what Weemuu installs; null where that can't be read. */
  version: string | null;
  state: KitState;
  /** Megabytes it takes on disk once installed, with the kits it needs that aren't here yet. */
  needMb: number;
  /** Its real size, once installed. */
  sizeMb: number | null;
  progress: Progress | null;
  error: string | null;
  /** Who has it now: by their role's default, or given by the owner. */
  agents: { id: string; byRole: boolean }[];
  /** The roles that have it by default, as words. */
  roles: string[];
}
export interface KitsPage {
  platform: Platform | null;
  installing: KitId | null;
  disk: { freeMb: number | null; kitsMb: number };
  agents: { id: string; name: string; role: string; roleLabel: string; face: Face }[];
  kits: KitView[];
  /** Watch the work in SolidCraft (lean/solidcraft-view.ts): offered on a Mac with the solidcraft kit installed. */
  view: { offered: boolean; on: boolean };
}

/** The kits a role has by default (roles.ts profile.kits). */
export const roleKits = (role: string): KitId[] => [...(((roleById(role) as RoleDef | undefined)?.profile?.kits ?? []) as KitId[])].filter((k) => OFFERED.includes(k));

/** The kit a program belongs to (the first offered kit that has it, on any platform), or null. */
export function kitOfProgram(program: string, platform: Platform | null): KitId | null {
  const name = program.trim();
  const has = (id: KitId, p: Platform) => Object.keys(KITS[id].bins[p] ?? {}).includes(name);
  return OFFERED.find((id) => (platform && has(id, platform)) || (Object.keys(KITS[id].bins) as Platform[]).some((p) => has(id, p))) ?? null;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The package a pip kit is named after, whose version the page shows. */
const PIP_MAIN: Partial<Record<KitId, string>> = { cad: "cadquery" };
/**
 * The version a kit is pinned to on this platform, from what Weemuu really installs: the conda
 * lock's first package, the pip lock's main package, or a download's own version (its trailing
 * "-n" kit revision dropped). Null when the platform has no build or the lock can't be read.
 */
export function pinnedVersion(id: KitId, platform: Platform | null, readLock: (file: string) => string | null): string | null {
  const kit = KITS[id];
  const src = platform ? kit.sources[platform] : undefined;
  if (!src || !platform) return null;
  if ("conda" in src) {
    const name = kit.conda?.[0];
    const text = readLock(src.conda);
    if (!name || !text) return null;
    return new RegExp(`/${esc(CONDA_SUBDIR[platform])}/${esc(name)}-([^-/]+)-[^-/]+\\.(?:conda|tar\\.bz2)#`).exec(text)?.[1] ?? null;
  }
  if ("pip" in src) {
    const name = PIP_MAIN[id];
    const text = readLock(src.pip);
    if (!name || !text) return null;
    return new RegExp(`^${esc(name)}==(\\S+)`, "m").exec(text)?.[1] ?? null;
  }
  return kit.version.replace(/-\d+$/, "");
}

/** A folder's size in megabytes (du -sk), or null. */
export const duMb = (dir: string): Promise<number | null> =>
  new Promise((resolve) => execFile("du", ["-sk", dir], { timeout: 60_000 }, (e, out) => resolve(e ? null : Math.ceil((Number(String(out).split(/\s/)[0]) || 0) / 1024))));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_AGENTS = 50;
/** Room left after an install, so a kit never fills the disk. */
const SPARE_MB = 1024;

export interface KitsDeps {
  pool: pg.Pool;
  schema: string;
  dataDir: string;
  platform: Platform | null;
  /** apps/crew-server/kits: the locks. */
  locksDir: string;
  /** Installs one kit (kits/install.ts installKit); tests replace it. */
  install?: (id: KitId, o: { signal: AbortSignal; onProgress: (p: Progress) => void }) => Promise<void>;
  /** Whether a kit is installed here (its folder's marker); tests replace it. */
  isInstalled?: (id: KitId) => Promise<boolean>;
  sizeOf?: (dir: string) => Promise<number | null>;
  freeMb?: () => Promise<number | null>;
  /** Raises the tool item (lean/items.ts raise). */
  raise?: (o: { kind: "tool"; title: string; why: string; agentId: string; runId: string; chatId: string | null; projectId: string | null; taskRef: string | null; payload: Record<string, unknown> }) => Promise<{ id: string }>;
  /**
   * An install ended (ok, or failed with why), or an Install found it there already: the
   * Weemuus whose ask it answered get their turn (wire/lean.ts, with wake below).
   */
  onReady?: (kit: KitId, ok: boolean, why: string | null) => void;
  now?: () => number;
  log?: (line: string) => void;
}

export function createLeanKits(d: KitsDeps) {
  const s = d.schema;
  const now = d.now ?? Date.now;
  const log = d.log ?? (() => undefined);
  const isInstalled = d.isInstalled ?? ((id: KitId) => (d.platform ? installedOnDisk(d.dataDir, KITS[id], d.platform) : Promise.resolve(false)));
  const install = d.install ?? ((id: KitId, o: { signal: AbortSignal; onProgress: (p: Progress) => void }) => installKit(id, { dataDir: d.dataDir, platform: d.platform, locksDir: d.locksDir, signal: o.signal, onProgress: o.onProgress }));
  const sizeOf = d.sizeOf ?? duMb;
  const freeMb = d.freeMb ?? (() => statfs(d.dataDir).then((f) => Math.round((f.bavail * f.bsize) / 2 ** 20), () => null));
  const locks = new Map<string, string | null>();
  const readLock = (file: string): string | null => {
    if (!locks.has(file)) {
      let text: string | null = null;
      try {
        text = readFileSync(join(d.locksDir, file), "utf8");
      } catch {
        // No lock here: no version shown.
      }
      locks.set(file, text);
    }
    return locks.get(file) ?? null;
  };

  let running: { id: KitId; stop: AbortController; progress: Progress | null } | null = null;
  /** Kits the owner's Install in Needs you asked for while another installed: they go next. */
  const waiting: KitId[] = [];

  const entry = (action: string, kit: string, summary: string, details: Record<string, unknown>, agentId: string | null = null): NewEntry => ({
    at: new Date(now()).toISOString(),
    actorType: "owner",
    actorId: null,
    agentId,
    runId: null,
    taskId: null,
    action,
    targetType: "kit",
    targetId: kit,
    summary: summary.slice(0, 300),
    details,
    decision: null,
    source: "crew",
    sourceId: null,
  });
  async function inTx<T>(f: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const c = await d.pool.connect();
    try {
      await c.query("BEGIN");
      const out = await f(c);
      await c.query("COMMIT");
      return out;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }
  const logged = (entries: NewEntry[]) => inTx((c) => appendInTransaction(c, entries)).catch((e: unknown) => log(`kits: couldn't log: ${(e as Error).message}`));

  const offered = (id: unknown): KitId => {
    if (typeof id !== "string" || !(OFFERED as string[]).includes(id)) throw new KitError("not_found");
    return id as KitId;
  };
  const viewOn = async () => (await d.pool.query<{ on: boolean }>(`SELECT solidcraft_view AS on FROM ${s}.owner`)).rows[0]?.on ?? false;
  const viewOffered = async () => d.platform === "darwin-arm64" && (await isInstalled("solidcraft"));
  const programsOf = (id: KitId) => Object.keys(KITS[id].bins[d.platform ?? "linux-x64"] ?? KITS[id].bins["linux-x64"] ?? {});
  const installedSet = async (ids: readonly KitId[]) => {
    const out = new Set<KitId>();
    for (const id of ids) if (await isInstalled(id)) out.add(id);
    return out;
  };

  type Agent = { id: string; name: string; role: string; face: Face };
  const agents = async (): Promise<Agent[]> => (await d.pool.query<Agent>(`SELECT id, name, role, face FROM ${s}.agent WHERE stage <> 'gone' ORDER BY created_at, id`)).rows;
  const grants = async (agentId?: string) =>
    (await d.pool.query<{ kit: string; agent_id: string; given: boolean }>(`SELECT kit, agent_id, given FROM ${s}.kit_grant${agentId ? " WHERE agent_id = $1" : ""}`, agentId ? [agentId] : [])).rows;
  /** Whether one Weemuu has one kit: the owner's say, else its role's default. */
  const has = (a: Pick<Agent, "id" | "role">, kit: KitId, gs: { kit: string; agent_id: string; given: boolean }[]) => {
    const g = gs.find((x) => x.kit === kit && x.agent_id === a.id);
    return g ? g.given : roleKits(a.role).includes(kit);
  };

  /** The kits one Weemuu has (installed or not). */
  async function kitsOf(agentId: string): Promise<KitId[]> {
    const a = (await d.pool.query<Agent>(`SELECT id, name, role, face FROM ${s}.agent WHERE id = $1 AND stage <> 'gone'`, [agentId])).rows[0];
    if (!a) return [];
    const gs = await grants(agentId);
    return OFFERED.filter((k) => has(a, k, gs));
  }

  async function needMb(id: KitId): Promise<number> {
    const kit = KITS[id];
    let mb = (await isInstalled(id)) ? 0 : kit.sizeMb;
    for (const n of kit.needs) if (!(await isInstalled(n))) mb += KITS[n].sizeMb;
    return mb;
  }

  async function views(): Promise<KitView[]> {
    const [rows, team, gs] = await Promise.all([
      d.pool.query<{ kit: string; state: string; size_mb: number | null; error: string | null; version: string }>(`SELECT kit, state, size_mb, error, version FROM ${s}.kit_install`),
      agents(),
      grants(),
    ]);
    const out: KitView[] = [];
    for (const id of OFFERED) {
      const kit = KITS[id];
      const row = rows.rows.find((r) => r.kit === id);
      const there = await isInstalled(id);
      const state: KitState = !supported(kit, d.platform) ? "unsupported" : running?.id === id ? "installing" : there ? "installed" : row?.state === "failed" ? "failed" : "missing";
      out.push({
        id,
        label: kit.label,
        about: kit.about,
        programs: programsOf(id),
        version: pinnedVersion(id, d.platform, readLock),
        state,
        needMb: state === "installed" ? 0 : await needMb(id),
        sizeMb: state === "installed" ? (row?.size_mb ?? kit.sizeMb) : null,
        progress: running?.id === id ? running.progress : null,
        error: state === "failed" ? (row?.error ?? null) : null,
        agents: team.filter((a) => has(a, id, gs)).map((a) => ({ id: a.id, byRole: !gs.some((g) => g.kit === id && g.agent_id === a.id) })),
        roles: [...new Set(team.map((a) => a.role))].filter((r) => roleKits(r).includes(id)).map((r) => roleById(r)?.label ?? r),
      });
    }
    return out;
  }

  async function view(id: KitId): Promise<KitView> {
    return (await views()).find((k) => k.id === id)!;
  }

  /** Starts one install in the background; the next waiting one follows it. */
  async function start(id: KitId, by: "owner" | "ask"): Promise<void> {
    const stop = new AbortController();
    running = { id, stop, progress: { step: "Starting" } };
    const kit = KITS[id];
    await d.pool.query(
      `INSERT INTO ${s}.kit_install (kit, version, state, started_at) VALUES ($1, $2, 'installing', $3)
       ON CONFLICT (kit) DO UPDATE SET version = EXCLUDED.version, state = 'installing', error = NULL, size_mb = NULL, started_at = EXCLUDED.started_at, finished_at = NULL`,
      [id, kit.version, new Date(now())],
    );
    await logged([entry("kit.install_started", id, `Weemuu started installing ${kit.label}${by === "ask" ? " (the owner's Install in Needs you)" : ""}`, { kit: id, version: kit.version })]);
    void install(id, { signal: stop.signal, onProgress: (p) => (running?.id === id ? (running.progress = p) : undefined) })
      .then(async () => {
        const size = await sizeOf(kitDir(d.dataDir, kit)).catch(() => null);
        await d.pool.query(`UPDATE ${s}.kit_install SET state = 'installed', size_mb = $2, finished_at = $3 WHERE kit = $1`, [id, size, new Date(now())]);
        await logged([entry("kit.installed", id, `${kit.label} installed (${size ?? kit.sizeMb} MB)`, { kit: id, version: kit.version, sizeMb: size })]);
        log(`kits: installed ${id}@${kit.version}`);
        d.onReady?.(id, true, null);
      })
      .catch(async (e: unknown) => {
        if (e instanceof Cancelled || stop.signal.aborted) {
          await d.pool.query(`DELETE FROM ${s}.kit_install WHERE kit = $1`, [id]);
          await logged([entry("kit.install_cancelled", id, `The owner cancelled installing ${kit.label}`, { kit: id })]);
          return;
        }
        const why = ((e as Error).message || "the install failed").slice(0, 500);
        await d.pool.query(`UPDATE ${s}.kit_install SET state = 'failed', error = $2, finished_at = $3 WHERE kit = $1`, [id, why, new Date(now())]);
        await logged([entry("kit.install_failed", id, `Installing ${kit.label} failed: ${why}`, { kit: id, error: why })]);
        log(`kits: installing ${id} failed: ${why}`);
        d.onReady?.(id, false, why);
      })
      .catch((e: unknown) => log(`kits: ${(e as Error).message}`))
      .finally(() => {
        running = null;
        const next = waiting.shift();
        if (next) void begin(next, "ask").catch((e: unknown) => log(`kits: ${(e as Error).message}`));
      });
  }

  /** The checks before an install, then start. */
  async function begin(id: KitId, by: "owner" | "ask"): Promise<void> {
    const kit = KITS[id];
    if (!supported(kit, d.platform)) throw new KitError("unsupported", `${kit.label} has no build for this machine.`);
    if (await isInstalled(id)) return;
    if (running) {
      if (by === "owner") throw new KitError("busy", `Weemuu is installing ${KITS[running.id].label}. Wait for it, or cancel it.`);
      if (running.id !== id && !waiting.includes(id)) waiting.push(id);
      return;
    }
    const need = await needMb(id);
    const free = await freeMb();
    if (free !== null && free < need + SPARE_MB) throw new KitError("no_space", `${kit.label} needs about ${need} MB and ${free} MB is free.`);
    await start(id, by);
  }

  return {
    /** Tools' Programs in one read: every offered kit, its state here, who has it, and the disk. */
    async page(): Promise<KitsPage> {
      const [kits, team, free, on, offered] = await Promise.all([views(), agents(), freeMb(), viewOn(), viewOffered()]);
      return {
        platform: d.platform,
        installing: running?.id ?? null,
        disk: { freeMb: free, kitsMb: kits.reduce((n, k) => n + (k.sizeMb ?? 0), 0) },
        agents: team.map((a) => ({ ...a, roleLabel: roleById(a.role)?.label ?? a.role })),
        kits,
        view: { offered, on },
      };
    },

    /** Whether the owner's switch to watch the work in SolidCraft is on (and offered here). */
    async viewOn(): Promise<boolean> {
      return (await viewOffered()) && (await viewOn());
    },

    /** The owner's switch on Tools › SolidCraft, logged. Turning it on needs a Mac with the kit installed. */
    async setView(on: unknown): Promise<{ offered: boolean; on: boolean }> {
      if (typeof on !== "boolean") throw new KitError("bad_input", "on");
      const offered = await viewOffered();
      if (on && !offered) throw new KitError("unsupported", "Watching the work needs SolidCraft installed on a Mac.");
      await inTx(async (c) => {
        await c.query(`INSERT INTO ${s}.owner (id) VALUES (true) ON CONFLICT (id) DO NOTHING`);
        await c.query(`UPDATE ${s}.owner SET solidcraft_view = $1, updated_at = now()`, [on]);
        await appendInTransaction(c, [entry(on ? "kit.view_on" : "kit.view_off", "solidcraft", on ? "The owner turned on watching the work in SolidCraft" : "The owner turned off watching the work in SolidCraft", { kit: "solidcraft" })]);
      });
      return { offered, on };
    },

    /** The owner's Install: one at a time, in the background. */
    async install(id: unknown): Promise<KitView> {
      const kit = offered(id);
      await begin(kit, "owner");
      return view(kit);
    },

    /** Stops the install in progress; its half-made folder is removed. */
    async cancel(id: unknown): Promise<KitView> {
      const kit = offered(id);
      if (running?.id !== kit) throw new KitError("not_installing");
      running.stop.abort();
      return view(kit);
    },

    /** Removes an installed kit's folder (never the python or micromamba others are built on). */
    async remove(id: unknown): Promise<KitView> {
      const kit = offered(id);
      if (running?.id === kit) throw new KitError("busy", "It's installing. Cancel it first.");
      await rm(kitDir(d.dataDir, KITS[kit]), { recursive: true, force: true });
      await inTx(async (c) => {
        await c.query(`DELETE FROM ${s}.kit_install WHERE kit = $1`, [kit]);
        await appendInTransaction(c, [entry("kit.removed", kit, `The owner removed ${KITS[kit].label}`, { kit })]);
      });
      return view(kit);
    },

    /** Who has the kit, as the owner set it: each change against the role's default, logged. */
    async setAgents(id: unknown, agentIds: unknown): Promise<KitView> {
      const kit = offered(id);
      if (!Array.isArray(agentIds) || agentIds.length > MAX_AGENTS || !agentIds.every((x) => typeof x === "string" && UUID.test(x))) throw new KitError("bad_input");
      const want = new Set(agentIds.map((x) => x.toLowerCase()));
      await inTx(async (c) => {
        const team = (await c.query<Agent>(`SELECT id, name, role, face FROM ${s}.agent WHERE stage <> 'gone' FOR UPDATE`)).rows;
        if ([...want].some((w) => !team.some((a) => a.id === w))) throw new KitError("bad_input", "That Weemuu isn't on the team.");
        const gs = (await c.query<{ kit: string; agent_id: string; given: boolean }>(`SELECT kit, agent_id, given FROM ${s}.kit_grant WHERE kit = $1`, [kit])).rows;
        const out: NewEntry[] = [];
        for (const a of team) {
          const before = has(a, kit, gs);
          const after = want.has(a.id);
          if (before === after) continue;
          if (after === roleKits(a.role).includes(kit)) await c.query(`DELETE FROM ${s}.kit_grant WHERE kit = $1 AND agent_id = $2`, [kit, a.id]);
          else await c.query(`INSERT INTO ${s}.kit_grant (kit, agent_id, given, changed_at) VALUES ($1, $2, $3, $4) ON CONFLICT (kit, agent_id) DO UPDATE SET given = EXCLUDED.given, item_id = NULL, changed_at = EXCLUDED.changed_at`, [kit, a.id, after, new Date(now())]);
          out.push(entry(after ? "kit.granted" : "kit.taken", kit, after ? `The owner gave ${a.name} ${KITS[kit].label}, from the next run` : `The owner took ${KITS[kit].label} from ${a.name}`, { kit, agentId: a.id }, a.id));
        }
        if (out.length) await appendInTransaction(c, out);
      });
      return view(kit);
    },

    kitsOf,

    /** A Weemuu's kits for its page: each with whether it is installed here. */
    async ofAgent(agentId: string): Promise<{ id: KitId; label: string; installed: boolean }[]> {
      const ids = await kitsOf(agentId);
      const there = await installedSet(ids);
      return ids.map((id) => ({ id, label: KITS[id].label, installed: there.has(id) }));
    },

    /** What a task run gets (hire/runconfig.ts kits): the programs of its Weemuu's installed kits. */
    async forRun(agentId: string, boxed: boolean) {
      const ids = await kitsOf(agentId);
      if (!ids.length) return undefined;
      const there = await installedSet([...new Set(ids.flatMap((id) => [id, ...KITS[id].needs]))]);
      return runKits(ids, d.dataDir, d.platform, { boxed, isInstalled: (k) => there.has(k.id) });
    },

    /** request_tool: a tool item for the owner, or why none is needed. Never installs or gives. */
    async request(caller: { runId: string; agentId: string }, body: Record<string, unknown>, ctx: { chatId: string | null; taskRef: string | null; projectId: string | null }): Promise<{ itemId: string | null; shown: string; message: string }> {
      const why = typeof body.why === "string" ? body.why.trim().slice(0, 1000) : "";
      const asked = typeof body.kit === "string" && body.kit.trim() ? body.kit.trim().toLowerCase() : typeof body.program === "string" ? body.program.trim() : "";
      const list = OFFERED.map((k) => `${k} (${programsOf(k).join(", ")})`).join("; ");
      if (!why) return { itemId: null, shown: "Asked for nothing", message: "Say why you need it, in a sentence for the owner." };
      const id = (OFFERED as string[]).includes(asked) ? (asked as KitId) : /^[A-Za-z0-9][A-Za-z0-9._+-]{0,59}$/.test(asked) ? kitOfProgram(asked, d.platform) : null;
      if (!id) return { itemId: null, shown: "No kit has that", message: `No kit of Weemuu's has "${asked.slice(0, 60)}". The kits: ${list}. Go on without it, or ask the owner with ask_owner.` };
      const kit = KITS[id];
      if (!supported(kit, d.platform)) return { itemId: null, shown: `${kit.label}: no build here`, message: `${kit.label} has no build for this machine. Go on without it.` };
      if ((await kitsOf(caller.agentId)).includes(id) && (await isInstalled(id))) return { itemId: null, shown: `${kit.label} is yours already`, message: `You have ${kit.label}: ${programsOf(id).join(", ")} on your PATH. A run that started before it was yours doesn't have it; your next one does.` };
      const open = (await d.pool.query<{ id: string }>(`SELECT id FROM ${s}.item WHERE kind = 'tool' AND state IN ('open', 'undone') AND agent_id = $1 AND payload ->> 'kit' = $2`, [caller.agentId, id])).rows[0];
      if (open) return { itemId: open.id, shown: `Asked for ${kit.label} already`, message: `You asked for ${kit.label} already; the owner hasn't answered. Go on without it meanwhile.` };
      if (!d.raise) return { itemId: null, shown: "Can't ask here", message: "Weemuu can't install programs here. Go on without it." };
      const name = (await d.pool.query<{ name: string }>(`SELECT name FROM ${s}.agent WHERE id = $1`, [caller.agentId])).rows[0]?.name ?? "A Weemuu";
      const there = await isInstalled(id);
      try {
        const item = await d.raise({
          kind: "tool",
          title: `${name} asks for ${kit.label}`,
          why,
          agentId: caller.agentId,
          runId: caller.runId,
          chatId: ctx.chatId,
          projectId: ctx.projectId,
          taskRef: ctx.taskRef,
          payload: { kit: id, label: kit.label, about: kit.about, programs: programsOf(id), installed: there, needMb: there ? 0 : await needMb(id), agentName: name },
        });
        return { itemId: item.id, shown: `Asked for ${kit.label}`, message: `Asked the owner for ${kit.label}. On Install it is ${there ? "given to you" : "installed and given to you"}, on your PATH from a later run. Go on without it meanwhile; if you can't, end your turn: Weemuu wakes you here once it is ready.` };
      } catch (e) {
        if ((e as { code?: string }).code === "23505") return { itemId: null, shown: `Asked for ${kit.label} already`, message: `You asked for ${kit.label} already. Go on without it meanwhile.` };
        throw e;
      }
    },

    /** After the owner's Install on a tool item commits (the kit is given in its transaction): install it if it isn't here. */
    async approved(kit: unknown): Promise<void> {
      if (typeof kit !== "string" || !(OFFERED as string[]).includes(kit)) return;
      // There already: the asker goes on now.
      if (await isInstalled(kit as KitId)) return d.onReady?.(kit as KitId, true, null);
      await begin(kit as KitId, "ask").catch((e: unknown) => {
        log(`kits: installing ${kit} after its ask: ${(e as Error).message}`);
        d.onReady?.(kit as KitId, false, (e as Error).message.slice(0, 300));
      });
    },

    /**
     * The tool asks the owner said yes to for this kit, whose Weemuu hasn't been told it is ready:
     * marked told (once) and returned, newest two days only, so an old yes doesn't wake anyone.
     */
    async wake(kit: KitId): Promise<string[]> {
      const rows = await d.pool.query<{ id: string }>(
        `UPDATE ${s}.item SET payload = payload || '{"woke": true}'::jsonb
          WHERE kind = 'tool' AND state = 'yes' AND payload ->> 'kit' = $1 AND NOT (payload ? 'woke') AND chat_id IS NOT NULL AND answered_at > $2
          RETURNING id`,
        [kit, new Date(now() - 2 * 86_400_000)],
      );
      return rows.rows.map((x) => x.id);
    },

    /**
     * At start: an install a restart broke off says so; its folder is cleaned at the next try. A kit
     * the owner installed whose pinned version has changed since (a new release) is installed again
     * in the background, so who has it keeps it (stuck-work §13).
     */
    async resume(): Promise<void> {
      await d.pool.query(`UPDATE ${s}.kit_install SET state = 'failed', error = 'Weemuu restarted during the install. Install it again.', finished_at = $1 WHERE state = 'installing'`, [new Date(now())]);
      const old = (await d.pool.query<{ kit: string; version: string }>(`SELECT kit, version FROM ${s}.kit_install WHERE state = 'installed'`)).rows;
      for (const r of old) {
        const kit = (OFFERED as string[]).includes(r.kit) ? KITS[r.kit as KitId] : null;
        if (!kit || r.version === kit.version || !supported(kit, d.platform)) continue;
        log(`kits: ${r.kit} is at ${r.version}; installing ${kit.version}`);
        await begin(kit.id, "ask").catch((e: unknown) => log(`kits: upgrading ${r.kit}: ${(e as Error).message}`));
      }
    },
  };
}

export type LeanKits = ReturnType<typeof createLeanKits>;

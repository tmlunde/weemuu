// What a server needs before scripts/install.sh changes anything outside its own folders
// (plan doc, "From local setup to a deployable Crew", step 2). The install runs as an
// ordinary user and never uses sudo: what needs root is printed for an admin to run once.
//
// judge() is pure, so it is unit-tested; gather() reads this machine.
import { spawnSync } from "node:child_process";
import { readFileSync, statfsSync } from "node:fs";
import { portFree } from "./ports.ts";
import { userInfo } from "node:os";

const GiB = 1024 ** 3;
/** crew-server is capped at 1 GB, chats included; the build (vite) needs headroom. */
export const MEMORY = { stop: 1 * GiB, warn: 1.5 * GiB } as const;
/** Weemuu's packages and build take about 1.5 GB; repos and kits come later. */
export const DISK = { stop: 3 * GiB, warn: 5 * GiB } as const;

export type Facts = {
  platform: NodeJS.Platform;
  arch: string;
  user: string;
  /** Bytes, from /proc/meminfo; null where that isn't available (macOS). */
  memAvailable: number | null;
  /**
   * Bytes Weemuu's own running service uses now (systemd's MemoryCurrent of crew-server):
   * an update replaces it, so it counts as free. 0 on a first install.
   */
  ownMemory: number;
  memTotal: number | null;
  /** Free bytes on the disk holding the home folder. */
  diskFree: number | null;
  /** Ports asked for, with whether something already listens there. */
  ports: { port: number; free: boolean }[];
  postgres:
    | { reachable: false; error: string }
    | { reachable: true; version: number; canCreateDb: boolean; databases: { name: string; owner: string | null }[] };
  /** Linux only: `systemctl --user` answers. */
  systemdUser: boolean;
  /** Linux only: the user's services keep running after logout and start at boot. */
  linger: boolean;
  /** Linux only: systemd hands the memory controller to the user's services (MemoryMax= works). */
  memoryController: boolean | "cgroup-v1";
};

export type Verdict = {
  /** Commands an admin runs once, as root. */
  admin: string[];
  /** Problems the user fixes themselves. */
  stop: string[];
  notes: string[];
};

const gb = (n: number) => `${(n / GiB).toFixed(1)} GB`;

export function judge(f: Facts): Verdict {
  const v: Verdict = { admin: [], stop: [], notes: [] };
  const linux = f.platform === "linux";
  if (!linux && f.platform !== "darwin") v.stop.push(`This install is for Linux (Ubuntu), not ${f.platform}.`);
  if (f.platform === "darwin") v.notes.push("macOS: a test run. The systemd steps are skipped.");
  if (!["x64", "arm64"].includes(f.arch)) v.stop.push(`Node 24 builds exist for x64 and arm64, not ${f.arch}.`);

  if (f.memAvailable !== null) {
    // An update stops the running Weemuu, so what it uses now is free for the new one.
    const free = f.memAvailable + f.ownMemory;
    const counted = f.ownMemory > 0 ? `, counting the ${gb(f.ownMemory)} the running Weemuu uses, which the update replaces` : "";
    if (free < MEMORY.stop) v.stop.push(`Only ${gb(free)} of memory is free${counted}; Weemuu needs about ${gb(MEMORY.stop)}.`);
    else if (free < MEMORY.warn) v.notes.push(`${gb(free)} of memory is free${counted}. Enough to start, but tight: the memory caps keep Weemuu from starving other services.`);
  }
  if (f.diskFree !== null) {
    if (f.diskFree < DISK.stop) v.stop.push(`Only ${gb(f.diskFree)} of disk is free in the home folder; Weemuu needs about ${gb(DISK.stop)}.`);
    else if (f.diskFree < DISK.warn) v.notes.push(`${gb(f.diskFree)} of disk is free. Enough for now.`);
  }
  for (const p of f.ports) if (!p.free) v.stop.push(`Port ${p.port} is in use. Pick another with --crew-port.`);

  const pg = f.postgres;
  if (!pg.reachable) {
    v.stop.push(`Can't reach Postgres as ${f.user} (${pg.error}).`);
    if (linux) v.admin.push(`sudo -u postgres createuser --createdb ${f.user}`);
  } else {
    if (Math.floor(pg.version / 10000) < 16) v.stop.push(`Postgres 16 or later is needed, found ${Math.floor(pg.version / 10000)}.`);
    const mine = pg.databases.every((d) => d.owner === null || d.owner === f.user);
    if (!pg.canCreateDb && pg.databases.some((d) => d.owner === null)) v.admin.push(`sudo -u postgres psql -c 'ALTER ROLE "${f.user}" CREATEDB'`);
    for (const d of pg.databases) {
      if (d.owner !== null && d.owner !== f.user) v.stop.push(`The database ${d.name} already exists and belongs to ${d.owner}. Weemuu never uses another's database: pick other names with --db-name.`);
    }
    if (mine && pg.databases.some((d) => d.owner === f.user)) v.notes.push("Weemuu's databases are already there; they are kept.");
  }

  if (linux) {
    if (!f.systemdUser) v.stop.push("`systemctl --user` doesn't answer. Log in over ssh as this user (not with su or sudo), then run the install again.");
    if (!f.linger) v.admin.push(`sudo loginctl enable-linger ${f.user}`);
    if (f.memoryController === "cgroup-v1") v.stop.push("This machine uses cgroup v1, where MemoryMax= doesn't work for user services. Weemuu needs cgroup v2 (Ubuntu 22.04 and later).");
    else if (!f.memoryController) {
      v.admin.push(
        "sudo mkdir -p /etc/systemd/system/user@.service.d",
        "printf '[Service]\\nDelegate=cpu cpuset io memory pids\\n' | sudo tee /etc/systemd/system/user@.service.d/delegate.conf",
        "sudo systemctl daemon-reload",
        `sudo systemctl restart user@$(id -u ${f.user}).service   # or log out and in again`,
      );
    }
  }
  return v;
}

export function formatVerdict(v: Verdict): string {
  const parts: string[] = [];
  if (v.notes.length) parts.push(v.notes.map((n) => `Note: ${n}`).join("\n"));
  if (v.stop.length) parts.push(`Fix these first:\n${v.stop.map((s) => `  - ${s}`).join("\n")}`);
  if (v.admin.length) parts.push(`Ask an admin to run:\n${v.admin.map((c) => `  ${c}`).join("\n")}`);
  return parts.join("\n\n");
}

// ---- reading this machine ----------------------------------------------------------------

function meminfo(): { available: number; total: number } | null {
  try {
    const text = readFileSync("/proc/meminfo", "utf8");
    const kb = (k: string) => Number(new RegExp(`^${k}:\\s+(\\d+) kB`, "m").exec(text)?.[1] ?? NaN) * 1024;
    const available = kb("MemAvailable");
    const total = kb("MemTotal");
    return Number.isFinite(available) && Number.isFinite(total) ? { available, total } : null;
  } catch {
    return null;
  }
}

const ok = (cmd: string, args: string[]) => {
  const r = spawnSync(cmd, args, { encoding: "utf8" });
  return r.error || r.status !== 0 ? null : r.stdout.trim();
};

/**
 * Weemuu's own systemd user service, which an update replaces. An earlier install's
 * crew-paperclip.service is stopped by install.sh before this check, so its memory is free.
 */
export const OWN_UNITS = ["crew-server.service"] as const;

/**
 * The bytes from `systemctl --user show <units> --property=MemoryCurrent --value`: one line
 * per unit, a number while it runs, "[not set]" (or a huge "infinity" value) otherwise.
 */
export function sumMemoryCurrent(out: string | null): number {
  if (!out) return 0;
  return out
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^\d+$/.test(l))
    .map(Number)
    .filter((n) => n < 2 ** 60)
    .reduce((a, b) => a + b, 0);
}

function memoryController(uid: number): Facts["memoryController"] {
  try {
    readFileSync("/sys/fs/cgroup/cgroup.controllers", "utf8");
  } catch {
    return "cgroup-v1";
  }
  try {
    const text = readFileSync(`/sys/fs/cgroup/user.slice/user-${uid}.slice/user@${uid}.service/cgroup.controllers`, "utf8");
    return text.split(/\s+/).includes("memory");
  } catch {
    return false;
  }
}

type Pg = {
  query: (sql: string, args?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
  end: () => Promise<void>;
};

/** Postgres as this user: version, CREATEDB, and who owns the database(s) Crew would use. */
export async function postgresFacts(adminUrl: string, names: string[], connect: (url: string) => Promise<Pg>): Promise<Facts["postgres"]> {
  let c: Pg;
  try {
    c = await connect(adminUrl);
  } catch (e) {
    return { reachable: false, error: e instanceof Error ? e.message : String(e) };
  }
  try {
    const version = Number((await c.query("SHOW server_version_num")).rows[0]?.server_version_num);
    const role = await c.query("SELECT rolcreatedb OR rolsuper AS can FROM pg_roles WHERE rolname = current_user");
    const dbs = await c.query("SELECT d.datname AS name, r.rolname AS owner FROM pg_database d JOIN pg_roles r ON r.oid = d.datdba WHERE d.datname = ANY($1::text[])", [names]);
    const owner = new Map(dbs.rows.map((r) => [String(r.name), String(r.owner)]));
    return { reachable: true, version, canCreateDb: role.rows[0]?.can === true, databases: names.map((name) => ({ name, owner: owner.get(name) ?? null })) };
  } catch (e) {
    return { reachable: false, error: e instanceof Error ? e.message : String(e) };
  } finally {
    await c.end().catch(() => undefined);
  }
}

export async function gather(o: { ports: number[]; home: string; postgres: Facts["postgres"] }): Promise<Facts> {
  const linux = process.platform === "linux";
  const user = userInfo();
  const mem = meminfo();
  let diskFree: number | null;
  try {
    const s = statfsSync(o.home);
    diskFree = s.bavail * s.bsize;
  } catch {
    diskFree = null;
  }
  const ports = [];
  for (const port of o.ports) ports.push({ port, free: await portFree(port) });
  return {
    platform: process.platform,
    arch: process.arch,
    user: user.username,
    memAvailable: mem?.available ?? null,
    ownMemory: linux ? sumMemoryCurrent(ok("systemctl", ["--user", "show", ...OWN_UNITS, "--property=MemoryCurrent", "--value"])) : 0,
    memTotal: mem?.total ?? null,
    diskFree,
    ports,
    postgres: o.postgres,
    systemdUser: linux ? ok("systemctl", ["--user", "show-environment"]) !== null : false,
    linger: linux ? ok("loginctl", ["show-user", user.username, "--property=Linger", "--value"]) === "yes" : false,
    memoryController: linux ? memoryController(user.uid) : false,
  };
}

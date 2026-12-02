// What runs where (plan "Real use" (a) server_map and (b)): a project's parts as its repos declare
// them (compose services, systemd unit files), matched with what each of its checked servers
// runs. Running things the repo doesn't know, declared parts that run nowhere, and deploys behind
// main are the map's issues. Pure, apart from reading the repo's files (read only, never run).
import { parse as parseYaml } from "yaml";
import { parseDeployDir } from "./checks.ts";
import type { Snapshot } from "./snapshot.ts";

export interface Declared {
  kind: "compose" | "systemd";
  /** A compose service's name, or a unit's name without .service. */
  name: string;
  containerName: string | null;
  image: string | null;
  declaredIn: string;
}

const COMPOSE = /(^|\/)(docker-)?compose(\.[a-z0-9_-]+)?\.ya?ml$/i;
const UNIT = /(^|\/)([A-Za-z0-9@:._-]{1,200})\.service$/;
const MAX_FILE = 256 * 1024;

/** The parts a repo declares, and the deploy folders its unit files and deploy scripts name. */
export async function declaredIn(files: { path: string; read: () => Promise<string | null> }[], o: { host?: string } = {}): Promise<{ parts: Declared[]; deployDirs: string[] }> {
  const parts: Declared[] = [];
  const dirs = new Set<string>();
  let read = 0;
  for (const f of files) {
    const isCompose = COMPOSE.test(f.path);
    const unit = UNIT.exec(f.path);
    const isScript = /(^|\/)(deploy|scripts|bin|ops)\//i.test(f.path) || /deploy/i.test(f.path.split("/").at(-1) ?? "");
    if (!isCompose && !unit && !isScript) continue;
    if (++read > 400) break;
    const text = await f.read();
    if (text === null || text.length > MAX_FILE) continue;
    if (isCompose) {
      let doc: unknown;
      try {
        doc = parseYaml(text, { maxAliasCount: 50 });
      } catch {
        continue;
      }
      const services = (doc as { services?: unknown } | null)?.services;
      if (services && typeof services === "object") {
        for (const [name, s] of Object.entries(services as Record<string, unknown>).slice(0, 100)) {
          if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(name)) continue;
          const v = (s ?? {}) as { container_name?: unknown; image?: unknown };
          parts.push({ kind: "compose", name, containerName: typeof v.container_name === "string" ? v.container_name.slice(0, 128) : null, image: typeof v.image === "string" ? v.image.slice(0, 300) : null, declaredIn: f.path });
        }
      }
    }
    if (unit) {
      parts.push({ kind: "systemd", name: unit[2]!, containerName: null, image: null, declaredIn: f.path });
      for (const m of text.matchAll(/^\s*WorkingDirectory\s*=\s*(\S+)\s*$/gm)) {
        const d = parseDeployDir(m[1]);
        if (d) dirs.add(d);
      }
    }
    if (isScript && o.host) {
      // rsync/scp targets on this server: user@host:/path or host:/path.
      const host = o.host.replace(/[.]/g, "\\.");
      for (const m of text.matchAll(new RegExp(`(?:^|[\\s"'])(?:[a-z_][a-z0-9_-]{0,31}@)?${host}:(/[A-Za-z0-9._/-]{1,200})`, "g"))) {
        const d = parseDeployDir(m[1]);
        if (d) dirs.add(d);
      }
    }
  }
  return { parts: dedupe(parts), deployDirs: [...dirs].slice(0, 20) };
}

const dedupe = (ps: Declared[]) => ps.filter((p, i) => ps.findIndex((q) => q.kind === p.kind && q.name === p.name) === i);

export type Issue = null | "not_in_repo" | "missing" | "behind_main";
export interface MapPart {
  name: string;
  fromRepo: boolean;
  server: { id: string; label: string } | null;
  /** What runs: a unit or a container's name. */
  service: string | null;
  state: "running" | "restarting" | "stopped" | "unknown";
  deploy: { path: string; commit: string | null; behindMain: number | null } | null;
  issue: Issue;
  declaredIn: string | null;
}
export interface ProjectMap {
  projectId: string;
  checkedAt: string | null;
  parts: MapPart[];
}

export interface MapServer {
  id: string;
  label: string;
  snapshot: Snapshot | null;
  /** Deploys of this project on this server, with how far behind main each is. */
  deploys: { path: string; commit: string | null; behindMain: number | null }[];
  /** What the server's other projects declare: not this project's to flag. */
  othersDeclare: Declared[];
}

const unitState = (active: string, sub: string): MapPart["state"] => (active === "active" && sub === "running" ? "running" : sub === "auto-restart" || active === "activating" ? "restarting" : active === "inactive" || active === "failed" || sub === "exited" ? "stopped" : "unknown");
const boxState = (s: string): MapPart["state"] => (s === "running" ? "running" : s === "restarting" ? "restarting" : ["exited", "created", "dead", "paused"].includes(s) ? "stopped" : "unknown");

type Running = { service: string; state: MapPart["state"]; matches: (d: Declared) => boolean };
function runningOn(s: Snapshot): Running[] {
  const out: Running[] = [];
  for (const u of s.units) {
    if (u.group !== "app" || u.load !== "loaded" || (u.active === "inactive" && u.sub === "dead")) continue;
    const name = u.unit.replace(/\.service$/, "");
    out.push({ service: name, state: unitState(u.active, u.sub), matches: (d) => d.kind === "systemd" && d.name === name });
  }
  for (const c of s.containers ?? []) {
    out.push({ service: c.name, state: boxState(c.state), matches: (d) => d.kind === "compose" && (d.containerName === c.name || (d.containerName === null && c.composeService === d.name)) });
  }
  return out;
}

/** The map: each declared part where it runs (or missing), and what runs that no repo declares. */
export function buildMap(projectId: string, declared: Declared[], servers: MapServer[]): ProjectMap {
  const parts: MapPart[] = [];
  const checked = servers.filter((s) => s.snapshot?.ok);
  const matched = new Set<Declared>();
  for (const s of checked) {
    const behind = s.deploys.find((d) => (d.behindMain ?? 0) > 0) ?? s.deploys[0] ?? null;
    for (const r of runningOn(s.snapshot!)) {
      const d = declared.find((x) => r.matches(x));
      if (d) matched.add(d);
      else if (s.othersDeclare.some((x) => r.matches(x))) continue;
      parts.push({
        name: d?.name ?? r.service,
        fromRepo: !!d,
        server: { id: s.id, label: s.label },
        service: r.service,
        state: r.state,
        deploy: d && behind ? behind : null,
        issue: !d ? "not_in_repo" : behind && (behind.behindMain ?? 0) > 0 ? "behind_main" : null,
        declaredIn: d?.declaredIn ?? null,
      });
    }
  }
  for (const d of declared) {
    if (matched.has(d)) continue;
    // Missing only when some server of the project was checked; else not known yet.
    parts.push({ name: d.name, fromRepo: true, server: null, service: null, state: checked.length ? "stopped" : "unknown", deploy: null, issue: checked.length ? "missing" : null, declaredIn: d.declaredIn });
  }
  const at = checked.map((s) => s.snapshot!.at).sort().at(-1) ?? null;
  return { projectId, checkedAt: at, parts };
}

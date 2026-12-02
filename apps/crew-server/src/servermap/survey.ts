// The server survey (plan "Terminal feel", M4): on the owner's "Map my servers", Weemuu reads
// what each server runs and where it lives, so the Tech Lead can propose projects from it (M5):
// each app service and container's folder, each folder's git remote and commit, and each web
// address nginx or Caddy serves and what it passes to. Reads only, with the checks list's lines
// (checks.ts). A remote's URL is kept without any user or token in it; only GitHub repos are named.
import { parseDeployDir, SURVEY, dockerLabels, folderCaddy, gitConfig, gitHead, gitRef, isContainerName, isSiteName, isUnitName, nginxSite, unitShow, type CheckResult } from "./checks.ts";
import { parseCommit, parseHead, type Container, type Unit } from "./parse.ts";

export interface SurveyFolder {
  dir: string;
  /** owner/repo on GitHub, or null when the remote is elsewhere or there is none. */
  repo: string | null;
  /** The remote with no user, password or token: host and path only. */
  remote: string | null;
  branch: string | null;
  commit: string | null;
  /** What runs from it: systemd units and containers. */
  runs: { kind: "systemd" | "docker"; name: string }[];
}
export interface SurveySite {
  from: "nginx" | "caddy";
  names: string[];
  root: string | null;
  /** Where it passes requests: "127.0.0.1:3100", "api:3000". */
  proxy: string[];
}
export interface Survey {
  at: string;
  ok: boolean;
  folders: SurveyFolder[];
  sites: SurveySite[];
  /** Lines that didn't work, by kind, with why: "older script", "may not read it". */
  gaps: { what: string; reason: string }[];
}

export const MAX_SURVEY_UNITS = 40;
export const MAX_SURVEY_DIRS = 40;
export const MAX_SURVEY_SITES = 30;

/** `systemctl show` → the folder it runs in, and absolute paths it starts with. */
export function parseUnitShow(text: string): { workingDir: string | null; paths: string[] } {
  let workingDir: string | null = null;
  const paths: string[] = [];
  for (const line of text.split("\n")) {
    if (line.startsWith("WorkingDirectory=")) workingDir = parseDeployDir(line.slice("WorkingDirectory=".length).replace(/^[-!]+/, ""));
    if (line.startsWith("ExecStart=")) {
      const argv = /argv\[\]=([^;]*)/.exec(line)?.[1] ?? "";
      for (const a of argv.trim().split(/\s+/)) if (a.startsWith("/") && !/^\/(usr|bin|sbin|lib|etc|proc|dev|run|tmp)\//.test(a)) paths.push(a);
    }
  }
  return { workingDir, paths: paths.slice(0, 5) };
}

/** A container's labels → the Compose folder it was started from. */
export function parseLabels(text: string): { workingDir: string | null; project: string | null } {
  try {
    const l = JSON.parse(text.trim()) as Record<string, unknown> | null;
    const s = (k: string) => (l && typeof l[k] === "string" ? (l[k] as string) : null);
    return { workingDir: parseDeployDir(s("com.docker.compose.project.working_dir")), project: s("com.docker.compose.project") };
  } catch {
    return { workingDir: null, project: null };
  }
}

/** A remote URL without its user, password or token, and its GitHub owner/repo when it is one. */
export function cleanRemote(url: string): { remote: string; repo: string | null } | null {
  const u = url.trim();
  let host: string;
  let path: string;
  const scp = /^(?:[^@/\s]+@)?([A-Za-z0-9.-]+):(?!\/\/)([^\s]+)$/.exec(u);
  if (scp) [host, path] = [scp[1]!, scp[2]!];
  else {
    try {
      const p = new URL(u);
      if (!["https:", "http:", "ssh:", "git:"].includes(p.protocol)) return null;
      [host, path] = [p.hostname, p.pathname.replace(/^\//, "")];
    } catch {
      return null;
    }
  }
  path = path.replace(/\.git$/, "").replace(/\/+$/, "");
  if (!/^[A-Za-z0-9._/-]{1,200}$/.test(path) || !/^[A-Za-z0-9.-]{1,200}$/.test(host)) return null;
  const gh = host.toLowerCase() === "github.com" && /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(path) ? path : null;
  return { remote: `${host.toLowerCase()}/${path}`, repo: gh };
}

/** .git/config → origin's URL (or the first remote's), cleaned. */
export function parseGitConfig(text: string): { remote: string; repo: string | null } | null {
  let section = "";
  const urls: { name: string; url: string }[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const sec = /^\[remote "([^"]+)"\]$/.exec(line);
    if (sec) section = sec[1]!;
    else if (line.startsWith("[")) section = "";
    const url = /^url\s*=\s*(.+)$/.exec(line);
    if (url && section) urls.push({ name: section, url: url[1]! });
  }
  const pick = urls.find((x) => x.name === "origin") ?? urls[0];
  return pick ? cleanRemote(pick.url) : null;
}

const addr = (s: string) => s.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/;$/, "");

/** An nginx site file → its server blocks: names, root, proxy_pass targets. */
export function parseNginx(text: string): SurveySite[] {
  const out: SurveySite[] = [];
  const body = text.replace(/#[^\n]*/g, "");
  for (const block of body.split(/\bserver\s*\{/).slice(1)) {
    const names = [...block.matchAll(/\bserver_name\s+([^;]+);/g)].flatMap((m) => m[1]!.trim().split(/\s+/)).filter((n) => n !== "_" && /^[A-Za-z0-9*.-]{1,200}$/.test(n));
    const root = /\broot\s+([^;\s]+);/.exec(block)?.[1] ?? null;
    const proxy = [...block.matchAll(/\bproxy_pass\s+([^;\s]+);/g)].map((m) => addr(m[1]!));
    if (names.length || proxy.length || root) out.push({ from: "nginx", names: [...new Set(names)].slice(0, 10), root: root && parseDeployDir(root), proxy: [...new Set(proxy)].slice(0, 10) });
  }
  return out;
}

/** A Caddyfile → its sites: the addresses at the top level, and their reverse_proxy targets. */
export function parseCaddy(text: string): SurveySite[] {
  const out: SurveySite[] = [];
  let depth = 0;
  let cur: SurveySite | null = null;
  for (const raw of text.replace(/#[^\n]*/g, "").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (depth === 0 && line.endsWith("{") && !line.startsWith("{")) {
      const names = line.slice(0, -1).trim().split(/[\s,]+/).map((n) => n.replace(/^https?:\/\//, "")).filter((n) => /^[A-Za-z0-9*.:-]{1,200}$/.test(n));
      cur = { from: "caddy", names, root: null, proxy: [] };
      out.push(cur);
    } else if (cur && depth >= 1) {
      const rp = /^reverse_proxy\s+(?:\S*\/\S*\s+)?(.+?)\s*\{?$/.exec(line);
      if (rp) cur.proxy.push(...rp[1]!.split(/\s+/).filter((t) => !t.startsWith("/") && t !== "{").map(addr));
      const root = /^root\s+(?:\*\s+)?(\/\S+)$/.exec(line);
      if (root) cur.root = parseDeployDir(root[1]!);
    }
    depth += (line.match(/\{/g) ?? []).length - (line.match(/\}/g) ?? []).length;
    if (depth <= 0) {
      depth = 0;
      cur = null;
    }
  }
  return out.filter((s) => s.names.length || s.proxy.length);
}

/** The folder of a .git path from find: "/srv/app/.git" → "/srv/app". */
const repoDirOf = (line: string) => parseDeployDir(line.trim().replace(/\/\.git$/, ""));

/** The git folder a path lives in: one that find saw at or above it, else the path itself and up to two folders up. */
function candidates(path: string, known: string[]): string[] {
  const hit = known.filter((k) => path === k || path.startsWith(`${k}/`)).sort((a, b) => b.length - a.length)[0];
  if (hit) return [hit];
  const out: string[] = [];
  let p = path;
  for (let i = 0; i < 3 && p.split("/").length > 2; i++) {
    out.push(p);
    p = p.slice(0, p.lastIndexOf("/"));
  }
  return out;
}

const why = (r: CheckResult) => (r.reason ?? "It didn't work on this server.");

/**
 * The survey of one server, from its last snapshot's units and containers. Every line goes
 * through `run`, which sends only lines on the list. A line that fails leaves a gap, not an error.
 */
export async function takeSurvey(run: (line: string) => Promise<CheckResult>, o: { units: Unit[]; containers: Container[] | null; now: () => Date }): Promise<Survey> {
  const gaps: Survey["gaps"] = [];
  const gap = (what: string, r: CheckResult) => {
    if (!gaps.some((g) => g.what === what)) gaps.push({ what, reason: why(r) });
  };
  let answered = 0;
  // 1. Git folders find can see (a missing root such as /srv is find's exit 1, with the rest still printed).
  const found = await run(SURVEY.gitDirs);
  const known: string[] = [];
  if (found.ok || found.code === 1) {
    answered++;
    for (const l of found.out.split("\n")) {
      const d = repoDirOf(l);
      if (d && !known.includes(d)) known.push(d);
    }
  } else gap("git folders", found);

  // 2. Where each app unit and container runs from.
  const runsFrom = new Map<string, SurveyFolder["runs"]>();
  const add = (path: string, r: SurveyFolder["runs"][number]) => {
    const list = runsFrom.get(path) ?? [];
    if (!list.some((x) => x.kind === r.kind && x.name === r.name)) list.push(r);
    runsFrom.set(path, list);
  };
  const units = o.units.filter((u) => u.load === "loaded" && u.group === "app" && isUnitName(u.unit)).slice(0, MAX_SURVEY_UNITS);
  for (const u of units) {
    const r = await run(unitShow(u.unit));
    if (!r.ok) {
      gap("service folders", r);
      continue;
    }
    answered++;
    const s = parseUnitShow(r.out);
    const name = u.unit.replace(/\.service$/, "");
    if (s.workingDir) add(s.workingDir, { kind: "systemd", name });
    else for (const p of s.paths) add(p.slice(0, p.lastIndexOf("/")) || p, { kind: "systemd", name });
  }
  for (const c of (o.containers ?? []).filter((x) => isContainerName(x.name)).slice(0, MAX_SURVEY_UNITS)) {
    const r = await run(dockerLabels(c.name));
    if (!r.ok) {
      gap("container folders", r);
      continue;
    }
    answered++;
    const l = parseLabels(r.out);
    if (l.workingDir) add(l.workingDir, { kind: "docker", name: c.name });
  }

  // 3. Each folder's git remote and commit.
  const folders = new Map<string, SurveyFolder>();
  const order = [...[...runsFrom.keys()].flatMap((p) => candidates(p, known)), ...known];
  const tried = new Set<string>();
  const runsOf = (dir: string) => [...runsFrom.entries()].filter(([p]) => p === dir || p.startsWith(`${dir}/`)).flatMap(([, r]) => r);
  for (const dir of order) {
    if (tried.size >= MAX_SURVEY_DIRS) break;
    if (tried.has(dir) || [...folders.keys()].some((f) => dir.startsWith(`${f}/`))) continue;
    tried.add(dir);
    const cfg = await run(gitConfig(dir));
    if (!cfg.ok) {
      if (cfg.code === 64) gap("git remotes", cfg);
      continue;
    }
    answered++;
    const remote = parseGitConfig(cfg.out);
    let branch: string | null = null;
    let commit: string | null = null;
    const head = await run(gitHead(dir));
    const h = head.ok ? parseHead(head.out) : null;
    if (h && "commit" in h) commit = h.commit;
    else if (h && "ref" in h) {
      branch = h.ref.replace(/^refs\/heads\//, "");
      const ref = await run(gitRef(dir, h.ref)).catch(() => null);
      commit = ref?.ok ? parseCommit(ref.out) : null;
    }
    folders.set(dir, { dir, repo: remote?.repo ?? null, remote: remote?.remote ?? null, branch, commit, runs: [] });
  }
  for (const f of folders.values()) f.runs = runsOf(f.dir);
  // A running thing with no git folder still shows, with its folder, so nothing is hidden.
  for (const [p, r] of runsFrom) if (![...folders.keys()].some((f) => p === f || p.startsWith(`${f}/`))) folders.set(p, { dir: p, repo: null, remote: null, branch: null, commit: null, runs: r });

  // 4. Web addresses: nginx's enabled sites, the system Caddyfile, and a Caddyfile beside a Compose folder.
  const sites: SurveySite[] = [];
  const ls = await run(SURVEY.nginxSites);
  if (ls.ok) {
    answered++;
    for (const name of ls.out.split("\n").map((x) => x.trim()).filter(isSiteName).slice(0, MAX_SURVEY_SITES)) {
      const r = await run(nginxSite(name));
      if (r.ok) sites.push(...parseNginx(r.out));
      else gap("nginx sites", r);
    }
  } else if (ls.code === 64) gap("nginx sites", ls);
  const caddy = await run(SURVEY.caddy);
  if (caddy.ok) sites.push(...parseCaddy(caddy.out));
  for (const [dir, r] of runsFrom) {
    if (!r.some((x) => x.kind === "docker")) continue;
    const c = await run(folderCaddy(dir));
    if (c.ok) sites.push(...parseCaddy(c.out));
  }
  return { at: o.now().toISOString(), ok: answered > 0, folders: [...folders.values()], sites: sites.slice(0, MAX_SURVEY_SITES * 2), gaps };
}

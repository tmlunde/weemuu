// Map my servers, the proposal (plan "Terminal feel", M5; design "Map & decide"): the Tech Lead
// reads the servers' surveys and the owner's GitHub repos and proposes projects under the
// owner's main ones. Pure: the prompt in, the model's JSON read strictly out. Nothing the model
// says is trusted: every repo must be one the owner's GitHub connection allows and no project
// has yet, every folder and web address one a survey saw, every main project one the owner named.
import type { Survey } from "../servermap/survey.ts";

export const MAX_BRANDS = 8;
export const MAX_PROPOSED = 30;
export const MAX_REPOS_EACH = 5;

export interface MapInput {
  brands: string[];
  note: string | null;
  repos: { fullName: string; description: string | null; private: boolean }[];
  /** Projects there are already, with their repos, so nothing is proposed twice; those with no
   *  main project (brand null) may be placed under one. */
  existing: { id: string; name: string; brand: string | null; repos: string[] }[];
  servers: { id: string; label: string; survey: Survey | null }[];
}

export interface Evidence {
  k: string;
  v: string;
}
export interface ProposedProject {
  key: string;
  brand: string;
  name: string;
  about: string | null;
  repos: string[];
  /** The servers it runs on and the folders there (from the surveys, by its repos and the model's picks). */
  servers: { id: string; label: string; dirs: string[] }[];
  sites: string[];
  why: string;
  sure: boolean;
  evidence: Evidence[];
  /** Set when this is a project there is already, to be placed under the main project: nothing is made. */
  move?: { projectId: string } | null;
}
export interface Proposal {
  summary: string;
  projects: ProposedProject[];
  unplaced: { repos: string[]; running: { server: string; what: string }[] };
}

/** The main projects the owner typed: trimmed, unique, at most eight. */
export function parseBrands(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const out: string[] = [];
  for (const b of raw) {
    if (typeof b !== "string") return null;
    const t = b.trim();
    if (!t) continue;
    if (t.length > 40 || /[\n<>]/.test(t)) return null;
    if (!out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t);
  }
  return out.length >= 1 && out.length <= MAX_BRANDS ? out : null;
}

/** A brand id from its name: "earnest.io" → "earnestio", "Green leaf" → "green-leaf". */
export const brandIdOf = (name: string): string =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\./g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "brand";

export const SYSTEM = `You are the Tech Lead of the owner's software company, mapping what they already have.
You get JSON: the owner's main projects ("brands"), their GitHub repos, the projects that exist already,
and a read-only survey of each server (folders, the git repo in each, what runs from it, web addresses).
Propose projects: each one is a product or service a person would name, under exactly one main project,
with the repos that make it. Group repos that make one thing (an app with its API, a tiler with its fetcher).
Use the evidence: a folder on a server holding a repo, the service or container running from it, a web
address passing to it, names and descriptions. Be plain and short. Never invent a repo, folder or address.
Answer with one JSON object only, no prose around it:
{"summary": "<one sentence>",
 "projects": [{"brand": "<one of brands, exactly>", "name": "<short name>", "about": "<one line or null>",
   "repos": ["owner/repo", ...], "folders": [{"server": "<server label>", "dir": "<folder from its survey>"}],
   "sites": ["<web address from a survey>"], "why": "<one or two sentences: the evidence>", "sure": true|false}],
 "place": [{"project": "<existing project id>", "brand": "<brand>", "why": "<one sentence>"}],
 "unplaced": {"repos": ["owner/repo"], "running": [{"server": "<label>", "what": "<folder or service>"}]}}
Existing projects with "brand": null have no main project yet: put each one under the main project it
belongs to in "place": [{"project": "<its id>", "brand": "<one of brands>", "why": "<one sentence>"}].
"sure" is true only when a running service, folder or web address ties the repo to the project. Repos you
can't place go in unplaced.repos; things running with no repo you can place go in unplaced.running.
Leave out repos the existing projects have. At most ${MAX_PROPOSED} projects, ${MAX_REPOS_EACH} repos each.`;

/** What the model reads: compact JSON, with no secrets (surveys hold none) and nothing it can't use. */
export function promptInput(i: MapInput): string {
  const taken = new Set(i.existing.flatMap((e) => e.repos.map((r) => r.toLowerCase())));
  return JSON.stringify({
    brands: i.brands,
    ownerNote: i.note,
    repos: i.repos.filter((r) => !taken.has(r.fullName.toLowerCase())).map((r) => ({ repo: r.fullName, about: r.description })),
    existingProjects: i.existing,
    servers: i.servers
      .filter((s) => s.survey)
      .map((s) => ({
        label: s.label,
        folders: s.survey!.folders.map((f) => ({ dir: f.dir, repo: f.repo ?? f.remote, branch: f.branch, runs: f.runs.map((r) => `${r.kind}:${r.name}`) })),
        sites: s.survey!.sites.map((x) => ({ names: x.names, passesTo: x.proxy, root: x.root })),
      })),
  });
}

const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** The first JSON object in the model's answer (it may wrap it in a code fence). */
export function jsonOf(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1];
  const t = fenced ?? text;
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    return JSON.parse(t.slice(a, b + 1));
  } catch {
    return null;
  }
}

/**
 * The model's answer, kept only where it holds: known brands, allowed and untaken repos (each
 * in one project only), folders and addresses the surveys saw. The folders that hold a project's
 * repos are added from the surveys whatever the model said, and the evidence lines are Weemuu's.
 */
export function readProposal(raw: unknown, i: MapInput): Proposal | null {
  const o = raw as Record<string, unknown> | null;
  if (!o || typeof o !== "object" || !Array.isArray(o.projects)) return null;
  const brandOf = (b: unknown) => i.brands.find((x) => typeof b === "string" && x.toLowerCase() === b.trim().toLowerCase()) ?? null;
  const taken = new Set(i.existing.flatMap((e) => e.repos.map((r) => r.toLowerCase())));
  const allowed = new Map(i.repos.filter((r) => !taken.has(r.fullName.toLowerCase())).map((r) => [r.fullName.toLowerCase(), r.fullName]));
  const used = new Set<string>();
  const byLabel = new Map(i.servers.filter((s) => s.survey).map((s) => [s.label.toLowerCase(), s]));
  const siteNames = new Set(i.servers.flatMap((s) => s.survey?.sites.flatMap((x) => x.names) ?? []).map((n) => n.toLowerCase()));
  const projects: ProposedProject[] = [];
  for (const p of o.projects.slice(0, MAX_PROPOSED * 2) as Record<string, unknown>[]) {
    if (projects.length >= MAX_PROPOSED || !p || typeof p !== "object") continue;
    const brand = brandOf(p.brand);
    const name = str(p.name, 60);
    if (!brand || !name || /[\n<>]/.test(name)) continue;
    const repos: string[] = [];
    for (const r of Array.isArray(p.repos) ? p.repos : []) {
      const full = typeof r === "string" ? allowed.get(r.trim().toLowerCase()) : undefined;
      if (full && !used.has(full.toLowerCase()) && repos.length < MAX_REPOS_EACH) repos.push(full);
    }
    if (!repos.length) continue;
    for (const r of repos) used.add(r.toLowerCase());
    // Folders: those that hold its repos, from the surveys, and the model's picks that a survey saw.
    const servers = new Map<string, { id: string; label: string; dirs: string[] }>();
    const addDir = (s: MapInput["servers"][number], dir: string) => {
      const e = servers.get(s.id) ?? { id: s.id, label: s.label, dirs: [] };
      if (!e.dirs.includes(dir) && e.dirs.length < 10) e.dirs.push(dir);
      servers.set(s.id, e);
    };
    for (const s of i.servers) for (const f of s.survey?.folders ?? []) if (f.repo && repos.some((r) => r.toLowerCase() === f.repo!.toLowerCase())) addDir(s, f.dir);
    for (const f of Array.isArray(p.folders) ? (p.folders as Record<string, unknown>[]) : []) {
      const s = typeof f?.server === "string" ? byLabel.get(f.server.trim().toLowerCase()) : undefined;
      const dir = typeof f?.dir === "string" ? f.dir.trim() : "";
      if (s && s.survey!.folders.some((x) => x.dir === dir)) addDir(s, dir);
    }
    const sites = [...new Set((Array.isArray(p.sites) ? p.sites : []).filter((x): x is string => typeof x === "string" && siteNames.has(x.trim().toLowerCase())).map((x) => x.trim()))].slice(0, 10);
    const list = [...servers.values()];
    const runs = list.flatMap((s) => {
      const survey = i.servers.find((x) => x.id === s.id)?.survey;
      return s.dirs.flatMap((d) => survey?.folders.find((f) => f.dir === d)?.runs.map((r) => `${r.name} on ${s.label}`) ?? []);
    });
    const evidence: Evidence[] = [
      { k: repos.length === 1 ? "Repo" : "Repos", v: repos.join(", ") },
      ...(list.length ? [{ k: "Folders", v: list.map((s) => `${s.label}: ${s.dirs.join(", ")}`).join(" · ") }] : []),
      ...(runs.length ? [{ k: "Runs", v: runs.slice(0, 6).join(", ") }] : []),
      ...(sites.length ? [{ k: "Web", v: sites.join(", ") }] : []),
    ];
    projects.push({
      key: `p${projects.length + 1}`,
      brand,
      name,
      about: str(p.about, 200),
      repos,
      servers: list,
      sites,
      why: str(p.why, 400) ?? "",
      // Sure only with something running or served to show for it.
      sure: p.sure === true && (list.length > 0 || sites.length > 0),
      evidence,
    });
  }
  // Existing projects with no main project, placed under one: matched by id (or exact name), each once.
  const loose = i.existing.filter((e) => e.brand === null);
  const moved = new Set<string>();
  for (const m of Array.isArray(o.place) ? (o.place as Record<string, unknown>[]).slice(0, MAX_PROPOSED) : []) {
    const brand = brandOf(m?.brand);
    const ref = typeof m?.project === "string" ? m.project.trim() : "";
    const byName = loose.filter((e) => e.name.toLowerCase() === ref.toLowerCase());
    const e = loose.find((x) => x.id === ref) ?? (byName.length === 1 ? byName[0] : undefined);
    if (!brand || !e || moved.has(e.id)) continue;
    moved.add(e.id);
    projects.push({
      key: `m${moved.size}`,
      brand,
      name: e.name,
      about: null,
      repos: e.repos,
      servers: [],
      sites: [],
      why: str(m.why, 400) ?? "",
      sure: false,
      evidence: [{ k: "Now", v: "A project already, with no main project" }, ...(e.repos.length ? [{ k: e.repos.length === 1 ? "Repo" : "Repos", v: e.repos.join(", ") }] : [])],
      move: { projectId: e.id },
    });
  }
  const un = (o.unplaced ?? {}) as Record<string, unknown>;
  const placed = new Set(projects.filter((p) => !p.move).flatMap((p) => p.repos.map((r) => r.toLowerCase())));
  const unplacedRepos = [...allowed.values()].filter((r) => !placed.has(r.toLowerCase()));
  const running = (Array.isArray(un.running) ? (un.running as Record<string, unknown>[]) : [])
    .map((r) => ({ server: str(r?.server, 80), what: str(r?.what, 120) }))
    .filter((r): r is { server: string; what: string } => !!r.server && !!r.what && byLabel.has(r.server.toLowerCase()))
    .slice(0, 20);
  return { summary: str(o.summary, 300) ?? "", projects, unplaced: { repos: unplacedRepos, running } };
}

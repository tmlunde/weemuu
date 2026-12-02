// Map my servers' pieces with no Claude and no database: the refusal it answers with, and the
// owner's edits to a proposal (readEdits). Moved as they were from service.ts, so the lean server
// (lean/map.ts) uses them without reaching the old chat runner.
import { MAX_PROPOSED, MAX_REPOS_EACH, type Proposal, type ProposedProject } from "./propose.ts";

export class MapError extends Error {
  readonly code: "busy" | "bad_input" | "no_lead" | "budget_stopped" | "no_repos" | "not_found";
  constructor(code: MapError["code"], message?: string) {
    super(message ?? code);
    this.name = "MapError";
    this.code = code;
  }
}

const objectOf = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/**
 * The owner's edits to the proposal (onboarding's landing, plan step 8): `repos` gives a kept
 * project its repos as the owner left them (moved in, moved out, or none), `add` new projects
 * made from repos. Every repo must be one a GitHub connection allows, and each is in one project
 * at most; a project there is already is only placed, its repos untouched. Anything else: bad_input.
 */
export function readEdits(
  b: Record<string, unknown>,
  proposal: Proposal & { brands: string[] },
  keys: Set<string>,
  allowed: Map<string, string>,
): {
  projects: (ProposedProject & { edited: boolean })[];
  moved: Record<string, string[]>;
  added: { brand: string; name: string; repos: string[] }[];
  renamed: Record<string, string>;
  brandNames: Record<string, string>;
} {
  // Each refusal says why, so the owner knows what to change (30 Nov: a bare "couldn't create them").
  const bad = (why = "Something in the changes isn't right. Reload the page and try again.") => new MapError("bad_input", why);
  const short = (r: unknown) => (typeof r === "string" ? (r.split("/").pop() ?? r) : "a repo");
  const repoList = (v: unknown, name: string): string[] => {
    if (!Array.isArray(v)) throw bad();
    if (v.length > MAX_REPOS_EACH) throw bad(`${name} would have ${v.length} repos; a project takes ${MAX_REPOS_EACH} at most. Move one out, or make a new project from it.`);
    return v.map((r) => {
      const full = typeof r === "string" ? allowed.get(r.trim().toLowerCase()) : undefined;
      if (!full) throw bad(allowed.size ? `${short(r)} isn't a repo Weemuu may read on GitHub. Leave it out, or give Weemuu access to it on GitHub.` : "Weemuu couldn't read your repos from GitHub just now. Try again in a moment.");
      return full;
    });
  };
  // A name the owner typed: a project's, or a main project's (the landing lets them rename before Create).
  const nameOf = (v: unknown): string => {
    const t = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
    if (!t || t.length > 60 || /[<>]/.test(t)) throw bad("A name is 1 to 60 characters, with no < or >.");
    return t;
  };
  const renamed: Record<string, string> = {};
  if (b.names !== undefined) {
    const r = objectOf(b.names);
    if (!r) throw bad();
    for (const [k, v] of Object.entries(r)) {
      const p = proposal.projects.find((x) => x.key === k);
      // Only a kept project of this proposal; one there is already keeps its own name.
      if (!p || !keys.has(k) || p.move) throw bad();
      renamed[k] = nameOf(v);
    }
  }
  const brandNames: Record<string, string> = {};
  if (b.brandNames !== undefined) {
    const r = objectOf(b.brandNames);
    if (!r) throw bad();
    for (const [k, v] of Object.entries(r)) {
      if (!proposal.brands.includes(k)) throw bad();
      brandNames[k] = nameOf(v);
    }
    const all = proposal.brands.map((x) => (brandNames[x] ?? x).toLowerCase());
    if (new Set(all).size !== all.length) throw bad("Two main projects would have the same name.");
  }
  const brandOf = (x: string) => brandNames[x] ?? x;
  const moved: Record<string, string[]> = {};
  if (b.repos !== undefined) {
    const r = objectOf(b.repos);
    if (!r) throw bad();
    for (const [k, v] of Object.entries(r)) {
      const p = proposal.projects.find((x) => x.key === k);
      // Only a kept project of this proposal; one there is already is placed as it is.
      if (!p || !keys.has(k) || p.move) throw bad();
      moved[k] = repoList(v, p.name);
    }
  }
  const added: { brand: string; name: string; repos: string[] }[] = [];
  if (b.add !== undefined) {
    if (!Array.isArray(b.add) || b.add.length > MAX_PROPOSED) throw bad();
    for (const raw of b.add) {
      const a = objectOf(raw);
      const brand = a && typeof a.brand === "string" ? proposal.brands.find((x) => x.toLowerCase() === (a.brand as string).trim().toLowerCase()) : undefined;
      const name = a && typeof a.name === "string" ? a.name.trim() : "";
      if (!a || !brand || !name || name.length > 60 || /[\n\r<>]/.test(name)) throw bad();
      added.push({ brand: brandOf(brand), name, repos: repoList(a.repos, name) });
    }
  }
  const projects = proposal.projects
    .filter((p) => keys.has(p.key))
    .map((p) => ({ ...p, brand: brandOf(p.brand), name: renamed[p.key] ?? p.name }))
    .map((p) => (moved[p.key] ? { ...p, repos: moved[p.key]!, edited: true } : { ...p, edited: false }));
  const fresh = added.map((a, i): ProposedProject & { edited: boolean } => ({ key: `a${i + 1}`, brand: a.brand, name: a.name, about: null, repos: a.repos, servers: [], sites: [], why: "", sure: false, evidence: [], edited: true }));
  const all = [...projects, ...fresh];
  // Each repo in one project at most.
  const seen = new Set<string>();
  for (const p of all.filter((x) => !x.move)) {
    for (const r of p.repos) {
      if (seen.has(r.toLowerCase())) throw bad(`${short(r)} is in two projects. Leave it in one.`);
      seen.add(r.toLowerCase());
    }
  }
  if (!all.length) throw bad("Choose at least one project.");
  return { projects: all, moved, added, renamed, brandNames };
}

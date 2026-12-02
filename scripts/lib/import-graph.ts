// The import graph behind docs/map: which source file imports which, read with the TypeScript
// compiler's own pre-processor (no new dependency), plus HTML script tags and CSS imports.
// Facts only: lines, fan-in, fan-out and a 1–5 coupling score. The words in docs/map come from people.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import ts from "typescript";

export interface FileFacts {
  path: string;
  lines: number;
  /** Non-test files that import this one. */
  fanIn: number;
  /** Repo files this one imports. */
  fanOut: number;
  coupling: 1 | 2 | 3 | 4 | 5;
  area: Area;
}

export const AREAS = ["server-core", "safety", "agents", "work", "web-pages", "design", "api-data"] as const;
export type Area = (typeof AREAS)[number];

export const AREA_TITLES: Record<Area, string> = {
  "server-core": "Server core",
  safety: "Safety",
  agents: "Agents",
  work: "Work",
  "web-pages": "Web pages",
  design: "Design",
  "api-data": "API and data",
};

const SERVER = "apps/crew-server/src/";
const SERVER_DIRS: Record<string, Area> = {
  db: "server-core", setup: "server-core",
  gate: "safety", flow: "safety", budgets: "safety", watchdog: "safety", access: "safety", permissions: "safety",
  hire: "agents", kits: "agents", tools: "agents", chat: "agents", memory: "agents", names: "agents",
  team: "agents", look: "agents", hand: "agents", worker: "agents",
  spaces: "work", process: "work", plans: "work", work: "work", "work-items": "work", connections: "work",
  servermap: "work", mapping: "work", queue: "work", questions: "work", now: "work", tasklog: "work",
  changes: "work", notify: "work", usage: "work",
};

/** Which area a path belongs to. Web modules shared by three or more pages count as design. */
export function areaOf(path: string, sharedWeb: ReadonlySet<string>): Area {
  if (path.startsWith("apps/crew-server/migrations/")) return "api-data";
  if (path.startsWith(SERVER)) {
    const rest = path.slice(SERVER.length);
    const dir = rest.includes("/") ? rest.slice(0, rest.indexOf("/")) : "";
    return SERVER_DIRS[dir] ?? "server-core";
  }
  if (path.startsWith("apps/crew-server/kits/")) return "agents";
  if (path.startsWith("packages/ui/")) return "design";
  if (path.startsWith("packages/")) return "api-data";
  if (path.startsWith("apps/web/")) {
    if (path.endsWith(".css") || sharedWeb.has(path)) return "design";
    return "web-pages";
  }
  return "server-core";
}

const SOURCE = /\.(ts|css|html|sql)$/;
const SKIP_DIRS = new Set(["node_modules", "dist", "e2e", "scripts", ".vite", "test-results"]);
export const isTest = (p: string): boolean => /\.(test|e2e)\.ts$/.test(p) || p.endsWith(".d.ts");

/** Every mapped source file under apps/ and packages/, repo-relative, tests left out. */
export function sourceFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(join(root, dir))) {
      const rel = dir ? `${dir}/${name}` : name;
      if (statSync(join(root, rel)).isDirectory()) {
        if (!SKIP_DIRS.has(name)) walk(rel);
      } else if (SOURCE.test(name) && !isTest(rel) && !/\.config\.ts$/.test(name)) out.push(rel);
    }
  };
  for (const top of ["apps", "packages"]) walk(top);
  return out.sort();
}

/** Repo-relative targets one file points at: TS imports, CSS imports, HTML module scripts. */
export function importsOf(path: string, text: string, files: ReadonlySet<string>): string[] {
  const specs: string[] = [];
  if (path.endsWith(".ts")) specs.push(...ts.preProcessFile(text, true, true).importedFiles.map((f) => f.fileName));
  else if (path.endsWith(".html")) for (const m of text.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) specs.push(m[1]!);
  else if (path.endsWith(".css")) for (const m of text.matchAll(/@import\s+(?:url\()?["']([^"']+)["']/g)) specs.push(m[1]!);
  const out = new Set<string>();
  for (const spec of specs) {
    const target = resolveSpec(path, spec, files);
    if (target && target !== path) out.add(target);
  }
  return [...out];
}

function resolveSpec(from: string, spec: string, files: ReadonlySet<string>): string | undefined {
  let base: string;
  if (spec.startsWith("@workforce/")) {
    const [, pkg, sub] = /^@workforce\/([^/]+)(?:\/(.+))?$/.exec(spec) ?? [];
    if (!pkg) return undefined;
    base = sub === "styles.css" ? `packages/${pkg}/src/styles.css` : sub ? `packages/${pkg}/src/${sub}` : `packages/${pkg}/src/index`;
  } else if (spec.startsWith("/") && from.startsWith("apps/web/")) base = `apps/web${spec}`;
  else if (spec.startsWith(".")) base = normalize(join(dirname(from), spec));
  else return undefined;
  for (const c of [base, `${base}.ts`, base.replace(/\.js$/, ".ts"), `${base}/index.ts`]) if (files.has(c)) return c;
  return undefined;
}

/** 1–5 from how many files a file touches either way. */
export function couplingScore(fanIn: number, fanOut: number): FileFacts["coupling"] {
  const t = fanIn + fanOut;
  return t <= 2 ? 1 : t <= 5 ? 2 : t <= 10 ? 3 : t <= 20 ? 4 : 5;
}

export interface Graph {
  facts: Map<string, FileFacts>;
  edges: Array<[string, string]>;
}

export function buildGraph(root: string): Graph {
  const list = sourceFiles(root);
  const files = new Set(list);
  const texts = new Map(list.map((p) => [p, readFileSync(join(root, p), "utf8")]));
  const edges: Array<[string, string]> = [];
  for (const p of list) for (const t of importsOf(p, texts.get(p)!, files)) edges.push([p, t]);

  // Migrations: a table's file is "imported" by every server file that names the table.
  const server = list.filter((p) => p.startsWith(SERVER) && p.endsWith(".ts"));
  for (const sql of list.filter((p) => p.endsWith(".sql"))) {
    const tables = [...texts.get(sql)!.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?"?(\w+)/gi)].map((m) => m[1]!);
    if (!tables.length) continue;
    const re = new RegExp(`\\b(${tables.join("|")})\\b`);
    for (const s of server) if (re.test(texts.get(s)!)) edges.push([s, sql]);
  }

  // Web modules imported by three or more pages (HTML entry → its .ts → …) are shared.
  const out = new Map<string, string[]>();
  for (const [a, b] of edges) out.set(a, [...(out.get(a) ?? []), b]);
  const pagesOf = new Map<string, Set<string>>();
  for (const html of list.filter((p) => p.startsWith("apps/web/") && p.endsWith(".html"))) {
    const seen = new Set<string>();
    const stack = [...(out.get(html) ?? [])];
    while (stack.length) {
      const f = stack.pop()!;
      if (seen.has(f) || !f.startsWith("apps/web/")) continue;
      seen.add(f);
      stack.push(...(out.get(f) ?? []));
    }
    for (const f of seen) pagesOf.set(f, (pagesOf.get(f) ?? new Set()).add(html));
  }
  const sharedWeb = new Set([...pagesOf].filter(([, pages]) => pages.size >= 3).map(([f]) => f));

  const facts = new Map<string, FileFacts>();
  for (const p of list) {
    const text = texts.get(p)!;
    const fanIn = new Set(edges.filter(([, b]) => b === p).map(([a]) => a)).size;
    const fanOut = new Set(edges.filter(([a]) => a === p).map(([, b]) => b)).size;
    facts.set(p, {
      path: p,
      lines: text.split("\n").length - (text.endsWith("\n") ? 1 : 0),
      fanIn,
      fanOut,
      coupling: couplingScore(fanIn, fanOut),
      area: areaOf(p, sharedWeb),
    });
  }
  return { facts, edges };
}

/** Imports that cross from one area into another, counted per ordered pair. */
export function areaEdges(g: Graph): Map<string, number> {
  const m = new Map<string, number>();
  for (const [a, b] of g.edges) {
    const fa = g.facts.get(a)!.area;
    const fb = g.facts.get(b)!.area;
    if (fa === fb) continue;
    const k = `${fa}→${fb}`;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

export const repoRelative = (root: string, abs: string): string => relative(root, abs).split("\\").join("/");

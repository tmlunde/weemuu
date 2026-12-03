// What a project's clone says about its APIs and databases, for its description: OpenAPI and
// Swagger files, a FastAPI app's docs page (and Express, Nest or Fastify Swagger pages), and the
// tables its SQL, Prisma, Drizzle or SQLAlchemy files make. Read only: no git, no scripts, no
// symlink followed (readInside), fixed limits. Values are never read: names only.
import { readdir } from "node:fs/promises";
import { join, posix, relative, sep } from "node:path";
import { readInside } from "../spaces/architecture.ts";

export interface RepoApi {
  title: string;
  file: string;
  /** A spec file in the repo, or the docs path the code serves ("/docs"); null: none found. */
  spec: string | null;
  docsPath: string | null;
}
export interface RepoDb {
  kind: string | null;
  /** The folder (or file) the tables come from, relative to the repo; null when only the kind is known. */
  file: string | null;
  tables: { name: string; columns: string[] }[];
}
export interface RepoRead {
  apis: RepoApi[];
  dbs: RepoDb[];
  readme: string | null;
}

export const READ_LIMITS = { depth: 8, entries: 20_000, reads: 600, apis: 6, tables: 80, columns: 8, readme: 1500 } as const;
const SKIP = new Set([".git", "node_modules", "vendor", "dist", "build", "out", ".next", ".nuxt", ".venv", "venv", "__pycache__", "target", "coverage", ".cache", ".turbo", ".data", "site-packages"]);
const SPEC = /^(openapi|swagger)([._-][\w.-]*)?\.(ya?ml|json)$/i;
const CODE = /\.(py|ts|js|mjs|cjs)$/i;
const TEST = /(^|[./_-])(test|tests|spec|e2e)([./_-]|$)|\.d\.ts$/i;
const NOT_COLUMNS = new Set(["primary", "foreign", "unique", "check", "constraint", "exclude", "like", "index", "key"]);

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const bare = (name: string) => name.replace(/[`"[\]]/g, "").split(".").at(-1)!.slice(0, 60);
const isName = (s: string) => /^[A-Za-z_][\w$]{0,62}$/.test(s);

/** Files worth reading, shallow first, sorted within a folder. */
async function listFiles(root: string): Promise<string[]> {
  const out: string[] = [];
  let entries = 0;
  const queue: { dir: string; depth: number }[] = [{ dir: root, depth: 0 }];
  while (queue.length) {
    const { dir, depth } = queue.shift()!;
    const names = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const d of names.sort((a, b) => a.name.localeCompare(b.name))) {
      if (++entries > READ_LIMITS.entries) return out;
      if (d.isSymbolicLink()) continue;
      if (d.isDirectory()) {
        if (!SKIP.has(d.name) && depth + 1 <= READ_LIMITS.depth) queue.push({ dir: join(dir, d.name), depth: depth + 1 });
        continue;
      }
      if (!d.isFile()) continue;
      const rel = relative(root, join(dir, d.name)).split(sep).join(posix.sep);
      const n = d.name;
      if (SPEC.test(n) || n.endsWith(".sql") || n === "schema.prisma" || n === "package.json" || n === "requirements.txt" || n === "pyproject.toml" || /^(docker-)?compose(\.[\w.-]+)?\.ya?ml$/i.test(n) || (depth === 0 && /^readme(\.md|\.txt)?$/i.test(n)) || (CODE.test(n) && !TEST.test(rel))) out.push(rel);
    }
  }
  return out;
}

/** The parts of a CREATE TABLE body, split on commas outside brackets. */
function splitTop(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  let quote: string | null = null;
  for (const ch of body) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'") quote = ch;
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

/** Tables a SQL file makes, changes or drops, applied in order to `tables`. */
export function applySql(text: string, tables: Map<string, string[]>): void {
  const sql = text.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const re = /\b(CREATE\s+(?:UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([`"\w.]+)\s*\(|ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?([`"\w.]+)([^;]*);|DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?([`"\w.]+))/gi;
  for (const m of sql.matchAll(re)) {
    if (m[2]) {
      const name = bare(m[2]);
      let depth = 1;
      let i = m.index! + m[0].length;
      const start = i;
      while (i < sql.length && depth > 0) {
        if (sql[i] === "(") depth++;
        else if (sql[i] === ")") depth--;
        i++;
      }
      const cols = splitTop(sql.slice(start, i - 1))
        .map((c) => c.trim().split(/\s+/)[0] ?? "")
        .map(bare)
        .filter((c) => isName(c) && !NOT_COLUMNS.has(c.toLowerCase()));
      if (isName(name)) tables.set(name, cols);
    } else if (m[3]) {
      const name = bare(m[3]);
      const cols = tables.get(name);
      if (!cols) continue;
      for (const a of m[4]!.matchAll(/ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?([`"\w]+)/gi)) {
        const c = bare(a[1]!);
        if (isName(c) && !NOT_COLUMNS.has(c.toLowerCase()) && !cols.includes(c)) cols.push(c);
      }
      for (const a of m[4]!.matchAll(/DROP\s+COLUMN\s+(?:IF\s+EXISTS\s+)?([`"\w]+)/gi)) {
        const at = cols.indexOf(bare(a[1]!));
        if (at >= 0) cols.splice(at, 1);
      }
    } else if (m[5]) tables.delete(bare(m[5]));
  }
}

/** A Prisma schema's provider and models with their fields. */
export function readPrisma(text: string): { kind: string | null; tables: { name: string; columns: string[] }[] } {
  const provider = /datasource\s+\w+\s*\{[^}]*provider\s*=\s*"(\w+)"/.exec(text)?.[1] ?? null;
  const tables: { name: string; columns: string[] }[] = [];
  for (const m of text.matchAll(/^\s*model\s+(\w+)\s*\{([^}]*)\}/gm)) {
    const columns = m[2]!
      .split("\n")
      .map((l) => l.trim().split(/\s+/)[0] ?? "")
      .filter((c) => isName(c) && !c.startsWith("@@"));
    tables.push({ name: m[1]!, columns });
  }
  return { kind: provider ? kindOf(provider) : null, tables };
}

const KINDS: [RegExp, string][] = [
  [/postgres|psycopg|\bpg\b|asyncpg|timescale/i, "PostgreSQL"],
  [/mysql|mariadb|pymysql/i, "MySQL"],
  [/sqlite/i, "SQLite"],
  [/mongo/i, "MongoDB"],
  [/redis/i, "Redis"],
];
const kindOf = (s: string): string | null => KINDS.find(([re]) => re.test(s))?.[1] ?? null;

/** The database a dependency list or compose file names, if one. */
function kindFromDeps(rel: string, text: string): string | null {
  const name = rel.split("/").at(-1)!;
  if (name === "package.json") {
    try {
      const p = JSON.parse(text) as { dependencies?: Record<string, unknown> };
      const deps = Object.keys(p.dependencies ?? {});
      for (const [re, k] of [[/^(pg|postgres|@neondatabase\/serverless|pg-promise)$/, "PostgreSQL"], [/^mysql2?$/, "MySQL"], [/^(better-sqlite3|sqlite3)$/, "SQLite"], [/^mongo(db|ose)$/, "MongoDB"]] as const) if (deps.some((d) => re.test(d))) return k;
    } catch {
      return null;
    }
    return null;
  }
  if (name === "requirements.txt" || name === "pyproject.toml") {
    for (const [re, k] of [[/^\s*["']?(psycopg2?(-binary)?|psycopg|asyncpg)\b/im, "PostgreSQL"], [/^\s*["']?(pymysql|mysqlclient|mysql-connector)/im, "MySQL"], [/^\s*["']?(pymongo|motor)\b/im, "MongoDB"]] as const) if (re.test(text)) return k;
    return null;
  }
  // compose: a service's image
  for (const m of text.matchAll(/^\s*image:\s*["']?([\w./-]+)/gm)) {
    const k = /^(postgres|postgis|timescale|mysql|mariadb|mongo|redis)/i.test(m[1]!.split("/").at(-1)!) ? kindOf(m[1]!) : null;
    if (k) return k;
  }
  return null;
}

/** A FastAPI app, or a Swagger page served by Express, Nest or Fastify: its title and docs path. */
export function readApiCode(rel: string, text: string): RepoApi | null {
  if (rel.endsWith(".py")) {
    const app = /\bFastAPI\s*\(([\s\S]{0,2000}?)\)\s*$/m.exec(text);
    if (!app) return null;
    const args = app[1] ?? "";
    const title = /title\s*=\s*["']([^"'\n]{1,80})["']/.exec(args)?.[1] ?? null;
    const docs = /docs_url\s*=\s*(None|["'](\/[\w/.-]{0,60})["'])/.exec(args);
    const docsPath = docs ? (docs[1] === "None" ? null : docs[2]!) : "/docs";
    return { title: title ?? rel, file: rel, spec: null, docsPath };
  }
  const express = /\.use\(\s*["'`](\/[\w/-]{0,60})["'`]\s*,\s*swaggerUi/.exec(text)?.[1];
  const nest = /SwaggerModule\.setup\(\s*["'`]\/?([\w/-]{1,60})["'`]/.exec(text)?.[1];
  const fastify = /swagger-ui[\s\S]{0,400}routePrefix\s*:\s*["'`](\/[\w/-]{0,60})["'`]/.exec(text)?.[1];
  const docsPath = express ?? (nest ? `/${nest}` : fastify) ?? null;
  if (!docsPath) return null;
  return { title: rel, file: rel, spec: null, docsPath };
}

/** A spec file's own title, when it says one. */
const specTitle = (text: string): string | null => /^\s*["']?title["']?\s*:\s*["']?([^"'\n,]{1,80})/m.exec(text.slice(0, 4000))?.[1]?.trim() ?? null;

/**
 * Reads one clone for its APIs and databases. `readme` only with the project's read yes: its
 * opening goes to the model as words, never to the page.
 */
const HOME_PAGES = ["index.html", "docs/index.html", "public/index.html", "site/index.html"];

/** A home page's title, description, headings and first words, as plain text (no tags, no links). */
export function homePageWords(html: string): string | null {
  const text = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
  const meta = (name: string) => new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*content=["']([^"']*)["']`, "i").exec(html)?.[1] ?? new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:name|property)=["']${name}["']`, "i").exec(html)?.[1];
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const description = meta("description") ?? meta("og:description");
  const headings = [...html.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi)].map((m) => text(m[1]!)).filter(Boolean).slice(0, 8);
  const body = text((/<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html).replace(/<(script|style|noscript|svg)[^>]*>[\s\S]*?<\/\1>/gi, " "));
  const lines = [title && `Home page title: ${text(title)}`, description && `Description: ${text(description)}`, headings.length && `Headings: ${headings.join(" · ")}`, body && `Opening words: ${body.slice(0, 600)}`].filter(Boolean);
  const out = lines.join("\n").replace(/https?:\/\/\S+/g, "");
  return out ? clip(out, READ_LIMITS.readme) : null;
}

export async function readRepo(root: string, o: { readme: boolean }): Promise<RepoRead> {
  const files = await listFiles(root);
  const apis: RepoApi[] = [];
  const sqlTables = new Map<string, string[]>();
  const sqlDirs = new Map<string, number>();
  const ormTables: { name: string; columns: string[]; file: string }[] = [];
  const dbs: RepoDb[] = [];
  let kind: string | null = null;
  let readme: string | null = null;
  let reads = 0;
  // Migrations in name order, so a later ALTER or DROP applies after its CREATE.
  const ordered = [...files.filter((f) => f.endsWith(".sql")).sort(), ...files.filter((f) => !f.endsWith(".sql"))];
  for (const rel of ordered) {
    if (++reads > READ_LIMITS.reads) break;
    const name = rel.split("/").at(-1)!;
    const isReadme = !rel.includes("/") && /^readme(\.md|\.txt)?$/i.test(name);
    if (isReadme && !o.readme) continue;
    const text = await readInside(root, rel);
    if (text === null) continue;
    if (isReadme) {
      readme = clip(text.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/<[^>]+>/g, "").trim(), READ_LIMITS.readme) || null;
      continue;
    }
    if (SPEC.test(name)) {
      if (apis.length < READ_LIMITS.apis) apis.push({ title: specTitle(text) ?? name, file: rel, spec: rel, docsPath: null });
      continue;
    }
    if (name.endsWith(".sql")) {
      const before = sqlTables.size;
      applySql(text, sqlTables);
      if (sqlTables.size !== before || /CREATE\s+TABLE/i.test(text)) {
        const dir = posix.dirname(rel);
        sqlDirs.set(dir, (sqlDirs.get(dir) ?? 0) + 1);
      }
      continue;
    }
    if (name === "schema.prisma") {
      const p = readPrisma(text);
      if (p.tables.length || p.kind) dbs.push({ kind: p.kind, file: rel, tables: p.tables.slice(0, READ_LIMITS.tables).map((t) => ({ name: t.name, columns: t.columns.slice(0, READ_LIMITS.columns) })) });
      continue;
    }
    if (name === "package.json" || name === "requirements.txt" || name === "pyproject.toml" || /compose/i.test(name)) {
      kind ??= kindFromDeps(rel, text);
      continue;
    }
    // Code: an API, and ORM tables (SQLAlchemy __tablename__, Drizzle pgTable("x")).
    const api = readApiCode(rel, text);
    if (api && apis.length < READ_LIMITS.apis && !apis.some((a) => a.title === api.title && a.docsPath === api.docsPath)) apis.push(api);
    for (const m of text.matchAll(/__tablename__\s*=\s*["'](\w{1,60})["']|\b(?:pg|mysql|sqlite)Table\(\s*["'`](\w{1,60})["'`]/g)) {
      const t = m[1] ?? m[2]!;
      if (!ormTables.some((x) => x.name === t)) ormTables.push({ name: t, columns: [], file: rel });
    }
  }
  if (sqlTables.size) {
    const dir = [...sqlDirs.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    dbs.unshift({ kind, file: dir === "." ? "" : dir, tables: [...sqlTables.entries()].slice(0, READ_LIMITS.tables).map(([name, cols]) => ({ name, columns: cols.slice(0, READ_LIMITS.columns) })) });
  } else if (ormTables.length) {
    dbs.unshift({ kind, file: ormTables[0]!.file, tables: ormTables.slice(0, READ_LIMITS.tables).map((t) => ({ name: t.name, columns: [] })) });
  } else if (kind && !dbs.length) dbs.push({ kind, file: null, tables: [] });
  for (const d of dbs) d.kind ??= kind;
  // No README: a plain site says what it is on its home page.
  if (o.readme && readme === null) {
    for (const rel of HOME_PAGES) {
      const html = await readInside(root, rel);
      if (html === null) continue;
      readme = homePageWords(html);
      if (readme) break;
    }
  }
  return { apis, dbs, readme };
}

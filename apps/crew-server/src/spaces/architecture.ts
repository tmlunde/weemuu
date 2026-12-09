// The architecture view, from a project's repo only (plan doc, "Project spaces", step 3):
// compose files, systemd units, nginx and Caddy configs, and package scripts. No server is
// touched; checks of what actually runs are a later step and need the owner's yes.
//
// What each part connects to (plan doc, "step 13") is read in the same pass: compose
// depends_on within one file, systemd After=/Wants=/Requires=/X-Crew-Needs= to units in the
// repo, nginx proxy_pass and Caddy reverse_proxy to a compose service by name or to the one
// part listening on that local port, and workspace package dependencies. A link is kept only
// when its end is certain: an end two parts could be gives no link and a differs sentence,
// and an end outside the repo becomes an "outside the repo" stub, not a part.
//
// Crew reads the repo, never writes it, and never runs anything in it (no git, no scripts).
// The walk follows no symlink, skips dependency and build folders, and stops at fixed limits.
// Environment variables show by name only: values can be secrets.
import { constants } from "node:fs";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import { isInside } from "@workforce/shared/sandbox";
import { basename, dirname, join, posix, relative, sep } from "node:path";
import { isMap, isSeq, parseDocument, type Document } from "yaml";
import { readSite, type Hosting, type Outside } from "./static-site.ts";
import { parseStackDoc, STACK_DOC, urlIn, type StackKind } from "./stack-doc.ts";

export type ArchFact = { label: string; value: string };
/** How a part connects: it needs the other running, sends it traffic, or uses its code. */
export type ArchHow = "needs" | "sends" | "uses";
/**
 * One connection, read from the repo. `to` is the other part's key, or, for an end outside
 * the repo, "outside:<name>" with `outside` set to the name shown. `why` is "<file>:<line>".
 */
export type ArchLink = { to: string; how: ArchHow; why: string; outside?: string };
export type ArchItem = {
  /** Stable across scans: what the item is and the file it comes from. */
  key: string;
  kind: "service" | "site" | "package" | "page";
  title: string;
  about: string | null;
  facts: ArchFact[];
  /** What it connects to, each end certain: sends, then needs, then uses; ends in the repo before those outside it. */
  links: ArchLink[];
};
export type ArchScan = {
  items: ArchItem[];
  /** Where the repo's own files disagree, one plain sentence each, with the item it's about. */
  differs: { key: string | null; sentence: string }[];
  /** The files read, relative to the repo, sorted. */
  files: string[];
  /** True when a limit stopped the walk early. */
  partial: boolean;
  /** How the repo is published, when its files say (spaces/static-site.ts): GitHub Pages, Vercel, … */
  hosting: Hosting | null;
  /** Outside services a plain site's pages send visitors to (booking, ordering, fonts). */
  services: Outside[];
};

export const LIMITS = { depth: 8, entries: 20_000, files: 200, bytes: 256 * 1024, items: 200, links: 40 } as const;
const SKIP = new Set([".git", "node_modules", "vendor", "dist", "build", "out", ".next", ".nuxt", ".venv", "venv", "__pycache__", "target", "coverage", ".cache", ".turbo", ".data"]);
const COMPOSE = /^(docker-)?compose(\.[\w.-]+)?\.ya?ml$/i;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const list = (xs: string[], n = 12) => (xs.length > n ? `${xs.slice(0, n).join(", ")} and ${xs.length - n} more` : xs.join(", "));
const posixPath = (p: string) => p.split(sep).join(posix.sep);
/** The 1-based line of a character offset. */
const lineAt = (text: string, at: number) => {
  let n = 1;
  for (let i = 0; i < at && i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
};
const both = (xs: string[]) => (xs.length === 2 ? `both ${xs[0]} and ${xs[1]}` : `${xs.length} parts (${list(xs, 4)})`);

type Found = { rel: string; type: "compose" | "systemd" | "nginx" | "caddy" | "package" };

function typeOf(rel: string, name: string): Found["type"] | null {
  if (COMPOSE.test(name)) return "compose";
  if (name.endsWith(".service")) return "systemd";
  if (name === "Caddyfile" || name.endsWith(".caddyfile") || name.endsWith(".Caddyfile")) return "caddy";
  if (name === "package.json") return "package";
  const parts = rel.toLowerCase().split("/");
  if (name.endsWith(".conf") || parts.includes("sites-available") || parts.includes("sites-enabled") || name === "nginx.conf") {
    if (name.endsWith(".conf") || parts.some((p) => p.includes("nginx") || p.startsWith("sites-"))) return "nginx";
  }
  return null;
}

/**
 * Reads a regular file of the repo, up to LIMITS.bytes; null if it's larger, not a plain file,
 * or not really inside the repo. A folder swapped for a link after the walk would lead out of
 * the repo (O_NOFOLLOW guards only the last part of a path), so the real path must be inside
 * the repo's real path, and the file opened must be the one found there.
 */
export async function readInside(root: string, rel: string): Promise<string | null> {
  return (await readInsideBytes(root, rel, LIMITS.bytes))?.toString("utf8") ?? null;
}

/** readInside's bytes, up to `max`: the same checks, for files that aren't text (pictures.ts). */
export async function readInsideBytes(root: string, rel: string, max: number): Promise<Buffer | null> {
  const norm = posix.normalize(rel);
  if (norm.startsWith("../") || norm === ".." || posix.isAbsolute(norm)) return null;
  const realRoot = await realpath(root).catch(() => null);
  const real = await realpath(join(root, ...norm.split("/"))).catch(() => null);
  if (!realRoot || !real || !isInside(real, realRoot)) return null;
  const fh = await open(real, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(() => null);
  if (!fh) return null;
  try {
    const st = await fh.stat();
    const there = await lstat(real).catch(() => null);
    if (!there || there.dev !== st.dev || there.ino !== st.ino) return null;
    if (!st.isFile() || st.size > max) return null;
    const buf = Buffer.alloc(st.size);
    let got = 0;
    while (got < st.size) {
      const { bytesRead } = await fh.read(buf, got, st.size - got, got);
      if (!bytesRead) return null;
      got += bytesRead;
    }
    return buf;
  } finally {
    await fh.close();
  }
}

/** At most this many of the repo's file names are kept for the static-site read. */
const ALL_FILES = 5000;

async function walk(root: string): Promise<{ found: Found[]; all: string[]; partial: boolean; exists: (rel: string) => Promise<boolean> }> {
  const found: Found[] = [];
  const all: string[] = [];
  let entries = 0;
  let partial = false;
  const queue: { dir: string; depth: number }[] = [{ dir: root, depth: 0 }];
  while (queue.length) {
    const { dir, depth } = queue.shift()!;
    const names = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const d of names.sort((a, b) => a.name.localeCompare(b.name))) {
      if (++entries > LIMITS.entries) {
        partial = true;
        queue.length = 0;
        break;
      }
      const abs = join(dir, d.name);
      if (d.isSymbolicLink()) continue;
      if (d.isDirectory()) {
        if (SKIP.has(d.name)) continue;
        if (depth + 1 > LIMITS.depth) partial = true;
        else queue.push({ dir: abs, depth: depth + 1 });
        continue;
      }
      if (!d.isFile()) continue;
      const rel = posixPath(relative(root, abs));
      if (all.length < ALL_FILES) all.push(rel);
      const type = typeOf(rel, d.name);
      if (!type) continue;
      if (found.length >= LIMITS.files) {
        partial = true;
        continue;
      }
      found.push({ rel, type });
    }
  }
  const exists = async (rel: string) => {
    const norm = posix.normalize(rel);
    if (norm.startsWith("../") || norm === ".." || posix.isAbsolute(norm)) return false;
    return !!(await lstat(join(root, ...norm.split("/"))).catch(() => null));
  };
  return { found, all, partial, exists };
}

// ---- compose -------------------------------------------------------------------------

type Svc = Record<string, unknown>;
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string | number => typeof x === "string" || typeof x === "number").map(String) : []);
const keysOrList = (v: unknown): string[] => (Array.isArray(v) ? strs(v) : v && typeof v === "object" ? Object.keys(v) : []);
const envNames = (v: unknown): string[] => (Array.isArray(v) ? strs(v).map((e) => e.split("=")[0]!.trim()) : v && typeof v === "object" ? Object.keys(v) : []).filter(Boolean);

/** Published ports as "host→container", and the ports the service listens on. */
function composePorts(s: Svc): { shown: string[]; host: number[]; inner: number[] } {
  const shown: string[] = [];
  const host: number[] = [];
  const inner: number[] = [];
  const ports = Array.isArray(s.ports) ? s.ports : [];
  for (const p of ports) {
    if (p && typeof p === "object") {
      const o = p as { target?: unknown; published?: unknown };
      const t = Number(o.target);
      const h = Number(o.published);
      if (Number.isFinite(t)) inner.push(t);
      if (Number.isFinite(h)) host.push(h);
      shown.push(Number.isFinite(h) ? `${h}→${t}` : String(t));
      continue;
    }
    // [ip:]host:container[/proto], or container alone; a range counts by its first port
    const parts = String(p).trim().split("/")[0]!.split(":");
    const first = (s: string | undefined) => (s && /^\d+(-\d+)?$/.test(s) ? Number(s.split("-")[0]) : null);
    const c = first(parts.at(-1));
    if (c === null) continue;
    const h = parts.length > 1 ? first(parts.at(-2)) : null;
    inner.push(c);
    if (h !== null) host.push(h);
    shown.push(h !== null ? `${h}→${c}` : String(c));
  }
  for (const e of strs(s.expose)) {
    const n = Number(e.split("/")[0]);
    if (!Number.isFinite(n)) continue;
    inner.push(n);
    shown.push(`${n} (inside)`);
  }
  return { shown, host, inner };
}

// ---- nginx and Caddy -------------------------------------------------------------------

/** Comments blanked to spaces, so every offset still points at the same place in the file. */
const uncomment = (text: string) => text.replace(/#[^\n]*/g, (m) => " ".repeat(m.length));

/** The `name args { body }` blocks at the top of `src` (comments already blanked); `at` is where the body starts in the file. */
function blocks(src: string, base = 0): { head: string; body: string; at: number }[] {
  const out: { head: string; body: string; at: number }[] = [];
  let depth = 0;
  let headStart = 0;
  let bodyStart = 0;
  let head = "";
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "{") {
      if (depth === 0) {
        head = src.slice(headStart, i).trim();
        bodyStart = i + 1;
      }
      depth++;
    } else if (c === "}") {
      depth--;
      if (depth === 0) {
        out.push({ head: head.split(/[;\n]/).pop()!.trim(), body: src.slice(bodyStart, i), at: base + bodyStart });
        headStart = i + 1;
      }
      if (depth < 0) depth = 0;
    } else if ((c === ";" || c === "\n") && depth === 0) headStart = i + 1;
  }
  return out;
}
type Directive = { words: string[]; at: number };
/** A block's own `name words…` statements, not those of blocks inside it; `at` is the offset in the file. */
const directives = (body: string, name: string, base = 0): Directive[] => statements(body.replace(/\{[^{}]*\}/g, (m) => ";".padEnd(m.length, " ")), name, base);
/** Every `name words…` statement at any depth (Caddy puts reverse_proxy inside handle and route blocks). */
const deepDirectives = (body: string, name: string, base = 0): Directive[] => statements(body.replace(/[{}]/g, ";"), name, base);
function statements(flat: string, name: string, base: number): Directive[] {
  const out: Directive[] = [];
  for (const m of flat.matchAll(/[^;\n]+/g)) {
    const words = m[0].trim().split(/\s+/);
    if (words[0] === name) out.push({ words: words.slice(1), at: base + m.index + (m[0].length - m[0].trimStart().length) });
  }
  return out;
}

type Target = { host: string; port: number | null; raw: string };
function target(raw: string): Target | null {
  const s = raw.replace(/^https?:\/\//, "").replace(/^unix:.*/, "");
  if (!s) return null;
  const m = /^([^:/]+)(?::(\d+))?/.exec(s);
  if (!m) return null;
  return { host: m[1]!, port: m[2] ? Number(m[2]) : null, raw };
}
// host.docker.internal is the machine itself, seen from inside a container.
const LOCAL = new Set(["localhost", "127.0.0.1", "0.0.0.0", "[::1]", "::1", "host.docker.internal"]);
/** A target named by a variable ($backend, {upstream}) says nothing certain about where it goes. */
const VARIABLE = /[$({]/;

// ---- scan --------------------------------------------------------------------------------

/**
 * A command as shown: values of NAME=value settings, credentials in URLs and the values of
 * secret-looking flags are left out, since they can be secrets.
 */
export function hideValues(cmd: string): string {
  return cmd
    .replace(/\b([A-Za-z_][A-Za-z0-9_]*)=("[^"]*"|'[^']*'|\S+)/g, "$1=…")
    .replace(/(\w[\w+.-]*:\/\/)[^\s/@]+@/g, "$1…@")
    .replace(/(--?[\w-]*(?:token|key|secret|pass|password|auth)[\w-]*)([= ])\S+/gi, "$1$2…");
}

/** Ports a command or script says it listens on (--port 3000, -p 3000, PORT=3000, CREW_PORT=3290, :3000). */
function portsIn(s: string): number[] {
  const out: number[] = [];
  for (const m of s.matchAll(/(?:--port[= ]|-p\s+|\b(?:[A-Z][A-Z0-9]*_)*PORT=|--listen[= ][^\s:]*:|--bind[= ][^\s:]*:)(\d{2,5})\b/g)) out.push(Number(m[1]));
  return out;
}

/** Where a compose service's depends_on names `dep`, as a line; the service's own line if the entry can't be placed (a merge key). */
function dependsLine(doc: Document, text: string, service: string, dep: string): number {
  const deps = doc.getIn(["services", service, "depends_on"], true);
  if (isSeq(deps)) {
    for (const it of deps.items) {
      const node = it as { range?: [number, number, number]; toJSON?: () => unknown };
      if (node.range && String(node.toJSON?.() ?? "") === dep) return lineAt(text, node.range[0]);
    }
  } else if (isMap(deps)) {
    for (const pair of deps.items) {
      const k = pair.key as { range?: [number, number, number]; toJSON?: () => unknown } | null;
      if (k?.range && String(k.toJSON?.() ?? "") === dep) return lineAt(text, k.range[0]);
    }
  }
  const services = doc.get("services", true);
  if (isMap(services)) {
    for (const pair of services.items) {
      const k = pair.key as { range?: [number, number, number]; toJSON?: () => unknown } | null;
      if (k?.range && String(k.toJSON?.() ?? "") === service) return lineAt(text, k.range[0]);
    }
  }
  return 1;
}

/** One `Key=value` line of a unit file, with its section and line. */
type UnitLine = { section: string; key: string; value: string; line: number };
function unitLines(text: string): UnitLine[] {
  const out: UnitLine[] = [];
  let section = "";
  text.split("\n").forEach((raw, i) => {
    const l = raw.trim();
    const head = /^\[([^\]]+)\]$/.exec(l);
    if (head) section = head[1]!;
    else {
      const eq = l.indexOf("=");
      if (eq > 0 && !l.startsWith("#") && !l.startsWith(";")) out.push({ section, key: l.slice(0, eq), value: l.slice(eq + 1).trim(), line: i + 1 });
    }
  });
  return out;
}

type Pkg = {
  rel: string;
  dir: string;
  name: string | null;
  text: string;
  deps: { name: string; spec: string }[];
  /** Its item, when it has scripts; one is made after the walk when another package uses it. */
  item: ArchItem | null;
  /** Where in the item list it would go, to keep the walk's order. */
  slot: number;
  description: string | null;
};
const DEP_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"] as const;

export async function scanRepo(root: string): Promise<ArchScan> {
  const st = await lstat(root).catch(() => null);
  if (!st || st.isSymbolicLink() || !st.isDirectory()) throw new Error(`${root} isn't a folder Weemuu can read`);
  const { found, all, partial, exists } = await walk(root);
  const items: ArchItem[] = [];
  const differs: ArchScan["differs"] = [];
  const files: string[] = [];
  // What the repo says listens where, to check where the web servers send traffic.
  const listening = new Set<number>();
  // Which part listens on a port of this machine: a compose service's published port, a unit's or a script's port.
  const listeners = new Map<number, Set<string>>();
  const listen = (port: number, key: string) => listeners.set(port, (listeners.get(port) ?? new Set()).add(key));
  const composeNames = new Set<string>();
  /** Compose services by name, with the file that defines them. */
  const composeBy = new Map<string, { key: string; file: string }[]>();
  const proxies: { key: string; site: string; to: Target; file: string; line: number }[] = [];
  // The unit files the repo has, by name, so a unit's needs can say which are in the repo.
  const unitFiles = new Set(found.filter((f) => f.type === "systemd").map((f) => posix.basename(f.rel)));
  const units: { key: string; file: string; needs: { name: string; line: number }[] }[] = [];
  const pkgs: Pkg[] = [];
  const linksOf = new Map<string, ArchLink[]>();
  const link = (from: string, l: ArchLink) => linksOf.set(from, [...(linksOf.get(from) ?? []), l]);

  for (const f of found) {
    const text = await readInside(root, f.rel);
    if (text === null) continue;
    files.push(f.rel);
    if (f.type === "compose") {
      let parsed: Document;
      let doc: unknown;
      try {
        parsed = parseDocument(text, { merge: true, prettyErrors: false });
        if (parsed.errors.length) throw parsed.errors[0];
        doc = parsed.toJS({ maxAliasCount: 50 });
      } catch {
        differs.push({ key: null, sentence: clip(`${f.rel} isn't valid YAML, so Weemuu can't read its services.`, 300) });
        continue;
      }
      const d = (doc && typeof doc === "object" ? doc : {}) as { name?: unknown; services?: unknown };
      const services = (d.services && typeof d.services === "object" ? d.services : {}) as Record<string, Svc>;
      const stack = typeof d.name === "string" && d.name.trim() ? d.name.trim() : dirname(f.rel) === "." ? basename(root) : basename(dirname(f.rel));
      const names = Object.keys(services);
      for (const n of names) composeNames.add(n);
      for (const name of names) {
        const s = (services[name] && typeof services[name] === "object" ? services[name] : {}) as Svc;
        const key = `compose:${f.rel}:${name}`;
        composeBy.set(name, [...(composeBy.get(name) ?? []), { key, file: f.rel }]);
        const ports = composePorts(s);
        for (const p of [...ports.host, ...ports.inner]) listening.add(p);
        for (const p of ports.host) listen(p, key);
        const build = typeof s.build === "string" ? s.build : s.build && typeof s.build === "object" ? (s.build as { context?: unknown }).context : undefined;
        const deps = keysOrList(s.depends_on);
        const env = envNames(s.environment);
        const envFiles = typeof s.env_file === "string" ? [s.env_file] : strs(s.env_file);
        const facts: ArchFact[] = [{ label: "Runs as", value: `Docker, ${stack} stack` }];
        if (typeof s.image === "string") facts.push({ label: "Image", value: clip(s.image, 200) });
        if (typeof build === "string") facts.push({ label: "Built from", value: clip(build, 200) });
        if (ports.shown.length) facts.push({ label: "Ports", value: list(ports.shown) });
        if (deps.length) facts.push({ label: "Needs", value: list(deps) });
        if (env.length) facts.push({ label: "Settings", value: clip(`${list(env)} (names only)`, 200) });
        if (typeof s.restart === "string") facts.push({ label: "Restart", value: s.restart });
        facts.push({ label: "File", value: f.rel });
        items.push({ key, kind: "service", title: clip(name, 200), about: null, facts: facts.slice(0, 12), links: [] });
        for (const dep of deps) {
          // depends_on names a service of the same file: always certain.
          if (names.includes(dep)) link(key, { to: `compose:${f.rel}:${dep}`, how: "needs", why: `${f.rel}:${dependsLine(parsed, text, name, dep)}` });
          else differs.push({ key, sentence: clip(`${name} needs ${dep}, which ${f.rel} doesn't define.`, 300) });
        }
        if (typeof build === "string" && !/^[a-z]+:\/\//i.test(build) && !(await exists(posix.join(posix.dirname(f.rel), build)))) {
          differs.push({ key, sentence: clip(`${name} is built from ${build}, which isn't in the repo.`, 300) });
        }
        for (const ef of envFiles) {
          if (!(await exists(posix.join(posix.dirname(f.rel), ef))) && !/\.env$/.test(ef)) differs.push({ key, sentence: clip(`${name} reads settings from ${ef}, which isn't in the repo.`, 300) });
        }
      }
    } else if (f.type === "systemd") {
      const lines = unitLines(text);
      const val = (section: string, k: string) => lines.filter((l) => l.section === section && l.key === k).map((l) => l.value);
      const exec = val("Service", "ExecStart")[0] ?? "";
      const program = exec.replace(/^[-@:+!]+/, "").split(/\s+/)[0] ?? "";
      // Environment= takes NAME=value words, each maybe quoted ("A=x y"); only the names show.
      const env = val("Service", "Environment").flatMap((e) => [...e.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => (m[1] ?? m[2] ?? m[3] ?? "").split("=")[0]!.trim())).filter((n) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(n));
      const ports = [...new Set([...portsIn(exec), ...val("Service", "Environment").flatMap(portsIn)])];
      const key = `systemd:${f.rel}`;
      for (const p of ports) {
        listening.add(p);
        listen(p, key);
      }
      const facts: ArchFact[] = [{ label: "Runs as", value: "systemd" }];
      if (program) facts.push({ label: "Program", value: clip(program, 200) });
      const user = val("Service", "User")[0];
      if (user) facts.push({ label: "User", value: clip(user, 60) });
      const wd = val("Service", "WorkingDirectory")[0];
      if (wd) facts.push({ label: "Folder", value: clip(wd, 200) });
      if (ports.length) facts.push({ label: "Ports", value: list(ports.map(String)) });
      if (env.length) facts.push({ label: "Settings", value: clip(`${list(env)} (names only)`, 200) });
      // What it needs: other units (After=, Wants=, Requires=) and X-Crew-Needs=, a key systemd
      // ignores, for what a unit can't name itself (a user unit can't order itself after a
      // system service such as postgresql). Targets are only start-up stages, not shown.
      const named = (k: string) => lines.filter((l) => l.section === "Unit" && l.key === k).flatMap((l) => l.value.split(/\s+/).filter((n) => n && !n.endsWith(".target")).map((name) => ({ name, line: l.line })));
      const hard = [...named("Wants"), ...named("Requires")].map((n) => n.name);
      // Each unit once, at the first line that names it (After=, then Wants=, Requires=, X-Crew-Needs=).
      const needs: { name: string; line: number }[] = [];
      for (const n of [...named("After"), ...named("Wants"), ...named("Requires"), ...named("X-Crew-Needs")]) if (!needs.some((x) => x.name === n.name)) needs.push(n);
      const order = needs.map((n) => n.name);
      const inRepo = (n: string) => unitFiles.has(n.endsWith(".service") ? n : `${n}.service`);
      const shown = (n: string) => n.replace(/\.service$/, "");
      const here = order.filter(inRepo);
      const outside = order.filter((n) => !inRepo(n));
      if (here.length) facts.push({ label: "Needs", value: clip(list(here.map(shown)), 200) });
      if (outside.length) facts.push({ label: "Needs, outside the repo", value: clip(list(outside.map(shown)), 200) });
      facts.push({ label: "File", value: f.rel });
      const desc = val("Unit", "Description")[0];
      items.push({ key, kind: "service", title: clip(basename(f.rel, ".service"), 200), about: desc ? clip(desc, 1000) : null, facts, links: [] });
      units.push({ key, file: f.rel, needs });
      // Only Weemuu's own units belong in its repo; postgresql, nginx and the like live outside by design.
      for (const n of [...new Set(hard)].filter((n) => n.startsWith("crew-") && !inRepo(n))) {
        differs.push({ key, sentence: clip(`${basename(f.rel)} needs ${n}, which the repo doesn't define.`, 300) });
      }
    } else if (f.type === "nginx") {
      const src = uncomment(text);
      const all = blocks(src);
      const inner = all.filter((b) => b.head === "http").flatMap((h) => blocks(h.body, h.at));
      const servers = [...all.filter((b) => b.head === "server"), ...inner.filter((b) => b.head === "server")];
      const upstreams = new Map<string, Target[]>();
      for (const u of [...all, ...inner].filter((b) => b.head.startsWith("upstream "))) {
        upstreams.set(u.head.slice("upstream ".length).trim(), directives(u.body, "server").map((w) => target(w.words[0] ?? "")).filter((t): t is Target => !!t));
      }
      servers.forEach((s, i) => {
        const names = directives(s.body, "server_name").flatMap((d) => d.words).filter((n) => n !== "_");
        const listens = directives(s.body, "listen").map((d) => d.words.join(" "));
        const routes: string[] = [];
        // One site often has a server per port (80 sends to 443): the port keeps them apart.
        const port = /(\d{2,5})/.exec(listens[0] ?? "")?.[1] ?? "80";
        const key = `nginx:${f.rel}:${names[0] ?? `server-${i + 1}`}:${port}`;
        for (const loc of blocks(s.body, s.at).filter((b) => b.head.startsWith("location"))) {
          for (const pp of directives(loc.body, "proxy_pass", loc.at)) {
            const raw = pp.words[0] ?? "";
            const t = target(raw);
            const path = loc.head.slice("location".length).trim();
            routes.push(`${path} → ${hideValues(raw)}`);
            const ups = t ? upstreams.get(t.host) : undefined;
            for (const to of ups ?? (t ? [t] : [])) proxies.push({ key, site: names[0] ?? listens[0] ?? f.rel, to, file: f.rel, line: lineAt(text, pp.at) });
          }
        }
        const root = directives(s.body, "root")[0]?.words[0];
        const facts: ArchFact[] = [{ label: "Runs as", value: "nginx" }];
        if (names.length) facts.push({ label: "Serves", value: list(names) });
        if (listens.length) facts.push({ label: "Listens", value: list(listens) });
        if (routes.length) facts.push({ label: "Sends", value: clip(list(routes, 6), 200) });
        if (root) facts.push({ label: "Files from", value: clip(root, 200) });
        facts.push({ label: "File", value: f.rel });
        items.push({ key, kind: "site", title: clip(names[0] ?? `${basename(f.rel)} server ${i + 1}`, 200), about: null, facts, links: [] });
      });
    } else if (f.type === "caddy") {
      for (const b of blocks(uncomment(text))) {
        if (!b.head || b.head.startsWith("(")) continue;
        const names = b.head.split(/[\s,]+/).filter(Boolean);
        const key = `caddy:${f.rel}:${names[0]}`;
        // reverse_proxy [matcher] upstreams…; a matcher is a path, * or a @name.
        const routes = deepDirectives(b.body, "reverse_proxy", b.at).map((d) => ({ at: d.at, to: d.words.filter((x) => !x.startsWith("/") && x !== "*" && !x.startsWith("@")) }));
        for (const r of routes) for (const raw of r.to) {
          const t = target(raw);
          if (t) proxies.push({ key, site: names[0]!, to: t, file: f.rel, line: lineAt(text, r.at) });
        }
        const sends = routes.flatMap((r) => r.to);
        const facts: ArchFact[] = [{ label: "Runs as", value: "Caddy" }, { label: "Serves", value: list(names) }];
        if (sends.length) facts.push({ label: "Sends", value: clip(list(sends.map(hideValues), 6), 200) });
        facts.push({ label: "File", value: f.rel });
        items.push({ key, kind: "site", title: clip(names[0]!, 200), about: null, facts, links: [] });
      }
    } else {
      let pkg: { name?: unknown; description?: unknown; scripts?: unknown };
      try {
        pkg = JSON.parse(text) as typeof pkg;
      } catch {
        continue;
      }
      if (!pkg || typeof pkg !== "object") continue;
      const scripts = pkg.scripts && typeof pkg.scripts === "object" ? (pkg.scripts as Record<string, unknown>) : {};
      const names = Object.keys(scripts);
      const deps = DEP_FIELDS.flatMap((field) => {
        const v = (pkg as Record<string, unknown>)[field];
        return v && typeof v === "object" ? Object.entries(v as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string").map(([name, spec]) => ({ name, spec })) : [];
      });
      const name = typeof pkg.name === "string" && pkg.name.trim() ? pkg.name.trim() : null;
      const description = typeof pkg.description === "string" && pkg.description.trim() ? clip(pkg.description.trim(), 1000) : null;
      const entry: Pkg = { rel: f.rel, dir: posix.dirname(f.rel), name, text, deps, item: null, slot: items.length, description };
      pkgs.push(entry);
      if (!names.length) continue;
      const key = `package:${f.rel}`;
      for (const v of Object.values(scripts)) if (typeof v === "string") for (const p of portsIn(v)) {
        listening.add(p);
        listen(p, key);
      }
      const facts: ArchFact[] = [{ label: "Runs as", value: "Node package" }, { label: "Scripts", value: clip(list(names), 200) }];
      const start = typeof scripts.start === "string" ? scripts.start : typeof scripts.dev === "string" ? scripts.dev : null;
      if (start) facts.push({ label: typeof scripts.start === "string" ? "Start" : "Dev", value: clip(hideValues(start), 200) });
      facts.push({ label: "File", value: f.rel });
      const title = name ?? (dirname(f.rel) === "." ? basename(root) : dirname(f.rel));
      entry.item = { key, kind: "package", title: clip(title, 200), about: description, facts, links: [] };
      items.push(entry.item);
    }
  }

  // ---- what each part connects to --------------------------------------------------------

  // systemd: a unit in the repo by its file name; another unit is outside the repo.
  const unitsByName = new Map<string, string[]>();
  for (const u of units) unitsByName.set(posix.basename(u.file), [...(unitsByName.get(posix.basename(u.file)) ?? []), u.key]);
  for (const u of units) {
    for (const n of u.needs) {
      const file = n.name.endsWith(".service") ? n.name : `${n.name}.service`;
      const there = unitsByName.get(file) ?? [];
      const why = `${u.file}:${n.line}`;
      if (there.length === 1) {
        if (there[0] !== u.key) link(u.key, { to: there[0]!, how: "needs", why });
      } else if (there.length > 1) {
        differs.push({ key: u.key, sentence: clip(`${basename(u.file)} needs ${file}, which ${there.length} files in the repo define, so Weemuu can't tell which one.`, 300) });
      } else {
        const name = n.name.replace(/\.service$/, "");
        link(u.key, { to: `outside:${name}`, how: "needs", why, outside: name });
      }
    }
  }

  // Workspace packages: `workspace:` always means one of the repo's packages; a plain version
  // does too when the root package.json declares workspaces (npm and Yarn link them); a
  // file: or link: path names the folder.
  const rootPkg = pkgs.find((p) => p.rel === "package.json");
  let npmWorkspaces = false;
  if (rootPkg) {
    try {
      const w = (JSON.parse(rootPkg.text) as { workspaces?: unknown }).workspaces;
      npmWorkspaces = Array.isArray(w) || (!!w && typeof w === "object" && Array.isArray((w as { packages?: unknown }).packages));
    } catch {
      npmWorkspaces = false;
    }
  }
  const pkgsByName = new Map<string, Pkg[]>();
  for (const p of pkgs) if (p.name) pkgsByName.set(p.name, [...(pkgsByName.get(p.name) ?? []), p]);
  const pkgKey = (p: Pkg) => `package:${p.rel}`;
  const uses: { from: Pkg; to: Pkg; why: string }[] = [];
  for (const p of pkgs) {
    const fromTitle = p.name ?? p.rel;
    for (const dep of p.deps) {
      if (dep.name === p.name) continue;
      const pathSpec = /^(file|link):(.+)$/.exec(dep.spec);
      const ws = dep.spec.startsWith("workspace:");
      let cands: Pkg[];
      if (pathSpec) {
        const dir = posix.normalize(posix.join(p.dir, pathSpec[2]!.trim())).replace(/\/$/, "");
        if (dir.startsWith("../") || dir === "..") continue;
        cands = pkgs.filter((q) => q.dir === (dir === "" ? "." : dir));
        if (!cands.length) continue;
      } else if (ws || npmWorkspaces) {
        cands = pkgsByName.get(dep.name) ?? [];
        if (!cands.length) {
          if (ws) differs.push({ key: p.item ? pkgKey(p) : null, sentence: clip(`${fromTitle} uses ${dep.name} from the workspace, which no package in the repo is called.`, 300) });
          continue;
        }
      } else continue;
      if (cands.length > 1) {
        differs.push({ key: p.item ? pkgKey(p) : null, sentence: clip(`${fromTitle} uses ${dep.name}, which ${cands.length} packages in the repo are called, so Weemuu can't tell which one.`, 300) });
        continue;
      }
      const at = p.text.search(new RegExp(`"${dep.name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}"\\s*:`));
      uses.push({ from: p, to: cands[0]!, why: `${p.rel}:${at < 0 ? 1 : lineAt(p.text, at)}` });
    }
  }
  // A package with no scripts is a part too when a part uses it, and so is what it uses in turn.
  const used = new Set<Pkg>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const u of uses) {
      if ((u.from.item || used.has(u.from)) && !u.to.item && !used.has(u.to)) {
        used.add(u.to);
        grew = true;
      }
    }
  }
  for (const p of [...used].sort((a, b) => b.slot - a.slot)) {
    p.item = {
      key: pkgKey(p),
      kind: "package",
      title: clip(p.name ?? (p.dir === "." ? basename(root) : p.dir), 200),
      about: p.description,
      facts: [{ label: "Runs as", value: "Node package" }, { label: "File", value: p.rel }],
      links: [],
    };
    items.splice(p.slot, 0, p.item);
  }
  for (const u of uses) if (u.from.item && u.to.item) link(pkgKey(u.from), { to: pkgKey(u.to), how: "uses", why: u.why });

  // Where the web servers send traffic: the one part listening there, a compose service by
  // name, or a machine outside the repo; or a sentence when nothing, or more than one, could be it.
  for (const p of proxies) {
    const why = `${p.file}:${p.line}`;
    if (VARIABLE.test(p.to.host)) continue;
    if (LOCAL.has(p.to.host)) {
      if (p.to.port === null) continue;
      const there = [...(listeners.get(p.to.port) ?? [])].filter((k) => k !== p.key);
      if (there.length === 1) link(p.key, { to: there[0]!, how: "sends", why });
      else if (there.length > 1) {
        const parts = there.map((k) => items.find((i) => i.key === k)!);
        // Two parts with one name are told apart by their files.
        const titles = parts.map((i) => (parts.filter((x) => x.title === i.title).length > 1 ? `${i.title} (${i.facts.find((f) => f.label === "File")?.value ?? i.key})` : i.title));
        differs.push({ key: p.key, sentence: clip(`${p.file} sends ${p.site} to port ${p.to.port}, which ${both(titles)} listen on, so Weemuu can't tell which one gets it.`, 300) });
      } else if (!listening.has(p.to.port)) differs.push({ key: p.key, sentence: clip(`${p.file} sends ${p.site} to port ${p.to.port}, but nothing in the repo is set to listen there.`, 300) });
    } else if (!p.to.host.includes(".")) {
      const named = composeBy.get(p.to.host) ?? [];
      // Of services with the same name in several compose files, the one next to the config is meant.
      const near = named.length > 1 ? named.filter((n) => posix.dirname(n.file) === posix.dirname(p.file)) : named;
      if (near.length === 1) link(p.key, { to: near[0]!.key, how: "sends", why });
      else if (named.length > 1) differs.push({ key: p.key, sentence: clip(`${p.file} sends ${p.site} to ${p.to.host}, which ${named.length} compose files define, so Weemuu can't tell which one gets it.`, 300) });
      else if (composeNames.size) differs.push({ key: p.key, sentence: clip(`${p.file} sends ${p.site} to ${p.to.host}, which no compose file defines.`, 300) });
    } else {
      const name = p.to.port !== null ? `${p.to.host}:${p.to.port}` : p.to.host;
      link(p.key, { to: `outside:${name}`, how: "sends", why, outside: name });
    }
  }

  // How it is published, and a plain site's pages when nothing else here is a part (spaces/static-site.ts).
  const site = await readSite(all, (rel) => readInside(root, rel), { pages: items.length === 0, server: items.some((i) => i.kind === "service") });
  files.push(...site.files.filter((f) => !files.includes(f)));
  for (const it of site.items) {
    items.push({ ...it, links: [] });
    for (const l of it.links) link(it.key, l);
  }

  // The team's stack page (spaces/stack-doc.ts): each block is a part, by its own words; a block
  // named like a part read above adds its lines to that part. Its needs link to another block or
  // part by name, else to an outside stub.
  const stackText = all.includes(STACK_DOC) ? await readInside(root, STACK_DOC) : null;
  if (stackText !== null) {
    files.push(STACK_DOC);
    const doc = parseStackDoc(stackText);
    for (const p of doc.problems) differs.push({ key: null, sentence: p });
    const byName = (n: string) => items.find((i) => i.title.toLowerCase() === n.toLowerCase());
    const SHOWN: Record<StackKind, string> = { frontend: "Frontend", api: "API", machine: "Machine", worker: "Worker", data: "Data" };
    const keyOf = new Map<string, string>();
    for (const b of doc.blocks) {
      const facts: ArchFact[] = [{ label: "Kind", value: SHOWN[b.kind] }];
      if (b.runs) facts.push({ label: "Runs at", value: b.runs });
      if (b.deploy) facts.push({ label: "Deploy", value: b.deploy });
      if (b.config.length) facts.push({ label: "Settings", value: clip(`${list(b.config)} (names only)`, 200) });
      if (b.check) facts.push({ label: "Check", value: b.check });
      facts.push({ label: "File", value: `${STACK_DOC}:${b.line}` });
      const same = byName(b.name);
      if (same) {
        same.about ??= b.what;
        same.facts = [...facts.filter((f) => f.label !== "File"), ...same.facts.filter((f) => !facts.some((x) => x.label === f.label))].slice(0, 12);
        keyOf.set(b.name.toLowerCase(), same.key);
      } else {
        const key = `stack:${b.name.toLowerCase()}`;
        items.push({ key, kind: b.kind === "frontend" ? "site" : "service", title: b.name, about: b.what, facts, links: [] });
        keyOf.set(b.name.toLowerCase(), key);
      }
    }
    for (const b of doc.blocks) {
      const from = keyOf.get(b.name.toLowerCase())!;
      for (const n of b.needs) {
        const to = keyOf.get(n.toLowerCase()) ?? byName(n)?.key;
        const why = `${STACK_DOC}:${b.line}`;
        if (to && to !== from) link(from, { to, how: "needs", why });
        else if (!to) {
          const name = urlIn(n)?.replace(/^https?:\/\//i, "").replace(/\/$/, "") ?? n;
          link(from, { to: `outside:${name}`, how: "needs", why, outside: clip(name, 120) });
        }
      }
    }
  }

  const seen = new Set<string>();
  const unique = items.filter((i) => (seen.has(i.key) ? false : (seen.add(i.key), true)));
  const kept = unique.slice(0, LIMITS.items);
  const keys = new Set(kept.map((i) => i.key));
  const HOW: ArchHow[] = ["sends", "needs", "uses"];
  for (const it of kept) {
    // One link per other end and way; an end the item list lost to a limit isn't drawn.
    const byEnd = new Map<string, ArchLink>();
    for (const l of linksOf.get(it.key) ?? []) if ((l.outside || keys.has(l.to)) && !byEnd.has(`${l.how} ${l.to}`)) byEnd.set(`${l.how} ${l.to}`, { ...l, to: clip(l.to, 500), why: clip(l.why, 300) });
    it.links = [...byEnd.values()].sort((a, b) => HOW.indexOf(a.how) - HOW.indexOf(b.how) || Number(!!a.outside) - Number(!!b.outside) || a.to.localeCompare(b.to)).slice(0, LIMITS.links);
  }
  return {
    items: kept,
    differs: [...new Map(differs.map((d) => [d.sentence, d])).values()].slice(0, 20),
    files: files.sort(),
    partial: partial || unique.length > LIMITS.items,
    hosting: site.hosting,
    services: site.services,
  };
}

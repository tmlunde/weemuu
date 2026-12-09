// Static and git-deployed sites, read from the repo (spaces/architecture.ts calls it): where the
// site is published from (GitHub Pages, Vercel, Netlify, Cloudflare, Fly) and, for a plain site of
// HTML pages, its pages, what links them, and the outside services they send visitors to (table
// booking, online ordering, fonts, analytics).
//
// Like the rest of the architecture read, it reads files only: no git, no network, nothing run.
// Where nothing in the repo says how it is published, a CNAME file and no build step means GitHub
// Pages (every repo Weemuu reads is on GitHub), said as a guess, not a fact.
import { posix } from "node:path";
import { parseDocument } from "yaml";
import type { ArchFact, ArchItem, ArchLink } from "./architecture.ts";

export type HostKind = "github_pages" | "vercel" | "netlify" | "cloudflare" | "fly" | "amplify";
export const HOST_NAMES: Record<HostKind, string> = { github_pages: "GitHub Pages", vercel: "Vercel", netlify: "Netlify", cloudflare: "Cloudflare", fly: "Fly.io", amplify: "AWS Amplify" };

/** How the repo is published, as far as its files say. */
export interface Hosting {
  host: HostKind;
  name: string;
  /** The custom domain (CNAME), or null. */
  domain: string | null;
  /** The branch a deploy workflow publishes from, when one says; else null (the repo's default). */
  branch: string | null;
  /** The build it runs first, or null for none. */
  build: string | null;
  /** The files that say so. */
  from: string[];
  /** True when a deploy file names the host; false when Weemuu guessed it (CNAME and no build). */
  sure: boolean;
}

/** An outside service the pages depend on: its name as shown, and what it is for. */
export interface Outside {
  name: string;
  what: string;
}

export interface SiteRead {
  hosting: Hosting | null;
  services: Outside[];
  /** Page parts (only for a plain site: when the rest of the read found no part). */
  items: ArchItem[];
  /** The files read, relative to the repo. */
  files: string[];
}

export const SITE_LIMITS = { pages: 30, links: 20, services: 12, workflows: 20 } as const;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const HTML = /\.html?$/i;
const IMAGE = /\.(jpe?g|png|gif|webp|avif|svg|ico)$/i;
const DOMAIN = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
/** Hosts that are a profile or a page about the site, never a service it runs on. */
const NOT_A_SERVICE = /(^|\.)(facebook|instagram|twitter|x|linkedin|youtube|youtu|tiktok|pinterest|threads|snapchat|github|wikipedia|schema|w3|sitemaps|tripadvisor|google)\.(com|org|net|be)$/i;
/** Hosts with a known name and what they are for. */
const KNOWN: { re: RegExp; name: string; what: string }[] = [
  { re: /^fonts\.(googleapis|gstatic)\.com$/i, name: "Google Fonts", what: "fonts" },
  { re: /(^|\.)(googletagmanager|google-analytics)\.com$/i, name: "Google Analytics", what: "analytics" },
  { re: /(^|\.)plausible\.io$/i, name: "Plausible", what: "analytics" },
  { re: /(^|\.)use\.typekit\.net$/i, name: "Adobe Fonts", what: "fonts" },
  { re: /(^|\.)(js\.)?stripe\.com$/i, name: "Stripe", what: "payments" },
  { re: /(^|\.)(cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com)$/i, name: "", what: "scripts from a CDN" },
];

/** What an outside link is for, from its address. */
export function serviceWhat(host: string, path: string): string {
  const s = `${host}${path}`.toLowerCase();
  if (/book|reserv|table|bord/.test(s)) return "table booking";
  if (/order|takeaway|take-away|bestill|checkout|cart|shop/.test(s)) return "online ordering";
  if (/font/.test(s)) return "fonts";
  if (/analytic|gtag|tagmanager|matomo|umami/.test(s)) return "analytics";
  if (/pay|vipps|klarna/.test(s)) return "payments";
  if (/map/.test(s)) return "maps";
  if (/form/.test(s)) return "forms";
  return "an outside service";
}

/** The outside service an absolute URL is, or null when it is the site itself or not a service. */
export function outsideOf(url: string, own: readonly string[]): Outside | null {
  let u: URL;
  try {
    u = new URL(url.startsWith("//") ? `https:${url}` : url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase();
  const bare = host.replace(/^www\./, "");
  if (own.some((o) => o === bare)) return null;
  const known = KNOWN.find((k) => k.re.test(host));
  if (known) return { name: known.name || host, what: known.what };
  if (NOT_A_SERVICE.test(bare)) return null;
  return { name: host, what: serviceWhat(host, u.pathname) };
}

type Ref = { attr: string; value: string; at: number; tag: string };
/** The href, src and action values of a page, with where each is; script and style text skipped. */
function refs(html: string): Ref[] {
  const out: Ref[] = [];
  // Blank comments, scripts' and styles' bodies so their text can't pose as a link.
  const text = html.replace(/<!--[\s\S]*?-->|(<(script|style)\b[^>]*>)([\s\S]*?)(<\/\2>)/gi, (m, open?: string, _t?: string, body?: string, close?: string) => (open !== undefined ? `${open}${" ".repeat(body!.length)}${close}` : " ".repeat(m.length)));
  for (const t of text.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)>/gi)) {
    const tag = t[1]!.toLowerCase();
    for (const a of t[2]!.matchAll(/\b(href|src|action)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
      out.push({ attr: a[1]!.toLowerCase(), value: (a[3] ?? a[4] ?? a[5] ?? "").trim(), at: t.index + 1 + t[1]!.length + (a.index ?? 0), tag });
    }
  }
  return out;
}

const lineAt = (text: string, at: number) => {
  let n = 1;
  for (let i = 0; i < at && i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
};

/** A page's own title, plain. */
function titleOf(html: string): string | null {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const t = m?.[1]?.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
  return t ? clip(t, 200) : null;
}

type Read = (rel: string) => Promise<string | null>;

/** The deploy a workflow does, if any: the host, the branch it runs on, and the build it runs first. */
export function workflowDeploy(text: string): { host: HostKind; branch: string | null; build: string | null } | null {
  const t = text.toLowerCase();
  let host: HostKind | null = null;
  if (/actions\/deploy-pages|peaceiris\/actions-gh-pages|jamesives\/github-pages-deploy-action|actions\/upload-pages-artifact/.test(t)) host = "github_pages";
  else if (/amondnet\/vercel-action|\bvercel\b[^\n]*(deploy|--prod)/.test(t)) host = "vercel";
  else if (/nwtgck\/actions-netlify|netlify[^\n]*deploy/.test(t)) host = "netlify";
  else if (/cloudflare\/(wrangler-action|pages-action)|wrangler[^\n]*(deploy|publish)/.test(t)) host = "cloudflare";
  else if (/superfly\/flyctl-actions|flyctl[^\n]*deploy|\bfly deploy/.test(t)) host = "fly";
  if (!host) return null;
  let branch: string | null = null;
  let build: string | null = null;
  try {
    const doc = parseDocument(text, { prettyErrors: false }).toJS({ maxAliasCount: 20 }) as Record<string, unknown> | null;
    const on = (doc?.on ?? doc?.true) as Record<string, unknown> | undefined;
    const push = on && typeof on === "object" ? (on.push as { branches?: unknown } | undefined) : undefined;
    const b = push && typeof push === "object" && Array.isArray(push.branches) ? push.branches.find((x): x is string => typeof x === "string") : undefined;
    branch = b && /^[\w./-]{1,100}$/.test(b) ? b : null;
    const jobs = doc?.jobs && typeof doc.jobs === "object" ? Object.values(doc.jobs as Record<string, unknown>) : [];
    for (const j of jobs) {
      const steps = j && typeof j === "object" && Array.isArray((j as { steps?: unknown }).steps) ? ((j as { steps: unknown[] }).steps) : [];
      for (const st of steps) {
        const run = st && typeof st === "object" ? (st as { run?: unknown }).run : undefined;
        if (typeof run === "string" && !build) {
          const m = /\b((?:npm|pnpm|yarn|bun)\s+(?:run\s+)?build[^\n&|;]*|hugo\b[^\n&|;]*|jekyll\s+build[^\n&|;]*|mkdocs\s+build[^\n&|;]*|eleventy[^\n&|;]*)/.exec(run);
          if (m) build = clip(m[1]!.trim(), 120);
        }
      }
    }
  } catch {
    /* not YAML: the host stands, the rest unknown */
  }
  return { host, branch, build };
}

/**
 * Reads the repo's publishing files and, when `pages` is true (nothing else in the repo is a part),
 * its HTML pages. `all` is every file of the repo (relative, posix), `read` reads one.
 */
export async function readSite(all: readonly string[], read: Read, o: { pages: boolean; server: boolean }): Promise<SiteRead> {
  const files: string[] = [];
  const has = new Set(all);
  const got = async (rel: string) => {
    const t = await read(rel);
    if (t !== null) files.push(rel);
    return t;
  };

  // ---- how it is published ----
  const found: Hosting[] = [];
  const workflows = all.filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/i.test(f)).slice(0, SITE_LIMITS.workflows);
  for (const w of workflows) {
    const text = await got(w);
    const dep = text ? workflowDeploy(text) : null;
    if (dep) found.push({ host: dep.host, name: HOST_NAMES[dep.host], domain: null, branch: dep.branch, build: dep.build, from: [w], sure: true });
  }
  const file = (rel: string, host: HostKind) => {
    if (has.has(rel)) found.push({ host, name: HOST_NAMES[host], domain: null, branch: null, build: null, from: [rel], sure: true });
  };
  file("vercel.json", "vercel");
  file("netlify.toml", "netlify");
  for (const w of ["wrangler.toml", "wrangler.json", "wrangler.jsonc"]) file(w, "cloudflare");
  file("fly.toml", "fly");
  // AWS Amplify Hosting builds from amplify.yml (EAR-1, app.earnest.io): its build is the frontend's.
  file("amplify.yml", "amplify");
  if (has.has("amplify.yml")) {
    const t = await got("amplify.yml");
    const cmd = t ? /^\s*build:\s*\n\s*commands:\s*\n\s*-\s*["']?([^"'\n]{1,200})/m.exec(t)?.[1] : undefined;
    const a = found.find((f) => f.host === "amplify");
    if (a && cmd) a.build = clip(cmd.trim(), 120);
  }
  if (has.has("netlify.toml")) {
    const t = await got("netlify.toml");
    const cmd = t ? /^\s*command\s*=\s*["']([^"'\n]{1,200})["']/m.exec(t)?.[1] : undefined;
    const n = found.find((f) => f.host === "netlify");
    if (n && cmd) n.build = clip(cmd, 120);
  }

  // The custom domain: CNAME at the root, in docs/ or public/ (copied into the build).
  let domain: string | null = null;
  let cnameAt: string | null = null;
  for (const c of ["CNAME", "docs/CNAME", "public/CNAME", "static/CNAME"]) {
    if (!has.has(c)) continue;
    const first = (await got(c))?.split("\n")[0]?.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    if (first && DOMAIN.test(first)) {
      domain = first;
      cnameAt = c;
      break;
    }
  }
  // No deploy file says where: a CNAME and no build step (a package with a build script, a
  // compose file or a unit would be one) is GitHub Pages, every repo here being on GitHub.
  const pkgBuild = has.has("package.json") ? /"build"\s*:/.test((await got("package.json")) ?? "") : false;
  if (!found.length && cnameAt && !pkgBuild && !o.server) found.push({ host: "github_pages", name: HOST_NAMES.github_pages, domain: null, branch: null, build: null, from: [cnameAt], sure: false });
  // A GitHub Pages deploy with a CNAME: the domain is its address.
  const hosting = found[0] ? { ...found[0], from: [...new Set(found.filter((f) => f.host === found[0]!.host).flatMap((f) => f.from).concat(cnameAt && found[0].host === "github_pages" ? [cnameAt] : []))] } : null;
  if (hosting && domain) hosting.domain = domain;
  // The domain a sitemap or robots.txt names, when there is no CNAME.
  let own = domain ? [domain.replace(/^www\./, "")] : [];
  if (!own.length) {
    for (const f of ["sitemap.xml", "robots.txt"]) {
      if (!has.has(f)) continue;
      const t = await got(f);
      const m = t ? /https?:\/\/([a-z0-9.-]+)/i.exec(t) : null;
      if (m && DOMAIN.test(m[1]!)) {
        own = [m[1]!.toLowerCase().replace(/^www\./, "")];
        break;
      }
    }
  } else for (const f of ["sitemap.xml", "robots.txt"]) if (has.has(f)) files.push(f);

  // ---- the pages, for a plain site ----
  const items: ArchItem[] = [];
  const services = new Map<string, Outside>();
  if (o.pages) {
    const pages = all.filter((f) => HTML.test(f) && !/(^|\/)(node_modules|vendor|\.github)\//.test(f)).sort((a, b) => depth(a) - depth(b) || a.localeCompare(b)).slice(0, SITE_LIMITS.pages);
    const pageSet = new Set(pages);
    const runsAs = hosting?.name ?? "Static site";
    for (const rel of pages) {
      const html = await got(rel);
      if (html === null) continue;
      const key = `page:${rel}`;
      const links = new Map<string, ArchLink>();
      const images = new Set<string>();
      const outside = new Set<string>();
      for (const r of refs(html)) {
        const v = r.value;
        if (!v || v.startsWith("#") || /^(mailto|tel|sms|javascript|data):/i.test(v)) continue;
        const why = `${rel}:${lineAt(html, r.at)}`;
        if (/^(https?:)?\/\//i.test(v)) {
          const s = outsideOf(v, own);
          if (s) {
            services.set(s.name, services.get(s.name) ?? s);
            if (!links.has(`outside:${s.name}`)) links.set(`outside:${s.name}`, { to: `outside:${s.name}`, how: "sends", why, outside: s.name });
            outside.add(s.name);
            continue;
          }
          // The site's own address: a link to one of its pages.
          let path: string;
          try {
            path = new URL(v.startsWith("//") ? `https:${v}` : v).pathname;
          } catch {
            continue;
          }
          const to = pageFor(path.replace(/^\//, ""), "", pageSet);
          if (to && to !== rel && !links.has(`page:${to}`) && r.tag === "a") links.set(`page:${to}`, { to: `page:${to}`, how: "sends", why });
          continue;
        }
        const clean = v.split(/[?#]/)[0]!;
        if (IMAGE.test(clean)) {
          images.add(clean);
          continue;
        }
        const to = pageFor(clean, posix.dirname(rel), pageSet);
        if (to && to !== rel && !links.has(`page:${to}`)) links.set(`page:${to}`, { to: `page:${to}`, how: "sends", why });
      }
      const facts: ArchFact[] = [{ label: "Runs as", value: runsAs }];
      if (own[0]) facts.push({ label: "Address", value: clip(`https://${domain ?? own[0]}/${rel === "index.html" ? "" : rel.replace(/(^|\/)index\.html?$/i, "$1")}`, 200) });
      if (images.size) facts.push({ label: "Pictures", value: String(images.size) });
      if (outside.size) facts.push({ label: "Uses", value: clip([...outside].join(", "), 200) });
      facts.push({ label: "File", value: rel });
      items.push({ key, kind: "page", title: clip(rel, 200), about: titleOf(html), facts, links: [...links.values()].slice(0, SITE_LIMITS.links) });
    }
  }
  return { hosting, services: [...services.values()].slice(0, SITE_LIMITS.services), items, files: [...new Set(files)].sort() };
}

const depth = (p: string) => p.split("/").length;

/** The page a relative link opens: the file itself, or a folder's index.html. */
function pageFor(link: string, from: string, pages: ReadonlySet<string>): string | null {
  const p = posix.normalize(link.startsWith("/") ? link.slice(1) : posix.join(from === "." ? "" : from, link));
  if (p.startsWith("..")) return null;
  const cands = [p, p.replace(/\/$/, "") + "/index.html", `${p}.html`, p === "." || p === "" ? "index.html" : ""];
  return cands.find((c) => c && pages.has(c)) ?? null;
}

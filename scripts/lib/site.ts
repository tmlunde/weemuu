// weemuu.com (apps/site/public): the footer's links, kept in one place and written into every
// page by `pnpm site:footer`. Every link goes to a page that exists: the site, docs.weemuu.com
// or the repo. tests/site.test.ts checks each one.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export const SITE_DIR = "apps/site/public";
const DOCS = "https://docs.weemuu.com";
const REPO = "https://github.com/tmlunde/weemuu";

/** A link: `site` is a path on weemuu.com without the leading slash ("" is home). */
export type FootLink = { label: string; site?: string; href?: string };
export type FootColumn = { title: string; links: FootLink[] };

export const FOOTER: FootColumn[] = [
  {
    title: "Product",
    links: [
      { label: "Overview", site: "" },
      { label: "How it works", site: "#hire" },
      { label: "Your yes", site: "#safe" },
      { label: "Hire a Weemuu", href: `${DOCS}/how-to/hire/` },
      { label: "Needs you", href: `${DOCS}/how-to/answer-needs-you/` },
      { label: "Projects and access", href: `${DOCS}/how-to/access-levels/` },
      { label: "Servers", href: `${DOCS}/how-to/servers/` },
      { label: "Design library", href: `${DOCS}/how-to/design-library/` },
      { label: "Tools and programs", href: `${DOCS}/how-to/tools/` },
      { label: "Culture and numbers", href: `${DOCS}/how-to/culture/` },
    ],
  },
  {
    title: "Developers",
    links: [
      { label: "Documentation", href: `${DOCS}/` },
      { label: "Install", href: `${DOCS}/start/first-hour/` },
      { label: "Agent tools", href: `${DOCS}/reference/agent-tools/` },
      { label: "Settings", href: `${DOCS}/reference/settings/` },
      { label: "Glossary", href: `${DOCS}/reference/glossary/` },
      { label: "llms.txt", href: `${DOCS}/llms.txt` },
      { label: "GitHub", href: REPO },
      { label: "Contributing", href: `${REPO}/blob/main/CONTRIBUTING.md` },
      { label: "Licence", href: `${REPO}/blob/main/LICENSE.md` },
    ],
  },
  {
    title: "Resources",
    links: [
      { label: "Changelog", site: "changelog/" },
      { label: "Why not in a box", href: `${DOCS}/why/not-in-a-box/` },
      { label: "What it never does", href: `${DOCS}/why/never/` },
      { label: "Security", site: "security/" },
      { label: "Brand and trademarks", href: `${REPO}/blob/main/TRADEMARKS.md` },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "About", site: "about/" },
      { label: "Contact", href: "mailto:torleif@unheardheard.org" },
      { label: "Hosted weemuu", href: "mailto:torleif@unheardheard.org?subject=Hosted%20weemuu" },
      { label: "Terms", site: "terms/" },
      { label: "Privacy", site: "privacy/" },
    ],
  },
];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** The page's path on the site from its file: "index.html" → "", "about/index.html" → "about/". */
export const pagePath = (file: string) => file.replace(/index\.html$/, "");

/** The footer's link columns for one page. Home links to its own sections with "#…". */
export function footerNav(file: string): string {
  const here = pagePath(file);
  const up = here ? "../".repeat(here.split("/").filter(Boolean).length) : "";
  const cols = FOOTER.map((c) => {
    const items = c.links.map((l) => {
      const href = l.href ?? (l.site!.startsWith("#") ? (here ? `${up}${l.site}` : l.site!) : `${up}${l.site}` || (here ? up : "#top"));
      const current = l.site !== undefined && !l.site.startsWith("#") && l.site === here && here !== "" ? ' aria-current="page"' : "";
      return `<li><a href="${esc(href)}"${current}>${esc(l.label)}</a></li>`;
    });
    return `<div class="foot-col"><h2 class="foot-h">${esc(c.title)}</h2><ul>${items.join("")}</ul></div>`;
  });
  return `<nav class="foot-nav" aria-label="Footer">${cols.join("")}</nav>`;
}

const FOOT_NAV = /<nav (?:class="foot-nav" )?aria-label="Footer">[\s\S]*?<\/nav>/;

/** The page with its footer nav replaced by the one from FOOTER. */
export function withFooter(file: string, html: string): string {
  if (!FOOT_NAV.test(html)) throw new Error(`${file}: no <nav aria-label="Footer"> to replace`);
  return html.replace(FOOT_NAV, footerNav(file));
}

/** Every page of the site, as paths under SITE_DIR. */
export function sitePages(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const n of readdirSync(join(root, SITE_DIR, dir))) {
      const rel = dir ? `${dir}/${n}` : n;
      if (statSync(join(root, SITE_DIR, rel)).isDirectory()) walk(rel);
      else if (n === "index.html") out.push(rel);
    }
  };
  walk("");
  return out.sort();
}

/** Links in a page that point inside the site but to no file there (anchors checked on home). */
export function brokenSiteLinks(root: string, file: string): string[] {
  const html = readFileSync(join(root, SITE_DIR, file), "utf8");
  const base = pagePath(file);
  const bad: string[] = [];
  for (const m of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const raw = m[1]!;
    if (/^(https?:|mailto:|data:|#$)/.test(raw)) continue;
    const [path, hash] = raw.split("#") as [string, string | undefined];
    const resolved = new URL(path, `https://x/${base}`).pathname.slice(1);
    const target = !path ? file : resolved === "" || resolved.endsWith("/") ? `${resolved}index.html` : resolved;
    if (!existsSync(join(root, SITE_DIR, target))) {
      bad.push(`${raw} (no ${target})`);
      continue;
    }
    if (hash && target.endsWith(".html")) {
      const t = readFileSync(join(root, SITE_DIR, target), "utf8");
      if (!new RegExp(`id="${hash}"`).test(t)) bad.push(`${raw} (no id="${hash}" in ${target})`);
    }
  }
  return bad;
}

export const SITE_URL = "https://weemuu.com";

/** sitemap.xml for weemuu.com: every page, home first. Search engines read it from robots.txt. */
export function sitemapXml(pages: string[]): string {
  const urls = [...pages].sort((a, b) => (a === "index.html" ? -1 : b === "index.html" ? 1 : a.localeCompare(b)));
  const rows = urls.map((f) => `  <url><loc>${SITE_URL}/${pagePath(f)}</loc></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows}\n</urlset>\n`;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", mdash: "—", ndash: "–", hellip: "…", middot: "·", copy: "©" };
const decode = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => (e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENTITIES[e.toLowerCase()] ?? m)));

/** A page's <main> as plain Markdown, for AI agents (pnpm site:footer writes it beside the page as
 *  index.md, and the page links it as its text/markdown alternate). Headings, paragraphs, lists and
 *  links; what is only drawn (svg, the film, aria-hidden parts) is left out. */
export function pageMarkdown(file: string, html: string): string {
  const title = decode(/<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "");
  const url = `${SITE_URL}/${pagePath(file)}`;
  let m = /<main[^>]*>([\s\S]*?)<\/main>/.exec(html)?.[1] ?? "";
  m = m
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|svg|video|template|button)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<([a-z0-9]+)\b[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, text: string) => {
      const t = text.replace(/<[^>]+>/g, "").trim();
      if (!t) return "";
      const abs = /^(https?:|mailto:)/.test(href) ? href : href.startsWith("#") ? `${url}${href}` : new URL(href, url).href;
      return `[${t}](${abs})`;
    })
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_, c: string) => "`" + c.replace(/<[^>]+>/g, "").trim() + "`")
    .replace(/<h([1-4])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n: string, t: string) => `\n\n${"#".repeat(Number(n))} ${t.replace(/<[^>]+>/g, "").trim()}\n\n`)
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<(b|strong)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, _t: string, t: string) => `**${t.trim()}** `)
    .replace(/<\/(p|ul|ol|figure|blockquote|section|div|header)>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(span|em|i|small|a)>/gi, "")
    .replace(/<[^>]+>/g, " ");
  const body = decode(m)
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter((l) => l !== "-")
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\n\n(- )/g, "\n$1")
    .trim();
  return `<!-- ${url} as Markdown, written from the page by pnpm site:footer. -->\n# ${title}\n\n${body}\n`;
}

const MD_LINK = '<link rel="alternate" type="text/markdown" href="index.md">';
/** The page with its link to its Markdown copy, once, after the canonical link. */
/** Google Analytics after the visitor's OK: assets/analytics.js on every page (the privacy page's "Our websites"). */
export const ANALYTICS = '<script src="/assets/analytics.js" defer></script>';

/** The page with the analytics script at the end of its head, once. */
export function withAnalytics(html: string): string {
  if (html.includes(ANALYTICS)) return html;
  return html.replace("</head>", `${ANALYTICS}\n</head>`);
}

export function withMarkdownLink(html: string): string {
  if (html.includes(MD_LINK)) return html;
  return html.replace(/(<link rel="canonical"[^>]*>)/, `$1\n${MD_LINK}`);
}

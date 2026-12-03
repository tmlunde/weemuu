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

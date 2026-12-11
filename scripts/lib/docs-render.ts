// docs.weemuu.com's HTML: one layout for every page, the home page, and the Markdown renderer.
// Pure: strings in, strings out (scripts/docs.ts writes the files). The look is in
// apps/docs/theme/docs.css, on top of packages/ui's tokens.css.
import MarkdownIt from "markdown-it";
import { KIND_INFO, KINDS, REPO_URL, PAGES_DIR, SITE_URL, ofKind, slug, type Kind, type Page } from "./docs.ts";

export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export type Markdown = InstanceType<typeof MarkdownIt>;

export function markdown(): Markdown {
  const md = new MarkdownIt({ html: false, linkify: false, typographer: false });
  md.renderer.rules.heading_open = (tokens, i, opts, _env, self) => {
    const t = tokens[i]!;
    if (t.tag === "h2" || t.tag === "h3") t.attrSet("id", slug(tokens[i + 1]?.content ?? ""));
    return self.renderToken(tokens, i, opts);
  };
  // Wide tables and code scroll sideways on a phone; tabindex lets a keyboard scroll them too.
  md.renderer.rules.table_open = () => '<div class="d-table" tabindex="0" role="region" aria-label="Table"><table>\n';
  const fence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, i, opts, env, self) => fence(tokens, i, opts, env, self).replace("<pre>", '<pre tabindex="0">');
  md.renderer.rules.table_close = () => "</table></div>\n";
  const link = md.renderer.rules.link_open ?? ((tokens, i, opts, _env, self) => self.renderToken(tokens, i, opts));
  md.renderer.rules.link_open = (tokens, i, opts, env, self) => {
    const href = String(tokens[i]!.attrGet("href") ?? "");
    if (/^https?:/.test(href)) tokens[i]!.attrSet("rel", "noopener");
    return link(tokens, i, opts, env, self);
  };
  md.renderer.rules.image = (tokens, i) => {
    const t = tokens[i]!;
    const alt = t.children?.map((c) => c.content).join("") ?? "";
    const src = String(t.attrGet("src") ?? "");
    return `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy">`;
  };
  return md;
}

/** The h2 headings of a page's Markdown, for "On this page". */
export function headings(md: string): { id: string; text: string }[] {
  const out: { id: string; text: string }[] = [];
  const noCode = md.replace(/```[\s\S]*?```/g, "");
  for (const m of noCode.matchAll(/^## (.+)$/gm)) {
    const text = m[1]!.replace(/[`*_]/g, "").trim();
    out.push({ id: slug(text), text });
  }
  return out;
}

export type Site = { release: string; pages: Page[] };

const KIND_TAG: Record<Kind, string> = { tutorial: "Tutorial", "how-to": "How-to guide", why: "Why", reference: "Reference" };

function head(title: string, description: string, mdUrl: string, url: string): string {
  // The 404 page is no address of its own: search engines leave it out.
  const where = url === "/404/" ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${esc(SITE_URL + url)}">\n<meta property="og:url" content="${esc(SITE_URL + url)}">\n<meta property="og:title" content="${esc(title)}">\n<meta property="og:description" content="${esc(description)}">\n<meta property="og:type" content="website">`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${where}
<link rel="alternate" type="text/markdown" href="${esc(mdUrl)}">
<link rel="stylesheet" href="/theme/tokens.css">
<link rel="stylesheet" href="/theme/docs.css">
<script src="/theme/docs.js" defer></script>
<script src="/theme/analytics.js" defer></script>
</head>`;
}

function header(site: Site): string {
  return `<a class="d-skip" href="#main">Skip to the page</a>
<header class="d-header">
  <a class="d-logo" href="/">weemuu <span>docs</span></a>
  <div class="d-search" role="search">
    <label class="d-sr" for="d-q">Search the docs</label>
    <input id="d-q" type="search" placeholder="Search the docs" autocomplete="off" aria-controls="d-results" aria-describedby="d-search-hint">
    <span class="d-key" id="d-search-hint" aria-hidden="true">/</span>
    <div id="d-results" class="d-results" hidden></div>
  </div>
  <span class="d-release">Docs for ${esc(site.release)}</span>
</header>`;
}

function sidebar(site: Site, current: Page | null): string {
  const group = (label: string, list: Page[]) =>
    list.length === 0
      ? ""
      : `<div class="d-nav__group"><p class="d-nav__label">${esc(label)}</p><ul>${list
          .map((p) => `<li><a href="${p.url}"${p === current ? ' aria-current="page"' : ""}>${esc(p.front.title)}</a></li>`)
          .join("")}</ul></div>`;
  return `<nav class="d-nav" aria-label="Docs">
<details class="d-nav__fold" open><summary>All pages</summary>
${KINDS.map((k) => group(KIND_INFO[k].label, ofKind(site.pages, k))).join("\n")}
${group("For builders", ofKind(site.pages, "reference", true))}
</details>
</nav>`;
}

function footer(site: Site): string {
  return `<footer class="d-footer"><span>Docs for weemuu ${esc(site.release)}</span><a href="/llms.txt">llms.txt</a><a href="${REPO_URL}">weemuu on GitHub</a><a href="https://weemuu.com">weemuu.com</a></footer>`;
}

export function renderPage(site: Site, p: Page, md: Markdown): string {
  const kind = p.front.kind as Kind;
  const hs = headings(p.body);
  const source = p.front.generated ?? `${PAGES_DIR}/${p.file}`;
  const issue = `${REPO_URL}/issues/new?title=${encodeURIComponent(`Docs: ${p.front.title}`)}&body=${encodeURIComponent(`Page: https://docs.weemuu.com${p.url}\n\nWhat's wrong:\n`)}`;
  return `${head(`${p.front.title} · weemuu docs`, p.front.summary, p.mdUrl, p.url)}
<body>
${header(site)}
<div class="d-shell">
${sidebar(site, p)}
<main id="main" class="d-main">
<article class="d-article">
  ${kind ? `<p class="d-kind d-kind--${kind}"><span aria-hidden="true"></span>${esc(p.front.builders ? "Reference for builders" : KIND_TAG[kind])}</p>` : ""}
  <h1>${esc(p.front.title)}</h1>
  <p class="d-lead">${esc(p.front.summary)}</p>
  ${md.render(p.body)}
</article>
<aside class="d-aside" aria-label="About this page">
  ${hs.length > 1 ? `<div><p class="d-aside__label">On this page</p><ul>${hs.map((h) => `<li><a href="#${h.id}">${esc(h.text)}</a></li>`).join("")}</ul></div>` : ""}
  ${p.front.verified ? `<p class="d-verified">Clicked through on ${esc(p.front.verified)}</p>` : ""}
  ${p.front.generated ? `<p class="d-generated">Built from <code>${esc(p.front.generated)}</code>. Change it there.</p>` : ""}
  ${p.file === "404.md" ? "" : `<div class="d-actions">
    <button type="button" class="d-copy" data-md="${p.mdUrl}">Copy page as Markdown</button>
    <a href="${p.mdUrl}">This page as Markdown</a>
    ${p.front.generated ? "" : `<a href="${REPO_URL}/edit/main/${esc(source)}">Edit on GitHub</a>`}
    <a href="${esc(issue)}">Something wrong? Tell us</a>
  </div>`}
</aside>
</main>
</div>
${footer(site)}
</body>
</html>
`;
}

export function renderHome(site: Site, home: Page, md: Markdown): string {
  const start = ofKind(site.pages, "tutorial")[0];
  const door = (k: Kind, id: string, heading: string, max: number) => {
    const list = ofKind(site.pages, k);
    return `<section class="d-door d-door--${k}" aria-labelledby="door-${id}">
  <h2 id="door-${id}">${esc(heading)}</h2>
  <p>${esc(KIND_INFO[k].blurb)}</p>
  <ul>${list
    .slice(0, max)
    .map((p) => `<li><a href="${p.url}">${esc(p.front.title)}</a></li>`)
    .join("")}${list.length > max ? `<li><a class="d-more" href="#all-pages">All ${list.length} ${esc(KIND_INFO[k].label.toLowerCase())}</a></li>` : ""}</ul>
</section>`;
  };
  return `${head("weemuu docs", home.front.summary, home.mdUrl, home.url)}
<body class="d-home">
${header(site)}
<main id="main" class="d-homemain">
<section class="d-hero">
  <h1>${esc(home.front.title)}</h1>
  <div class="d-lead">${md.render(home.body)}</div>
</section>
${
  start
    ? `<section class="d-start" aria-labelledby="start-title">
  <div>
    <p class="d-kind d-kind--tutorial"><span aria-hidden="true"></span>Tutorial</p>
    <h2 id="start-title">${esc(start.front.title)}</h2>
    <p>${esc(start.front.summary)}</p>
  </div>
  <a class="d-start__go" href="${start.url}">Start here</a>
</section>`
    : ""
}
<div class="d-doors">
${door("tutorial", "learn", "Learn", 4)}
${door("how-to", "do", "Get something done", 6)}
${door("why", "why", "Understand why", 5)}
${door("reference", "look", "Look something up", 6)}
</div>
<section class="d-ai" aria-labelledby="ai-title">
  <h2 id="ai-title">For AI tools and agents</h2>
  <p>Every page is also plain Markdown. Point your assistant at the index and it fetches only what it needs.</p>
  <p><a class="d-code" href="/llms.txt">docs.weemuu.com/llms.txt</a></p>
</section>
${sidebar(site, null).replace('class="d-nav"', 'id="all-pages" class="d-nav d-nav--home"')}
</main>
${footer(site)}
</body>
</html>
`;
}

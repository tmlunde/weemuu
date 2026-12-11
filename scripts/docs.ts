// docs.weemuu.com from apps/docs (docs/plans/docs-site.md).
//   pnpm docs:build   checks every page, then writes the site to apps/docs/dist
//   pnpm docs         the same, served on http://127.0.0.1:4321 (DOCS_PORT), rebuilt when a page changes
// The site: one HTML page per Markdown page, the same page as .md beside it, llms.txt and
// llms-full.txt for AI readers, search.json for the search box. Nothing is fetched at build time.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { checkPages, llmsFull, llmsTxt, loadPages, pageMarkdown, PAGES_DIR, PUBLIC_DIR, ROBOTS, sitemapXml, type Page } from "./lib/docs.ts";
import { markdown, renderHome, renderPage, type Site } from "./lib/docs-render.ts";
import { ROOT } from "./lib/run.ts";

const DOCS = join(ROOT, "apps/docs");
export const OUT = join(DOCS, "dist");

/** The release these docs describe: apps/docs/release.txt, one line such as 0.2.0-rc.46. */
export function release(root = ROOT): string {
  return readFileSync(join(root, "apps/docs/release.txt"), "utf8").trim();
}

const FONTS: [string, string][] = [
  ["atkinson-hyperlegible-next", "atkinson-hyperlegible-next-latin-wght-normal.woff2"],
  ["atkinson-hyperlegible-next", "atkinson-hyperlegible-next-latin-ext-wght-normal.woff2"],
  ["atkinson-hyperlegible-mono", "atkinson-hyperlegible-mono-latin-wght-normal.woff2"],
  ["atkinson-hyperlegible-mono", "atkinson-hyperlegible-mono-latin-ext-wght-normal.woff2"],
];

/** Plain text of a page for the search index: Markdown marks taken out, first 4000 characters. */
function plain(p: Page): string {
  return p.body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_`|-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 4000);
}

export function build(out = OUT): { pages: number } {
  const pages = loadPages(ROOT);
  const problems = checkPages(pages, ROOT);
  if (problems.length) throw new Error(`The docs have ${problems.length} problem(s):\n${problems.map((p) => `  ${p}`).join("\n")}`);
  const site: Site = { release: release(), pages };
  const md = markdown();
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, "theme/fonts"), { recursive: true });
  cpSync(join(ROOT, "packages/ui/src/tokens.css"), join(out, "theme/tokens.css"));
  cpSync(join(DOCS, "theme"), join(out, "theme"), { recursive: true });
  for (const [pkg, file] of FONTS) cpSync(join(ROOT, "packages/ui/node_modules/@fontsource-variable", pkg, "files", file), join(out, "theme/fonts", file));
  // Google Analytics after the visitor's OK: the same script as weemuu.com's.
  cpSync(join(ROOT, "apps/site/public/assets/analytics.js"), join(out, "theme/analytics.js"));
  if (existsSync(join(ROOT, PUBLIC_DIR))) cpSync(join(ROOT, PUBLIC_DIR), out, { recursive: true });

  for (const p of pages) {
    const html = p.file === "index.md" ? renderHome(site, p, md) : renderPage(site, p, md);
    const dir = join(out, p.url);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "index.html"), html);
    mkdirSync(join(out, p.mdUrl, ".."), { recursive: true });
    writeFileSync(join(out, p.mdUrl), pageMarkdown(p));
  }
  writeFileSync(join(out, "llms.txt"), llmsTxt(pages));
  writeFileSync(join(out, "llms-full.txt"), llmsFull(pages));
  writeFileSync(join(out, "sitemap.xml"), sitemapXml(pages));
  writeFileSync(join(out, "robots.txt"), ROBOTS);
  const index = pages.filter((p) => p.file !== "index.md").map((p) => ({ url: p.url, title: p.front.title, kind: p.front.kind, summary: p.front.summary, text: plain(p) }));
  writeFileSync(join(out, "search.json"), JSON.stringify(index));
  writeFileSync(
    join(out, "404.html"),
    renderPage(site, { file: "404.md", url: "/404/", mdUrl: "/index.md", body: "Try the search above, or [go to the start](/).", front: { title: "No page here", summary: "This address has no page. It may have moved." } }, md),
  );
  return { pages: pages.length };
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".json": "application/json",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

/** Serves a built site folder the way the web server will: /x/ → /x/index.html, else 404.html. */
export function serve(dir: string, port: number): ReturnType<typeof createServer> {
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname)).replace(/^(\.\.[/\\])+/, "");
    let file = join(dir, path);
    if (path.endsWith("/")) file = join(file, "index.html");
    else if (!extname(path)) file = join(file, "index.html");
    const found = existsSync(file);
    res.writeHead(found ? 200 : 404, { "content-type": TYPES[extname(found ? file : ".html")] ?? "application/octet-stream" });
    res.end(readFileSync(found ? file : join(dir, "404.html")));
  });
  return server.listen(port, "127.0.0.1");
}

if (import.meta.main) {
  const mode = process.argv[2] ?? "build";
  const { pages } = build();
  console.log(`docs: ${pages} pages → ${OUT}`);
  if (mode === "serve") {
    const port = Number(process.env.DOCS_PORT ?? 4321);
    serve(OUT, port);
    console.log(`docs: http://127.0.0.1:${port}/ (rebuilds when apps/docs changes)`);
    let timer: NodeJS.Timeout | undefined;
    for (const d of [PAGES_DIR, "apps/docs/theme", PUBLIC_DIR]) {
      if (!existsSync(join(ROOT, d))) continue;
      watch(join(ROOT, d), { recursive: true }, () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          try {
            build();
            console.log("docs: rebuilt");
          } catch (e) {
            console.error((e as Error).message);
          }
        }, 150);
      });
    }
  }
}

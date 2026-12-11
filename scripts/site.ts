// pnpm site: weemuu.com from apps/site/public. "footer" writes the footer (scripts/lib/site.ts)
// into every page, each page's Markdown copy (index.md, linked from the page), and sitemap.xml; "serve" serves the folder on SITE_PORT (4331) to look at it locally.
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { ROOT } from "./lib/run.ts";
import { pageMarkdown, SITE_DIR, sitemapXml, sitePages, withAnalytics, withFooter, withMarkdownLink } from "./lib/site.ts";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".webp": "image/webp",
  ".png": "image/png", ".jpg": "image/jpeg", ".mp4": "video/mp4", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json", ".md": "text/markdown; charset=utf-8", ".ico": "image/x-icon",
};

export function writeFooters(): string[] {
  const changed: string[] = [];
  for (const f of sitePages(ROOT)) {
    const file = join(ROOT, SITE_DIR, f);
    const html = readFileSync(file, "utf8");
    const next = withAnalytics(withMarkdownLink(withFooter(f, html)));
    if (next !== html) {
      writeFileSync(file, next);
      changed.push(f);
    }
    const md = join(ROOT, SITE_DIR, f.replace(/\.html$/, ".md"));
    const text = pageMarkdown(f, next);
    if (!existsSync(md) || readFileSync(md, "utf8") !== text) {
      writeFileSync(md, text);
      changed.push(f.replace(/\.html$/, ".md"));
    }
  }
  const map = join(ROOT, SITE_DIR, "sitemap.xml");
  const xml = sitemapXml(sitePages(ROOT));
  if (!existsSync(map) || readFileSync(map, "utf8") !== xml) {
    writeFileSync(map, xml);
    changed.push("sitemap.xml");
  }
  return changed;
}

if (import.meta.main) {
  const mode = process.argv[2] ?? "serve";
  if (mode === "footer") {
    const changed = writeFooters();
    console.log(changed.length ? `site: wrote ${changed.join(", ")}` : "site: every footer is current");
  } else {
    const port = Number(process.env.SITE_PORT ?? 4331);
    createServer((req, res) => {
      const p = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
      let f = join(ROOT, SITE_DIR, p);
      if (existsSync(f) && statSync(f).isDirectory()) f = join(f, "index.html");
      if (!f.startsWith(join(ROOT, SITE_DIR)) || !existsSync(f)) {
        res.writeHead(404).end("no page");
        return;
      }
      res.writeHead(200, { "content-type": TYPES[extname(f)] ?? "application/octet-stream" });
      createReadStream(f).pipe(res);
    }).listen(port, "127.0.0.1", () => console.log(`site: http://127.0.0.1:${port}/`));
  }
}

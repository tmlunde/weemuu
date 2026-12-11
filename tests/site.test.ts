// weemuu.com (apps/site/public): every footer is the one in scripts/lib/site.ts, and every link
// goes somewhere real: a file of the site, a docs.weemuu.com page, or a file in this repo.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadPages } from "../scripts/lib/docs.ts";
import { ROOT } from "../scripts/lib/run.ts";
import { ANALYTICS, brokenSiteLinks, FOOTER, pageMarkdown, SITE_DIR, sitemapXml, sitePages, withFooter, withMarkdownLink } from "../scripts/lib/site.ts";

describe("weemuu.com", () => {
  const pages = sitePages(ROOT);

  it("has its pages", () => {
    expect(pages).toEqual(expect.arrayContaining(["index.html", "about/index.html", "terms/index.html", "privacy/index.html"]));
  });

  it("has the current footer on every page: after changing FOOTER, run pnpm site:footer", () => {
    for (const f of pages) {
      const html = readFileSync(join(ROOT, SITE_DIR, f), "utf8");
      expect(withFooter(f, html), f).toBe(html);
    }
  });

  it("has a current sitemap.xml, and robots.txt points to it", () => {
    expect(readFileSync(join(ROOT, SITE_DIR, "sitemap.xml"), "utf8")).toBe(sitemapXml(pages));
    expect(readFileSync(join(ROOT, SITE_DIR, "robots.txt"), "utf8")).toContain("Sitemap: https://weemuu.com/sitemap.xml");
  });

  it("gives every page a title, a description and its canonical address", () => {
    for (const f of pages) {
      const html = readFileSync(join(ROOT, SITE_DIR, f), "utf8");
      expect(html, f).toMatch(/<title>[^<]+<\/title>/);
      expect(html, f).toMatch(/<meta name="description" content="[^"]{50,}"/);
      expect(html, f).toContain(`<link rel="canonical" href="https://weemuu.com/${f.replace(/index\.html$/, "")}"`);
    }
  });

  it("has a current Markdown copy of every page, linked from it, for AI agents: run pnpm site:footer", () => {
    for (const f of pages) {
      const html = readFileSync(join(ROOT, SITE_DIR, f), "utf8");
      expect(withMarkdownLink(html), f).toBe(html);
      expect(readFileSync(join(ROOT, SITE_DIR, f.replace(/\.html$/, ".md")), "utf8"), f).toBe(pageMarkdown(f, html));
    }
    const home = pageMarkdown("index.html", readFileSync(join(ROOT, SITE_DIR, "index.html"), "utf8"));
    expect(home).toContain("# A software team of your own.");
    expect(home).not.toMatch(/<[a-z]/);
  });

  it("gives every picture an alt text, and an icon search engines show (48 px or more, and /favicon.ico)", () => {
    for (const f of pages) {
      const html = readFileSync(join(ROOT, SITE_DIR, f), "utf8");
      for (const img of html.match(/<img\b[^>]*>/g) ?? []) expect(img, f).toMatch(/\balt="[^"]+"/);
      expect(html, f).toMatch(/<link rel="icon" href="[^"]*favicon-48\.png" type="image\/png" sizes="48x48">/);
      expect(html, f).toContain('<link rel="icon" href="/favicon.ico"');
    }
    expect(existsSync(join(ROOT, SITE_DIR, "favicon.ico"))).toBe(true);
    for (const n of ["favicon-48.png", "favicon-192.png"]) expect(readFileSync(join(ROOT, SITE_DIR, "assets", n))).toEqual(readFileSync(join(ROOT, "apps/web/public", n)));
  });

  it("answers its questions on the page and in the structured data alike, and robots.txt says its Content-Signal", () => {
    const html = readFileSync(join(ROOT, SITE_DIR, "index.html"), "utf8");
    const shown = [...html.matchAll(/<h3 class="qa-q">([^<]+)<\/h3><p>([^<]+)<\/p>/g)].map((m) => [m[1], m[2]]);
    const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1]!) as { "@graph": { "@type": string; mainEntity?: { name: string; acceptedAnswer: { text: string } }[] }[] };
    const faq = ld["@graph"].find((x) => x["@type"] === "FAQPage")!;
    expect(shown.length).toBeGreaterThanOrEqual(4);
    expect(faq.mainEntity!.map((q) => [q.name, q.acceptedAnswer.text])).toEqual(shown);
    expect(readFileSync(join(ROOT, SITE_DIR, "robots.txt"), "utf8")).toMatch(/^Content-Signal: search=yes, ai-input=yes, ai-train=(yes|no)$/m);
  });

  it("loads Google Analytics only through assets/analytics.js, which waits for the visitor's OK", () => {
    for (const f of pages) {
      const html = readFileSync(join(ROOT, SITE_DIR, f), "utf8");
      expect(html.split(ANALYTICS).length, f).toBe(2);
      expect(html, f).not.toContain("googletagmanager");
    }
    const js = readFileSync(join(ROOT, SITE_DIR, "assets/analytics.js"), "utf8");
    expect(js).toMatch(/if \(said === "yes"\) load\(\);\s*else if \(said !== "no"\) ask\(\);/);
    expect(readFileSync(join(ROOT, SITE_DIR, "privacy/index.html"), "utf8")).toContain("Analytics: your choice");
    expect(js).toContain("Analytics: your choice");
  });

  it("links only to files the site has", () => {
    for (const f of pages) expect(brokenSiteLinks(ROOT, f), f).toEqual([]);
  });

  it("links only to docs pages and repo files that exist", () => {
    const docs = new Set(loadPages(ROOT).flatMap((p) => [p.url, p.mdUrl]));
    docs.add("/llms.txt");
    const hrefs = pages.flatMap((f) => [...readFileSync(join(ROOT, SITE_DIR, f), "utf8").matchAll(/href="([^"]+)"/g)].map((m) => m[1]!));
    for (const c of FOOTER) for (const l of c.links) if (l.href) hrefs.push(l.href);
    const missing = [
      ...hrefs.filter((h) => h.startsWith("https://docs.weemuu.com")).map((h) => h.replace("https://docs.weemuu.com", "").replace(/#.*$/, "")).filter((p) => !docs.has(p)),
      ...hrefs.filter((h) => h.startsWith("https://github.com/tmlunde/weemuu/blob/main/")).map((h) => h.replace("https://github.com/tmlunde/weemuu/blob/main/", "")).filter((p) => !existsSync(join(ROOT, p))),
    ];
    expect([...new Set(missing)]).toEqual([]);
  });
});

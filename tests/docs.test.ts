// docs.weemuu.com (docs/plans/docs-site.md): every page passes its checks, the generated
// reference is current, and the checks themselves catch what they should.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { generated } from "../scripts/docs-reference.ts";
import { checkPages, internalLinks, llmsTxt, loadPages, pagesCovering, parsePage, sitemapXml } from "../scripts/lib/docs.ts";
import { ROOT } from "../scripts/lib/run.ts";

describe("the docs", () => {
  const pages = loadPages(ROOT);

  it("has pages, and every one passes its checks", () => {
    expect(pages.length).toBeGreaterThan(5);
    expect(checkPages(pages, ROOT)).toEqual([]);
  });

  it("has a current generated reference: after changing its source, run pnpm docs:reference", () => {
    for (const [file, text] of Object.entries(generated())) expect(readFileSync(join(ROOT, file), "utf8"), file).toBe(text);
  });

  it("lists every page in sitemap.xml", () => {
    const xml = sitemapXml(pages);
    for (const p of pages) expect(xml).toContain(`<loc>https://docs.weemuu.com${p.url}</loc>`);
  });

  it("lists every page in llms.txt", () => {
    const txt = llmsTxt(pages);
    for (const p of pages.filter((p) => p.file !== "index.md")) expect(txt).toContain(`${p.mdUrl})`);
  });
});

describe("the checks", () => {
  const page = (file: string, front: string, body = "Text.") => parsePage(file, `---\n${front}\n---\n${body}\n`);
  const ok = "title: T\nsummary: S.\nkind: how-to\nverified: 0.2.0-rc.46\ncovers:\n  - package.json";

  it("passes a good page", () => {
    expect(checkPages([page("how-to/a.md", ok)], ROOT)).toEqual([]);
  });

  it("refuses a page in the wrong folder, without covers or without verified", () => {
    expect(checkPages([page("why/a.md", ok)], ROOT).join()).toContain("belongs in how-to/");
    expect(checkPages([page("how-to/a.md", "title: T\nsummary: S.\nkind: how-to\nverified: 0.2.0-rc.46")], ROOT).join()).toContain("needs covers");
    expect(checkPages([page("how-to/a.md", "title: T\nsummary: S.\nkind: how-to\ncovers:\n  - package.json")], ROOT).join()).toContain("needs verified");
    expect(checkPages([page("how-to/a.md", ok.replace("package.json", "no/such/file.ts"))], ROOT).join()).toContain("doesn't exist");
  });

  it("refuses a link to no page", () => {
    expect(checkPages([page("how-to/a.md", ok, "See [x](/how-to/nothing/).")], ROOT).join()).toContain("which is no page");
    expect(checkPages([page("how-to/a.md", ok, "See [x](/how-to/a/#steps).")], ROOT)).toEqual([]);
  });

  it("refuses what a public page must not hold", () => {
    const leak = (body: string) => checkPages([page("how-to/a.md", ok, body)], ROOT).join();
    expect(leak("Connect to 10.20.30.40 first.")).toContain("an IP address");
    expect(leak("Mail someone@company.no.")).toContain("an email address");
    expect(leak("It lives in /Users/someone/app.")).toContain("a home-folder path");
    expect(leak("Version 0.2.0-rc.46, see owner@example.com, run in /srv/app.")).toBe("");
  });

  it("ignores links inside code", () => {
    expect(internalLinks("`[x](/nowhere/)` and ```\n[y](/nor/)\n``` but [z](/here/)")).toEqual(["/here/"]);
  });

  it("finds the pages a change touches, by file or by folder", () => {
    const a = page("how-to/a.md", "title: A\nsummary: S.\ncovers:\n  - apps/web/src/queue.ts");
    const b = page("why/b.md", "title: B\nsummary: S.\ncovers:\n  - apps/crew-server/src/lean");
    expect(pagesCovering([a, b], ["apps/web/src/queue.ts"]).map((p) => p.front.title)).toEqual(["A"]);
    expect(pagesCovering([a, b], ["apps/crew-server/src/lean/gate.ts"]).map((p) => p.front.title)).toEqual(["B"]);
    expect(pagesCovering([a, b], ["apps/crew-server/src/leaner.ts"])).toEqual([]);
  });
});

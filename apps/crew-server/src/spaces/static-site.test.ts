// Static and git-deployed sites (spaces/static-site.ts), on a made-up restaurant site, "Ember
// Grill", shaped like a real one: two HTML pages, pictures, a CNAME, robots and a sitemap, and
// links out to a table-booking and an online-ordering service. No build, no server.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { shortTempDir } from "../test-helpers.ts";
import { scanRepo } from "./architecture.ts";
import { outsideOf, serviceWhat, workflowDeploy } from "./static-site.ts";

let root = "";
const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};
beforeEach(() => {
  root = shortTempDir("crew-site-");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const HEAD = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:wght@300&display=swap" rel="stylesheet"><link rel="icon" href="favicon.jpg">`;
const INDEX = `<!doctype html><html><head><title>Ember Grill · Open fire, small plates</title>${HEAD}
<meta property="og:image" content="https://grill.example.com/hero.jpg">
<style>.hero{background-image:url("hero.jpg")} a[href="https://evil.example.org"]{}</style>
<script type="application/ld+json">{"hasMenu": "https://grill.example.com/menu.html", "url": "https://tracker.example.org/x"}</script></head>
<body><nav><a href="#visit">Visit</a> <a href="https://tables.example.com/ember/book">Book a table</a> <a href="https://order.example.com/v2/ember">Takeaway</a></nav>
<img src="hero.jpg" alt=""><img src="chef.jpg" alt="">
<a href="tel:+4700000000">Call</a> <a href="mailto:hi@example.com">Mail</a> <a href="https://www.instagram.com/embergrill">Instagram</a>
<!-- <a href="https://old.example.net/menu">old</a> -->
</body></html>`;
const MENU = `<!doctype html><html><head><title>Menu · Ember Grill</title>${HEAD}</head>
<body><a href="index.html">Home</a> <a href="https://grill.example.com/menu.html">This page</a>
<a href="https://tables.example.com/ember/book">Book</a> <a href="https://order.example.com/v2/ember">Order</a></body></html>`;

function emberGrill() {
  put("index.html", INDEX);
  put("menu.html", MENU);
  put("CNAME", "grill.example.com\n");
  put("robots.txt", "User-agent: *\nAllow: /\nSitemap: https://grill.example.com/sitemap.xml\n");
  put("sitemap.xml", `<?xml version="1.0"?><urlset><url><loc>https://grill.example.com/</loc></url><url><loc>https://grill.example.com/menu.html</loc></url></urlset>`);
  put("llms.txt", "# Ember Grill\n");
  for (const f of ["hero.jpg", "chef.jpg", "favicon.jpg"]) put(f, "not really a picture");
}

describe("a plain static site", () => {
  it("reads GitHub Pages at the CNAME's domain, the two pages, the link between them, and the outside services", async () => {
    emberGrill();
    const sc = await scanRepo(root);
    expect(sc.hosting).toEqual({ host: "github_pages", name: "GitHub Pages", domain: "grill.example.com", branch: null, build: null, from: ["CNAME"], sure: false });
    expect(sc.items.map((i) => [i.key, i.kind, i.title, i.about])).toEqual([
      ["page:index.html", "page", "index.html", "Ember Grill · Open fire, small plates"],
      ["page:menu.html", "page", "menu.html", "Menu · Ember Grill"],
    ]);
    const index = sc.items[0]!;
    const menu = sc.items[1]!;
    expect(index.facts).toEqual([
      { label: "Runs as", value: "GitHub Pages" },
      { label: "Address", value: "https://grill.example.com/" },
      { label: "Pictures", value: "3" },
      { label: "Uses", value: "Google Fonts, tables.example.com, order.example.com" },
      { label: "File", value: "index.html" },
    ]);
    // Outside ends: fonts, booking, ordering; never the site itself, tel:, mailto:, a profile, a comment or a script's text.
    expect(index.links.map((l) => l.to)).toEqual(["outside:Google Fonts", "outside:order.example.com", "outside:tables.example.com"]);
    expect(menu.links.map((l) => l.to)).toEqual(["page:index.html", "outside:Google Fonts", "outside:order.example.com", "outside:tables.example.com"]);
    expect(menu.links[0]).toMatchObject({ how: "sends", why: "menu.html:3" });
    expect(sc.services).toEqual([
      { name: "Google Fonts", what: "fonts" },
      { name: "tables.example.com", what: "table booking" },
      { name: "order.example.com", what: "online ordering" },
    ]);
    expect(sc.files).toEqual(["CNAME", "index.html", "menu.html", "robots.txt", "sitemap.xml"]);
    expect(sc.differs).toEqual([]);
  });

  it("is sure when a workflow deploys it, with its branch and build", async () => {
    emberGrill();
    put(".github/workflows/pages.yml", `on:\n  push:\n    branches: [live]\njobs:\n  deploy:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm ci && npm run build\n      - uses: actions/upload-pages-artifact@v3\n      - uses: actions/deploy-pages@v4\n`);
    const sc = await scanRepo(root);
    expect(sc.hosting).toMatchObject({ host: "github_pages", branch: "live", build: "npm run build", sure: true, domain: "grill.example.com", from: [".github/workflows/pages.yml", "CNAME"] });
  });

  it("names Vercel, Netlify, Cloudflare and Fly from their files", async () => {
    put("index.html", "<title>x</title>");
    put("netlify.toml", '[build]\n  command = "hugo --minify"\n  publish = "public"\n');
    expect((await scanRepo(root)).hosting).toMatchObject({ host: "netlify", name: "Netlify", build: "hugo --minify", sure: true });
    rmSync(join(root, "netlify.toml"));
    put("amplify.yml", "version: 1\nfrontend:\n  phases:\n    preBuild:\n      commands:\n        - npm ci\n    build:\n      commands:\n        - npm run build\n  artifacts:\n    baseDirectory: dist\n");
    expect((await scanRepo(root)).hosting).toMatchObject({ host: "amplify", name: "AWS Amplify", build: "npm run build", sure: true });
    rmSync(join(root, "amplify.yml"));
    put("vercel.json", "{}");
    expect((await scanRepo(root)).hosting?.name).toBe("Vercel");
    rmSync(join(root, "vercel.json"));
    put("wrangler.toml", 'name = "x"');
    expect((await scanRepo(root)).hosting?.name).toBe("Cloudflare");
    rmSync(join(root, "wrangler.toml"));
    put("fly.toml", 'app = "x"');
    expect((await scanRepo(root)).hosting?.name).toBe("Fly.io");
  });

  it("guesses nothing without a CNAME or deploy file, and reads no pages beside real parts", async () => {
    put("index.html", '<title>x</title><a href="https://order.example.com/">o</a>');
    const bare = await scanRepo(root);
    expect(bare.hosting).toBeNull();
    expect(bare.items.map((i) => i.key)).toEqual(["page:index.html"]);
    expect(bare.items[0]!.facts[0]).toEqual({ label: "Runs as", value: "Static site" });
    // A repo with a compose file: its pages are a server's business, and a CNAME guesses nothing.
    put("CNAME", "grill.example.com");
    put("compose.yml", "services:\n  web:\n    image: nginx\n");
    const served = await scanRepo(root);
    expect(served.hosting).toBeNull();
    expect(served.items.map((i) => i.kind)).toEqual(["service"]);
  });
});

describe("its pieces", () => {
  it("tells a service from the site itself and from a profile", () => {
    expect(outsideOf("https://www.grill.example.com/menu.html", ["grill.example.com"])).toBeNull();
    expect(outsideOf("https://www.facebook.com/x", [])).toBeNull();
    expect(outsideOf("//fonts.gstatic.com", [])).toEqual({ name: "Google Fonts", what: "fonts" });
    expect(outsideOf("https://www.googletagmanager.com/gtag/js?id=G-1", [])).toEqual({ name: "Google Analytics", what: "analytics" });
    expect(outsideOf("ftp://files.example.com/x", [])).toBeNull();
    expect(serviceWhat("shop.example.com", "/")).toBe("online ordering");
    expect(serviceWhat("api.example.com", "/v1")).toBe("an outside service");
  });

  it("reads no deploy from a plain CI workflow", () => {
    expect(workflowDeploy("on: push\njobs:\n  test:\n    steps:\n      - run: npm test\n")).toBeNull();
    expect(workflowDeploy("jobs:\n  d:\n    steps:\n      - uses: superfly/flyctl-actions/setup-flyctl@master\n      - run: flyctl deploy --remote-only\n")).toMatchObject({ host: "fly" });
  });
});

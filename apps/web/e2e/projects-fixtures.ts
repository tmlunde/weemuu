// Fake crew-server replies for the project spaces pages, shared by the e2e tests.
export const ingrid = { id: "des1", name: "Ingrid", role: "Designer" };
export const havard = { id: "mod1", name: "Håvard", role: "Modeller" };
export const sol = { id: "lead1", name: "Sol", role: "Tech Lead" };
const recent = new Date(Date.now() - 20 * 60_000).toISOString();

const view = (kind: string, over: Record<string, unknown> = {}) => ({
  kind,
  keeper: kind === "designs" ? ingrid : sol,
  counts: { real: 2, progress: 2, retired: 1 },
  summary: "5 items, 2 in progress",
  differs: 0,
  waiting: 0,
  checkedAt: recent,
  refreshing: false,
  ...over,
});

export const LIST = {
  brands: [
    {
      id: "photon",
      name: "Photon",
      shared: "the Photon design system, logo and voice",
      projects: [
        { id: "photon-map", name: "Photon Map", about: "Vessels, farms and harbours on one map", brandId: "photon", paperclipProjectId: null, team: [ingrid, sol], views: [view("designs", { waiting: 1 }), view("architecture")], now: "Draw the harbour panel" },
        { id: "evil", name: "<img src=x onerror=alert(1)> Scan", about: null, brandId: "photon", paperclipProjectId: null, team: [], views: [], now: null },
      ],
    },
  ],
  projects: [{ id: "crew", name: "Weemuu", about: "This app", brandId: null, paperclipProjectId: null, team: [sol], views: [view("architecture", { differs: 1 })], now: null }],
};

const item = (id: string, over: Record<string, unknown>) => ({
  id,
  state: "real",
  kind: "prototype",
  title: id,
  about: null,
  from: "project",
  by: ingrid,
  createdAt: "2026-11-01T12:00:00.000Z",
  updatedAt: "2026-11-12T12:00:00.000Z",
  approvedAt: null,
  url: null,
  tasks: [],
  replaces: null,
  replacedBy: null,
  waitingForYou: false,
  facts: [],
  versions: [],
  ...over,
});

export const DESIGNS = {
  project: { id: "photon-map", name: "Photon Map", brand: { id: "photon", name: "Photon" } },
  kind: "designs",
  keeper: ingrid,
  checkedAt: recent,
  refreshing: false,
  otherViews: ["architecture"],
  items: [
    item("deep", { kind: "colour", section: "colour", title: "Deep sea", from: "brand", approvedAt: "2026-11-02T12:00:00.000Z", facts: [{ label: "Value", value: "#0B3D5C" }, { label: "Lives in", value: "photon-scan:design/brand/colours.json" }] }),
    item("night", { state: "progress", kind: "colour", section: "colour", title: "Sea at night", overrides: "deep", about: "Replaces Deep sea when the map is in night mode.", tasks: [{ id: "t4", title: "Night mode for the map" }], facts: [{ label: "Value", value: "#082A3F" }, { label: "Lives in", value: "photon-map:design/colours.json" }] }),
    item("fjord", { kind: "colour", section: "colour", title: "Fjord", from: "brand", facts: [{ label: "Value", value: "#1F6E8C" }, { label: "Lives in", value: "photon-scan:design/brand/colours.json" }] }),
    item("ink", { kind: "colour", section: "colour", title: "Ink", from: "brand", facts: [{ label: "Value", value: "#10212B" }, { label: "Lives in", value: "photon-scan:design/brand/colours.json" }] }),
    item("harbour-c", { kind: "colour", section: "colour", title: "Harbour", facts: [{ label: "Value", value: "#6B4E16" }] }),
    item("display", { kind: "type", section: "type", title: "Display", from: "brand", unknown: ["Font"], facts: [{ label: "Weight", value: "700" }, { label: "Sizes", value: "28 and 24" }] }),
    item("button", { kind: "component", section: "components", title: "Button", from: "brand", facts: [{ label: "States", value: "Default, Hover, Focus, Disabled" }, { label: "Import", value: "import { Button } from '@photon/ui'" }] }),
    item("harbour", { state: "progress", kind: "screen", section: "screens", title: "Harbour detail panel", about: "<b>Drawing</b> this now." }),
    item("mobile", { state: "progress", kind: "exploration", title: "Map on a phone, 3 ideas", waitingForYou: true, url: "javascript:alert(1)" }),
    item("v2", { state: "retired", kind: "screen", title: "Map prototype v2" }),
  ],
  differs: [{ id: "f1", itemId: "harbour", sentence: "The harbour panel in the app has no tide row; the design has one.", raisedAt: recent }],
  access: "read",
};

const svc = (id: string, title: string, runsAs: string, facts: { label: string; value: string }[] = [], over: Record<string, unknown> = {}) =>
  item(id, { kind: "service", title, by: null, fromRepo: true, facts: [{ label: "Runs as", value: runsAs }, ...facts], ...over });

const to = (id: string, name: string, how: "needs" | "sends" | "uses", why: string) => ({ to: id, name, how, why, outside: false });
const outside = (name: string, how: "needs" | "sends" | "uses", why: string) => ({ to: null, name, how, why, outside: true });

export const ARCHITECTURE = {
  project: { id: "photon-scan", name: "Photon Scan", brand: { id: "photon", name: "Photon" } },
  kind: "architecture",
  keeper: sol,
  checkedAt: recent,
  refreshing: false,
  otherViews: ["data"],
  items: [
    svc("caddy", "caddy", "Docker, receiver stack", [{ label: "Image", value: "caddy:2.8" }, { label: "Ports", value: "80→80, 443→443" }, { label: "File", value: "deploy/compose.yml" }], { links: [to("event", "event", "needs", "deploy/compose.yml:7")] }),
    svc("event", "event", "Docker, receiver stack", [{ label: "Built from", value: "./event" }, { label: "Needs", value: "postgres, queue" }, { label: "Settings", value: "DATABASE_URL, LOG_LEVEL (names only)" }], { about: "Stores incoming clips" }),
    svc("site", "catalog-api", "systemd", [{ label: "Program", value: "node dist/main.js" }, { label: "User", value: "photon" }], { links: [outside("postgresql", "needs", "ops/systemd/catalog-api.service:3")] }),
    svc("map-conf", "map.photon.example", "nginx", [{ label: "Listens", value: "80" }, { label: "Sends", value: "/api/ → http://127.0.0.1:8090" }], { kind: "site" }),
    svc("map-ssl", "map.photon.example", "nginx", [{ label: "Listens", value: "443 ssl" }, { label: "Sends", value: "/ → http://…@127.0.0.1:8091" }], {
      kind: "site",
      links: [to("site", "catalog-api", "sends", "ops/nginx/map.conf:12"), outside("tiles.example.org", "sends", "ops/nginx/map.conf:14")],
    }),
    svc("web", "<img src=x onerror=alert(1)> web", "Node package", [{ label: "Scripts", value: "build, dev, test" }], { kind: "package" }),
    // A part gone from the repo draws nothing, even if a stale link is left on it.
    svc("old", "analyzer", "Docker, receiver stack", [], { state: "retired", links: [to("caddy", "caddy", "needs", "deploy/compose.yml:3")] }),
  ],
  differs: [
    { id: "f1", itemId: "event", sentence: "event needs queue, which deploy/compose.yml doesn't define.", raisedAt: recent, source: "repo" },
    { id: "f2", itemId: null, sentence: "ops/nginx/map.conf sends map.photon.example to port 8090, but nothing in the repo is set to listen there.", raisedAt: recent, source: "repo" },
  ],
  sources: { files: ["deploy/compose.yml", "ops/nginx/map.conf", "ops/systemd/catalog-api.service"], partial: false },
  access: "read",
  // Where it runs (lean made-of.ts whereItRuns): no server checked yet, so every part is "Not checked".
  runs: {
    projectId: "photon-scan",
    checkedAt: null,
    parts: [
      { name: "caddy", fromRepo: true, server: null, service: null, state: "unknown", deploy: null, issue: null, declaredIn: "deploy/compose.yml" },
      { name: "event", fromRepo: true, server: null, service: null, state: "unknown", deploy: null, issue: null, declaredIn: "deploy/compose.yml" },
    ],
    servers: [],
  },
};

/** Where it runs once photon01 was checked: one part runs there, one runs but isn't in the repo, one runs nowhere. */
export const RUNS = {
  projectId: "photon-scan",
  checkedAt: recent,
  parts: [
    { name: "caddy", fromRepo: true, server: { id: "s1", label: "photon01" }, service: "receiver-caddy-1", state: "running", deploy: { path: "/srv/receiver", commit: "abcdef1234567", behindMain: 0 }, issue: null, declaredIn: "deploy/compose.yml" },
    { name: "analyzer", fromRepo: false, server: { id: "s1", label: "photon01" }, service: "analyzer", state: "running", deploy: null, issue: "not_in_repo", declaredIn: null },
    { name: "event", fromRepo: true, server: null, service: null, state: "unknown", deploy: null, issue: "missing", declaredIn: "deploy/compose.yml" },
  ],
  servers: [{ id: "s1", label: "photon01", checkedAt: recent }],
};

export const DATA = {
  project: { id: "print-shop", name: "Print shop", brand: { id: "photon", name: "Photon" } },
  kind: "data",
  keeper: havard,
  checkedAt: recent,
  refreshing: false,
  otherViews: ["architecture"],
  items: [
    item("counts", { kind: "source", title: "Weekly lens counts", about: "Usually arrives Tuesday night; this week's hasn't.", by: havard, facts: [{ label: "Becomes", value: "Lens per site, by week" }, { label: "Used by", value: "Lens model" }, { label: "Fresh", value: "Late 2 days" }] }),
    item("temp", { kind: "source", title: "Sea temperature", by: havard, facts: [{ label: "Becomes", value: "Daily temperature per site" }, { label: "Used by", value: "Lens model, drift model" }, { label: "Fresh", value: "Today 05:40" }, { label: "Fetched on", value: "earnest01" }] }),
    item("model", { kind: "model", title: "Lens model v0.4", by: havard, facts: [{ label: "Becomes", value: "Risk per site, next 2 weeks" }, { label: "Used by", value: "load-model-api" }, { label: "Fresh", value: "Today 06:20" }] }),
  ],
  differs: [{ id: "d1", itemId: "counts", sentence: "The model is running on last week's counts.", raisedAt: recent, source: "keeper" }],
  access: "read",
};

/**
 * A plain static site published by GitHub Pages (crew-server spaces/static-site.ts): "Ember Grill",
 * two pages, a CNAME and two outside services, no server. Its note and explanation come per test.
 */
export const EMBER = {
  project: { id: "ember-grill", name: "Ember Grill", brand: null },
  kind: "architecture",
  keeper: null,
  checkedAt: recent,
  refreshing: false,
  otherViews: ["designs"],
  items: [
    svc("index", "index.html", "GitHub Pages", [{ label: "Address", value: "https://grill.example.com/" }, { label: "Pictures", value: "9" }, { label: "Uses", value: "Google Fonts, tables.example.com, order.example.com" }, { label: "File", value: "index.html" }], {
      kind: "page",
      about: "Ember Grill · Open fire, small plates",
      links: [outside("Google Fonts", "sends", "index.html:9"), outside("order.example.com", "sends", "index.html:40"), outside("tables.example.com", "sends", "index.html:39")],
    }),
    svc("menu", "menu.html", "GitHub Pages", [{ label: "Address", value: "https://grill.example.com/menu.html" }, { label: "File", value: "menu.html" }], {
      kind: "page",
      about: "Menu · Ember Grill",
      links: [to("index", "index.html", "sends", "menu.html:3"), outside("tables.example.com", "sends", "menu.html:4")],
    }),
  ],
  differs: [],
  sources: { files: ["CNAME", "index.html", "menu.html", "robots.txt", "sitemap.xml"], partial: false },
  access: "read",
  runs: { projectId: "ember-grill", checkedAt: null, parts: [], servers: [] },
  site: {
    hosting: { host: "github_pages", name: "GitHub Pages", domain: "grill.example.com", branch: "main", build: null, from: ["CNAME"], sure: false },
    services: [{ name: "Google Fonts", what: "fonts" }, { name: "tables.example.com", what: "table booking" }, { name: "order.example.com", what: "online ordering" }],
  },
  note: { text: null, at: null, explained: null, explaining: false, who: sol },
};

/** The keeper's explanation of the owner's note "GitHub Pages" (lean/architecture-note.ts). */
export const EMBER_EXPLAINED = {
  text: "Ember Grill is a static site served by GitHub Pages at grill.example.com, published from main. Bookings and takeaway go to two outside services.",
  parts: [{ name: "index.html", what: "the front page" }, { name: "menu.html", what: "the menu" }],
  links: [{ from: "index.html", to: "tables.example.com", what: "table bookings" }],
  runs: { where: "GitHub Pages → grill.example.com (from main)", needsServer: false },
  questions: ["Who else may push to main?"],
  by: sol,
  note: "GitHub Pages",
  at: recent,
  runId: "run1",
  fallback: null,
};

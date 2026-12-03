// Servers and What runs where, at phone and desktop sizes, with crew-server faked in the
// browser. No real server is ever reached: every check here is a fake answer.
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { shellBody } from "./shell-fixtures.ts";

const AT = new Date(Date.now() - 2 * 3600_000).toISOString();
const base = { kind: "server", provider: "ssh", roles: [], statusReason: null, readable: true, testedAt: AT, lastUsedAt: null, createdAt: AT, updatedAt: AT, secretHint: null };
const conn = (id: string, label: string, host: string, config: Record<string, unknown> = {}) => ({ ...base, id, label, status: "ok", config: { host, user: "weemuu", port: 22, access: "read_only", flags: {}, ...config } });
const S1 = "aaaaaaaa-1111-4111-8111-111111111111";
const S2 = "bbbbbbbb-2222-4222-8222-222222222222";
const S3 = "cccccccc-3333-4333-8333-333333333333";
const S4 = "dddddddd-4444-4444-8444-444444444444";
const LOCAL = "eeeeeeee-5555-4555-8555-555555555555";
/** This server (provider local): no address, key or flags; a Mac has no systemctl or /proc. */
type Agents = { mayUse: boolean; name: string | null; ready: boolean };
const AGENTS_READY: Agents = { mayUse: false, name: "weemuu-agent", ready: true };
const localServer = (checked: boolean, agents: Agents = AGENTS_READY): Srv => ({
  connection: { ...base, provider: "local", id: LOCAL, label: "This server · web-1", status: "ok", config: {} },
  checkedAt: checked ? AT : null,
  checking: !checked,
  error: null,
  memory: null,
  disk: null,
  load: checked ? { one: 1.2, five: 1.1, fifteen: 0.9 } : null,
  services: [],
  deploys: [],
  flags: null,
  schedule: { everyHours: null },
  containersReadable: false,
  checks: checked ? { systemctl: { ok: false, reason: "Not there on this server." }, docker: { ok: false, reason: "Not there on this server." }, meminfo: { ok: false, reason: "Not there on this server." } } : {},
  projects: [],
  agents,
});

type Srv = Record<string, unknown> & { connection: Record<string, unknown> & { id: string }; checking: boolean; checkedAt: string | null };
function servers(): Srv[] {
  return [
    {
      connection: conn(S1, "photon01", "203.0.113.11", { access: "full", flags: { keyAnyCommand: true, userSudo: true, sharedUser: true, rootLogin: false, passwordLogin: null } }),
      checkedAt: AT,
      checking: false,
      error: null,
      memory: { usedPct: 78, used: 3113851290, total: 3972844749 },
      disk: { usedPct: 64, used: 51539607552, total: 80530636800 },
      load: { one: 0.62, five: 0.48, fifteen: 0.4 },
      services: [
        { name: "caddy", kind: "docker", group: "infra", state: "running", detail: "Front door, HTTPS", restarts24h: null },
        { name: "api", kind: "docker", group: "app", state: "running", detail: null, restarts24h: null },
        { name: "event", kind: "docker", group: "app", state: "restarting", detail: "498 of 512 MB", restarts24h: null },
        { name: "postgres", kind: "docker", group: "infra", state: "running", detail: null, restarts24h: null },
        { name: "cron.service", kind: "systemd", group: "system", state: "running", detail: null, restarts24h: null },
      ],
      deploys: [{ path: "/srv/photon-receiver", repo: "photon-scan", branch: "main", commit: "9f8e7d6c5b", behindMain: 2, at: null }],
      flags: { keyAnyCommand: true, userSudo: true, sharedUser: true, rootLogin: false, passwordLogin: null },
      schedule: { everyHours: null },
    },
    {
      connection: conn(S2, "photon02", "203.0.113.12", { flags: { keyAnyCommand: false, userSudo: false, dockerGroup: false, rootLogin: false, passwordLogin: false, sharedUser: false } }),
      checkedAt: AT,
      checking: false,
      error: null,
      memory: { usedPct: 48, used: 1932735283, total: 3972844749 },
      disk: { usedPct: 31, used: 24696061952, total: 80530636800 },
      load: { one: 0.24, five: 0.2, fifteen: 0.18 },
      services: [{ name: "catalog-api.service", kind: "systemd", group: "app", state: "running", detail: null, restarts24h: null }],
      deploys: [{ path: "/srv/catalog-api", repo: "photon-map", branch: "main", commit: "1a2b3c4d5e", behindMain: 0, at: null }],
      flags: { keyAnyCommand: false, userSudo: false, dockerGroup: false, rootLogin: false, passwordLogin: false, sharedUser: false },
      schedule: { everyHours: 6 },
      containersReadable: false,
      checks: { docker: { ok: false, reason: "Docker isn't installed." } },
    },
    { connection: conn(S3, "earnest01", "203.0.113.13"), checkedAt: null, checking: false, error: null, memory: null, disk: null, load: null, services: [], deploys: [], flags: null, schedule: { everyHours: null } },
    {
      connection: { ...conn(S4, "tiles-02", "203.0.113.14"), status: "failed", statusReason: "Weemuu couldn't reach the server on that address and port." },
      checkedAt: null,
      checking: false,
      error: "Weemuu couldn't reach the server on that address and port.",
      memory: null,
      disk: null,
      load: null,
      services: [],
      deploys: [],
      flags: null,
      schedule: { everyHours: null },
    },
  ];
}

interface World {
  servers: Srv[];
  sent: { at: string; body: unknown }[];
  map: unknown;
  /** Map my servers' state (GET /api/map-servers); left out, it isn't there. */
  mapping?: unknown;
  mapStatus: number;
  asks?: unknown[];
  tasks?: unknown[];
}
const MAP = {
  projectId: "scan",
  checkedAt: AT,
  parts: [
    { name: "caddy", fromRepo: true, server: { id: S1, label: "photon01" }, service: "caddy", state: "running", deploy: null, issue: null, declaredIn: "deploy/compose.yml" },
    { name: "api", fromRepo: true, server: { id: S1, label: "photon01" }, service: "api", state: "running", deploy: { commit: "9f8e7d6c5b", behindMain: 2 }, issue: "behind_main" },
    { name: "analyzer", fromRepo: false, server: { id: S1, label: "photon01" }, service: "analyzer", state: "running", deploy: null, issue: "not_in_repo" },
    { name: "catalog-api", fromRepo: true, server: { id: S2, label: "photon02" }, service: "catalog-api.service", state: "running", deploy: { commit: "1a2b3c4d5e", behindMain: 0 }, issue: null },
    { name: "worker", fromRepo: true, server: null, service: null, state: "unknown", deploy: null, issue: "missing" },
  ],
};
const world = (over: Partial<World> = {}): World => ({ servers: servers(), sent: [], map: MAP, mapStatus: 200, ...over });
/** GET /api/projects/scan/made-of?view=architecture: What runs where is its `runs` section now (map.html redirects there). */
const madeOf = (map: unknown) => ({
  project: { id: "scan", name: "Photon Scan", brand: null },
  kind: "architecture",
  keeper: null,
  checkedAt: AT,
  refreshing: false,
  otherViews: [],
  items: [],
  differs: [],
  sources: { files: ["deploy/compose.yml"], partial: false },
  designer: null,
  access: "read",
  runs: { ...(map as object), servers: [{ id: S1, label: "photon01", checkedAt: AT }, { id: S2, label: "photon02", checkedAt: AT }] },
});

function answer(route: Route, w: World) {
  const req = route.request();
  const p = new URL(req.url()).pathname;
  const m = req.method();
  const body = req.postData() ? JSON.parse(req.postData()!) : null;
  if (m !== "GET") w.sent.push({ at: `${m} ${p}`, body });
  const json = (status: number, b: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
  if (p === "/api/map-servers" && w.mapping) return json(200, w.mapping);
  // Fix (part 5): a new conversation with the Tech Lead about the project.
  if (p === "/api/chats" && m === "POST") return json(201, { thread: { id: "t-fix" }, message: { id: "m1" } });
  if (p === "/api/servers") {
    // A running check finishes by the next read.
    for (const s of w.servers) if (s.checking) Object.assign(s, { checking: false, checkedAt: new Date().toISOString() });
    return json(200, { servers: w.servers });
  }
  // This server: one press adds it (or answers the one there is) and starts its first check.
  if (p === "/api/servers/this") {
    if (m !== "POST") return json(405, { error: "method_not_allowed" });
    const had = w.servers.find((x) => x.connection.id === LOCAL);
    if (had) return json(200, { server: had, created: false });
    const made = localServer(false);
    w.servers.push(made);
    return json(201, { server: made, created: true });
  }
  // Lean (part 2): Check now is POST …/check; the schedule is PATCH /api/servers/:id.
  const cm = /^\/api\/servers\/([^/]+)(?:\/(check))?$/.exec(p);
  if (cm) {
    const s = w.servers.find((x) => x.connection.id === cm[1]);
    if (!s) return json(404, { error: "not_found" });
    if (!cm[2] && m !== "PATCH") return json(405, { error: "method_not_allowed" });
    if (cm[2] === "check") {
      if (s.checking) return json(409, { error: "checking" });
      s.checking = true;
      return json(202, { checking: true });
    }
    // This server's switch: on only with a ready agent user, as crew-server answers.
    if ("agentsMayUse" in body) {
      const a = s.agents as Agents | undefined;
      if (!a) return json(400, { error: "bad_input", field: "agentsMayUse" });
      if (body.agentsMayUse && !a.ready) return json(409, { error: "no_agent_user", message: "Set up the agent user first (scripts/agent-user.sh): without it, commands would run as Weemuu itself, which holds every key." });
      s.agents = { ...a, mayUse: body.agentsMayUse };
      s.connection.config = { ...(s.connection.config as object), agentsMayUse: body.agentsMayUse };
      return json(200, s);
    }
    if ("settle" in body) {
      const cfg = s.connection.config as { settled?: string[] };
      const rest = (cfg.settled ?? []).filter((k) => k !== body.settle);
      s.connection.config = { ...(s.connection.config as object), settled: body.fine ? [...rest, body.settle] : rest };
      return json(200, s);
    }
    s.schedule = { everyHours: body.everyHours };
    return json(200, s);
  }
  if (p === "/api/projects/scan/made-of") return json(w.mapStatus, w.mapStatus === 200 ? madeOf(w.map) : { error: "project_not_found" });
  if (p === "/api/shell") return json(200, shellBody({ projects: { projects: [{ id: "scan", name: "Photon Scan" }] }, team: [{ id: "lead", name: "Duuni", role: "Tech Lead", status: "working" }], waiting: (w.asks ?? []).length }));
  if (p === "/api/projects") return json(200, { brands: [], projects: [{ id: "scan", name: "Photon Scan", about: null, brandId: null, paperclipProjectId: null, team: [], views: [], now: null }] });
  if (p === "/api/queue") return json(200, { items: w.asks ?? [] });
  if (p === "/api/team") return json(200, { members: [{ id: "lead", name: "Duuni", role: "Tech Lead", status: "working" }] });
  if (p === "/api/work") return json(200, { inProgress: w.tasks ?? [], proposed: [], done: [], doneTotal: 0, proposals: { perWeek: 2, agents: [] } });
  if (/^\/api\/projects\/[a-z0-9-]+\/chat\/messages$/.test(p)) return json(202, { message: { id: "m1", from: "owner", text: body.text, at: new Date().toISOString(), item: null } });
  return json(404, { error: "not_found" });
}

async function open(page: Page, w: World, path: string): Promise<void> {
  await page.route("**/api/**", (route) => answer(route, w));
  await page.goto(path);
  await page.locator("main h1").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}

async function foundations(page: Page): Promise<void> {
  await expectNoAxeViolations(page);
  await expectNoAxeViolations(page, ["best-practice"]);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
}

const STATES: [string, () => World, string][] = [
  ["servers", () => world(), "/servers.html"],
  ["one server with weaknesses", () => world(), `/servers.html#${S1}`],
  ["a read-only server", () => world(), `/servers.html#${S2}`],
  ["a server not checked yet", () => world(), `/servers.html#${S3}`],
  ["no servers", () => world({ servers: [] }), "/servers.html"],
  ["this server, checked", () => world({ servers: [localServer(true)] }), `/servers.html#${LOCAL}`],
  ["this server, Weemuus may use it", () => world({ servers: [localServer(true, { ...AGENTS_READY, mayUse: true })] }), `/servers.html#${LOCAL}`],
  ["this server, no agent user", () => world({ servers: [localServer(true, { mayUse: false, name: null, ready: false })] }), `/servers.html#${LOCAL}`],
  ["what runs where", () => world(), "/project.html?id=scan&view=architecture#runs"],
  ["what runs where, nothing yet", () => world({ map: { projectId: "scan", checkedAt: null, parts: [] } }), "/project.html?id=scan&view=architecture#runs"],
];

for (const [name, w, path] of STATES) {
  test(`${name} passes the Foundations rules`, async ({ page }, info) => {
    await open(page, w(), path);
    await foundations(page);
    const dir = process.env.SERVER_SHOTS;
    if (dir) await page.screenshot({ path: `${dir}/${info.project.name}-${name.replace(/\W+/g, "-")}.png`, fullPage: true });
  });
}

test.describe("Servers", () => {
  test("each row is a name, a dot and a few words; the key's powers are never things to fix", async ({ page }, info) => {
    await open(page, world(), "/servers.html");
    const list = page.getByRole("list", { name: "Servers" });
    const p1 = list.getByRole("link", { name: /photon01/ });
    // event restarting and a deploy behind main; the key's sudo is said once, under What Weemuus may do here.
    await expect(p1.locator(".srv-card__status-line")).toHaveText("2 need a look");
    await expect(p1).not.toContainText("sudo");
    await expect(list.getByRole("link", { name: /photon02/ }).locator(".srv-card__status-line")).toHaveText("All running");
    // Never "OK" for what wasn't checked.
    await expect(list.getByRole("link", { name: /earnest01/ })).toContainText("Not checked yet");
    if (info.project.name === "desktop") {
      const d = page.getByRole("region", { name: "photon01" });
      // One source: the row's count is the number of rows under Needs a look.
      await expect(d.getByRole("region", { name: "Needs a look" }).locator(".srv-worth__text")).toHaveCount(2);
      await expect(d.getByRole("region", { name: "2 things need a look" }).getByRole("button", { name: /Ask Duuni to look at all 2/ })).toBeVisible();
      await expect(d.getByRole("region", { name: "What Weemuus may do here" })).toContainText("which has sudo, so the limit is Weemuu's asking, not the server");
    }
  });

  test("while the servers aren't mapped, Map my servers is the hero; a proposal waits to be reviewed", async ({ page }) => {
    const mapping = (proposal: unknown, phase = "idle") => ({ phase, error: null, lead: { id: "l1", name: "Duuni" }, servers: [], proposal });
    await open(page, world({ mapping: mapping(null) }), "/servers.html");
    const hero = page.getByRole("region", { name: "Map my servers into projects" });
    await expect(hero.getByRole("link", { name: "Map my servers" })).toHaveAttribute("href", "/map-servers.html");
    await foundations(page);
    const projects = [{ key: "a" }, { key: "b" }, { key: "c" }, { key: "d", move: { from: "x" } }];
    await open(page, world({ mapping: mapping({ id: "p1", projects, created: null }, "ready") }), "/servers.html");
    await expect(page.getByRole("region", { name: "Duuni found 3 projects on your servers" }).getByRole("link", { name: "Review the map" })).toBeVisible();
    await open(page, world({ mapping: mapping({ id: "p1", projects, created: [] }, "ready") }), "/servers.html");
    await expect(page.locator(".srv-hero")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Map my servers again ›" })).toBeVisible();
  });

  test("one server: what runs, the system's own services hidden until asked, deploys behind main", async ({ page }) => {
    await open(page, world(), `/servers.html#${S1}`);
    const d = page.getByRole("region", { name: "photon01" });
    await expect(d.getByRole("region", { name: "What Weemuus may do here" })).toContainText("A change asks you once per task, with the exact commands");
    await expect(d.getByRole("img", { name: "Memory: 78% used, 2.9 GB of 3.7 GB" })).toBeVisible();
    const runs = d.getByRole("region", { name: "What runs here" });
    await expect(runs.getByText("event", { exact: true })).toBeVisible();
    await expect(runs.getByText("cron.service")).toHaveCount(0);
    await runs.getByRole("button", { name: "Show the system's own services (1)" }).click();
    await expect(page.getByRole("region", { name: "What runs here" }).getByText("cron.service")).toBeVisible();
    await expect(d.getByText("photon-scan · main · 9f8e7d6 · 2 behind main")).toBeVisible();
  });

  test("a server without Docker says why there are no containers; load reads like uptime", async ({ page }) => {
    await open(page, world(), `/servers.html#${S2}`);
    const d = page.getByRole("region", { name: "photon02" });
    await expect(d.getByText("Containers aren't shown: Docker isn't installed.")).toBeVisible();
    await expect(d.getByText("5 min 0.20 · 15 min 0.18")).toBeVisible();
    await expect(d.getByRole("region", { name: "What Weemuus may do here" })).toContainText("This key only runs Weemuu's checks, so the server refuses any change");
  });

  test("a failed check says its reason, never Not checked yet beside Check failed", async ({ page }) => {
    await open(page, world(), "/servers.html");
    const card = page.getByRole("list", { name: "Servers" }).getByRole("link", { name: /tiles-02/ });
    await expect(card).toContainText("Check failed");
    await expect(card).not.toContainText("Not checked yet");
    await card.click();
    const d = page.getByRole("region", { name: "tiles-02" });
    await expect(d.getByText("Weemuu couldn't reach the server on that address and port.")).toBeVisible();
    await expect(d.getByText("Not checked yet")).toHaveCount(0);
  });

  test("an unchecked server says Not checked yet, never no deploy found, and what it can't see yet", async ({ page }) => {
    await open(page, world(), "/servers.html");
    const card = page.getByRole("list", { name: "Servers" }).getByRole("link", { name: /earnest01/ });
    await expect(card).not.toContainText("no deploy found");
    await card.click();
    const d = page.getByRole("region", { name: "earnest01" });
    await expect(d.getByRole("region", { name: "Deploys" })).toContainText("Not checked yet.");
    await expect(d.getByText("No git deploy found")).toHaveCount(0);
    // Nothing needs a look before a check: no Next step, no Needs a look.
    await expect(d.locator(".srv-next, #srv-worth")).toHaveCount(0);
  });

  test("Check now runs a read-only check and shows when it's done; the schedule saves", async ({ page }) => {
    const w = world();
    await open(page, w, `/servers.html#${S3}`);
    const d = page.getByRole("region", { name: "earnest01" });
    await expect(d.locator(".srv-checked")).toHaveText("Not checked yet");
    await d.getByRole("button", { name: "Check now" }).click();
    await expect(page.getByRole("region", { name: "earnest01" }).getByText(/^Checked \d\d:\d\d$/)).toBeVisible({ timeout: 10_000 });
    expect(w.sent.filter((s) => s.at === `POST /api/servers/${S3}/check`)).toHaveLength(1);
    await page.getByLabel("Check it").selectOption({ label: "Every 6 hours" });
    await expect(page.getByText("Saved.")).toBeVisible();
    expect(w.sent.find((s) => s.at === `PATCH /api/servers/${S3}`)?.body).toEqual({ everyHours: 6 });
  });

  test("on a phone, a card opens the server as its own page, with a way back", async ({ page }, info) => {
    test.skip(info.project.name !== "phone", "phone only");
    await open(page, world(), "/servers.html");
    await page.getByRole("list", { name: "Servers" }).getByRole("link", { name: /photon02/ }).click();
    await expect(page.locator("main h1")).toHaveText("photon02");
    await page.getByRole("link", { name: "‹ Servers" }).click();
    await expect(page.locator("main h1")).toHaveText("Servers");
    // The phone's Back does the same, and picking a server adds one step, not one per server.
    await page.getByRole("list", { name: "Servers" }).getByRole("link", { name: /photon02/ }).click();
    await expect(page.locator("main h1")).toHaveText("photon02");
    await page.goBack();
    await expect(page.locator("main h1")).toHaveText("Servers");
    await expect(page).toHaveURL(/\/servers\.html$/);
  });

  test("picking servers on a wide screen adds no history steps", async ({ page }, info) => {
    test.skip(info.project.name === "phone", "wide screens");
    await page.goto("/gallery.html");
    await open(page, world(), "/servers.html");
    for (const name of [/photon02/, /photon01/, /photon02/]) await page.getByRole("list", { name: "Servers" }).getByRole("link", { name }).click();
    await expect(page).toHaveURL(/#/);
    await page.goBack();
    await expect(page).toHaveURL(/gallery\.html$/);
  });

  test("no servers leads to Add a server", async ({ page }) => {
    await open(page, world({ servers: [] }), "/servers.html");
    await expect(page.getByRole("link", { name: "Add a server" })).toHaveAttribute("href", "/connections.html#new-server");
  });

  test("no servers: one press checks the server Weemuu runs on, with no key, and shows it", async ({ page }, info) => {
    const w = world({ servers: [] });
    await open(page, w, "/servers.html");
    await page.getByRole("button", { name: "Check the server Weemuu runs on" }).click();
    expect(w.sent.map((x) => x.at)).toEqual(["POST /api/servers/this"]);
    await expect(page).toHaveURL(new RegExp(`#${LOCAL}$`));
    const one = page.locator(".srv-detail");
    if (info.project.name === "desktop") await expect(page.getByRole("list", { name: "Servers" }).getByText("This server · web-1")).toBeVisible();
    await expect(one.getByText("Checked here, with no key")).toBeVisible();
    // Nothing about a key: no access line, no flags, no unknowns.
    await expect(page.locator(".conn-access, .conn-flags")).toHaveCount(0);
    await expect(page.getByText(/Unknown until checked/)).toHaveCount(0);
    // The first check finishes by the next read; Mac-like reasons say so plainly, nothing breaks.
    await expect(one.getByText(/^Checked \d\d:\d\d$/)).toBeVisible({ timeout: 10_000 });
    await expect(one.getByRole("button", { name: "Check now" })).toBeEnabled();
    if (info.project.name !== "desktop") return;
    // Once it is there, the offer is gone.
    await expect(page.getByRole("button", { name: "Check the server Weemuu runs on" })).toHaveCount(0);
  });

  test("with servers, the offer to check this server is quiet, under Connect a server", async ({ page }) => {
    await open(page, world(), "/servers.html");
    await expect(page.locator(".srv-list-box").getByRole("button", { name: "Check the server Weemuu runs on" })).toBeVisible();
  });
});

test.describe("Let Weemuus use this server", () => {
  test("off by default; turning it on warns first, Not now changes nothing, Let them use it saves; Turn off saves at once", async ({ page }) => {
    const w = world({ servers: [localServer(true)] });
    await open(page, w, `/servers.html#${LOCAL}`);
    const one = page.locator(".srv-detail");
    const sw = one.getByRole("switch", { name: "Let Weemuus use this server" });
    await expect(sw).toHaveAttribute("aria-checked", "false");
    await expect(one.getByText("Only you start its checks. Your Weemuus can use it only if you let them.")).toBeVisible();
    await sw.click();
    const ask = one.getByRole("group", { name: "Let your Weemuus use this server?" });
    await expect(ask).toContainText("as their own user (weemuu-agent). They can't read Weemuu's keys.");
    await expect(ask).toContainText("a mistake can take Weemuu down too.");
    await foundations(page);
    await ask.getByRole("button", { name: "Not now" }).click();
    await expect(ask).toBeHidden();
    expect(w.sent).toEqual([]);
    await sw.click();
    await ask.getByRole("button", { name: "Let them use it" }).click();
    await expect(sw).toHaveAttribute("aria-checked", "true");
    expect(w.sent).toEqual([{ at: `PATCH /api/servers/${LOCAL}`, body: { agentsMayUse: true } }]);
    await expect(one.getByText("Your Weemuus may use this server, as weemuu-agent. Reads run freely; a change asks you first.")).toBeVisible();
    await expect(one.getByRole("status").filter({ hasText: "It's logged." })).toBeVisible();
    await foundations(page);
    await one.getByRole("button", { name: "Turn off" }).click();
    await expect(sw).toHaveAttribute("aria-checked", "false");
    expect(w.sent.at(-1)).toEqual({ at: `PATCH /api/servers/${LOCAL}`, body: { agentsMayUse: false } });
    await expect(one.getByRole("button", { name: "Turn off" })).toBeHidden();
  });

  test("without the agent user it can't turn on, and says why", async ({ page }) => {
    const w = world({ servers: [localServer(true, { mayUse: false, name: null, ready: false })] });
    await open(page, w, `/servers.html#${LOCAL}`);
    const one = page.locator(".srv-detail");
    await expect(one.getByRole("switch", { name: "Let Weemuus use this server" })).toBeDisabled();
    await expect(one.getByText(/^Set up the agent user first \(scripts\/agent-user\.sh\)/)).toBeVisible();
    expect(w.sent).toEqual([]);
  });

  test("a server with a key has no such switch", async ({ page }) => {
    await open(page, world(), `/servers.html#${S1}`);
    await expect(page.getByRole("switch")).toHaveCount(0);
  });
});

test.describe("A server's projects, Worth fixing and Fix (step 14)", () => {
  const PROJECTS = [{ id: "scan", name: "Photon Scan", services: ["api", "caddy"], urls: ["https://app.photon.example"] }];
  test("a server names its projects, their services and addresses, as links", async ({ page }) => {
    const w = world();
    w.servers[0]!.projects = PROJECTS;
    await open(page, w, `/servers.html#${S1}`);
    const here = page.getByRole("region", { name: "Projects here" });
    await expect(here.getByRole("link", { name: "Photon Scan" })).toHaveAttribute("href", "/chat.html?project=scan");
    await expect(here.getByRole("link", { name: "What runs where" })).toHaveAttribute("href", "/project.html?id=scan&view=architecture#runs");
    const url = here.getByRole("link", { name: "app.photon.example" });
    await expect(url).toHaveAttribute("href", "https://app.photon.example");
    await expect(url).toHaveAttribute("target", "_blank");
    await expect(here).toContainText("api · caddy");
    await expectNoAxeViolations(page);
    await expectTouchTargets(page);
  });

  test("Fix writes the problem into the project's chat for a plan, and the row says it was asked", async ({ page }) => {
    const w = world();
    w.servers[0]!.projects = PROJECTS;
    await open(page, w, `/servers.html#${S1}`);
    const worth = page.getByRole("region", { name: "Needs a look" });
    await expect(worth).toContainText("event keeps restarting.");
    await expect(worth).toContainText("/srv/photon-receiver is 2 commits behind main.");
    await worth.getByRole("button", { name: "Ask: event keeps restarting." }).click();
    const sent = w.sent.find((x) => x.at === "POST /api/chats");
    expect((sent?.body as { projectId: string }).projectId).toBe("scan");
    expect((sent?.body as { text: string }).text).toBe(
      "Fix on photon01 (203.0.113.11): event keeps restarting. Project: Photon Scan. Please look at why, and make a plan for my yes: what changes in the repo, and the exact commands for the server. Read what you need; a change there asks me once.",
    );
    await expect(page.locator(".toast")).toContainText("Asked Duuni in a conversation about Photon Scan to plan the fix.");
    await expect(page.locator(".toast").getByRole("link", { name: "Open the chat" })).toHaveAttribute("href", "/chat.html?thread=t-fix");
    await expect(page.getByRole("region", { name: "Needs a look" }).locator(".srv-worth__asked")).toHaveText("Asked");
    // Nothing ran on the server: only the conversation was started.
    expect(w.sent.map((x) => x.at)).toEqual(["POST /api/chats"]);
  });

  test("when Duuni already has a check's problems, the one step is to see what he found; a newer one can still be asked", async ({ page }, info) => {
    const w = world();
    w.servers[0]!.connection.config = { ...(w.servers[0]!.connection.config as object), lookChat: "t-look", looked: ["restarting:event"] };
    await open(page, w, `/servers.html#${S1}`);
    const next = page.locator(".srv-next");
    await expect(next.getByRole("link", { name: "See what Duuni found" })).toHaveAttribute("href", "/chat.html?thread=t-look");
    await expect(next).toContainText("New since Duuni looked: 1 deploy behind.");
    const worth = page.getByRole("region", { name: "Needs a look" });
    await expect(worth.getByRole("link", { name: "Duuni is on it" })).toHaveAttribute("href", "/chat.html?thread=t-look");
    await expect(worth.getByRole("button", { name: "Ask: /srv/photon-receiver is 2 commits behind main." })).toBeVisible();
    if (process.env.SERVER_SHOTS) await page.screenshot({ path: `${process.env.SERVER_SHOTS}/${info.project.name}-duuni-looked.png`, fullPage: true });
    await expectNoAxeViolations(page);
    await expectTouchTargets(page);
  });

  test("It's fine takes a problem out of the count, says so under Checked and fine, and Undo puts it back", async ({ page }, info) => {
    const w = world();
    await open(page, w, `/servers.html#${S1}`);
    const worth = page.getByRole("region", { name: "Needs a look" });
    await worth.getByRole("button", { name: "It's fine: event keeps restarting." }).click();
    expect(w.sent.at(-1)).toEqual({ at: `PATCH /api/servers/${S1}`, body: { settle: "restarting:event", fine: true } });
    await expect(page.locator(".toast")).toContainText("Noted: event restarting is fine.");
    await expect(page.getByRole("region", { name: "Needs a look" }).locator(".srv-worth__text")).toHaveCount(1);
    if (info.project.name === "desktop") await expect(page.getByRole("list", { name: "Servers" }).getByRole("link", { name: /photon01/ }).locator(".srv-card__status-line")).toHaveText("1 needs a look");
    const fine = page.locator("details.srv-fine__box");
    await fine.locator("summary").click();
    await expect(fine).toContainText("event keeps restarting.You said it's fine.");
    if (process.env.SERVER_SHOTS) await page.screenshot({ path: `${process.env.SERVER_SHOTS}/${info.project.name}-said-fine.png`, fullPage: true });
    await expectTouchTargets(page);
    await fine.getByRole("button", { name: "Count it again: event keeps restarting." }).click();
    expect(w.sent.at(-1)).toEqual({ at: `PATCH /api/servers/${S1}`, body: { settle: "restarting:event", fine: false } });
    await expect(page.getByRole("region", { name: "Needs a look" }).locator(".srv-worth__text")).toHaveCount(2);
  });

  test("This server is named once", async ({ page }) => {
    await open(page, world(), "/servers.html");
    await expect(page.getByRole("list", { name: "Servers" }).getByText(/This server · This server/)).toHaveCount(0);
  });

  test("the plan and the work about a server show under Fixes, with their records", async ({ page }) => {
    const w = world({ asks: [{ id: "q1", kind: "plan", title: "Plan: Stop event on photon01 from restarting", why: "x", status: "waiting", createdAt: AT, name: "PHO-14", agentId: "lead", taskId: null }] });
    await open(page, w, `/servers.html#${S1}`);
    const fixes = page.getByRole("region", { name: "Fixes" });
    await expect(fixes.getByRole("link", { name: "PHO-14" })).toHaveAttribute("href", "/n.html?PHO-14");
    await expect(fixes).toContainText("Waiting for your yes");
  });
});

test.describe("What runs where (Made of › Where it runs)", () => {
  test("by server, with what differs from the repo said plainly", async ({ page }) => {
    await open(page, world(), "/project.html?id=scan&view=architecture#runs");
    await expect(page.locator("#runs")).toContainText("3 things differ from the repo.");
    const p1 = page.getByRole("region", { name: "photon01" });
    await expect(p1).toContainText("analyzer runs on photon01, but the repo doesn't mention it, so a redeploy won't bring it back.");
    await expect(p1).toContainText("api on photon01 is 2 commits behind main.");
    await expect(p1.getByRole("link", { name: "See photon01 in Servers" })).toHaveAttribute("href", `/servers.html#${S1}`);
    await expect(page.getByRole("region", { name: "Not running on any checked server" })).toContainText("The repo has worker, but no checked server runs it.");
    await expect(p1).toContainText("In the repo: deploy/compose.yml");
    // It is part of Made of, with the project's tabs above it.
    await expect(page.getByRole("navigation", { name: "Photon Scan" }).getByRole("link", { name: "Made of" })).toHaveAttribute("aria-current", "page");
  });

  test("a project that isn't there says so", async ({ page }) => {
    await open(page, world({ mapStatus: 404 }), "/project.html?id=scan&view=architecture#runs");
    await expect(page.getByRole("alert")).toHaveText("This project doesn't exist.");
    await expect(page.getByRole("link", { name: "‹ All projects" })).toBeVisible();
  });
});

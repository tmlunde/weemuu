// Project spaces at phone and desktop sizes: the Projects page and a project's design library
// view. The Foundations rules in each state, the sections, the item panel and Present, and that agent text
// is shown as text. crew-server is faked in the browser.
import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { ARCHITECTURE, DATA, DESIGNS, EMBER, EMBER_EXPLAINED, RUNS, sol } from "./projects-fixtures.ts";

type Reply = { status: number; body: unknown };

async function open(page: Page, path: string, replies: Record<string, Reply>): Promise<void> {
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url());
    // Made of is one path for every view (GET /api/projects/:id/made-of?view=): a reply may name its view.
    const view = url.searchParams.get("view");
    const r = (view ? replies[`${url.pathname}?view=${view}`] : undefined) ?? replies[url.pathname] ?? { status: 401, body: { error: "signed_out" } };
    return route.fulfill({ status: r.status, contentType: "application/json", body: JSON.stringify(r.body) });
  });
  await page.goto(path);
  await page.locator("main h1").waitFor();
  await page.evaluate(() => document.fonts.ready);
}

const ok = (body: unknown): Reply => ({ status: 200, body });
// Made of's codebases, each with who keeps it (docs/plans/keepers.md).
const REPOS = [
  { id: "r1", fullName: "photon/scan", keeper: { id: "lead1", name: "Sol" } },
  { id: "r2", fullName: "photon/scan-analyzer", keeper: null },
];
const DESIGNS_PATH = "/api/projects/photon-map/made-of";
const DESIGNS_PAGE = "/project.html?id=photon-map&view=designs";
const ARCH_PATH = "/api/projects/photon-scan/made-of";
const ARCH_PAGE = "/project.html?id=photon-scan&view=architecture";
const DATA_PATH = "/api/projects/print-shop/made-of";
const EMBER_PATH = "/api/projects/ember-grill/made-of";
const EMBER_PAGE = "/project.html?id=ember-grill&view=architecture";
const DATA_PAGE = "/project.html?id=print-shop&view=data";
const STATUS = {
  doing: [{ taskId: "t2", title: "Refresh the architecture view of Photon map", agent: "Duuni", since: new Date(Date.now() - 12 * 60_000).toISOString() }],
  waiting: { count: 1, first: { itemId: "q1", title: "Plan: show boats near a site" } },
  lastDone: { taskId: "t1", title: "Refresh the designs view of Photon map", at: new Date(Date.now() - 3 * 3_600_000).toISOString() },
  month: { runs: 52, limit: 120 },
};

const STATES: [string, string, Record<string, Reply>][] = [
  ["designs", DESIGNS_PAGE, { [DESIGNS_PATH]: ok(DESIGNS) }],
  ["empty designs", DESIGNS_PAGE, { [DESIGNS_PATH]: ok({ ...DESIGNS, items: [], differs: [] }) }],
  ["unknown project", "/project.html?id=nope&view=designs", { "/api/projects/nope/made-of": { status: 404, body: { error: "project_not_found" } } }],
  ["architecture", ARCH_PAGE, { [ARCH_PATH]: ok(ARCHITECTURE) }],
  ["architecture with where it runs", ARCH_PAGE, { [ARCH_PATH]: ok({ ...ARCHITECTURE, runs: RUNS }) }],
  ["architecture with its codebases and their keepers", ARCH_PAGE, { [ARCH_PATH]: ok({ ...ARCHITECTURE, repos: REPOS }) }],
  ["architecture at Ship, asked before lowering", ARCH_PAGE, { [ARCH_PATH]: ok({ ...ARCHITECTURE, access: "ship" }) }],
  ["empty architecture", ARCH_PAGE, { [ARCH_PATH]: ok({ ...ARCHITECTURE, items: [], differs: [], sources: undefined }) }],
  ["architecture with nothing on how parts connect", ARCH_PAGE, { [ARCH_PATH]: ok({ ...ARCHITECTURE, items: ARCHITECTURE.items.map((i) => ({ ...i, links: [] })) }) }],
  ["a static site from git", EMBER_PAGE, { [EMBER_PATH]: ok(EMBER) }],
  ["a static site with the keeper's explanation", EMBER_PAGE, { [EMBER_PATH]: ok({ ...EMBER, note: { text: "GitHub Pages", at: EMBER_EXPLAINED.at, explained: EMBER_EXPLAINED, explaining: false, who: sol } }) }],
  ["a repo Weemuu can't read, with the field open", EMBER_PAGE, { [EMBER_PATH]: ok({ ...EMBER, items: [], site: { hosting: null, services: [] }, sources: { files: [], partial: false } }) }],
  ["data", DATA_PAGE, { [DATA_PATH]: ok(DATA) }],
  ["empty data", DATA_PAGE, { [DATA_PATH]: ok({ ...DATA, items: [], differs: [] }) }],
  ["a view still to come", "/project.html?id=photon-map&view=docs", { "/api/projects/photon-map/made-of": ok({ ...DESIGNS, kind: "docs", keeper: sol, otherViews: ["designs"], items: [], differs: [] }) }],
];

for (const [name, path, replies] of STATES) {
  test(`${name} passes the Foundations rules`, async ({ page }) => {
    await open(page, path, replies);
    if (name.includes("asked before lowering")) {
      await page.getByRole("button", { name: /^Access Ship/ }).click();
      await page.getByRole("dialog").getByRole("radio", { name: /^Read/ }).check();
    }
    await expectNoAxeViolations(page);
    await expectNoAxeViolations(page, ["best-practice"]);
    if (process.env.MADEOF_SHOTS) await page.screenshot({ path: `${process.env.MADEOF_SHOTS}/${name.replace(/[^a-z]+/gi, "-")}-${test.info().project.name}.png`, fullPage: true });
    await expectTouchTargets(page);
    await expectTextSizes(page);
    await expectNoSidewaysScroll(page);
  });
}

test("Made of has one hero: no status card and no switches above the view; they live in the project chat", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => {
    if (/\/api\/projects\/photon-map\/(status|autonomy)$/.test(new URL(r.url()).pathname)) asked.push(r.url());
  });
  await open(page, DESIGNS_PAGE, { [DESIGNS_PATH]: ok(DESIGNS), "/api/projects/photon-map/status": ok(STATUS) });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator(".status-line")).toHaveCount(0);
  await expect(page.locator(".autonomy")).toHaveCount(0);
  await expect(page.getByText("What the Tech Lead may do without asking")).toHaveCount(0);
  expect(asked).toEqual([]);
});

// A project's design library (Made of › Design library) is library.e2e.ts's.

test.describe("the Architecture view", () => {
  test("shows where things run, from the repo, and what differs", async ({ page }) => {
    await open(page, ARCH_PAGE, { [ARCH_PATH]: ok(ARCHITECTURE) });
    await expect(page).toHaveTitle("Photon Scan · Architecture · Weemuu");
    await expect(page.locator("main")).toContainText("Read from deploy/compose.yml, ops/nginx/map.conf and ops/systemd/catalog-api.service. Click a part.");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("What Photon Scan is made of");
    await expect(page.locator(".app-head")).toContainText("Made of");
    await expect(page.getByRole("region", { name: "2 things differ from the picture." })).toContainText("nothing in the repo is set to listen there");
    const boxes = page.locator(".spaces-place__name");
    // The way traffic goes: sites, then services, then packages; the ends outside the repo
    // right after the last place with an arrow to one.
    await expect(boxes).toHaveText(["nginx", "Docker, receiver stack", "systemd", "Outside the repo", "Node package", "Gone from the repo"]);
    // A phone has no arrows, so no stubs for them to end at: the chips name those ends.
    if (test.info().project.name === "phone") await expect(page.locator(".spaces-place--outside")).toBeHidden();
    else await expect(page.locator(".spaces-place--outside")).toBeVisible();
    const docker = page.getByRole("region", { name: "Docker, receiver stack" });
    await expect(docker.locator(".spaces-svc__name")).toHaveText(["caddy", "event"]);
    await expect(docker.getByRole("button", { name: /^event/ })).toContainText("Differs");
    await expect(page.getByRole("region", { name: "Gone from the repo" })).toContainText("analyzer");
    await expect(page.getByRole("region", { name: "nginx" }).locator(".spaces-svc__name")).toHaveText(["map.photon.example · 80", "map.photon.example · 443 ssl"]);
    await expect(page.locator("main img:not(.wf-still)")).toHaveCount(0);
  });

  test("starts on what differs and never claims anything is running", async ({ page }) => {
    await open(page, ARCH_PAGE, { [ARCH_PATH]: ok(ARCHITECTURE) });
    const panel = page.getByRole("region", { name: "Selected service" });
    await expect(panel.getByRole("heading")).toHaveText("event");
    // The detail sits under the whole drawing, as the design's part card: it never splits a place's parts.
    const docker = page.getByRole("region", { name: "Docker, receiver stack" });
    await expect(docker.getByRole("button", { name: /^event/ })).toHaveAttribute("aria-expanded", "true");
    await expect(docker.locator(".spaces-place__list > li .spaces-svc__name")).toHaveText(["caddy", "event"]);
    await expect(page.locator(".spaces-places + #part-card")).toHaveCount(1);
    const card = (await panel.boundingBox())!;
    const drawing = (await page.locator(".spaces-places").boundingBox())!;
    expect(Math.abs(card.x - drawing.x)).toBeLessThanOrEqual(1);
    expect(card.width).toBeLessThanOrEqual(720);
    await expect(panel).toContainText("event needs queue, which deploy/compose.yml doesn't define.");
    await expect(panel.locator("dt")).toHaveText(["Built from", "Needs", "Settings"]);
    await expect(page.locator("main")).not.toContainText(/Running|Restarted/);
    await page.getByRole("button", { name: /^caddy/ }).click();
    await expect(panel.getByRole("heading")).toHaveText("caddy");
    await expect(docker.locator(".spaces-place__list > li .spaces-svc__name")).toHaveText(["caddy", "event"]);
    await expect(page.getByRole("button", { name: /^caddy/ })).toBeFocused();
    await page.screenshot({ path: test.info().outputPath("made-of.png"), fullPage: true });
    await expect(panel).toContainText("In the repo");
    await expect(panel.getByRole("link", { name: "Ask Sol" })).toHaveAttribute("href", "/chat.html?agent=lead1");
  });

  test("Made of opens on Architecture, tabs as the design: Architecture · Design library · Boards", async ({ page }) => {
    await open(page, "/project.html?id=photon-scan", { [ARCH_PATH]: ok({ ...ARCHITECTURE, otherViews: ["designs"] }) });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("What Photon Scan is made of");
    const tabs = page.getByRole("navigation", { name: "Views of this project" }).getByRole("link");
    await expect(tabs).toHaveText(["Architecture", "Design library", "Boards"]);
    await expect(tabs.first()).toHaveAttribute("aria-current", "page");
  });

  test("Boards: the project's boards as their cards; none yet says what lands here", async ({ page }) => {
    await open(page, "/project.html?id=photon-scan&view=boards", { [ARCH_PATH]: ok(ARCHITECTURE), "/api/projects/photon-scan/boards": ok({ boards: [] }) });
    await expect(page.getByRole("navigation", { name: "Views of this project" }).getByRole("link", { name: "Boards" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByText(/^No boards yet\./)).toBeVisible();
    const board = { ref: "PHS-7", kind: "library", title: "Scan design library", about: null, project: { id: "photon-scan", name: "Photon Scan" }, chat: null, by: { id: "n1", name: "Nuvi" }, version: 1, versions: [{ v: 1, note: null, at: new Date().toISOString() }], frames: { sections: [{ id: "s1", title: "Colours", kind: "colours", items: [{ name: "Ink", value: "#151A16", where: null }] }] }, flow: null, files: [], asks: [], answers: {}, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    await page.route("**/api/projects/photon-scan/boards", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ boards: [board] }) }));
    await page.reload();
    await expect(page.getByRole("region", { name: "PHS-7 Scan design library" }).getByRole("link", { name: "Open", exact: true })).toHaveAttribute("href", "/board.html?ref=PHS-7");
    await expectNoAxeViolations(page);
    await expectTouchTargets(page);
  });

  test("a project with no architecture view opens on its design library", async ({ page }) => {
    await open(page, "/project.html?id=photon-map", { [`${DESIGNS_PATH}?view=designs`]: ok(DESIGNS), [`${DESIGNS_PATH}?view=architecture`]: { status: 404, body: { error: "view_not_found" } } });
    await expect(page.getByRole("navigation", { name: "Views of this project" }).getByRole("link", { name: "Design library" })).toHaveAttribute("aria-current", "page");
  });

  test("with nothing that differs it opens on a connected part, not a loose one", async ({ page }) => {
    test.skip(test.info().project.name === "phone", "a phone has chips, not arrows");
    await open(page, ARCH_PAGE, { [ARCH_PATH]: ok({ ...ARCHITECTURE, differs: [] }) });
    const id = await page.locator(".spaces-svc[aria-expanded=true]").getAttribute("data-item");
    await expect(page.locator(`.spaces-links__arrow[data-from="${id}"], .spaces-links__arrow[data-to="${id}"]`).first()).toBeAttached();
  });

  test("draws what each part connects to on a wide screen, and lights a clicked part's arrows", async ({ page }) => {
    test.skip(test.info().project.name === "phone", "a phone has chips, not arrows");
    await open(page, ARCH_PAGE, { [ARCH_PATH]: ok(ARCHITECTURE) });
    const svg = page.locator(".spaces-links");
    await expect(svg).toHaveAttribute("aria-hidden", "true");
    const arrows = svg.locator(".spaces-links__arrow");
    // The retired part's stale link isn't drawn.
    expect(await arrows.evaluateAll((gs) => gs.map((g) => `${g.getAttribute("data-from")} ${g.getAttribute("data-how")} ${g.getAttribute("data-to")}`))).toEqual([
      "caddy needs event",
      "site needs outside:postgresql",
      "map-ssl sends site",
      "map-ssl sends outside:tiles.example.org",
    ]);
    await expect(svg.locator(".spaces-links__label text")).toHaveText(["needs", "needs", "sends", "sends"]);
    await expect(svg.locator(".spaces-links__arrow--dim")).toHaveCount(0);
    // The stubs outside the repo are names, not parts: nothing to click.
    const stubs = page.getByRole("region", { name: "Outside the repo" });
    await expect(stubs.locator(".spaces-svc__name")).toHaveText(["postgresql", "tiles.example.org"]);
    await expect(stubs.getByRole("button")).toHaveCount(0);
    // Each arrow starts at its part and ends at the other one.
    const ends = await page.evaluate(() => {
      const box = document.querySelector(".spaces-places")!.getBoundingClientRect();
      const g = document.querySelector('.spaces-links__arrow[data-from="map-ssl"][data-to="site"] path') as SVGPathElement;
      const len = g.getTotalLength();
      const [a, b] = [g.getPointAtLength(0), g.getPointAtLength(len)];
      const r = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
      return { a: { x: a.x + box.left, y: a.y + box.top }, b: { x: b.x + box.left, y: b.y + box.top }, from: r('[data-end="map-ssl"]'), to: r('[data-end="site"]') };
    });
    expect(Math.abs(ends.a.y - ends.from.bottom)).toBeLessThan(2);
    expect(ends.a.x).toBeGreaterThan(ends.from.left);
    expect(ends.a.x).toBeLessThan(ends.from.right);
    expect(Math.abs(ends.b.y - ends.to.top)).toBeLessThan(2);
    expect(ends.b.x).toBeGreaterThan(ends.to.left);
    expect(ends.b.x).toBeLessThan(ends.to.right);

    await page.getByRole("button", { name: /^catalog-api/ }).click();
    await expect(svg.locator(".spaces-links__arrow--lit")).toHaveCount(2);
    // The drawing pass: the other arrows step aside while a part is picked, so its card reads clearly.
    await expect(svg.locator(".spaces-links__arrow--dim")).toHaveCount(0);
    // Only the lit arrows keep their labels; the parts they don't reach step back.
    await expect(svg.locator(".spaces-links__label text")).toHaveText(["needs", "sends"]);
    await expect(page.getByRole("button", { name: /^caddy/ })).toHaveClass(/spaces-svc--dim/);
    await expect(page.getByRole("button", { name: /^catalog-api/ })).not.toHaveClass(/spaces-svc--dim/);
    await expect(page.getByRole("button", { name: /^map\.photon\.example · 443/ })).not.toHaveClass(/spaces-svc--dim/);
    await expect(page.getByRole("button", { name: /^map\.photon\.example · 80/ })).toHaveClass(/spaces-svc--dim/);
    await page.screenshot({ path: test.info().outputPath("links-lit.png"), fullPage: true });
    // The arrows follow the parts when the page changes width.
    await page.setViewportSize({ width: 800, height: 900 });
    await expect(svg).toHaveAttribute("width", String(await page.locator(".spaces-places").evaluate((b) => b.clientWidth)));
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(svg).toHaveCount(0);
  });

  test("says what each part connects to in words, and a chip jumps to that part", async ({ page }) => {
    await open(page, ARCH_PAGE, { [ARCH_PATH]: ok(ARCHITECTURE) });
    if (test.info().project.name === "phone") await expect(page.locator(".spaces-links")).toHaveCount(0);
    await page.getByRole("button", { name: /^catalog-api/ }).click();
    const panel = page.getByRole("region", { name: "Selected service" });
    const words = panel.getByRole("region", { name: "What catalog-api connects to" });
    await expect(words.locator(".spaces-links-row")).toHaveText(["Needspostgresql · outside the repo", "Gets traffic frommap.photon.example"]);
    await expect(words.locator(".spaces-chip--outside")).toHaveAttribute("title", "From ops/systemd/catalog-api.service:3");
    await expect(words.getByRole("button")).toHaveCount(1);
    await words.getByRole("button", { name: "Gets traffic from map.photon.example" }).click();
    await expect(panel.getByRole("heading")).toHaveText("map.photon.example · 443 ssl");
    await expect(page.getByRole("button", { name: /^map\.photon\.example · 443/ })).toBeFocused();
    await expect(panel.getByRole("region", { name: "What map.photon.example connects to" }).locator(".spaces-links-row")).toHaveText(["Sends tocatalog-apitiles.example.org · outside the repo"]);
    await page.screenshot({ path: test.info().outputPath("links-words.png"), fullPage: true });
    // A part with no connections has no words.
    await page.locator(".spaces-svc", { hasText: "web" }).click();
    await expect(panel.locator(".spaces-links-words")).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText("Nothing in the repo says how these connect yet.");
  });

  test("says so when nothing in the repo says how the parts connect", async ({ page }) => {
    await open(page, ARCH_PAGE, { [ARCH_PATH]: ok({ ...ARCHITECTURE, items: ARCHITECTURE.items.map((i) => ({ ...i, links: [] })) }) });
    await expect(page.locator(".spaces-scan__links")).toHaveText("Nothing in the repo says how these connect yet.");
    await expect(page.locator(".spaces-links")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Outside the repo" })).toHaveCount(0);
  });

  test("reads the repo again and says what it found", async ({ page }) => {
    let posts = 0;
    await open(page, ARCH_PAGE, { [ARCH_PATH]: ok(ARCHITECTURE) });
    await page.route("**/api/projects/photon-scan/scan", (route) => {
      posts++;
      expect(route.request().method()).toBe("POST");
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: 6, retired: 1, differs: 2, files: ["deploy/compose.yml", "ops/nginx/map.conf"], partial: false }) });
    });
    await page.getByRole("button", { name: "Read the repo again" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Read 2 files" })).toHaveText("Read 2 files: 6 things, 1 gone since last time, 2 differ.");
    await expect(page.getByRole("button", { name: "Read the repo again" })).toBeFocused();
    expect(posts).toBe(1);
  });

  test("says when the project has no folder to read", async ({ page }) => {
    await open(page, ARCH_PAGE, { [ARCH_PATH]: ok(ARCHITECTURE) });
    await page.route("**/api/projects/photon-scan/scan", (route) => route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "no_repo", message: "This project has no folder set." }) }));
    await page.getByRole("button", { name: "Read the repo again" }).click();
    await expect(page.getByRole("alert")).toHaveText("This project has no folder set.");
  });
});

test.describe("the access level in Made of's header", () => {
  test("Access Ship in the header opens the four levels with their words; raising saves on Set it to", async ({ page }) => {
    const puts: unknown[] = [];
    await open(page, ARCH_PAGE, { [ARCH_PATH]: ok(ARCHITECTURE) });
    let level = "read";
    await page.route("**/api/projects/photon-scan/made-of*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...ARCHITECTURE, access: level }) }));
    await page.route("**/api/projects/photon-scan/access", (route) => {
      level = "work";
      puts.push({ method: route.request().method(), body: route.request().postDataJSON() });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ level: "work", at: new Date().toISOString(), by: "owner", words: "Plans and builds. Weemuu pushes weemuu/ branches and opens pull requests you review and merge." }) });
    });
    await page.getByRole("button", { name: /^Access Read/ }).click();
    const sheet = page.getByRole("dialog", { name: "What may the team do on Photon Scan?" });
    await expect(sheet.getByRole("radio")).toHaveCount(4);
    await expect(sheet.getByRole("radio", { name: /^Read/ })).toBeChecked();
    await expect(sheet).toContainText("The team reads the code and answers. Nothing changes.");
    await sheet.getByRole("radio", { name: /^Work/ }).check();
    await expect(sheet.getByText("Plans under way stop at their next step.")).toHaveCount(0);
    await sheet.getByRole("button", { name: "Set it to Work" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Photon Scan is at Work now." })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Access Work/ })).toBeVisible();
    expect(puts).toEqual([{ method: "PUT", body: { level: "work" } }]);
  });

  test("lowering says what stops first; Keep sends nothing, Set it to sends once", async ({ page }) => {
    const puts: unknown[] = [];
    await open(page, ARCH_PAGE, { [ARCH_PATH]: ok({ ...ARCHITECTURE, access: "ship" }) });
    let level = "ship";
    await page.route("**/api/projects/photon-scan/made-of*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...ARCHITECTURE, access: level }) }));
    await page.route("**/api/projects/photon-scan/access", (route) => {
      level = "off";
      puts.push(route.request().postDataJSON());
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ level: "off", at: new Date().toISOString(), by: "owner", words: "Nobody reads it." }) });
    });
    await page.getByRole("button", { name: /^Access Ship/ }).click();
    let sheet = page.getByRole("dialog");
    await sheet.getByRole("radio", { name: /^Off/ }).check();
    await expect(sheet).toContainText("Plans under way stop at their next step.");
    await sheet.getByRole("button", { name: "Keep Ship" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Access Ship/ })).toBeFocused();
    expect(puts).toEqual([]);
    await page.getByRole("button", { name: /^Access Ship/ }).click();
    sheet = page.getByRole("dialog");
    await sheet.getByRole("radio", { name: /^Off/ }).check();
    await sheet.getByRole("button", { name: "Set it to Off" }).click();
    await expect(page.getByRole("button", { name: /^Access Off/ })).toBeVisible();
    expect(puts).toEqual([{ level: "off" }]);
  });

  test("a refused change says why and keeps the level", async ({ page }) => {
    await open(page, ARCH_PAGE, { [ARCH_PATH]: ok(ARCHITECTURE) });
    await page.route("**/api/projects/photon-scan/access", (route) => route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "bad_input", field: "level" }) }));
    await page.getByRole("button", { name: /^Access Read/ }).click();
    await page.getByRole("dialog").getByRole("radio", { name: /^Work/ }).check();
    await page.getByRole("dialog").getByRole("button", { name: "Set it to Work" }).click();
    await expect(page.getByRole("alert")).toHaveText("Weemuu couldn't change the level. Try again.");
    await expect(page.getByRole("button", { name: /^Access Read/ })).toBeVisible();
  });
});

test.describe("Where it runs (was map.html)", () => {
  test("by server, then what runs on no checked server, with what differs said plainly", async ({ page }) => {
    await open(page, ARCH_PAGE, { [ARCH_PATH]: ok({ ...ARCHITECTURE, runs: RUNS }) });
    const runs = page.locator("#runs");
    await expect(runs.getByRole("heading", { level: 2 })).toHaveText("Where it runs");
    await expect(runs).toContainText("2 things differ from the repo.");
    await expect(runs.getByRole("heading", { level: 3 })).toHaveText(["photon01", "Not running on any checked server"]);
    const one = runs.getByRole("region", { name: "photon01" });
    await expect(one).toContainText("caddy · runs as receiver-caddy-1");
    await expect(one).toContainText("Deploy abcdef1 · up to date");
    await expect(one).toContainText("analyzer runs on photon01, but the repo doesn't mention it");
    await expect(one.getByRole("link", { name: "See photon01 in Servers" })).toHaveAttribute("href", "/servers.html#s1");
    await expect(runs.getByRole("region", { name: "Not running on any checked server" })).toContainText("The repo has event, but no checked server runs it.");
  });

  test("nothing mapped yet links the project's servers", async ({ page }) => {
    await open(page, ARCH_PAGE, { [ARCH_PATH]: ok({ ...ARCHITECTURE, runs: { ...RUNS, checkedAt: null, parts: [], servers: [] } }) });
    const runs = page.locator("#runs");
    await expect(runs).toContainText("Nothing to map yet.");
    await expect(runs.getByRole("link", { name: "Link servers" })).toHaveAttribute("href", "/new-project.html#servers/photon-scan");
  });

  test("Codebases: who keeps each; the owner gives one to a Weemuu here (PUT /api/repos/:id/keeper)", async ({ page }) => {
    const puts: unknown[] = [];
    await open(page, ARCH_PAGE, { [ARCH_PATH]: ok({ ...ARCHITECTURE, repos: REPOS }), "/api/team": ok({ members: [{ id: "lead1", name: "Sol", role: "Tech Lead", status: "idle", stage: "live" }, { id: "des1", name: "Ingrid", role: "Designer", status: "idle", stage: "live" }] }) });
    await page.route("**/api/repos/r2/keeper", (route) => (puts.push(route.request().postDataJSON()), route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ codebase: { id: "r2", fullName: "photon/scan-analyzer", keeper: { id: "des1", name: "Ingrid" } } }) })));
    const box = page.getByRole("region", { name: "Codebases" });
    await expect(box.locator(".kp-repos__name")).toHaveText(["scan", "scan-analyzer"]);
    await expect(box.locator(".kp-who__line")).toHaveText(["Sol keeps it", "Checked by CI on GitHub", "No one keeps it yet", "Checked by CI on GitHub"]);
    await box.getByRole("button", { name: "Give it to someone: the scan-analyzer codebase" }).click();
    await page.getByLabel("Who keeps the scan-analyzer codebase").selectOption("des1");
    await box.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Ingrid keeps the scan-analyzer codebase now. It's logged.")).toBeVisible();
    expect(puts).toEqual([{ agentId: "des1" }]);
  });

  test("Codebases: how each is checked; the owner sets a command on this machine (PUT /api/repos/:id/checks, part 3)", async ({ page }) => {
    const puts: unknown[] = [];
    await open(page, ARCH_PAGE, { [ARCH_PATH]: ok({ ...ARCHITECTURE, repos: [{ ...REPOS[0], checkBy: "github", checkCmd: null }, { ...REPOS[1], checkBy: "none", checkCmd: null }] }) });
    await page.route("**/api/repos/r1/checks", (route) => {
      const b = route.request().postDataJSON();
      puts.push(b);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ codebase: { id: "r1", fullName: "photon/scan", ...b } }) });
    });
    const box = page.getByRole("region", { name: "Codebases" });
    await expect(box.getByText("No checks: Weemuu merges 10 minutes after the push")).toBeVisible();
    await box.getByRole("button", { name: "Change how scan is checked" }).click();
    const how = page.getByLabel("How Weemuu checks scan before it merges");
    const cmd = page.getByLabel("The command, run in a copy of the handed-in commit");
    await expect(cmd).toBeHidden();
    await how.selectOption("machine");
    await expect(cmd).toBeVisible();
    // No command yet: it says so, and sends nothing.
    await box.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Give the command Weemuu runs, for example pnpm test.")).toBeVisible();
    expect(puts).toEqual([]);
    await cmd.fill("pnpm install --frozen-lockfile && pnpm test");
    await box.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Weemuu checks scan with pnpm install --frozen-lockfile && pnpm test before it merges.")).toBeVisible();
    await expect(box.getByText("Checked on this machine: pnpm install --frozen-lockfile && pnpm test")).toBeVisible();
    expect(puts).toEqual([{ checkBy: "machine", checkCmd: "pnpm install --frozen-lockfile && pnpm test" }]);
    await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-codebase-checks.png`), fullPage: true });
  });

  test("the foot: Read the repo again, and where to ask", async ({ page }) => {
    await open(page, ARCH_PAGE, { [ARCH_PATH]: ok(ARCHITECTURE) });
    const foot = page.getByRole("navigation", { name: "Elsewhere" });
    await expect(foot.getByRole("button", { name: "Read the repo again" })).toBeVisible();
    await expect(foot.getByRole("link", { name: "Discuss with the Tech Lead" })).toHaveAttribute("href", "/chat.html?project=photon-scan");
  });
});

test.describe("How it runs: a site from git, and the owner's note (lean/architecture-note.ts)", () => {
  test("the read alone says GitHub Pages at the domain, with no server to link", async ({ page }) => {
    await open(page, EMBER_PAGE, { [EMBER_PATH]: ok(EMBER) });
    const runs = page.locator("#runs");
    await expect(runs.locator(".spaces-runs__where")).toHaveText("GitHub Pages → grill.example.com (from main)");
    await expect(runs).toContainText("No server needed: it runs from git. Weemuu guessed GitHub Pages from CNAME and no build step.");
    await expect(runs).toContainText("Outside services: fonts (Google Fonts), table booking (tables.example.com), online ordering (order.example.com).");
    await expect(runs.getByRole("link", { name: "Link servers" })).toHaveCount(0);
    await expect(page.locator(".spaces-place__name").first()).toHaveText("GitHub Pages");
    // A guess only: the next step asks the owner how it runs, with the field in the card.
    const next = page.getByRole("region", { name: "Where does Ember Grill run?" });
    await expect(next).toContainText("Weemuu guesses GitHub Pages at grill.example.com, from the repo's CNAME.");
    await expect(next.getByLabel("How it runs")).toBeVisible();
    await expect(next.getByRole("button", { name: "Tell Sol" })).toBeVisible();
  });

  test("the owner's note goes to the keeper, who explains it with their face; the note stays the owner's", async ({ page }) => {
    let state: Record<string, unknown> = EMBER.note;
    const puts: unknown[] = [];
    await open(page, EMBER_PAGE, { [EMBER_PATH]: ok(EMBER) });
    let reads = 0;
    await page.route(`**${EMBER_PATH}?view=architecture`, (route) => {
      // The keeper reads for one more look, then the explanation is there.
      if (state.explaining && ++reads > 1) state = { text: "GitHub Pages", at: EMBER_EXPLAINED.at, explained: EMBER_EXPLAINED, explaining: false, who: sol };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...EMBER, note: state }) });
    });
    await page.route("**/api/projects/ember-grill/architecture-note", (route) => {
      puts.push(route.request().postDataJSON());
      state = { text: "GitHub Pages", at: EMBER_EXPLAINED.at, explained: null, explaining: true, who: sol };
      return route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ text: "GitHub Pages", at: EMBER_EXPLAINED.at, explaining: true }) });
    });
    await page.getByLabel("How it runs").fill("GitHub Pages");
    await page.getByRole("button", { name: "Tell Sol" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Sol is reading your note…" })).toBeVisible();
    const how = page.getByRole("region", { name: "What it is" });
    await expect(how.locator(".spaces-how__hero")).toContainText(`Sol: ${EMBER_EXPLAINED.text}`);
    await expect(how.locator(".spaces-how__hero .crew-avatar")).toHaveCount(1);
    await expect(how).toContainText("Who else may push to main?");
    await expect(how).toContainText("You said: “GitHub Pages”");
    await expect(how.getByRole("button", { name: "Change what you told Sol" })).toBeVisible();
    expect(puts).toEqual([{ note: "GitHub Pages" }]);
  });

  test("when the keeper can't explain, the note stands and says why", async ({ page }) => {
    const note = { text: "A Raspberry Pi in the office", at: EMBER_EXPLAINED.at, explained: { ...EMBER_EXPLAINED, text: null, parts: [], links: [], runs: null, questions: [], note: "A Raspberry Pi in the office", fallback: "failed" }, explaining: false, who: sol };
    await open(page, EMBER_PAGE, { [EMBER_PATH]: ok({ ...EMBER, items: [], site: { hosting: null, services: [] }, note }) });
    const how = page.getByRole("region", { name: "What it is" });
    await expect(how).toContainText("You said: “A Raspberry Pi in the office”");
    await expect(how).toContainText("Sol couldn't explain it this time. Your note stands as you wrote it; save again to retry.");
    await expect(how.locator(".spaces-how__hero")).toHaveCount(0);
  });

  test("a repo Weemuu can't read: Read it again is the next step, or tell Sol; a refused save says why", async ({ page }) => {
    await open(page, EMBER_PAGE, { [EMBER_PATH]: ok({ ...EMBER, items: [], site: { hosting: null, services: [] }, sources: { files: [], partial: false } }) });
    await page.route("**/api/projects/ember-grill/architecture-note", (route) => route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "bad_input" }) }));
    const next = page.getByRole("region", { name: "Read Ember Grill again" });
    await expect(next.getByRole("button", { name: "Read the repo" })).toBeVisible();
    await next.getByRole("button", { name: "Or tell Sol how it runs" }).click();
    const field = page.getByLabel("Tell Sol how it runs");
    await field.fill("x");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Say it in at most 500 characters." })).toBeVisible();
    await expect(page.getByLabel("Tell Sol how it runs")).toBeFocused();
  });
});

test.describe("the Data & models view", () => {
  test("shows what feeds what, and how fresh it is", async ({ page }) => {
    await open(page, DATA_PAGE, { [DATA_PATH]: ok(DATA) });
    const rows = page.getByRole("region", { name: "What feeds what" }).locator(".spaces-pipe__row");
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toContainText("Weekly lens counts");
    await expect(rows.first()).toContainText("→ Lens per site, by week");
    await expect(rows.first().locator(".spaces-flag")).toHaveText("Late 2 days");
    await expect(rows.first().locator(".spaces-flag")).toHaveClass(/spaces-flag--warn/);
    await expect(rows.nth(1).locator(".spaces-flag")).toHaveClass(/spaces-flag--ok/);
  });

  test("opens a row to show what differs and the keeper's words", async ({ page }) => {
    await open(page, DATA_PAGE, { [DATA_PATH]: ok(DATA) });
    const row = page.getByRole("button", { name: /^Weekly lens counts/ });
    await expect(row).toHaveAttribute("aria-expanded", "false");
    await row.click();
    await expect(page.getByRole("button", { name: /^Weekly lens counts/ })).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("button", { name: /^Weekly lens counts/ })).toBeFocused();
    await expect(page.locator("#pipe-counts")).toHaveText("The model is running on last week's counts.Usually arrives Tuesday night; this week's hasn't.");
    await page.getByRole("button", { name: /^Sea temperature/ }).click();
    await expect(page.locator("#pipe-counts")).toBeHidden();
    await expect(page.locator("#pipe-temp dt")).toHaveText(["Fetched on"]);
  });

  test("Show it opens the row that differs", async ({ page }) => {
    await open(page, DATA_PAGE, { [DATA_PATH]: ok(DATA) });
    await page.getByRole("button", { name: "Show it" }).click();
    await expect(page.getByRole("button", { name: /^Weekly lens counts/ })).toHaveAttribute("aria-expanded", "true");
  });

  test("explains that every role keeps one view", async ({ page }) => {
    await open(page, DATA_PAGE, { [DATA_PATH]: ok(DATA) });
    const roles = page.getByRole("region", { name: "Every role keeps one view" });
    await expect(roles.locator(".spaces-role__view")).toHaveText(["Designs", "Architecture", "Data & models", "Docs"]);
  });
});

test.describe("the arrows' drawing pass (step 14)", () => {
  test("no arrow runs behind a part or the open card, at 1440, 1100 and 900 px", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "wide only");
    for (const width of [1440, 1100, 900]) {
      await page.setViewportSize({ width, height: 900 });
      await open(page, ARCH_PAGE, { [ARCH_PATH]: ok(ARCHITECTURE) });
      await page.locator(".spaces-links path").first().waitFor({ state: "attached" });
      const bad = await page.evaluate(() => {
        const svg = document.querySelector<SVGSVGElement>(".spaces-links")!;
        const o = svg.getBoundingClientRect();
        const blocks = [...document.querySelectorAll<HTMLElement>("[data-end], #part-card")].map((e) => ({ e, r: e.getBoundingClientRect() }));
        const out: string[] = [];
        for (const g of svg.querySelectorAll<SVGGElement>(".spaces-links__arrow")) {
          const path = g.querySelector("path")!;
          const len = path.getTotalLength();
          const ends = [g.dataset.from, g.dataset.to];
          for (let t = 8; t < len - 8; t += 4) {
            const p = path.getPointAtLength(t);
            const x = p.x + o.left;
            const y = p.y + o.top;
            for (const b of blocks) {
              const own = ends.includes(b.e.dataset.end);
              if (!own && x > b.r.left + 2 && x < b.r.right - 2 && y > b.r.top + 2 && y < b.r.bottom - 2) out.push(`${g.dataset.from}→${g.dataset.to} behind ${b.e.dataset.end ?? "the card"}`);
            }
          }
        }
        return [...new Set(out)];
      });
      expect(bad, `at ${width} px`).toEqual([]);
    }
  });
});

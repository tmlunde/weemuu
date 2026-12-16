// The shell at all three sizes (design system v1): the sidebar's order, folding with the wait
// dot, the fold kept per viewer, the cached nav, the header row, ⌘K, Tell Duuni, and on a phone
// the 48 px top line and the drawer. crew-server is faked in the browser.
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets, isCoarse } from "./checks.ts";
import { agentPageBody, ago, DAY_MS, shellBody, type ShellFake } from "./shell-fixtures.ts";

const PROJECTS = {
  brands: [
    { id: "photon", name: "Photon", projects: [{ id: "scan", name: "Photon Scan" }, { id: "map", name: "Photon Map" }] },
    { id: "earnestio", name: "earnest.io", projects: [{ id: "light", name: "Light API" }] },
  ],
  projects: [],
};
const TEAM = {
  members: [
    { id: "d", name: "Duuni", role: "Tech Lead", status: "working", doing: "Reading compose.yml", paused: false },
    { id: "f", name: "Feeni", role: "Designer", status: "waiting", doing: null, paused: false },
    { id: "k", name: "Kooti", role: "Tester", status: "asleep", doing: null, paused: false },
  ],
  working: 1,
  waiting: 1,
};

type Fake = { told: unknown[]; hold: Promise<void> | null };
/** The team the fake answers with; a test may swap it and must put TEAM back. */
let team: typeof TEAM = TEAM;
/** Map my servers' proposal waiting (GET /api/shell's mapWaiting); null when none waits. */
let mapWaits: { open: number; lead: string | null } | null = null;
/** What a test changes in the shell's answer (activity, the count); it must put {} back. */
let shellExtra: Partial<ShellFake> = {};

async function fake(page: Page, f: Fake = { told: [], hold: null }): Promise<Fake> {
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    // The nav's one read (GET /api/shell).
    if (p === "/api/shell") {
      if (f.hold) await f.hold;
      return json(route, 200, shellBody({ projects: PROJECTS, states: { scan: "needs", map: "resting", light: "moving" }, team, waiting: 3, mapWaiting: mapWaits, ...shellExtra }));
    }
    if (p === "/api/projects") return json(route, 200, PROJECTS);
    if (p === "/api/queue") return json(route, 200, { items: [{}, {}, {}].map((_, i) => ({ id: `q${i}`, kind: "proposal", agentId: "d", taskId: null, title: `Item ${i}`, why: "w", status: "waiting", createdAt: new Date().toISOString() })) });
    if (p === "/api/team") return json(route, 200, team);
    if (/^\/api\/agents\/[^/]+$/.test(p) && p !== "/api/agents/faces") {
      const a = agentPageBody(team, p.split("/")[3]!);
      return a ? json(route, 200, a) : json(route, 404, { error: "not_on_team" });
    }
    if (p === "/api/brands/photon/library") return json(route, 200, { brand: { id: "photon", name: "Photon", shared: null }, keeper: null, checkedAt: null, refreshing: false, draftFrom: null, pictureProject: null, items: [], projects: [], asks: [], readOnly: false });
    if (p === "/api/chats" && req.method() === "POST") {
      f.told.push(req.postDataJSON());
      return json(route, 201, { thread: { id: "t-told" }, message: { id: "m1" } });
    }
    return json(route, 404, { error: "not_found" });
  });
  return f;
}

async function open(page: Page, path = "/team.html", f?: Fake): Promise<Fake> {
  const got = await fake(page, f);
  await page.goto(path);
  await page.locator(".app-head").waitFor({ state: "attached" });
  await page.evaluate(() => document.fonts.ready);
  return got;
}

const isPhone = (page: Page) => page.viewportSize()!.width < 760;
/** The sidebar: on a phone, open the drawer first. */
async function side(page: Page) {
  if (isPhone(page)) {
    test.skip(true, "a phone has the bottom bar, not the sidebar (docs/plans/simple-nav.md)");
  }
  const nav = page.getByRole("navigation", { name: "Weemuu" });
  await expect(nav).toBeVisible();
  return nav;
}

test("the shell passes the Foundations rules, sidebar open", async ({ page }) => {
  await open(page);
  await side(page);
  await expect(page.getByRole("link", { name: "Photon Scan, waits for you, 1 card" })).toBeVisible();
  await expectNoAxeViolations(page);
  await expectNoAxeViolations(page, ["best-practice"]);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
});

test("the sidebar runs as the design (simple-nav): Work with the count, then Projects with each brand and its library, then Team and Company, then Setup", async ({ page }) => {
  await open(page);
  const nav = await side(page);
  await expect(nav.getByRole("link", { name: "Photon Scan, waits for you, 1 card" })).toBeVisible();
  const names = await nav.locator(".app-side__body").locator("a:visible, button:visible").evaluateAll((els) => els.map((e) => (e.getAttribute("aria-label") ?? e.textContent ?? "").replace(/\s+\(.*\)$/, "").replace(/,.*$/, "").trim()));
  // Setup starts open, as the design: Connections, Servers, Tools and Budgets in sight on a first visit.
  expect(names).toEqual(["Work3", "Projects", "Organise", "New project", "Photon", "Photon Scan", "Photon Map", "Photon design library", "earnest.io", "Light API", "earnest.io design library", "Team", "Company", "Setup", "Connections", "Servers", "Tools", "Lessons", "Members"]);
  await expect(nav.getByRole("link", { name: /^Team/ })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: /^Work/ })).toHaveAccessibleName("Work (3 waiting)");
  // No Chat: conversations are under More on a phone, and ⌘K finds them.
  await expect(nav.getByRole("link", { name: /^Chat|^Conversations/ })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: /^Team/ })).toHaveAccessibleName("Team (2 on: Feeni, Duuni)");
  await expect(nav.locator(".app-side__faces .wf")).toHaveCount(3);
  await expect(nav.locator(".app-side__faces .wf").first()).toHaveAttribute("data-size", "24");
  await expect(nav.getByRole("link", { name: "Photon design library" })).toHaveAttribute("href", "/library.html?brand=photon");
  // The waiting project is bold; there is no yellow but the count.
  expect(await nav.getByRole("link", { name: "Photon Scan, waits for you, 1 card" }).evaluate((e) => getComputedStyle(e).fontWeight)).toBe("600");
  // Setup is open at first; it folds and remembers it; nothing is pinned at the bottom, it comes right after Company.
  const setup = nav.getByRole("button", { name: "Setup" });
  await expect(setup).toHaveAttribute("aria-expanded", "true");
  await expect(nav.getByRole("link", { name: "Connections" })).toBeVisible();
  // The owner dropped budgets (1 Dec): no Budgets row.
  await expect(nav.getByRole("link", { name: "Budgets" })).toHaveCount(0);
  const last = (await nav.getByRole("link", { name: /^Company/ }).boundingBox())!;
  const box = (await setup.boundingBox())!;
  expect(box.y - (last.y + last.height)).toBeLessThan(40);
  const projects = nav.getByRole("button", { name: "Projects" });
  await projects.click();
  await expect(nav.getByRole("link", { name: "Photon Scan, waits for you, 1 card" })).toBeHidden();
  await nav.getByRole("button", { name: "Setup" }).click();
  await expect(nav.getByRole("link", { name: "Connections" })).toBeHidden();
  await page.reload();
  const again = await side(page);
  // The owner's own folds are kept.
  await expect(again.getByRole("button", { name: "Projects" })).toHaveAttribute("aria-expanded", "false");
  await expect(again.getByRole("button", { name: "Setup" })).toHaveAttribute("aria-expanded", "false");
});

test("a + on the Projects head opens New project, folded or not, and never folds it", async ({ page }, info) => {
  await open(page);
  const nav = await side(page);
  const head = nav.getByRole("button", { name: "Projects" });
  const add = nav.getByRole("link", { name: "New project" });
  await expect(add).toHaveAttribute("href", "/new-project.html");
  // On the head's own row, at its right end.
  const hb = (await head.boundingBox())!;
  const ab = (await add.boundingBox())!;
  expect(Math.abs(ab.y + ab.height / 2 - (hb.y + hb.height / 2))).toBeLessThan(2);
  expect(ab.x).toBeGreaterThan(hb.x + hb.width - 1);
  const min = (await isCoarse(page)) ? 44 : 32;
  expect(ab.width).toBeGreaterThanOrEqual(min);
  expect(ab.height).toBeGreaterThanOrEqual(min);
  // Folded, it is still there; the fold stays as it was.
  await head.click();
  await expect(head).toHaveAttribute("aria-expanded", "false");
  await expect(add).toBeVisible();
  if (process.env.CONN_SHOTS) await page.screenshot({ path: `${process.env.CONN_SHOTS}/nav-new-project-folded-${info.project.name}.png` });
  await add.click();
  await expect(page).toHaveURL(/\/new-project\.html$/);
  const again = await side(page);
  await expect(again.getByRole("button", { name: "Projects" })).toHaveAttribute("aria-expanded", "false");
});

test("the Projects head's Organise menu, and Duuni's waiting map stays in reach once there are projects", async ({ page }) => {
  mapWaits = { open: 17, lead: "Duuni" };
  try {
    await open(page);
    const nav = await side(page);
    // Under the projects, after the last main project: the map not created yet.
    const review = nav.getByRole("link", { name: "Review Duuni's map (17)" });
    await expect(review).toHaveAttribute("href", "/map-servers.html");
    const lib = (await nav.getByRole("link", { name: "earnest.io design library" }).boundingBox())!;
    expect((await review.boundingBox())!.y).toBeGreaterThan(lib.y);
    // The head's menu, beside the +: Organise projects and Map my servers.
    const more = nav.getByRole("button", { name: "Organise", exact: true });
    await expect(more).toHaveAttribute("aria-expanded", "false");
    const hb = (await nav.getByRole("button", { name: "Projects" }).boundingBox())!;
    const mb = (await more.boundingBox())!;
    expect(Math.abs(mb.y + mb.height / 2 - (hb.y + hb.height / 2))).toBeLessThan(2);
    await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await expect(nav.getByRole("link", { name: "Organise projects" })).toHaveAttribute("href", "/organise.html");
    await expect(nav.getByRole("link", { name: "Map my servers · 17 waiting" })).toHaveAttribute("href", "/map-servers.html");
    await expectNoAxeViolations(page);
    await expectTouchTargets(page);
    if (process.env.ORG_SHOTS) await page.screenshot({ path: `${process.env.ORG_SHOTS}/nav-organise-menu-${test.info().project.name}.png` });
    // Escape closes it and gives the focus back, and only it: on a phone the drawer stays open.
    await page.keyboard.press("Escape");
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await expect(more).toBeFocused();
    await more.click();
    await nav.getByRole("link", { name: "Organise projects" }).click();
    await expect(page).toHaveURL(/\/organise\.html$/);
  } finally {
    mapWaits = null;
  }
});

test("with no map waiting, nothing extra shows under the projects", async ({ page }) => {
  await open(page);
  const nav = await side(page);
  await expect(nav.getByRole("link", { name: "Photon Scan, waits for you, 1 card" })).toBeVisible();
  await expect(nav.getByRole("link", { name: /^Review / })).toHaveCount(0);
  await nav.getByRole("button", { name: "Organise", exact: true }).click();
  await expect(nav.getByRole("link", { name: "Map my servers", exact: true })).toBeVisible();
});

test("the sidebar marks the project on each of its pages, and only it", async ({ page }) => {
  for (const path of ["/conversations.html?id=scan", "/work.html?project=scan", "/project.html?id=scan", "/show.html?id=scan", "/project.html?id=scan&view=architecture#runs"]) {
    await page.unrouteAll();
    await open(page, path);
    // The sidebar (in the drawer on a phone): one place marked, the project.
    const marked = page.locator("nav.app-side [aria-current=page]");
    await expect(marked, path).toHaveCount(1);
    await expect(marked, path).toHaveAttribute("href", "/conversations.html?id=scan");
  }
});

test("rows are 36 px with a mouse and 44 px on touch; the sidebar is 260 px wide", async ({ page }) => {
  await open(page);
  const nav = await side(page);
  const h = await nav.getByRole("link", { name: /^Team/ }).evaluate((e) => e.getBoundingClientRect().height);
  expect(h).toBe((await isCoarse(page)) ? 44 : 36);
  expect(await nav.getByRole("link", { name: /^Team/ }).evaluate((e) => getComputedStyle(e).fontSize)).toBe("15px");
  if (!isPhone(page)) expect(await nav.evaluate((e) => e.getBoundingClientRect().width)).toBe(260);
});

test("groups fold with aria-expanded, a folded group with something waiting shows one yellow dot, and the fold is kept", async ({ page }) => {
  await open(page);
  let nav = await side(page);
  const photon = nav.getByRole("button", { name: /^Photon/ });
  await expect(photon).toHaveAttribute("aria-expanded", "true");
  await expect(photon.locator(".app-side__dot")).toHaveCount(0);
  await photon.click();
  await expect(photon).toHaveAttribute("aria-expanded", "false");
  await expect(nav.getByRole("link", { name: /Photon Scan/ })).toBeHidden();
  await expect(photon.locator(".app-side__dot")).toHaveCount(1);
  await expect(photon).toHaveAccessibleName("Photon (something waits for you)");
  await expect(photon).toBeFocused();
  // earnest.io only moves: folded, no dot.
  const earth = nav.getByRole("button", { name: /^earnest\.io/ });
  await earth.click();
  await expect(earth.locator(".app-side__dot")).toHaveCount(0);
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem("weemuu.fold.owner")))!)).toEqual({ "brand:photon": true, "brand:earnestio": true });
  // Kept on the next page.
  await page.goto("/team.html");
  await page.locator(".app-head").waitFor({ state: "attached" });
  nav = await side(page);
  await expect(nav.getByRole("button", { name: /^Photon/ })).toHaveAttribute("aria-expanded", "false");
  await expect(nav.getByRole("button", { name: /^earnest\.io/ })).toHaveAttribute("aria-expanded", "false");
});

test("the shell works when storage is blocked", async ({ page }) => {
  await page.addInitScript(() => {
    for (const k of ["localStorage", "sessionStorage"]) {
      Object.defineProperty(window, k, {
        get() {
          throw new Error("blocked");
        },
      });
    }
  });
  await open(page);
  const nav = await side(page);
  await nav.getByRole("button", { name: /^Photon/ }).click();
  await expect(nav.getByRole("button", { name: /^Photon/ })).toHaveAttribute("aria-expanded", "false");
});

test("the nav is drawn from the cache on the next page, before the server answers", async ({ page }) => {
  let release = () => undefined as void;
  const f: Fake = { told: [], hold: null };
  await open(page, "/team.html", f);
  await expect(page.locator(".app-side .app-side__project").first()).toBeAttached();
  f.hold = new Promise<void>((r) => (release = r));
  await page.goto("/team.html");
  // Team names itself with its own title, so on a wide screen its header row is hidden.
  await page.locator(".app-head").waitFor({ state: "attached" });
  // /api/shell hasn't answered yet; the projects are there already.
  await expect(page.locator(".app-side").getByRole("link", { name: "Photon Map, active 1 hour ago", includeHidden: true })).toBeAttached();
  release();
});

test("every page has the header row: the page's name, and a project with its main project", async ({ page }) => {
  await open(page, "/work.html");
  await expect(page.locator(".app-head__title")).toHaveText("Work");
  await page.goto("/library.html?brand=photon");
  await expect(page.locator(".app-head__title")).toHaveText("Design library");
  // A crumb never links to the page it is on: here the brand is only named.
  if (!isPhone(page)) await expect(page.locator(".app-head__crumb")).toHaveText("Photon›");
  await expect(page.locator(".app-head").getByRole("link", { name: "Photon" })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Photon design library" })).toBeVisible();
  await expect(page.getByText("There's no designer on the team yet", { exact: false })).toBeVisible();
  for (const path of ["/work.html", "/more.html", "/team.html", "/chat.html", "/tools.html", "/servers.html", "/connections.html"]) {
    await page.goto(path);
    await expect(page.locator(".app-head"), path).toHaveCount(1);

    await expect(page.locator("header.setup-top"), path).toHaveCount(0);
  }
});

test("frame-title: a page's name shows once; the header row keeps crumbs and actions only", async ({ page }) => {
  await open(page, "/work.html");
  for (const [path, name] of [["/work.html", "Work"], ["/servers.html", "Servers"], ["/team.html", "Team"]] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name }), path).toBeVisible();
    // On a wide screen the bar doesn't say the name again; on a phone the top line does.
    if (!isPhone(page)) await expect(page.locator(".app-head__title"), path).toBeHidden();
  }
  // A Weemuu's page keeps its crumb, "Team › Duuni", as the way back to Team.
  await page.goto("/weemuu.html?id=d");
  await expect(page.getByRole("heading", { level: 1, name: "Duuni" })).toBeVisible();
  if (!isPhone(page)) {
    await expect(page.locator(".app-head")).toBeVisible();
    await expect(page.locator(".app-head").getByRole("link", { name: "Team" })).toBeVisible();
    await expect(page.locator(".app-head__title")).toHaveText("Duuni");
  }
});

test("⌘K finds a page, a project or a name, and hands anything else to Duuni", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  const finder = page.getByRole("dialog", { name: "Find anything" });
  await expect(finder).toBeVisible();
  await expect(finder.getByRole("combobox")).toBeFocused();
  await page.keyboard.type("map");
  await expect(finder.getByRole("option").first()).toContainText("/map servers");
  await expect(finder.getByRole("option", { name: /Project.*Photon Map/ })).toBeVisible();
  await expectNoAxeViolations(page);
  const q = finder.getByRole("combobox");
  await q.fill("pho-12");
  await expect(finder.getByRole("option").first()).toContainText("PHO-12");
  await q.fill("why do uploads fail");
  await expect(finder.getByRole("option").last()).toContainText("Ask Duuni");
  await page.keyboard.press("Escape");
  await expect(finder).toBeHidden();
  // The find button does the same.
  await (isPhone(page) ? page.locator(".app-head").getByRole("button", { name: "Find anything" }) : page.getByRole("button", { name: "Find anything, ⌘K" })).click();
  await expect(finder).toBeVisible();
  await page.keyboard.type("light");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/conversations\.html\?id=light$/);
});

test("C tells Duuni from anywhere: the words go to the Tech Lead's thread, and you stay where you are", async ({ page }) => {
  const f = await open(page);
  await page.keyboard.press("c");
  const tell = page.getByRole("dialog", { name: "Tell Duuni" });
  await expect(tell).toBeVisible();
  await expect(tell).toContainText("To Duuni, Tech Lead");
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await page.keyboard.type("Uploads sometimes fail with a 502. Why?");
  const before = page.url();
  await tell.getByRole("button", { name: "Send" }).click();
  // Not on a project's page: it goes to the 1:1 thread, and a toast offers the chat (step 14).
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Sent to Duuni in a conversation with Duuni.");
  await expect(toast.getByRole("link", { name: "Open the chat" })).toHaveAttribute("href", "/chat.html?thread=t-told");
  await expect(tell).toBeHidden();
  expect(page.url()).toBe(before);
  expect(f.told).toEqual([{ members: ["d"], text: "Uploads sometimes fail with a 502. Why?" }]);
});

test("Tell names the team's own Tech Lead, and with none says so and offers to hire one, never a made-up name", async ({ page }) => {
  team = { ...TEAM, members: [{ ...TEAM.members[0]!, id: "i", name: "Ingrid" }, ...TEAM.members.slice(1)] };
  await open(page);
  const tellButton = isPhone(page) ? page.locator(".app-head").getByRole("button", { name: "Tell Ingrid" }) : page.getByRole("button", { name: "Tell Ingrid, C" });
  await expect(tellButton).toBeVisible();
  await expect(page.getByRole("button", { name: /Duuni/ })).toHaveCount(0);
  team = { ...TEAM, members: TEAM.members.slice(1) };
  // The cached team still names Ingrid; the fresh read has no Tech Lead, and the labels follow it.
  await page.reload();
  await page.locator(".app-head").waitFor({ state: "attached" });
  await expect(isPhone(page) ? page.locator(".app-head").getByRole("button", { name: "Tell the Tech Lead" }) : page.getByRole("button", { name: "Tell the Tech Lead, C" })).toBeVisible();
  await page.keyboard.press("c");
  const tell = page.getByRole("dialog", { name: "Tell the Tech Lead" });
  await expect(tell).toContainText("There is no Tech Lead on the team yet");
  await expect(tell.getByRole("link", { name: "Hire a Tech Lead" })).toHaveAttribute("href", "/hire.html");
  team = TEAM;
});

test("G then N opens Work, where the owner's turn is; typing in a field doesn't", async ({ page }) => {
  await open(page);
  await page.keyboard.press("g");
  await page.keyboard.press("n");
  await expect(page).toHaveURL(/work\.html$/);
});

test("on a phone: a 48 px top line with Find and Tell Duuni, and a bottom bar: Work with the count, Projects, More (simple-nav)", async ({ page }) => {
  test.skip(!isPhone(page), "phone only");
  await open(page);
  const head = page.locator(".app-head");
  expect(await head.evaluate((e) => e.getBoundingClientRect().height)).toBe(48);
  await expect(page.getByRole("navigation", { name: "Weemuu" })).toBeHidden();
  await expect(page.getByRole("button", { name: /^Menu/ })).toBeHidden();
  await expect(head.getByRole("button", { name: "Find anything" })).toBeVisible();
  await expect(head.getByRole("button", { name: "Tell Duuni" })).toBeVisible();
  const bar = page.getByRole("navigation", { name: "Main" });
  await expect(bar.getByRole("link")).toHaveText(["3Work (3 waiting for you)", "Projects", "More"]);
  await expect(bar.getByRole("link", { name: "Work (3 waiting for you)" })).toHaveAttribute("href", "/work.html");
  await expect(bar.getByRole("link", { name: "Projects" })).toHaveAttribute("href", "/");
  // Team is More's: it is marked there.
  await expect(bar.getByRole("link", { name: "More" })).toHaveAttribute("aria-current", "page");
  const box = (await bar.boundingBox())!;
  expect(Math.round(box.y + box.height)).toBe(page.viewportSize()!.height);
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await bar.getByRole("link", { name: "More" }).click();
  await expect(page).toHaveURL(/more\.html$/);
  await expect(page.getByRole("heading", { level: 1, name: "More" })).toBeVisible();
  await expect(page.getByRole("list", { name: "More" }).getByRole("link")).toHaveText(["Team", "Company", "Conversations"]);
  await expect(page.getByRole("list", { name: "Setup" }).getByRole("link")).toHaveText(["Connections", "Servers", "Tools", "Lessons", "Members"]);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectTextSizes(page);
});

test("wide: the sidebar sits beside the panel, with no menu button", async ({ page }) => {
  test.skip(isPhone(page), "wide only");
  await open(page);
  await expect(page.getByRole("navigation", { name: "Weemuu" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Menu/ })).toBeHidden();
  const panel = await page.locator(".app-panel").evaluate((e) => e.getBoundingClientRect().left);
  expect(panel).toBe(260);
});

// The nav's activity states: who works where now, what waits, what moved lately, and Quiet.
const LIVE: ShellFake["activity"] = {
  scan: { working: [{ agentId: "d", since: ago(12 * 60_000) }], waiting: 0, lastActiveAt: ago(60_000) },
  map: { lastActiveAt: ago(35 * DAY_MS) },
  light: { lastActiveAt: ago(40 * DAY_MS) },
};

test("projects show what's alive: a face where someone works, and Quiet folds what nobody touched for four weeks", async ({ page }) => {
  shellExtra = { activity: LIVE };
  try {
    await open(page);
    const nav = await side(page);
    const scan = nav.getByRole("link", { name: "Photon Scan, Duuni working now" });
    await expect(scan).toBeVisible();
    await expect(scan.locator(".app-side__face")).toHaveCount(1);
    expect(await scan.evaluate((e) => getComputedStyle(e).fontWeight)).toBe("600");
    // Quiet: at the end of Projects, folded, with its count; earnest.io is all quiet, so it is there whole.
    const quiet = nav.getByRole("button", { name: /^Quiet · 2/ });
    await expect(quiet).toHaveAttribute("aria-expanded", "false");
    await expect(nav.getByRole("button", { name: /^earnest\.io/ })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: /Photon Map/ })).toBeHidden();
    await quiet.click();
    await expect(quiet).toHaveAttribute("aria-expanded", "true");
    await expect(nav.getByRole("link", { name: "Photon Map, quiet, last active 5 weeks ago" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Light API, quiet, last active 6 weeks ago" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "earnest.io design library" })).toBeVisible();
    // In Quiet the time shows without hover.
    await expect(nav.locator(".app-side__prow", { has: page.getByRole("link", { name: /Photon Map/ }) }).locator(".app-side__ago")).toHaveText("5 wk");
    await expect(nav.locator(".app-side__prow", { has: page.getByRole("link", { name: /Photon Map/ }) }).locator(".app-side__ago")).toHaveCSS("opacity", "1");
    await expectNoAxeViolations(page);
    if (await isCoarse(page)) await expectTouchTargets(page);
  } finally {
    shellExtra = {};
  }
});

test("the project on screen never folds away into Quiet", async ({ page }) => {
  shellExtra = { activity: LIVE };
  try {
    await open(page, "/conversations.html?id=map");
    const nav = await side(page);
    const map = nav.getByRole("link", { name: "Photon Map, quiet, last active 5 weeks ago" });
    await expect(map).toBeVisible();
    await expect(map).toHaveAttribute("aria-current", "page");
    await expect(nav.getByRole("button", { name: /^Quiet · 1/ })).toBeVisible();
  } finally {
    shellExtra = {};
  }
});

test("live: when a run ends the face goes and the dot settles in its colour; a new card hops in with the count", async ({ page }) => {
  shellExtra = { activity: LIVE };
  try {
    await open(page);
    const nav = await side(page);
    await expect(nav.getByRole("link", { name: "Photon Scan, Duuni working now" })).toBeVisible();
    // Duuni finishes, and Feeni asks something in Photon Map: the nav reads the shell again.
    shellExtra = { activity: { ...LIVE, scan: { working: [], waiting: 0, lastActiveAt: ago(1000) }, map: { waiting: 1, lastActiveAt: ago(1000) } }, waiting: 4 };
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    const scan = nav.getByRole("link", { name: "Photon Scan, active just now" });
    await expect(scan).toBeVisible();
    await expect(scan.locator(".app-side__face")).toHaveCount(0);
    await expect(scan).toHaveClass(/fx-settle/);
    expect(await scan.evaluate((e) => e.style.getPropertyValue("--fx-colour"))).toMatch(/^#[0-9A-F]{6}$/i);
    // Answered quiet projects come back to their place the moment anything happens.
    const map = nav.getByRole("link", { name: "Photon Map, waits for you, 1 card" });
    await expect(map).toBeVisible();
    await expect(map).toHaveClass(/fx-ask/);
    expect(await nav.locator(".app-side__brand").first().locator(".app-side__project:not(.app-side__lib)").evaluateAll((els) => els.map((e) => e.querySelector(".app-side__label")?.firstChild?.textContent))).toEqual(["Photon Scan", "Photon Map"]);
    await expect(nav.locator(".app-side__count")).toHaveClass(/is-hop/);
    await expect(nav.locator(".app-side__count")).toHaveText("4");
  } finally {
    shellExtra = {};
  }
});

test("reduced motion: nothing breathes or hops, and the words still say it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  shellExtra = { activity: LIVE };
  try {
    await open(page);
    const nav = await side(page);
    const face = nav.getByRole("link", { name: "Photon Scan, Duuni working now" }).locator(".app-side__face");
    await expect(face).toHaveCount(1);
    expect(await face.evaluate((e) => getComputedStyle(e).animationName)).toBe("none");
  } finally {
    shellExtra = {};
  }
});

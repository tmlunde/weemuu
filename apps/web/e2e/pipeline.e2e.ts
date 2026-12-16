// Work's Pipeline (docs/plans/process.md W3; boards Main and Phone): six step columns on a wide
// screen, step tabs on a phone with Your turn first; only the owner's turn is in weight.
import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { CHOICES } from "./work-fixtures.ts";

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const row = (o: Record<string, unknown>) => ({
  goal: "",
  doneWhen: [],
  limits: [],
  stuck: null,
  note: null,
  sentBack: false,
  proof: null,
  process: null,
  updatedAt: ago(5),
  stage: "working",
  path: "full",
  running: true,
  turnDue: false,
  inLine: false,
  parent: null,
  parts: [],
  waitsFor: null,
  ...o,
});
const VIEW = {
  inProgress: [
    row({ id: "1", name: "EGW-3", title: "Calm grey palette for weather", project: { id: "w", name: "earnest.io Weather" }, agent: "Test Tech Lead", agentId: "lead", step: "brief", stepAt: ago(5) }),
    row({ id: "2", name: "EAR-1", title: "Fresh look for the earnest.io main app", project: { id: "a", name: "earnest.io app" }, agent: "Test Designer", agentId: "designer", step: "design", stepAt: ago(180), stage: "review" }),
    row({ id: "3", name: "PHO-15", title: "Lens chart legend", project: { id: "p", name: "Photon" }, agent: "Test Reviewer", agentId: "rev", step: "brief", stepAt: ago(40), stage: "approved", running: false, inLine: true, turnDue: true, waitsFor: { name: "PHO-14", handedIn: false } }),
    row({ id: "4", name: "PHO-14", title: "Upload health per photo kiosk", project: { id: "p", name: "Photon" }, agent: "Test Reviewer", agentId: "rev", step: "build", stepAt: ago(60) }),
    row({ id: "5", name: "HAR-8", title: "Menu page in the dark", project: { id: "h", name: "Oldbox" }, agent: "Test Tech Lead", agentId: "lead", step: "verify", path: "small", stepAt: ago(20), running: false, turnDue: true }),
  ],
  proposed: [],
  done: [],
  doneTotal: 0,
  proposals: { perWeek: 2, agents: [] },
  choices: CHOICES,
  lanes: {
    now: [
      { agentId: "rev", name: "Test Reviewer", role: "reviewer", roleWord: "Reviewer", dri: null, heldBy: null, task: null },
      { agentId: "lead", name: "Test Tech Lead", role: "tech_lead", roleWord: "Tech Lead", dri: null, heldBy: null, task: null },
      { agentId: "designer", name: "Test Designer", role: "designer", roleWord: "Designer", dri: null, heldBy: null, task: null },
    ],
    lanes: [],
    stuck: [],
    summary: { working: 2, waiting: 1 },
  },
};

async function open(page: Page): Promise<void> {
  await page.route("**/api/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(VIEW) }));
  await page.goto("/work.html#pipeline");
  await page.locator(".pipe").waitFor();
  await page.evaluate(() => document.fonts.ready);
}

test("a wide screen opens Work on the Pipeline; a phone on the List (simple-nav)", async ({ page }) => {
  await page.route("**/api/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(VIEW) }));
  await page.goto("/work.html");
  await page.locator("main h1").waitFor();
  await expect(page.getByRole("tablist", { name: "Work" }).getByRole("tab", { selected: true })).toHaveText(page.viewportSize()!.width < 760 ? /^List/ : /^Pipeline/);
});

test("the Pipeline is Work's first tab: the floor, and where each task is", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("tab", { name: /^Pipeline/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".floor__say")).toHaveText("Test Designer waits for you. Test Tech Lead and Test Reviewer are at work.");
  await expect(page.locator(".mate__name")).toHaveText(["Test Tech Lead", "Test Designer", "Test Reviewer"]);
  const phone = page.viewportSize()!.width < 1280;
  if (!phone) {
    await expect(page.locator(".pipe-col__head")).toHaveText(["Brief2", "Design1", "Plan0", "Build1", "Verify1", "Ship0"]);
    const ear = page.getByRole("link", { name: /^EAR-1/ });
    await expect(ear).toHaveClass(/pipe-card--you/);
    await expect(ear).toContainText("Hand-in waits for your look");
    await expect(page.getByRole("link", { name: /^PHO-15/ })).toContainText("Starts after PHO-14");
    await expect(page.getByRole("link", { name: /^HAR-8/ })).toContainText("In line: Test Tech Lead is on EGW-3");
  } else {
    const tabs = page.getByRole("tablist", { name: "Steps" }).getByRole("tab");
    await expect(tabs.first()).toHaveText("Your turn1");
    await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(".pipe-phone .pipe-card")).toHaveCount(1);
    await page.getByRole("tab", { name: /^Brief/ }).click();
    await expect(page.locator(".pipe-phone .pipe-card")).toHaveCount(2);
    await expect(page.getByRole("link", { name: /^PHO-15/ })).toContainText("Starts after PHO-14");
  }
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-pipeline.png`), fullPage: true });
  await expect(page.getByRole("link", { name: /^EAR-1/ }).or(page.getByRole("link", { name: /^PHO-15/ })).first()).toHaveAttribute("href", /\/n\.html\?/);
});

test("the Pipeline passes the Foundations rules", async ({ page }) => {
  await open(page);
  await expectNoAxeViolations(page);
  await expectNoAxeViolations(page, ["best-practice"]);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
});

test("a task with parts is one card: the whole task on top, a row per part, the part that waits for you in weight", async ({ page }) => {
  const parts = [1, 2, 3].map((n) => ({ name: `EAR-1.${n}`, title: `Part ${n}`, step: "build", done: false, agent: "Duuni" }));
  // No Now rows: the floor shows the Weemuus that hold open work.
  const view = {
    ...VIEW,
    lanes: undefined,
    inProgress: [
      row({ id: "w", name: "EAR-1", title: "Fresh look for the earnest.io main app", project: { id: "a", name: "earnest.io app" }, agent: null, agentId: null, step: "build", running: false, parts }),
      row({ id: "p1", name: "EAR-1.1", title: "Rarity data: how rare the light is here", project: { id: "a", name: "earnest.io app" }, agent: "Duuni", agentId: "duuni", step: "build", running: false, parent: "EAR-1", asks: 2 }),
      row({ id: "p2", name: "EAR-1.2", title: "Today and the call screens", project: { id: "a", name: "earnest.io app" }, agent: "Duuni", agentId: "duuni", step: "build", stage: "approved", running: false, inLine: true, turnDue: true, parent: "EAR-1" }),
      row({ id: "p3", name: "EAR-1.3", title: "Wake me: one alarm before rare light", project: { id: "a", name: "earnest.io app" }, agent: "Duuni", agentId: "duuni", step: "build", stage: "approved", running: false, inLine: true, turnDue: true, parent: "EAR-1" }),
    ],
  };
  await page.route("**/api/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(view) }));
  await page.goto("/work.html#pipeline");
  await page.locator(".pipe").waitFor();
  await expect(page.locator(".floor__say")).toHaveText("Duuni waits for you. Nobody is at work.");
  const phone = page.viewportSize()!.width < 1280;
  if (phone) await expect(page.getByRole("tablist", { name: "Steps" }).getByRole("tab").first()).toHaveText("Your turn1");
  else await expect(page.locator(".pipe-col__head")).toHaveText(["Brief0", "Design0", "Plan0", "Build1", "Verify0", "Ship0"]);
  const rows = page.getByRole("list", { name: "EAR-1's parts" }).getByRole("link");
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("2 asks wait for you");
  await expect(rows.nth(1)).toContainText("In line: Duuni is on EAR-1.1");
  await expect(page.getByRole("link", { name: /^EAR-1 / })).toContainText("3 parts · 0 working · 0 in");
  await expect(rows.first()).toHaveAttribute("href", /\/n\.html\?EAR-1\.1/);
  await expect(page.locator(".pipe-group")).toHaveClass(/pipe-group--you/);
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-pipeline-grouped.png`), fullPage: true });
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
});

// A card dropped on another step moves it (POST /api/tasks/:ref/step); a drag never opens it.
async function openMoving(page: Page): Promise<unknown[]> {
  const posts: unknown[] = [];
  await page.route("**/api/**", (route) => {
    const req = route.request();
    if (req.method() === "POST" && /\/api\/tasks\/[^/]+\/step$/.test(new URL(req.url()).pathname)) {
      posts.push([new URL(req.url()).pathname, req.postDataJSON()]);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ moved: ["PHO-15"], left: [] }) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(VIEW) });
  });
  await page.goto("/work.html#pipeline");
  await page.locator(".pipe").waitFor();
  return posts;
}

test("drag a card to another step: on a wide screen onto its column, on a phone onto its step tab (press and hold)", async ({ page }) => {
  const posts = await openMoving(page);
  const phone = page.viewportSize()!.width < 1280;
  if (!phone) {
    const card = page.locator('[data-drag-ref="PHO-15"]');
    const to = page.locator('[data-drop-step="design"]');
    const a = (await card.boundingBox())!;
    const b = (await to.boundingBox())!;
    await page.mouse.move(a.x + 40, a.y + 20);
    await page.mouse.down();
    await page.mouse.move(a.x + 60, a.y + 40, { steps: 4 });
    await page.mouse.move(b.x + b.width / 2, b.y + 80, { steps: 8 });
    await expect(to).toHaveClass(/pipe-drop--over/);
    await page.mouse.up();
  } else {
    await page.getByRole("tab", { name: /^Brief/ }).click();
    const card = page.locator('[data-drag-ref="PHO-15"]');
    const a = (await card.boundingBox())!;
    const tab = page.getByRole("tab", { name: /^Design/ });
    const b = (await tab.boundingBox())!;
    // A touch: press and hold, then drag onto the Design tab.
    await card.dispatchEvent("pointerdown", { pointerType: "touch", button: 0, clientX: a.x + 40, clientY: a.y + 20, bubbles: true });
    await page.waitForTimeout(450);
    await page.evaluate((p) => window.dispatchEvent(new PointerEvent("pointermove", { pointerType: "touch", clientX: p.x, clientY: p.y, bubbles: true })), { x: b.x + b.width / 2, y: b.y + b.height / 2 });
    await expect(tab).toHaveClass(/pipe-drop--over/);
    await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointerup", { pointerType: "touch", bubbles: true })));
  }
  await expect.poll(() => posts).toEqual([["/api/tasks/PHO-15/step", { step: "design" }]]);
  // It stayed on Work: the drag didn't open the task.
  await expect(page).toHaveURL(/\/work\.html/);
});

test("a swipe still scrolls and a tap still opens: only a press and hold, or a mouse drag, moves a card", async ({ page }) => {
  const posts = await openMoving(page);
  const card = page.locator('[data-drag-ref="EAR-1"]');
  const a = (await card.boundingBox())!;
  await card.dispatchEvent("pointerdown", { pointerType: "touch", button: 0, clientX: a.x + 40, clientY: a.y + 20, bubbles: true });
  await page.evaluate((p) => window.dispatchEvent(new PointerEvent("pointermove", { pointerType: "touch", clientX: p.x, clientY: p.y + 60, bubbles: true })), { x: a.x + 40, y: a.y + 20 });
  await page.waitForTimeout(450);
  await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointerup", { pointerType: "touch", bubbles: true })));
  expect(posts).toEqual([]);
  await expect(page.locator(".pipe-ghost")).toHaveCount(0);
});

test("Mark done under a card waiting for you at Ship (12 Dec, EAR-28): asks about the unmerged pull request, then done", async ({ page }) => {
  const shipped = { ...VIEW, inProgress: [...VIEW.inProgress, row({ id: "6", name: "EAR-28", title: "Moon 2: catalog-api: special moons", project: { id: "w", name: "earnest.io web" }, agent: "Test Tech Lead", agentId: "lead", step: "ship", stepAt: ago(27 * 60), stage: "review", running: false })] };
  const posts: unknown[] = [];
  await page.route("**/api/**", (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    if (req.method() === "POST" && p === "/api/tasks/EAR-28/finish") {
      const body = req.postDataJSON() as { unmerged?: boolean };
      posts.push(body);
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body.unmerged ? { done: true, unmerged: ["catalog-api #11"], task: {} } : { done: false, unmerged: ["catalog-api #11"], task: {} }) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(shipped) });
  });
  await page.goto("/work.html#pipeline");
  await page.locator(".pipe").waitFor();
  if (page.viewportSize()!.width < 1280) await page.getByRole("tab", { name: /^Ship/ }).click();
  // Only the card at Ship has it: EAR-1 waits for review at Design, and has none.
  await expect(page.getByRole("button", { name: /^Mark .* done$/ })).toHaveCount(1);
  const asked: string[] = [];
  page.on("dialog", (d) => (asked.push(d.message()), d.accept()));
  await page.getByRole("button", { name: "Mark EAR-28 done" }).click();
  await expect(page.locator(".toast")).toContainText("EAR-28 is done.");
  expect(asked).toEqual(["catalog-api #11 isn't merged. Mark EAR-28 done anyway? Weemuu won't merge it, and the pull request stays open on GitHub."]);
  expect(posts).toEqual([{}, { unmerged: true }]);
  await expectTouchTargets(page);
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-pipeline-mark-done.png`), fullPage: true });
});

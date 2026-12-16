// Work (review 2) at phone and desktop sizes: the Foundations rules on each tab and state,
// keyboard tabs, the groups and rows, one project's empty state, and that agent text is shown as text. crew-server is faked in the browser.
import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTabsUnderTitle, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { CHOICES, NEXT_UP, NEXT_UP_STUCK, USAGE } from "./work-fixtures.ts";
import { answeredBody, itemsBody, type FakeItem } from "./shell-fixtures.ts";

type Task = Record<string, unknown>;

const base = (over: Task = {}): Task => ({
  id: "i1",
  title: "Add a hello script to crew-sandbox",
  agent: "Test Tech Lead",
  goal: "In tmlunde/crew-sandbox, add hello.sh that prints Hello from Weemuu",
  stage: "working",
  doneWhen: [
    { text: "crew-sandbox has hello.sh", ticked: true },
    { text: "The README says how to run hello.sh", ticked: false },
  ],
  limits: [{ label: "Review rounds", used: 1, limit: 2 }],
  stuck: null,
  note: null,
  sentBack: false,
  proof: null,
  updatedAt: "2026-11-17T10:00:00.000Z",
  name: "PHO-11",
  project: { id: "scan", name: "Photon Scan" },
  agentId: "a1",
  ...over,
});

const VIEW = {
  inProgress: [
    base({ id: "s1", title: "Fix the flaky gate test", name: null, project: null, stage: "stuck", stuck: { reason: "Sent back 2 times, the limit. It stopped instead of trying again.", note: "Still flaky on CI" } }),
    base(),
    base({ id: "b1", title: "Retry the docs fix", sentBack: true, note: "The link is still broken", limits: [{ label: "Review rounds", used: 2, limit: 2 }], doneWhen: [{ text: "Docs link works", ticked: false }] }),
    base({ id: "r1", title: "<img src=x onerror=alert(1)> Tidy the README", stage: "review", proof: "PR #3 on crew-sandbox\nchecks green" }),
  ],
  proposed: [base({ id: "p1", stage: "proposed", title: "Add a licence file", limits: [{ label: "Review rounds", used: 0, limit: 2 }] })],
  done: [],
  doneTotal: 0,
  proposals: { perWeek: 2, agents: [{ agent: "Test Reviewer", left: 2 }, { agent: "Test Tech Lead", left: 1 }] },
  // Part 7: what New task offers comes with Work's one answer.
  choices: CHOICES,
};

async function open(page: Page, hash = "", reply: { status: number; body: unknown } = { status: 200, body: VIEW }): Promise<void> {
  await page.route("**/api/**", (route) => {
    return route.fulfill({ status: reply.status, contentType: "application/json", body: JSON.stringify(reply.body) });
  });
  // The list is one tab past the Pipeline (pipeline.e2e.ts has the Pipeline). From a blank page, so a
  // second open of the same address loads it again, not only its hash.
  await page.goto("about:blank");
  await page.goto(`/work.html${hash || "#active"}`);
  await page.locator("main h1").waitFor();
  await page.evaluate(() => document.fonts.ready);
}

async function foundations(page: Page): Promise<void> {
  await expectNoAxeViolations(page);
  await expectNoAxeViolations(page, ["best-practice"]);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
}

const STATES: [string, string, { status: number; body: unknown } | undefined][] = [
  ["Active", "", undefined],
  ["Finished, empty", "#finished", undefined],
  ["one project with nothing on the go", "?project=map", undefined],
  ["signed out", "", { status: 401, body: { error: "signed_out" } }],
  ["off", "", { status: 503, body: { error: "work_off" } }],
];

for (const [name, hash, reply] of STATES) {
  test(`${name} passes the Foundations rules`, async ({ page }) => {
    await open(page, hash, reply);
    await foundations(page);
  });
}

test("Active is grouped Waiting for you, Working, Next and Stopped, with status in calm words", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Work");
  const groups = page.getByRole("tabpanel").getByRole("heading", { level: 2 });
  await expect(groups).toHaveText(["Waiting for you2", "Working2", "Stopped1"]);
  const waiting = page.getByRole("region", { name: /^Waiting for you/ });
  await expect(waiting.getByRole("link")).toHaveCount(2);
  const review = waiting.getByRole("link").first();
  await expect(review).toContainText("PHO-11");
  await expect(review).toContainText("Photon Scan · to review");
  await expect(review.locator(".work-row__status")).toHaveText("Waiting for you");
  expect(await review.locator(".work-row__status").evaluate((el) => getComputedStyle(el).fontWeight)).toBe("600");
  await expect(review).toHaveAttribute("href", "/n.html?PHO-11");
  expect(await review.locator(".crew-avatar").evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBe(32);
  const stopped = page.getByRole("region", { name: /^Stopped/ });
  await expect(stopped).toContainText("Sent back 2 times, the limit.");
  await expect(stopped.locator(".work-row__status")).toHaveText("Stopped");
  await expect(page.getByRole("region", { name: /^Working/ }).getByRole("link").last()).toContainText("Working on your note");
  // No yellow on this page: nothing here is pressed to answer.
  const yellow = await page.locator("main *").evaluateAll((els) => els.filter((el) => /255, 214, 10/.test(getComputedStyle(el).backgroundColor)).length);
  expect(yellow).toBe(0);
  await expect(page.getByRole("tabpanel")).toContainText("Proposals left this week, of 2 each: Test Reviewer 2, Test Tech Lead 1.");
  await expect(page.getByRole("status")).toHaveText("Work loaded: 5 active, 0 finished.");
});

// One fixed process, step 13: a step of a task's plan says its stage in Work's older groups, as
// Now and the tray do ("Build · step 3 of 4"; a short task "Verify · short", with no count).
test("a task's step says its stage in its row; other work keeps its words", async ({ page }) => {
  const view = {
    ...VIEW,
    inProgress: [
      base({ id: "w1", name: "PHO-11.3", title: "Retry on 502", process: "Build · step 3 of 4" }),
      base({ id: "w2", name: "PHO-22.2", title: "Verify the typo fix", agentId: "k1", agent: "Kooti", process: "Verify · short" }),
      base({ id: "w3", name: "PHO-24.2", title: "Draft the plan", stage: "approved", process: "Design and plan" }),
      base({ id: "w4", title: "Add a hello script to crew-sandbox" }),
    ],
    proposed: [],
  };
  await open(page, "", { status: 200, body: view });
  const row = (name: string) => page.locator(".work-row").filter({ hasText: name });
  await expect(row("Retry on 502").locator(".work-row__status")).toHaveText("Build · step 3 of 4");
  await expect(row("Verify the typo fix").locator(".work-row__status")).toHaveText("Verify · short");
  await expect(row("Draft the plan").locator(".work-row__status")).toHaveText("Design and plan");
  await expect(row("Add a hello script").locator(".work-row__status")).toHaveText("Working");
  await foundations(page);
});

test("the Active and Finished tabs start under the title, close to it", async ({ page }) => {
  await open(page);
  await expectTabsUnderTitle(page, page.getByRole("tablist", { name: "Work" }));
});

test("agent text is shown as text, never as HTML", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("link", { name: /<img src=x onerror=alert\(1\)> Tidy the README/ })).toBeVisible();
  await expect(page.locator("main img:not(.wf-still)")).toHaveCount(0);
});

test("three tabs, Pipeline, List and Finished, work from the keyboard and show their counts", async ({ page }) => {
  await open(page);
  const tab = (name: RegExp) => page.getByRole("tab", { name });
  await expect(page.getByRole("tab")).toHaveCount(3);
  await expect(tab(/^List/)).toHaveAttribute("aria-selected", "true");
  await expect(tab(/^List/)).toContainText("5");
  await expect(tab(/^Pipeline/)).toContainText("5");
  await tab(/^List/).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab(/^Finished/)).toBeFocused();
  await expect(tab(/^Finished/)).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel")).toContainText("Nothing finished yet.");
  await expect(page).toHaveURL(/#finished$/);
});

test("opens on the tab named in the address", async ({ page }) => {
  await open(page, "#finished");
  await expect(page.getByRole("tab", { name: /^Finished/ })).toHaveAttribute("aria-selected", "true");
});

test("one project with nothing on the go: one line at 17, one at 13, and Ask for a plan", async ({ page }) => {
  await open(page, "?project=map");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Photon Map · Work");
  // The bar is the same on every project tab: the project's name, then its tabs.
  if (page.viewportSize()!.width >= 760) await expect(page.locator(".app-head__title")).toBeVisible();
  await expect(page.locator(".app-head__title")).toHaveText("Photon Map");
  const title = page.getByText("Nothing on the go in Photon Map.");
  expect(await title.evaluate((el) => getComputedStyle(el).fontSize)).toBe("17px");
  expect(await page.getByText("Ask Duuni for a plan; nothing starts without your yes.").evaluate((el) => getComputedStyle(el).fontSize)).toBe("13px");
  await expect(page.getByRole("link", { name: "Ask for a plan" })).toHaveAttribute("href", "/chat.html?project=map&say=Make%20a%20plan%20for%20");
  await expect(page.getByText(/How plans work/)).toHaveCount(0);
  await expect(page.getByRole("tab")).toHaveCount(0);
});

test("one project's work only", async ({ page }) => {
  await open(page, "?project=scan");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Photon Scan · Work");
  await expect(page.getByRole("tabpanel").getByRole("link", { name: /Fix the flaky gate test/ })).toHaveCount(0);
});

test("signed out offers sign-in, and off says to finish setup", async ({ page }) => {
  await open(page, "", { status: 401, body: { error: "signed_out" } });
  await expect(page.getByRole("alert")).toHaveText("Sign in to see the work.");
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", /^\/\?next=%2F/);
  await open(page, "", { status: 503, body: { error: "work_off" } });
  await expect(page.getByRole("alert")).toContainText("off until setup is finished");
});

// ---- Now (one task per Weemuu) and New task (part 7: GET /api/work and POST /api/tasks only).

async function openLanes(page: Page, lanes: unknown = { ...NEXT_UP, lanes: [] }, month: unknown = USAGE): Promise<string[]> {
  const posts: string[] = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (p === "/api/tasks" && req.method() === "POST") {
      posts.push(req.postData() ?? "");
      return json(201, { ref: "PHS-1", chatId: "c1", task: {} });
    }
    if (p === "/api/work") return json(200, { ...VIEW, lanes, ...(month ? { month } : {}) });
    return json(404, { error: "not_found" });
  });
  await page.goto("about:blank");
  await page.goto("/work.html#active");
  await page.locator("main h1").waitFor();
  await page.getByRole("heading", { name: /^Now/ }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  return posts;
}

const shot = async (page: Page, name: string) => {
  const w = page.viewportSize()?.width ?? 0;
  await page.screenshot({ path: test.info().outputPath(`app-${w}-${name}.png`), fullPage: true });
};

test("Now: one row per Weemuu, its task and its state, above today's groups", async ({ page }) => {
  await openLanes(page);
  const lanes = page.getByRole("region", { name: "Now" });
  await expect(lanes.locator(".work-lanes__meta")).toHaveText("3 working · 1 waits for you · This month $96 of $260 · 412 of 520 runs");
  const now = page.getByRole("list", { name: /^Now/ }).locator("li");
  await expect(now.locator(".work-lane__title")).toHaveText(["Duuni · PHO-11 Scan API: retry on 502", "Kooti · PHO-22 Typo on the upload page", "Feeni · PMAP-4 Night mode for the map", "Formi"]);
  await expect(now.locator(".work-st")).toHaveText(["Build · step 3 of 4", "Verify · short", "Design", "Resting"]);
  await expect(now.first().getByRole("link")).toHaveAttribute("href", "/n.html?PHO-11");
  await expect(now.last().getByRole("link")).toHaveCount(0);
  expect(await now.first().locator(".crew-avatar").evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBe(32);
  // No order to keep any more: no Next up, no arrows.
  await expect(page.getByRole("heading", { name: /^Next up for/ })).toHaveCount(0);
  await expect(page.locator("button.work-lane__move")).toHaveCount(0);
  const groups = page.getByRole("tabpanel").locator("h2.work-group__head");
  await expect(groups).toHaveText(["Waiting for you2", "Working2", "Stopped1"]);
  const below = await page.evaluate(() => document.querySelector(".work-lanes")!.getBoundingClientRect().bottom <= document.querySelector(".work-group")!.getBoundingClientRect().top);
  expect(below).toBe(true);
  const yellow = await page.locator("main *").evaluateAll((els) => els.filter((el) => /255, 214, 10/.test(getComputedStyle(el).backgroundColor)).length);
  expect(yellow).toBe(0);
  await foundations(page);
  await shot(page, "work");
});

test("a member's Work: the server sends no month, so the meta line says nothing of cost; the owner's without budgets says what the month used", async ({ page }) => {
  await openLanes(page, undefined, null);
  await expect(page.locator(".work-lanes__meta")).toHaveText("3 working · 1 waits for you");
  await expect(page.getByText(/This month/)).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await openLanes(page, undefined, { team: { estimatedUsd: { used: 12.5, limit: 0 }, runs: { used: 3, limit: 0 } } });
  await expect(page.locator(".work-lanes__meta")).toHaveText("3 working · 1 waits for you · This month $13 · 3 runs");
});

test("New task: a project, a title, what it achieves and who does it; made and started, then its record", async ({ page }) => {
  const posts = await openLanes(page);
  await page.getByRole("button", { name: "New task" }).click();
  const form = page.getByRole("form", { name: "New task" });
  await expect(form.getByLabel("Project")).toHaveValue("scan");
  await form.getByLabel("Title").fill("Show which posts are sending");
  await form.getByLabel("What it should achieve").fill("On the site page.");
  await form.getByLabel("Who does it").selectOption({ label: "Duuni · Tech Lead" });
  await expect(form.getByLabel("Start now")).toBeChecked();
  await foundations(page);
  await shot(page, "work-new");
  await form.getByRole("button", { name: "Make the task" }).click();
  await expect(page).toHaveURL(/\/n\.html\?PHS-1$/);
  expect(JSON.parse(posts[0]!)).toEqual({ projectId: "scan", title: "Show which posts are sending", goal: "On the site page.", agentId: "lead", start: true });
});

test("New task without a title says so and sends nothing", async ({ page }) => {
  const posts = await openLanes(page);
  await page.getByRole("button", { name: "New task" }).click();
  await page.getByRole("button", { name: "Make the task" }).click();
  await expect(page.getByRole("alert")).toHaveText("Give it a title.");
  expect(posts).toEqual([]);
});

test("a stuck task holding Duuni: the banner, the yellow Answer, and Duuni held in Now", async ({ page }) => {
  await openLanes(page, { ...NEXT_UP_STUCK, lanes: [] });
  await expect(page.locator(".work-lanes__meta")).toHaveText("2 working · 2 wait for you · This month $96 of $260 · 412 of 520 runs");
  const banner = page.locator(".work-lanes__stuck");
  await expect(banner).toHaveText("LENS-5 is stuck, and its work lives in Duuni's copy. Duuni starts nothing else until you answer it. PHO-24, PHO-23 and PHO-25 wait.Answer LENS-5");
  const answer = banner.getByRole("link", { name: "Answer LENS-5" });
  await expect(answer).toHaveAttribute("href", "/n.html?item=q-stuck-1");
  await expect(answer).toHaveCSS("background-color", "rgb(255, 214, 10)");
  const duuni = page.getByRole("list", { name: /^Now/ }).locator("li").first();
  await expect(duuni.locator(".work-lane__sub")).toHaveText("Held by LENS-5, which is stuck");
  await foundations(page);
  await shot(page, "work-stuck");
});

// Your turn (docs/plans/simple-nav.md): Needs you's asks at the top of Work, answered in place.
const ASK_A = "aaaaaaaa-1111-4111-8111-111111111111";
const ASK_B = "bbbbbbbb-2222-4222-8222-222222222222";
const ASKS: FakeItem[] = [
  { id: ASK_B, kind: "proposal", title: "Proposal: Stream uploads to disk", agent: { id: "a1", name: "Duuni", role: "Tech Lead" }, createdAt: "2026-12-16T10:00:00.000Z" },
  { id: ASK_A, kind: "question", title: "Knots or m/s by default?", agent: { id: "a1", name: "Duuni", role: "Tech Lead" }, taskRef: "PHO-11", payload: { question: "Knots or m/s by default?", options: ["Knots", "m/s"] }, createdAt: "2026-12-16T09:00:00.000Z" },
];

async function withAsks(page: Page, hash = "#active", asks: FakeItem[] = ASKS): Promise<{ answered: string[] }> {
  const got = { answered: [] as string[] };
  let open = asks;
  await page.route("**/api/**", (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/items") return json(itemsBody(open));
    const m = /^\/api\/items\/([^/]+)\/answer$/.exec(path);
    if (m && req.method() === "POST") {
      got.answered.push(m[1]!);
      const it = open.find((i) => i.id === m[1])!;
      open = open.filter((i) => i.id !== m[1]);
      return json(answeredBody(it, req.postDataJSON() as { choice?: string }));
    }
    if (path === "/api/party") return json({ parties: [] });
    return json(VIEW);
  });
  await page.goto("about:blank");
  await page.goto(`/work.html${hash}`);
  await page.locator("main h1").waitFor();
  await page.evaluate(() => document.fonts.ready);
  return got;
}

test("Your turn: every ask for the owner above the tabs, the longest waiting first, each answered in place", async ({ page }) => {
  const got = await withAsks(page);
  const turn = page.getByRole("region", { name: "Your turn · 2" });
  await expect(turn).toBeVisible();
  await expect(turn.getByRole("heading", { level: 3 })).toHaveText([/Knots or m\/s/, /Stream uploads to disk/]);
  // Above the tabs.
  const turnBox = (await turn.boundingBox())!;
  const tabs = (await page.getByRole("tablist").boundingBox())!;
  expect(turnBox.y + turnBox.height).toBeLessThanOrEqual(tabs.y);
  await foundations(page);
  await turn.getByRole("button", { name: "Make it a task" }).click();
  await expect.poll(() => got.answered).toEqual([ASK_B]);
  // The heading counts what still waits; the answer stays below it with Undo.
  await expect(page.getByRole("heading", { level: 2, name: "Your turn · 1" })).toBeVisible();
});

test("an ask's address opens it in Your turn: #<id>, and Needs you's old #all/<id>", async ({ page }) => {
  // Under 760 px Work opens on the List; the wide screen's Pipeline has its own data (pipeline.e2e.ts).
  test.skip(page.viewportSize()!.width >= 1280, "the Pipeline opens here; pipeline.e2e.ts has its data");
  await withAsks(page, `#all/${ASK_B}`);
  const target = page.locator(`#ask-${ASK_B}`);
  await expect(target).toHaveClass(/is-target/);
  await expect(target.getByRole("heading", { level: 3 })).toBeFocused();
  // The address isn't a tab: the page opens on its usual tab.
  await expect(page.getByRole("tablist", { name: "Work" }).getByRole("tab", { selected: true })).toHaveText(page.viewportSize()!.width < 760 ? /^List/ : /^Pipeline/);
});

test("nothing waiting: no Your turn at all", async ({ page }) => {
  await withAsks(page, "#active", []);
  await expect(page.getByRole("tab", { name: /^List/ })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Your turn/ })).toHaveCount(0);
});

test("a phone opens Work on the List", async ({ page }) => {
  test.skip(page.viewportSize()!.width >= 760, "a phone only; pipeline.e2e.ts has the wide screen's Pipeline first");
  await withAsks(page, "", []);
  await expect(page.getByRole("tablist", { name: "Work" }).getByRole("tab", { selected: true })).toHaveText(/^List/);
});

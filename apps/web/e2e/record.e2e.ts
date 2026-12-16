// One record per name (/n.html?PHO-12), at phone and desktop sizes: the Foundations rules, a
// plan with its named steps, a step as its task, and an unknown name. crew-server is faked.
import { expect, test, type Page, type Route } from "@playwright/test";
// First, so the fixtures below are built in the noon zone (see noon-zone.ts).
import { atNoon } from "./noon-zone.ts";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { WORK_FULL, WORK_SHORT } from "./work-fixtures.ts";
import { briefRecord } from "./brief-fixtures.ts";
import { at, DUUNI, fakeItems, freshItems, THREAD_ID } from "./items-fixtures.ts";
import { fakeTask, freshTask } from "./task-fixtures.ts";
import { shellBody } from "./shell-fixtures.ts";

// Times from today must print as HH:MM at any hour, also just after midnight.
atNoon();

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const PLAN = {
  id: "0f0e0d0c-0b0a-4908-8706-050403020100",
  goal: "Winch drum. A 3D model, a drawing sheet, and a README on how to build it.",
  summary: "Formi models the drum, draws it in mm, and writes how to build it.",
  status: "approved",
  leadAgentId: "lead",
  steps: [
    { id: "s1", title: "3D model", goal: "STEP and STL in cad/winch-drum/", agentId: "formi", doneWhen: ["x"], review: true, taskId: "t1", stage: "done" },
    { id: "s2", title: "Drawing sheet", goal: "A dimensioned PDF", agentId: "formi", doneWhen: ["x"], review: false, taskId: "t2", stage: "working" },
    { id: "s3", title: "README", goal: "How to build it", agentId: "formi", doneWhen: ["x"], review: false, taskId: null, stage: null },
  ],
  ownerDecisions: [],
  doneWhen: ["STEP and STL of the drum", "A dimensioned drawing sheet", "README says how to build it"],
  costCapUsd: 15,
  costSoFarUsd: 4.1,
  branch: "plan/0f0e0d0c",
  approvedAt: ago(170),
};
const project = { id: "scan", name: "Photon Scan" };
const TASK = {
  task: { id: "t2", title: "Drawing sheet", agent: "Formi", goal: "A dimensioned PDF of the drum, in mm.", stage: "working", doneWhen: [{ text: "PDF in cad/winch-drum/", ticked: false }], limits: [], stuck: null, note: null, sentBack: false, proof: null, updatedAt: ago(20) },
  report: null,
  timeline: [{ at: ago(140), who: "Weemuu", summary: "Started the step" }],
  timelineTotal: 1,
};


async function open(page: Page, name: string): Promise<void> {
  await page.route("**/api/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === "/api/names") return json(route, 200, { keys: ["PHO", "WEE"] });
    if (p === "/api/names/PHO-12") return json(route, 200, { name: "PHO-12", kind: "plan", planId: PLAN.id, taskId: null, of: null, project, plan: PLAN, task: null, who: { formi: "Formi", lead: "Duuni" }, stepNames: { s1: "PHO-12.1", s2: "PHO-12.2", s3: "PHO-12.3" } });
    if (p === "/api/names/PHO-12.2") return json(route, 200, { name: "PHO-12.2", kind: "task", planId: PLAN.id, taskId: "t2", of: "PHO-12", project, plan: PLAN, task: TASK, who: { formi: "Formi" }, stepNames: {} });
    if (p === "/api/names/PHO-21") return json(route, 200, WORK_FULL);
    if (p === "/api/names/PHO-22") return json(route, 200, WORK_SHORT);
    if (p === "/api/names/PHO-27") return json(route, 200, briefRecord("blocked"));
    if (p === "/api/shell")
      return json(route, 200, shellBody({ projects: { brands: [{ id: "photon", name: "Photon", projects: [{ id: "scan", name: "Photon Scan" }, { id: "map", name: "Photon Map" }] }] }, team: [{ id: "lead", name: "Duuni", role: "Tech Lead", status: "working" }, { id: "formi", name: "Formi", role: "Industrial designer", status: "working" }], waiting: 0 }));
    if (p === "/api/projects") return json(route, 200, { brands: [{ id: "photon", name: "Photon", projects: [{ id: "scan", name: "Photon Scan" }, { id: "map", name: "Photon Map" }] }], projects: [] });
    if (p === "/api/team") return json(route, 200, { members: [{ id: "lead", name: "Duuni", role: "Tech Lead", status: "working" }, { id: "formi", name: "Formi", role: "Industrial designer", status: "working" }, { id: "feeni", name: "Feeni", role: "Designer", status: "idle" }, { id: "kooti", name: "Kooti", role: "Tester", status: "idle" }] });
    return json(route, 404, { error: "not_found" });
  });
  await page.goto(`/n.html?${name}`);
  await page.getByRole("heading", { level: 1 }).waitFor();
  await page.evaluate(() => document.fonts.ready);
}

async function foundations(page: Page): Promise<void> {
  await expectNoAxeViolations(page);
  await expectNoAxeViolations(page, ["best-practice"]);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
}

test("a plan's record: its name, state, steps by name and who, done-when, cost, and a way to talk about it", async ({ page }) => {
  await open(page, "PHO-12");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Winch drum");
  if (page.viewportSize()!.width >= 760) {
    await expect(page.locator(".app-head__id")).toHaveText("PHO-12");
    await expect(page.locator(".app-head__status")).toHaveText("Working · step 2 of 3");
    await expect(page.locator(".app-head").getByRole("link", { name: "Photon Scan" })).toHaveAttribute("href", "/conversations.html?id=scan");
  } else {
    // A phone (RecordPhone, N2): the top line names it, and Discuss leaves room for that.
    await expect(page.locator(".app-head__id")).toBeVisible();
    await expect(page.locator(".app-head__id")).toHaveText("PHO-12");
    await expect(page.locator(".app-head__title")).toBeHidden();
    await expect(page.locator(".app-head").getByRole("link", { name: "Discuss" })).toBeVisible();
    const head = await page.locator(".app-head__id").evaluate((el) => el.scrollWidth <= el.clientWidth);
    expect(head, "the name isn't cut").toBe(true);
  }
  await expect(page.locator(".app-head").getByRole("link", { name: "Discuss" })).toBeVisible();
  const steps = page.getByRole("region", { name: "Steps" });
  await expect(steps.getByRole("listitem")).toHaveCount(3);
  await expect(steps.getByRole("link", { name: "PHO-12.2" })).toHaveAttribute("href", "/n.html?PHO-12.2");
  await expect(steps).toContainText("Formi · A dimensioned PDF");
  const side = page.getByRole("complementary", { name: "About PHO-12" });
  // The side: Who, Your yes, Cost, Branch, Pull request, as a 13/15 key-value list.
  await expect(side.locator(".record-fact__k")).toHaveText(["Who", "Your yes", "Cost", "Branch"]);
  await expect(side).toContainText("$4.10 of $15");
  await expect(side).toContainText("Formi does it · Duuni planned it");
  expect(await side.locator(".crew-avatar").evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBe(32);
  await expect(side).toContainText("plan/0f0e0d0c");
  expect(await side.locator(".record-fact__v").first().evaluate((el) => getComputedStyle(el).fontSize)).toBe("15px");
  // Steps in calm words, no dots: Approved, then the one that works, then Next.
  await expect(steps.locator(".record-steps__state")).toHaveText(["Approved", "Working", "Next"]);
  await expect(page.locator(".record-dot")).toHaveCount(0);
  // Discuss (part 5): the task's conversations in Chat.
  await expect(page.locator(".app-head").getByRole("link", { name: "Discuss" })).toHaveAttribute("href", "/chat.html?task=PHO-12&project=scan");
  await expect(page).toHaveTitle("PHO-12 · Winch drum · Weemuu");
  await foundations(page);
});

test("the record's panel fills the window like every other page, and the sidebar marks its project", async ({ page }) => {
  await open(page, "PHO-12");
  const vw = page.viewportSize()!.width;
  const panel = (await page.locator(".app-panel").boundingBox())!;
  // Wide: the panel floats 8 px from the window's right edge (x ≈ 1432 at 1440); a phone: edge to edge.
  expect(Math.round(panel.x + panel.width)).toBe(vw >= 760 ? vw - 8 : vw);
  // A phone: the bottom bar marks Projects, a record being part of one.
  if (vw < 760) return void (await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Projects/ })).toHaveAttribute("aria-current", "page"));
  const nav = page.getByRole("navigation", { name: "Weemuu" });
  await expect(nav.getByRole("link", { name: /^Photon Scan/ })).toHaveAttribute("aria-current", "page");
  await expect(nav.locator("[aria-current=page]")).toHaveCount(1);
});

test("a step's record is its task, under the plan's name", async ({ page }) => {
  await open(page, "PHO-12.2");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Drawing sheet");
  await expect(page.locator(".record__of").getByRole("link", { name: "PHO-12" })).toHaveAttribute("href", "/n.html?PHO-12");
  await expect(page.getByRole("region", { name: "What happened" })).toContainText("Weemuu: Started the step");
  await foundations(page);
});

// ---- A task over lean.task (part 7): its asks as item cards, its plan, its work, its buttons.

const planFake = () => {
  const fake = freshItems([{ id: "plan-1", kind: "plan", title: "Duuni's plan for PHS-41: Pool size on catalog-api", why: "Read the env file, then set PG_POOL_SIZE.", agent: DUUNI, chatId: THREAD_ID, taskRef: "PHS-41", payload: { steps: ["Read the env file", "Set PG_POOL_SIZE and restart"] } }]);
  fake.thread = { ...fake.thread, members: [DUUNI] };
  fake.messages = [{ id: "m1", author: "agent", agent: DUUNI, text: "I read the service's config. Plan sent.", at: at(1), tools: { calls: 2, seconds: 4, what: "Read 2 files", items: [{ kind: "tool", id: "t1", name: "Read", input: { file_path: "deploy/compose.yml" }, result: "54 lines", ok: true }] } }];
  return fake;
};

test("a task waiting for its plan's OK: the plan card on the record, its steps, and the work with its trail", async ({ page }) => {
  const fake = planFake();
  const t = freshTask({ plan: { revision: 1, summary: "Read the env file, then set PG_POOL_SIZE.", steps: ["Read the env file", "Set PG_POOL_SIZE and restart"], itemId: "plan-1" } });
  await fakeItems(page, fake);
  await fakeTask(page, fake, t);
  await page.goto("/n.html?PHS-41");
  await page.getByRole("heading", { level: 1 }).waitFor();
  await expect(page.locator(".record-state")).toContainText("Duuni waits for your OK on the plan.");
  const waits = page.getByRole("region", { name: "Waits for you" });
  const card = waits.locator(".item-card");
  await expect(card.getByRole("heading")).toHaveText("Duuni's plan for PHS-41: Pool size on catalog-api");
  await expect(card.getByRole("list", { name: "The steps" }).locator("li")).toHaveText(["Read the env file", "Set PG_POOL_SIZE and restart"]);
  await expect(page.getByRole("region", { name: "Plan" }).locator(".record-steps__state").first()).toHaveText("Waits for your OK");
  const work = page.getByRole("region", { name: "The work" });
  await expect(work.locator(".run-trail__line")).toHaveText("Read 2 files · 2 tool calls · 4 s");
  await expect(work.getByRole("link", { name: "Open the conversation" })).toHaveAttribute("href", `/chat.html?thread=${THREAD_ID}`);
  await foundations(page);
  await card.getByRole("button", { name: "OK the plan" }).click();
  expect(fake.posts).toEqual([["/api/items/plan-1/answer", { choice: "yes" }]]);
  await expect(page.getByRole("region", { name: "Waits for you" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Asked and answered" })).toContainText("You OK'd the plan.");
});

test("a task in the process: the step strip, one status line, its parts in a line each, and where it came from behind ⋯", async ({ page }) => {
  const fake = freshItems([]);
  fake.thread = { ...fake.thread, members: [DUUNI] };
  const t = freshTask({
    process: {
      step: "build",
      path: "full",
      stepAt: new Date(Date.now() - 3 * 3600_000).toISOString(),
      inLine: false,
      parent: null,
      parts: [
        { name: "PHS-41.1", title: "Pool size in the env file", step: "verify", done: true, agent: "Kooti" },
        { name: "PHS-41.2", title: "A load test", step: "build", done: false, agent: "Feeni" },
      ],
      waitsFor: null,
      cameFrom: "coffee",
    },
  });
  await fakeItems(page, fake);
  await fakeTask(page, fake, t);
  await page.goto("/n.html?PHS-41");
  await page.getByRole("heading", { level: 1 }).waitFor();
  const strip = page.getByRole("list", { name: "Stages" });
  await expect(strip.getByRole("button")).toHaveCount(6);
  await expect(strip.getByRole("button", { pressed: true })).toHaveAccessibleName("Build, now");
  await expect(strip.getByRole("button", { name: "Design, done" })).toBeVisible();
  // The task page (part 7): one status line; the parts one line each; where it came from behind ⋯.
  await expect(page.locator(".tp-status-line")).toHaveText("Build · 1 of 2 parts in · Feeni is on it · 3 h in it");
  const parts = page.getByRole("region", { name: "Parts" });
  await expect(parts.locator(".tp-part__ref")).toHaveText(["1", "2"].map((n) => `41.${n}`));
  await expect(parts.locator(".tp-part__state")).toHaveText(["Built, ships with the task", "Feeni · Build"]);
  await page.locator(".tp-more > summary").click();
  await expect(page.locator(".tp-more__panel .record-links")).toHaveText("Came from a coffee chat");
  await foundations(page);
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-record-process.png`), fullPage: true });
});

test("what it made: the task's board on its record, before the question about it, with Click through it", async ({ page }) => {
  const fake = planFake();
  const t = freshTask({ boards: [{ ref: "PHS-41-B1", label: "PHS-41 · design", kind: "prototype", title: "Two looks", version: 1, colours: [], files: [{ name: "screen-1.html", show: "screen", size: 400 }, { name: "screen-2.html", show: "screen", size: 400 }], screens: 2, asks: 0, answered: 0 }], plan: { revision: 1, summary: "Pick one.", steps: ["Build the pick"], itemId: "plan-1" } });
  await fakeItems(page, fake);
  await fakeTask(page, fake, t);
  await page.route("**/api/boards/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><p>screen</p>" }));
  await page.goto("/n.html?PHS-41");
  await page.getByRole("heading", { level: 1 }).waitFor();
  const made = page.getByRole("region", { name: "What it made" });
  await expect(made.locator("iframe.bcard__screen")).toHaveCount(2);
  // Named under its task, one number: "PHS-41 · design v1", not a number of its own.
  await expect(made.locator(".bcard__id")).toHaveText("PHS-41 · design v1");
  await expect(made.getByRole("link", { name: "Click through it" })).toHaveAttribute("href", "/board.html?ref=PHS-41-B1");
  // Before the question it is about.
  const waits = page.getByRole("region", { name: "Waits for you" });
  expect(await made.evaluate((a, b) => !!(a.compareDocumentPosition(b!) & Node.DOCUMENT_POSITION_FOLLOWING), await waits.elementHandle())).toBe(true);
  await foundations(page);
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-record-made.png`), fullPage: true });
});

test("handed in at Ship: the diff, the pull request and Ship it; an expired install says Reconnect GitHub, and Push again pushes", async ({ page }) => {
  const fake = freshItems([{ id: "ship-1", kind: "ship", title: "Duuni handed in PHS-41: Pool size on catalog-api", why: "PG_POOL_SIZE is read from the env file.", agent: DUUNI, chatId: THREAD_ID, taskRef: "PHS-41", payload: { branch: "work", files: [{ path: "deploy/catalog-api.env", added: 1, removed: 1 }, { path: "src/config.py", added: 6, removed: 2 }], moreFiles: false, pr: null, pushedBranch: null, failed: { code: "reconnect", reason: "GitHub says the install of GitHub app (weemuu) isn't valid any more. Reconnect GitHub in Connections." }, report: { howToCheck: "Load the site page 50 times." } } }]);
  fake.thread = { ...fake.thread, members: [DUUNI] };
  const t = freshTask({ state: "review", handIn: { branch: "work", commit: "a".repeat(40), files: [{ path: "deploy/catalog-api.env", added: 1, removed: 1 }, { path: "src/config.py", added: 6, removed: 2 }], pr: null, pushed: null, failed: { code: "reconnect", reason: "GitHub says the install of GitHub app (weemuu) isn't valid any more. Reconnect GitHub in Connections." }, report: { changed: "PG_POOL_SIZE is read from the env file.", howToCheck: "Load the site page 50 times." } } });
  await fakeItems(page, fake);
  await fakeTask(page, fake, t);
  await page.goto("/n.html?PHS-41");
  await page.getByRole("heading", { level: 1 }).waitFor();
  const failed = page.locator(".record-failed");
  await expect(failed).toContainText("isn't valid any more");
  await expect(failed.getByRole("link", { name: "Reconnect GitHub" })).toHaveAttribute("href", "/connections.html");
  await expect(page.getByText("GitHub down")).toHaveCount(0);
  const card = page.getByRole("region", { name: "Waits for you" }).locator(".item-card");
  await expect(card).toContainText("2 files · +7 −3 · on work");
  await expect(card.getByRole("link", { name: "Reconnect GitHub" })).toBeVisible();
  // No pull request yet, so nothing to merge: Push again on the card, never Ship it, and once.
  await expect(card.getByRole("button", { name: "Ship it" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Push again" })).toHaveCount(1);
  await foundations(page);
  await card.getByRole("button", { name: "Push again" }).click();
  expect(t.posts.map((p) => p[0])).toEqual(["/api/tasks/PHS-41/push"]);
  await expect(page.locator(".record-failed")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Waits for you" }).locator(".item-card").getByRole("button", { name: "Ship it" })).toBeVisible();
  await expect(page.getByText("you merge it on GitHub")).toHaveCount(0);
  await expect(page.getByText("Weemuu merges it after your Ship yes.")).toBeVisible();
  await expect(page.getByRole("link", { name: /Open pull request #7/ })).toHaveAttribute("href", "https://github.com/example-org/catalog-api/pull/7");
});

test("after the Ship yes, CI still running reads as Shipping, not a failure, and Check now tries the merge (WEEM-1)", async ({ page }) => {
  const pr = { number: 12, url: "https://github.com/example-org/catalog-api/pull/12" };
  const failed = { code: "ci_pending", reason: "Waiting for CI on catalog-api#12: a11y, safety. Weemuu merges as soon as it passes." };
  const fake = freshItems([{ id: "ship-1", kind: "ship", state: "yes", title: "Duuni handed in PHS-41: Fix the preview", agent: DUUNI, chatId: THREAD_ID, taskRef: "PHS-41", payload: { branch: "work", files: [{ path: "src/app.ts", added: 3, removed: 2 }], moreFiles: false, pr, pushedBranch: "weemuu/duuni/phs-41", failed, report: { howToCheck: "Paste a screenshot." } } }]);
  fake.thread = { ...fake.thread, members: [DUUNI] };
  const t = freshTask({ state: "review", handIn: { branch: "work", commit: "a".repeat(40), files: [{ path: "src/app.ts", added: 3, removed: 2 }], pr, pushed: "weemuu/duuni/phs-41", failed, report: { changed: "Allows blob: pictures.", howToCheck: "Paste a screenshot." } } });
  await fakeItems(page, fake);
  await fakeTask(page, fake, t);
  await page.goto("/n.html?PHS-41");
  await page.getByRole("heading", { level: 1 }).waitFor();
  const state = page.locator(".record-state");
  await expect(state.locator(".record-tag")).toHaveText("Shipping");
  await expect(state).toContainText("Shipping. Nothing waits for you.");
  await expect(page.getByText("Waiting for your review")).toHaveCount(0);
  await expect(page.locator(".record-failed")).toContainText("Waiting for CI on catalog-api#12: a11y, safety.");
  await expect(page.getByRole("button", { name: "Merge again" })).toHaveCount(0);
  await foundations(page);
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-record-shipping.png`), fullPage: true });
  await page.getByRole("button", { name: "Check now" }).click();
  await expect.poll(() => t.posts.map((p) => p[0])).toEqual(["/api/tasks/PHS-41/merge"]);
});

test("checked on this machine and it failed: the record says what ran and shows what it printed (part 3)", async ({ page }) => {
  const pr = { number: 12, url: "https://github.com/example-org/catalog-api/pull/12" };
  const failed = { code: "check_failed", reason: "The check on this machine failed for catalog-api#12 (exit 1). Weemuu doesn't merge it." };
  const fake = freshItems([{ id: "ship-1", kind: "ship", state: "yes", title: "Duuni handed in PHS-41: Fix the preview", agent: DUUNI, chatId: THREAD_ID, taskRef: "PHS-41", payload: { branch: "work", files: [{ path: "src/app.ts", added: 3, removed: 2 }], moreFiles: false, pr, pushedBranch: "weemuu/duuni/phs-41", failed, report: { howToCheck: "Paste a screenshot." } } }]);
  fake.thread = { ...fake.thread, members: [DUUNI] };
  const t = freshTask({ state: "review", machineCheck: { commit: "a".repeat(40), command: "pnpm test", state: "failed", startedAt: "2026-12-01T08:21:00.000Z", endedAt: "2026-12-01T08:24:00.000Z", code: 1, tail: "FAIL src/app.test.ts\n  expected 'blob:' in img-src" }, handIn: { branch: "work", commit: "a".repeat(40), files: [{ path: "src/app.ts", added: 3, removed: 2 }], pr, pushed: "weemuu/duuni/phs-41", failed, report: { changed: "Allows blob: pictures.", howToCheck: "Paste a screenshot." } } });
  await fakeItems(page, fake);
  await fakeTask(page, fake, t);
  await page.goto("/n.html?PHS-41");
  await page.getByRole("heading", { level: 1 }).waitFor();
  const check = page.locator(".record-check");
  await expect(check).toContainText("The check on this machine failed for aaaaaaa (exit 1): pnpm test");
  await check.getByText("What it printed").click();
  await expect(check.locator("pre")).toContainText("expected 'blob:' in img-src");
  // A failed check is no wait: no Shipping, and the reason says Weemuu doesn't merge.
  await expect(page.locator(".record-tag")).toHaveText("Review");
  await expect(page.locator(".record-failed")).toContainText("Weemuu doesn't merge it.");
  await foundations(page);
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-record-check-failed.png`), fullPage: true });
});

test("the keepers looked first: one line each on the hand-in card (docs/plans/keepers.md), and Ship it stays the owner's", async ({ page }) => {
  const keepers = [
    { name: "Nuvi", state: "pass", line: "The new token sits with the others in tokens.ts." },
    { name: "Kooti", state: "couldnt", line: null },
  ];
  const fake = freshItems([{ id: "ship-1", kind: "ship", title: "Feeni handed in PHS-41: Last seen", agent: DUUNI, chatId: THREAD_ID, taskRef: "PHS-41", payload: { branch: "work", files: [{ path: "packages/ui/src/tokens.ts", added: 3, removed: 1 }], moreFiles: false, pr: { number: 7, url: "https://github.com/example-org/catalog-api/pull/7" }, pushedBranch: "weemuu/feeni/phs-41", failed: null, report: { howToCheck: "Open a site." }, keepers } }]);
  fake.thread = { ...fake.thread, members: [DUUNI] };
  const t = freshTask({ state: "review", handIn: { branch: "work", commit: "a".repeat(40), files: [{ path: "packages/ui/src/tokens.ts", added: 3, removed: 1 }], pr: { number: 7, url: "https://github.com/example-org/catalog-api/pull/7" }, pushed: "weemuu/feeni/phs-41", failed: null, report: { changed: "Last seen.", howToCheck: "Open a site." } } });
  await fakeItems(page, fake);
  await fakeTask(page, fake, t);
  await page.goto("/n.html?PHS-41");
  await page.getByRole("heading", { level: 1 }).waitFor();
  const card = page.getByRole("region", { name: "Waits for you" }).locator(".item-card");
  await expect(card.locator(".item-card__keeper")).toHaveText(["Nuvi looked: The new token sits with the others in tokens.ts.", "Kooti couldn't look"]);
  await expect(card.getByRole("button", { name: "Ship it" })).toBeVisible();
  await foundations(page);
});

test("a run that is live is never 'stopped': no Let Duuni go on while Duuni works, and Your yes names the real yeses", async ({ page }) => {
  const fake = freshItems([
    { id: "plan-1", kind: "plan", state: "yes", title: "Duuni's plan for PHS-41", agent: DUUNI, chatId: THREAD_ID, taskRef: "PHS-41", payload: { steps: ["a"] } },
    { id: "acc-1", kind: "access", state: "yes", title: "Duuni wants to make changes on server photon02 for this task", agent: DUUNI, chatId: THREAD_ID, taskRef: "PHS-41", payload: { server: "photon02", scope: "PHS-41", commands: ["systemctl restart catalog-api"] } },
  ]);
  fake.thread = { ...fake.thread, members: [DUUNI] };
  const t = freshTask({ running: true, plan: { revision: 1, summary: "Raise the pool.", steps: ["a"], itemId: "plan-1" } });
  await fakeItems(page, fake);
  await fakeTask(page, fake, t);
  await page.goto("/n.html?PHS-41");
  await page.getByRole("heading", { level: 1 }).waitFor();
  await expect(page.locator(".record-state")).toContainText("Duuni is working on it.");
  await expect(page.getByText(/last run stopped/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Let Duuni go on" })).toHaveCount(0);
  const yes = page.locator(".record-side .record-fact").filter({ hasText: "Your yes" });
  await expect(yes.locator(".record-fact__v")).toHaveText(/^Plan OK'd \d\d:\d\d · photon02 allowed for this task$/);
  // A restart lost the run: then, and only then, the owner lets Duuni go on.
  t.running = false;
  t.lastRun = { status: "lost", endedAt: "2026-12-01T08:30:00.000Z" };
  await page.reload();
  await expect(page.locator(".record-state")).toContainText("Duuni's last run stopped.");
  await expect(page.getByRole("button", { name: "Let Duuni go on" })).toBeVisible();
  await foundations(page);
});

test("a done task's answered cards have no Undo: the answers stand", async ({ page }) => {
  const fake = freshItems([{ id: "ship-1", kind: "ship", state: "yes", title: "Duuni handed in PHS-41", agent: DUUNI, chatId: THREAD_ID, taskRef: "PHS-41", payload: { branch: "work", pr: { number: 7, url: "https://github.com/example-org/catalog-api/pull/7" } } }]);
  fake.thread = { ...fake.thread, members: [DUUNI] };
  const t = freshTask({ state: "review", handIn: { branch: "work", commit: "a".repeat(40), files: [], pr: { number: 7, url: "https://github.com/example-org/catalog-api/pull/7" }, pushed: "weemuu/duuni/phs-41", failed: null, report: { changed: "c", howToCheck: "h" } } });
  await fakeItems(page, fake);
  await fakeTask(page, fake, t);
  await page.goto("/n.html?PHS-41");
  const answered = page.getByRole("region", { name: "Asked and answered" });
  await expect(answered.getByRole("button", { name: /^Undo/ })).toHaveCount(1);
  t.state = "done";
  await page.reload();
  await expect(answered.locator(".item-card--done")).toHaveText("You said ship it: Weemuu merges it.");
  await expect(answered.getByRole("button", { name: /^Undo/ })).toHaveCount(0);
  await foundations(page);
});

test("a task to do: Start it; a paused Weemuu says why and offers no Start", async ({ page }) => {
  const fake = freshItems([]);
  fake.thread = { ...fake.thread, members: [DUUNI] };
  const t = freshTask({ state: "todo" });
  await fakeItems(page, fake);
  await fakeTask(page, fake, t);
  await page.goto("/n.html?PHS-41");
  await page.getByRole("heading", { level: 1 }).waitFor();
  await expect(page.locator(".record-state")).toContainText("Waiting to start.");
  await foundations(page);
  await page.getByRole("button", { name: "Start PHS-41" }).click();
  expect(t.posts.map((p) => p[0])).toEqual(["/api/tasks/PHS-41/start"]);
  await expect(page.getByRole("region", { name: "The work" })).toBeVisible();
  t.state = "todo";
  t.startProblems = ["Duuni is paused."];
  await page.reload();
  await expect(page.locator(".record-state")).toContainText("Duuni is paused.");
  await expect(page.getByRole("button", { name: "Start PHS-41" })).toHaveCount(0);
});

test("an unknown name says what a name looks like", async ({ page }) => {
  await open(page, "PHO-99");
  await expect(page.getByRole("alert").or(page.locator(".setup__alert"))).toContainText("There's no PHO-99");
});

test("Discuss opens Chat about this task, in its project", async ({ page }) => {
  await open(page, "PHO-12");
  await expect(page.locator(".app-head").getByRole("link", { name: "Discuss" })).toHaveAttribute("href", "/chat.html?task=PHO-12&project=scan");
  await expect(page.getByRole("region", { name: "Talk about PHO-12" })).toHaveCount(0);
  await foundations(page);
});

test("a work item's record: the strip under the title, the current stage's panel with its checks, and a press on a stage shows its own", async ({ page }) => {
  await open(page, "PHO-21");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Upload health per photo kiosk");
  const strip = page.getByRole("list", { name: "Stages" });
  await expect(strip.getByRole("button")).toHaveCount(8);
  const build = strip.getByRole("button", { name: /^Build/ });
  await expect(build).toHaveAttribute("aria-pressed", "true");
  await expect(build).toHaveAccessibleName("Build, now");
  await expect(strip.getByRole("button", { name: "Brief, done" })).toHaveAttribute("aria-pressed", "false");
  // One line, 44 px high (48 on touch), at either width.
  const box = (await strip.boundingBox())!;
  expect(Math.round(box.height)).toBe(page.viewportSize()!.width === 1440 ? 44 : 48);
  expect(await strip.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  const panel = page.getByRole("region", { name: "Build", exact: true });
  await expect(panel).toContainText("Duuni builds it · step 2 of 3");
  await expect(panel.locator(".stage-checks li")).toHaveCount(4);
  await expect(panel.locator(".stage-checks__who")).toHaveText([/^Duuni · \d\d:\d\d$/, "running", "not yet", "not yet"]);
  expect(await panel.locator(".crew-avatar").evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBe(48);
  const steps = page.getByRole("region", { name: "Steps in Build" });
  await expect(steps.locator(".record-steps__name")).toHaveText(["PHO-21.1", "PHO-21.2", "PHO-21.3"]);
  await expect(steps.getByRole("link", { name: "PHO-21.2" })).toHaveAttribute("href", "/n.html?PHO-21.2");
  // The facts: at the side on a wide window, under the strip on a phone.
  const facts = page.viewportSize()!.width >= 760 ? page.getByRole("complementary", { name: "About PHO-21" }) : page.getByRole("group", { name: "About PHO-21" });
  await expect(facts.locator(".record-fact__k")).toHaveText(["Now", "Next", "Path", "Your yeses", "Cost", "Branch", "Pull request"]);
  await expect(facts).toContainText("Full · 8 stages");
  await expect(facts).toContainText("$3.20 of $12");
  await expect(facts).toContainText("Verify · Kooti");
  if (page.viewportSize()!.width < 760) {
    const stripBottom = box.y + box.height;
    expect((await facts.boundingBox())!.y).toBeGreaterThan(stripBottom - 1);
    expect((await facts.boundingBox())!.y).toBeLessThan((await panel.boundingBox())!.y);
    // Only the shown and the current stage keep their word on a phone.
    await expect(strip.locator(".stage-strip__w:not(.stage-strip__w--squeeze)")).toHaveText(["Build"]);
  }
  await foundations(page);
  // A press on Brief shows its panel; Design shows its own steps, named .d1 and .d2.
  await strip.getByRole("button", { name: "Brief, done" }).click();
  await expect(strip.getByRole("button", { name: "Brief, done" })).toHaveAttribute("aria-pressed", "true");
  const brief = page.getByRole("region", { name: "Brief", exact: true });
  await expect(brief).toContainText("Duuni wrote it");
  await expect(brief).toContainText("What I read");
  await expect(brief.locator(".stage-checks__who").last()).toHaveText(/^You · \d\d:\d\d$/);
  await expect(page.getByRole("region", { name: /^Steps in/ })).toHaveCount(0);
  await strip.getByRole("button", { name: "Design, done" }).click();
  await expect(page.getByRole("region", { name: "Steps in Design" }).locator(".record-steps__name")).toHaveText(["PHO-21.d1", "PHO-21.d2"]);
  await expect(page.getByRole("region", { name: "Steps in Design" })).toContainText("Draft the plan · draft");
  await foundations(page);
});

test("a short task's record has no strip: its state in words, the reason, and the current stage's panel", async ({ page }) => {
  await open(page, "PHO-22");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Typo on the upload page");
  await expect(page.getByRole("list", { name: "Stages" })).toHaveCount(0);
  await expect(page.locator(".record-state")).toHaveText("Short taskVerify · Kooti checks it");
  await expect(page.locator(".record-tag")).toHaveText("Short task");
  await expect(page.getByText("Short, because one word changes: no new screen, no new route, no safety part.")).toBeVisible();
  const panel = page.getByRole("region", { name: "Verify", exact: true });
  await expect(panel).toContainText("Kooti checks it · Duuni built it");
  await expect(panel.locator(".stage-checks__who")).toHaveText([/^Kooti · /, /^Kooti · /, "Kooti is looking"]);
  const happened = page.getByRole("region", { name: "What happened" });
  await expect(happened).toContainText("You said yes to the brief.");
  await expect(happened).toContainText("Build: ✓ All checks pass: pnpm check, a11y · machine · ✓ Tests written first · Duuni");
  const facts = page.viewportSize()!.width >= 760 ? page.getByRole("complementary", { name: "About PHO-22" }) : page.getByRole("group", { name: "About PHO-22" });
  await expect(facts).toContainText("Short task");
  await expect(facts.locator(".record-fact__k")).toHaveText(["Now", "Path", "Your yeses", "Cost", "Branch"]);
  await expect(facts).toContainText("Ship, next");
  await foundations(page);
});

test("a part made from the picked design shows what it builds: its story, the design (linked), its APIs and test criteria", async ({ page }) => {
  const fake = planFake();
  const t = freshTask({ ref: "PHS-41", spec: { story: "As a hiker, I want today's light at a glance, so that I pick when to go.", design: "PHS-41-B1 screens 1–2", api: "GET /light/today exists; sunrise colour is missing", tests: ["Shows today's golden hour for my spot", "Reads in 2 seconds on a phone"] } });
  await fakeItems(page, fake);
  await fakeTask(page, fake, t);
  await page.goto("/n.html?PHS-41");
  const spec = page.getByRole("region", { name: "What it builds" });
  await expect(spec).toContainText("As a hiker, I want today's light at a glance");
  await expect(spec.getByRole("link", { name: /PHS-41-B1 screens 1–2/ })).toHaveAttribute("href", "/board.html?ref=PHS-41-B1#screen-1");
  await expect(spec).toContainText("APIs and data: GET /light/today exists; sunrise colour is missing");
  await expect(spec.getByRole("list", { name: "Test criteria" }).getByRole("listitem")).toHaveText(["Shows today's golden hour for my spot", "Reads in 2 seconds on a phone"]);
  await foundations(page);
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-record-spec.png`), fullPage: true });
});

test("a done part of a task that hasn't shipped says Handed over, and ships with its whole task (stuck-work §6)", async ({ page }) => {
  const fake = planFake();
  const t = freshTask({ ref: "PHS-41.2", state: "done", process: { step: "ship", path: "full", stepAt: "2026-12-06T10:00:00.000Z", inLine: false, parent: { ref: "PHS-41", title: "Fresh look", shipped: false }, parts: [], shipped: true, waitsFor: null, cameFrom: "part" } });
  await fakeItems(page, fake);
  await fakeTask(page, fake, t);
  await page.goto("/n.html?PHS-41.2");
  await expect(page.locator(".tp-status-line")).toHaveText("Handed over · it ships with PHS-41");
  await expect(page.locator(".record__of")).toHaveText("Part of PHS-41 · Fresh look");
  // Nowhere does it say Done or Shipped.
  await expect(page.locator("body")).not.toContainText(/\bDone\b|Shipped/);
  await foundations(page);
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-record-handed-over.png`) });
});

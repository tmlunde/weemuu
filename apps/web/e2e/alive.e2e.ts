// The alive Work page (design 8 Dec): the floor, honest faces on cards and part rows, Work updating
// itself in place, and reduced motion. Every state here comes from GET /api/work's facts; the words
// carry it, the yellow is only the owner's turn, and only an open run moves.
// ALIVE_SHOTS=<folder> saves the screenshots there too (the click-through's shots).
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { CHOICES } from "./work-fixtures.ts";
import { DUUNI, fakeItems, freshItems, THREAD_ID } from "./items-fixtures.ts";
import { chatThreadBody } from "./shell-fixtures.ts";
import { fakeTask, freshTask, taskRecord } from "./task-fixtures.ts";

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const project = { id: "e", name: "earnest.io" };
const row = (o: Record<string, unknown>) => ({
  goal: "",
  doneWhen: [],
  limits: [],
  stuck: null,
  note: null,
  sentBack: false,
  proof: null,
  process: null,
  project,
  updatedAt: ago(5),
  stage: "working",
  path: "full",
  stepAt: ago(30),
  running: false,
  turnDue: false,
  inLine: false,
  parent: null,
  parts: [],
  waitsFor: null,
  asks: 0,
  askKinds: [],
  forOwner: false,
  paused: false,
  nudges: 0,
  quietSince: ago(2),
  lastRun: null,
  live: null,
  shippingWhy: null,
  ...o,
});
const live = (kind: string, what: string, o: Record<string, unknown> = {}) => ({ phase: "tool", kind, what, startedAt: ago(8), stepAt: ago(0.5), lastAt: ago(0.2), open: false, test: null, ...o });
const mate = (agentId: string, name: string, role: string, roleWord: string, paused = false) => ({ agentId, name, role, roleWord, paused, dri: null, heldBy: null, task: null });
const parts = [
  { name: "EAR-1.1", title: "Tile cache", step: "verify", done: true, agent: "Kiko", agentId: "kiko", running: false, forOwner: false },
  { name: "EAR-1.2", title: "Weather tiles layer", step: "build", done: false, agent: "Kiko", agentId: "kiko", running: true, forOwner: false },
  { name: "EAR-1.3", title: "Point app.earnest.io at the server", step: "build", done: false, agent: null, agentId: null, running: false, forOwner: true },
  { name: "EAR-1.4", title: "Tiles on a phone", step: "verify", done: false, agent: "Kooti", agentId: "kooti", running: false, forOwner: false },
];
const inProgress = [
  row({ id: "2", name: "EAR-2", title: "Sun and moon times on the map", agent: "Duuni", agentId: "duuni", step: "plan", asks: 1, askKinds: ["plan"] }),
  row({ id: "1", name: "EAR-1", title: "The new app at app.earnest.io", agent: null, agentId: null, step: "build", parts }),
  row({ id: "12", name: "EAR-1.2", title: "Weather tiles layer", agent: "Kiko", agentId: "kiko", step: "build", parent: "EAR-1", running: true, live: live("write", "Editing src/tiles.ts") }),
  row({ id: "13", name: "EAR-1.3", title: "Point app.earnest.io at the server", agent: "You", agentId: null, step: "build", parent: "EAR-1", forOwner: true }),
  row({ id: "14", name: "EAR-1.4", title: "Tiles on a phone", agent: "Kooti", agentId: "kooti", step: "verify", parent: "EAR-1", stage: "approved", turnDue: true, inLine: true, waitsFor: { name: "EAR-1.2", handedIn: false } }),
  row({ id: "3", name: "EAR-3", title: "A calmer forecast screen", agent: "Feeni", agentId: "feeni", step: "design", running: true, live: live("look", "Looking at screens: /forecast, phone") }),
  row({ id: "6", name: "EAR-6", title: "Marine layer checks", agent: "Kooti", agentId: "kooti", step: "verify", running: true, live: live("tests", "Running the tests", { open: true, stepAt: ago(1) }) }),
  row({ id: "5", name: "EAR-5", title: "Tide tables on a phone", agent: "Kooti", agentId: "kooti", step: "brief", stage: "approved", turnDue: true, inLine: true }),
  row({ id: "8", name: "EAR-8", title: "Atlas alerts", agent: "Nuvi", agentId: "nuvi", step: "build", stuck: { reason: "Stopped: no progress for 45 min", note: null, code: "stuck", at: ago(3) }, lastRun: { status: "stopped", endedAt: ago(3) } }),
  row({ id: "9", name: "EAR-9", title: "Wave height legend", agent: "Tellu", agentId: "tellu", step: "build", quietSince: ago(16), nudges: 1 }),
  row({ id: "7", name: "EAR-7", title: "Night mode for the map", agent: "Vakki", agentId: "vakki", step: "build", paused: true }),
];
const VIEW = {
  inProgress,
  proposed: [],
  done: [],
  doneTotal: 0,
  proposals: { perWeek: 2, agents: [] },
  choices: CHOICES,
  lanes: {
    now: [mate("duuni", "Duuni", "tech_lead", "Tech Lead"), mate("kiko", "Kiko", "engineer", "Engineer"), mate("feeni", "Feeni", "designer", "Designer"), mate("nuvi", "Nuvi", "engineer", "Engineer"), mate("tellu", "Tellu", "engineer", "Engineer"), mate("kooti", "Kooti", "tester", "Tester"), mate("vakki", "Vakki", "ops", "Ops", true)],
    lanes: [],
    stuck: [],
    summary: { working: 3, waiting: 1 },
  },
};
const STEP: Record<string, string> = { "EAR-2": "Plan", "EAR-1": "Build", "EAR-3": "Design", "EAR-6": "Verify", "EAR-5": "Brief", "EAR-8": "Build", "EAR-9": "Build", "EAR-7": "Build" };

async function open(page: Page, view: unknown = VIEW): Promise<{ set(v: unknown): void }> {
  let body = JSON.stringify(view);
  await page.route("**/api/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body }));
  await page.goto("/work.html#pipeline");
  await page.locator(".floor .mate").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  return { set: (v) => (body = JSON.stringify(v)) };
}
const isPhone = (page: Page) => page.viewportSize()!.width < 1280;
/** A card's link, on a phone behind its step's tab. */
async function card(page: Page, ref: string) {
  if (isPhone(page)) await page.getByRole("tablist", { name: "Steps" }).getByRole("tab", { name: new RegExp(`^${STEP[ref]}`) }).click();
  return page.locator(`li[data-ref="${ref}"]`);
}
async function shot(page: Page, el: ReturnType<Page["locator"]> | null, name: string): Promise<void> {
  const file = `alive-${page.viewportSize()!.width}-${name}.png`;
  const dir = process.env.ALIVE_SHOTS;
  const target = el ?? page;
  await target.screenshot({ path: test.info().outputPath(file) });
  if (dir) {
    mkdirSync(dir, { recursive: true });
    await target.screenshot({ path: join(dir, file) });
  }
}
/** Running faces sit still on their own (no blink between shots): only the wrapper's loop is checked. */
const loopOf = (page: Page, ref: string) => page.locator(`li[data-ref="${ref}"] .wl-face`).first().evaluate((w) => ({ m: (w as HTMLElement).dataset.m, anim: getComputedStyle(w.querySelector(".wf")!).animationName }));

test("the floor: one face per Weemuu by role, what each is doing, the owner's turn first in one sentence", async ({ page }) => {
  await open(page);
  await expect(page.locator(".floor__say")).toHaveText("Duuni waits for you, and a part is yours. Feeni, Kiko and Kooti are at work; Nuvi stopped and Tellu stood still.");
  await expect(page.locator(".floor__say b")).toHaveText("Duuni waits for you, and a part is yours.");
  await expect(page.locator(".mate__name")).toHaveText(["Duuni", "Feeni", "Kiko", "Nuvi", "Tellu", "Kooti", "Vakki"]);
  await expect(page.locator(".mate__what")).toHaveText(["waits for youEAR-2", "looking at screensEAR-3", "writingEAR-1.2", "stopped", "stood still", "running testsEAR-6", "paused"]);
  await expect(page.locator(".mate--you")).toHaveCount(1);
  await shot(page, page.locator(".floor"), "floor");
  // A tap on a face goes to its card.
  await page.locator(".mate", { hasText: "Nuvi" }).click();
  await expect(page.locator('li[data-ref="EAR-8"] .pipe-card')).toBeFocused();
  await expect(page).toHaveURL(/\/work\.html/);
});

test("every card says what is really happening, and only an open run moves", async ({ page }) => {
  await open(page);
  const expectLine = async (ref: string, text: string | RegExp) => {
    const c = await card(page, ref);
    await expect(c.locator(".pipe-act").first()).toHaveText(text);
    return c;
  };
  const you = await expectLine("EAR-2", "Plan waits for your OK");
  await expect(you.locator(".pipe-card")).toHaveClass(/pipe-card--you/);
  await expect(you.locator(".pipe-act")).toHaveClass(/pipe-act--you/);
  await shot(page, you, "waits-for-you");
  expect(await loopOf(page, "EAR-2")).toEqual({ m: "", anim: "none" });

  const look = await expectLine("EAR-3", /^Looking at screens: \/forecast, phone · \d+ s$/);
  expect(await loopOf(page, "EAR-3")).toEqual({ m: "look", anim: "wl-read" });
  await shot(page, look, "running-look");
  const tests = await expectLine("EAR-6", /^Running the tests · 1 min$/);
  expect(await loopOf(page, "EAR-6")).toEqual({ m: "test", anim: "wl-test" });
  await shot(page, tests, "running-tests");

  const line = await expectLine("EAR-5", "In line: Kooti is on EAR-6");
  expect(await loopOf(page, "EAR-5")).toEqual({ m: "", anim: "none" });
  await expect(line.locator(".wl-face")).toHaveAttribute("data-dim", "2");
  await shot(page, line, "in-line");

  const stopped = await expectLine("EAR-8", "Stopped: no progress for 45 min");
  await expect(stopped.locator(".pipe-card")).toHaveClass(/pipe-card--stopped/);
  await expect(stopped.locator(".pipe-card")).not.toHaveClass(/pipe-card--you/);
  await expect(stopped.locator(".pipe-you")).toHaveCount(0);
  await shot(page, stopped, "stopped");

  const stood = await expectLine("EAR-9", /^Stood still 1[67] min · nudged, 1 of 2$/);
  expect(await loopOf(page, "EAR-9")).toEqual({ m: "", anim: "none" });
  await shot(page, stood, "stood-still");

  const paused = await expectLine("EAR-7", "Paused by you");
  await expect(paused.locator(".wl-face")).toHaveAttribute("data-dim", "1");

  // The whole task's card: a row per part, each with its holder's face, the owner's own part with the You chip.
  const whole = await card(page, "EAR-1");
  const rows = whole.getByRole("list", { name: "EAR-1's parts" }).getByRole("link");
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText("Built, ships with the task");
  await expect(rows.nth(0)).toHaveClass(/pipe-part--done/);
  await expect(rows.nth(1)).toContainText(/Editing src\/tiles\.ts · \d+ s/);
  await expect(rows.nth(2).locator(".pipe-act")).toHaveText("For you");
  await expect(rows.nth(2)).toHaveClass(/pipe-part--you/);
  await expect(rows.nth(2).locator(".wl-you")).toHaveCount(1);
  await expect(rows.nth(3)).toContainText("Starts after EAR-1.2");
  await expect(whole.locator(".pipe-card__note")).toHaveText("4 parts · 1 working · 1 in");
  await expect(whole.locator(".pipe-group")).toHaveClass(/pipe-group--you/);
  await shot(page, whole, "for-you-and-running-part");
  await shot(page, null, "board");
});

test("the alive Pipeline passes the Foundations rules", async ({ page }) => {
  await open(page);
  await expectNoAxeViolations(page);
  await expectNoAxeViolations(page, ["best-practice"]);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
});

test("Work updates itself in place: a card changes column and state without being drawn again", async ({ page }) => {
  const api = await open(page);
  const c = await card(page, "EAR-2");
  await c.evaluate((li) => ((li as HTMLElement).dataset.kept = "1"));
  // The owner said OK to the plan: Duuni builds now.
  api.set({ ...VIEW, inProgress: inProgress.map((t) => ((t as Record<string, unknown>).name === "EAR-2" ? { ...t, asks: 0, askKinds: [], step: "build", running: true, live: live("read", "Reading src/sun.ts") } : t)) });
  STEP["EAR-2"] = "Build";
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const moved = await card(page, "EAR-2");
  await expect(moved.locator(".pipe-act")).toHaveText(/^Reading src\/sun\.ts · \d+ s$/);
  await expect(moved).toHaveAttribute("data-kept", "1");
  if (!isPhone(page)) await expect(page.locator('[data-drop-step="build"] li[data-ref="EAR-2"]')).toHaveCount(1);
  await expect(page.locator(".floor__say")).toHaveText("A part is yours. Duuni, Feeni, Kiko and Kooti are at work; Nuvi stopped and Tellu stood still.");
  STEP["EAR-2"] = "Plan";
});

test("reduced motion: every face holds its pose, the words and the yellow stay, nothing moves", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await expect(page.locator(".floor__say b")).toHaveText("Duuni waits for you, and a part is yours.");
  const c = await card(page, "EAR-3");
  await expect(c.locator(".pipe-act")).toHaveText(/^Looking at screens/);
  expect(await loopOf(page, "EAR-3")).toEqual({ m: "look", anim: "none" });
  const moving = await page.locator(".wl-face, .wl-face .wf").evaluateAll((els) => els.filter((e) => getComputedStyle(e).animationName !== "none").length);
  expect(moving).toBe(0);
  await shot(page, null, "reduced-motion");
});

// ---- The task page: the holder's face follows the run's steps as they stream.

test("the task page: the holder's face is the run's, and follows its steps; a failed test is a short surprise, then thinking", async ({ page }) => {
  const fake = freshItems([]);
  fake.thread = { ...fake.thread, title: "Weather tiles layer", members: [DUUNI], task: "EAR-12" };
  fake.messages = [];
  const t = freshTask({ ref: "EAR-12", title: "Weather tiles layer", project, running: true, process: { step: "build", path: "full", stepAt: ago(22), inLine: false, parent: null, parts: [], waitsFor: null, cameFrom: "owner" } });
  await fakeItems(page, fake);
  await fakeTask(page, fake, t);
  const rec = taskRecord(t, fake.items);
  const self = { ...rec.task.task, running: true, step: "build", asks: 0, askKinds: [], paused: false, forOwner: false, nudges: 0, quietSince: ago(0.1), lastRun: { status: "running", endedAt: null }, live: live("read", "Reading src/tiles.ts") };
  await page.route("**/api/names/EAR-12", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...rec, task: { ...rec.task, task: self, parts: [] } }) }));
  await page.route(`**/api/chats/${THREAD_ID}`, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(chatThreadBody(fake.thread, [], { running: DUUNI })) }));
  // The run's trail, one more step each time the stream is read again.
  const steps = [
    { t: "step", id: "s1", tool: "Read", arg: "src/tiles.ts", result: "212 lines", ok: true },
    { t: "step", id: "s2", tool: "Edit", arg: "src/tiles.ts", result: "+18 −4", ok: true },
    { t: "step", id: "s3", tool: "Bash", arg: "pnpm vitest tiles", result: "3 failed", ok: false },
  ];
  // A new step every 2.5 s, longer than the face's 1.5 s between changes, so each one shows.
  let n = 0;
  let since = 0;
  await page.route(`**/api/chats/${THREAD_ID}/live`, (route) => {
    if (Date.now() - since >= 2500) {
      n = Math.min(n + 1, steps.length);
      since = Date.now();
    }
    const l = { seq: n, startedAt: ago(5), phase: "tool", text: "", earlier: [], doing: null, steps: n, stopped: null, trail: steps.slice(0, n) };
    // The stream, or (after it closed twice) the page's plain reads of it.
    if ((route.request().headers()["accept"] ?? "").includes("text/event-stream")) return route.fulfill({ status: 200, contentType: "text/event-stream", body: `retry: 900\ndata: ${JSON.stringify({ live: l })}\n\n` });
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ live: l }) });
  });
  await page.goto("/n.html?EAR-12");
  await page.getByRole("heading", { level: 1 }).waitFor();
  const hero = page.locator(".tp-hero__face .wf");
  const act = page.locator(".tp-act");
  await expect(act).toHaveText(/^Reading/);
  await expect(act).toHaveText("Writing", { timeout: 8000 });
  await expect(hero).toHaveClass(/st-write/);
  await shot(page, page.locator(".tp-head"), "task-page-writing");
  await expect(act).toHaveText("Running tests", { timeout: 8000 });
  await expect(hero).toHaveClass(/st-surprised/);
  await expect(act).toHaveText("Thinking", { timeout: 4000 });
  await expect(hero).toHaveClass(/st-think/);
  // The step panel's face holds still: a step is not a run.
  await expect(page.locator(".stage-panel .wf.st-write, .stage-panel .wf.st-read")).toHaveCount(0);
});

// ---- Team: each row's face and line from the same mapping as Work's floor.

test("Team: each Weemuu's face and line say what it does now, as Work's floor does", async ({ page }) => {
  const member = (id: string, name: string, role: string, o: Record<string, unknown> = {}) => ({ id, name, role, way: "maker", status: "asleep", doing: null, paused: false, stage: "live", mode: "manual", model: { id: "claude-opus-5-5", name: "Opus" }, month: { usd: 0, runs: 0, hours: 0 }, ...o });
  const members = [member("kiko", "Kiko", "Engineer", { status: "working", doing: "EAR-1.2 Weather tiles layer" }), member("nuvi", "Nuvi", "Engineer"), member("duuni", "Duuni", "Tech Lead", { status: "waiting", doing: "EAR-2 Sun and moon times" }), member("vakki", "Vakki", "Ops", { paused: true })];
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/team") return json(200, { members, working: 1, waiting: 1 });
    if (path === "/api/work") return json(200, VIEW);
    if (path === "/api/items") return json(200, { open: [], answered: [] });
    return json(404, { error: "not_found" });
  });
  await page.goto("/team.html");
  const rows = page.getByRole("list", { name: "Your Weemuus" });
  await rows.waitFor();
  const lineOf = (name: string) => rows.locator(".team-row", { hasText: name }).locator(".team-row__now");
  await expect(lineOf("Kiko")).toHaveText("On EAR-1.2 · writing");
  await expect(lineOf("Duuni")).toHaveText("On EAR-2 · waits for you");
  await expect(lineOf("Nuvi")).toHaveText("Stopped · EAR-8");
  await expect(lineOf("Vakki")).toHaveText("Paused");
  await expect(rows.locator(".team-row", { hasText: "Kiko" }).locator(".wl-face")).toHaveAttribute("data-m", "write");
  await expect(rows.locator(".team-row", { hasText: "Nuvi" }).locator(".wf")).toHaveClass(/st-surprised/);
  await shot(page, rows, "team");
});

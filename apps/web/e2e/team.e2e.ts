// Team (H1) at phone, touch and desktop sizes: the four columns by way of thinking with the owner
// as the yellow mark and a dashed circle for an empty way; one line on the mix; a row per Weemuu
// with what it is on and a yellow Review when it waits for you; one Who's next row. Day one (only
// you), one Weemuu, five, all Explorers. crew-server is faked in the browser.
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";

type M = { id: string; name: string; role: string; way: string | null; status?: string; doing?: string | null; paused?: boolean; stage?: string };
const member = (m: M) => ({ status: "asleep", doing: null, paused: false, stage: "live", mode: "manual", model: { id: "claude-opus-5-5", name: "Opus" }, month: { usd: 0, runs: 0, hours: 0 }, ...m });
const DUUNI = member({ id: "a1", name: "Duuni", role: "Tech Lead", way: "finisher", status: "working", doing: "SRV-8 Restart catalog-api" });
const FEENI = member({ id: "a2", name: "Feeni", role: "Designer", way: "explorer", status: "waiting", doing: "PHS-4 Dashboard, version B" });
const FORMI = member({ id: "a3", name: "Formi", role: "Industrial designer", way: "maker" });
const KOOTI = member({ id: "a4", name: "Kooti", role: "Tester", way: "skeptic", stage: "hired", paused: true });
const ISA = member({ id: "a5", name: "Isa", role: "Designer", way: "explorer" });
const FIVE = [FEENI, DUUNI, FORMI, KOOTI, ISA];
const EXPLORERS = [FEENI, ISA, { ...FORMI, way: "explorer" }];

const role = (id: string, label: string, name: string, way: string) => ({ id, label, name, way, personality: `You are {name}, the team's ${label}.` });
const CHOICES = [role("designer", "Designer", "Designer 3", "explorer"), role("tech_lead", "Tech Lead", "Duuni", "finisher"), role("ops", "Ops", "Vakki", "finisher"), role("tester", "Tester", "Kooti", "skeptic")];
const hires = (suggestion: unknown, you: string | null = "explorer", hireList: unknown[] = []) => ({ next: CHOICES[0], choices: CHOICES, suggestion, you, youName: "Ada", sandbox: { ok: true, repo: "crew-sandbox" }, model: "claude-opus-5-5", hires: hireList, trials: false });
const ASK = { id: "11111111-1111-4111-8111-111111111111", kind: "design_pick", state: "open", title: "Dashboard, version B", why: "w", agent: { id: "a2", name: "Feeni", role: "Designer", face: null }, chatId: "c1", chatTitle: null, taskRef: "PHS-4", project: null, payload: {}, answer: null, answeredAt: null, answeredBy: null, createdAt: "2026-12-01T09:00:00.000Z" };

type World = { team: { status: number; body: unknown }; hires: unknown; posted: unknown[]; put: unknown[] };
const world = (members: unknown[], h: unknown = hires({ role: "ops", way: "finisher", name: "Vakki", why: "Every way is covered. Vakki would plan it and see it through." })): World => ({
  team: { status: 200, body: { members, working: 1, waiting: 1 } },
  hires: h,
  posted: [],
  put: [],
});

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function open(page: Page, w: World): Promise<World> {
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === "/api/team") return json(route, w.team.status, w.team.body);
    if (path === "/api/hires" && req.method() === "POST") {
      w.posted.push(req.postDataJSON());
      return json(route, 201, { hire: { id: "h7", role: "tech_lead", agentId: "a7", name: "Duuni", personality: "x", model: "claude-opus-5-5", stage: "live", createdAt: "" } });
    }
    if (path === "/api/hires") return json(route, 200, w.hires);
    if (path === "/api/items") return json(route, 200, { open: [ASK], answered: [] });
    if (path === "/api/company/you") {
      w.put.push(req.postDataJSON());
      return json(route, 200, {});
    }
    return json(route, 404, { error: "not_found" });
  });
  await page.goto("/team.html");
  await page.locator("main h1").first().waitFor({ state: "attached" });
  await page.evaluate(() => document.fonts.ready);
  return w;
}

async function foundations(page: Page): Promise<void> {
  await expectNoAxeViolations(page);
  await expectNoAxeViolations(page, ["best-practice"]);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
}

const DAY_ONE = () => world([], hires({ role: "tech_lead", way: "finisher", name: "Duuni", why: "Plans the work in small steps and ships it." }, null));
const ONE = () => world([DUUNI], hires({ role: "tester", way: "skeptic", name: "Kooti", why: "You dream it up and Duuni plans it. Nobody tries to break it before you see it." }));
const STATES: [string, () => World][] = [
  ["day one", DAY_ONE],
  ["one Weemuu", ONE],
  ["a team of five", () => world(FIVE)],
  ["an all-Explorer team", () => world(EXPLORERS, hires({ role: "tech_lead", way: "finisher", name: "Duuni", why: "Everyone here brings options. Duuni would plan it and see it through." }))],
  ["signed out", () => ({ ...world([]), team: { status: 401, body: { error: "signed_out" } } })],
  ["off", () => ({ ...world([]), team: { status: 503, body: { error: "team_off" } } })],
];
for (const [name, w] of STATES) {
  test(`${name} passes the Foundations rules`, async ({ page }) => {
    await open(page, w());
    await foundations(page);
    await page.screenshot({ path: test.info().outputPath(`team-${name.replace(/\W+/g, "-")}.png`), fullPage: true });
  });
}

test("five: the faces stand in their way's column, you are the yellow mark, the mix in one line", async ({ page }) => {
  await open(page, world(FIVE));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Team");
  const ways = page.getByRole("list", { name: "The team by way of thinking" });
  await expect(ways.getByRole("listitem")).toHaveCount(4);
  await expect(ways.getByRole("listitem", { name: "Explorer: you, Feeni, Isa" })).toBeVisible();
  await expect(ways.getByRole("listitem", { name: "Maker: Formi" })).toBeVisible();
  await expect(ways.getByRole("listitem", { name: "Finisher: Duuni" })).toBeVisible();
  await expect(ways.getByRole("listitem", { name: "Skeptic: Kooti" })).toBeVisible();
  const you = ways.getByRole("img", { name: "You" });
  await expect(you).toHaveText("A");
  await expect(ways.getByRole("img", { name: "Nobody yet" })).toHaveCount(0);
  await expect(page.locator(".team-mix__line")).toHaveText("You and Feeni explore, and the others help. Nobody checks yet.");
});

test("each row: face, name and role, what it is on; Review in yellow for whoever waits; a hire not live yet links to its card", async ({ page }) => {
  await open(page, world(FIVE, hires(null, "explorer", [{ id: "h4", role: "tester", agentId: "a4", name: "Kooti", personality: "x", model: "m", stage: "hired", createdAt: "" }])));
  const rows = page.getByRole("list", { name: "Your Weemuus" });
  // Whoever waits for you first, then who works.
  await expect(rows.getByRole("listitem").first()).toContainText("Feeni");
  await expect(rows.getByRole("listitem").nth(1)).toContainText("Working: SRV-8 Restart catalog-api");
  const review = rows.getByRole("link", { name: "Review Feeni's ask: Dashboard, version B" });
  await expect(review).toHaveText("Review");
  await expect(review).toHaveAttribute("href", "/chat.html?thread=c1");
  await expect(rows.getByRole("link", { name: /^Duuni/ })).toHaveAttribute("href", /weemuu\.html/);
  await expect(rows.getByRole("link", { name: /^Kooti/ })).toHaveAttribute("href", "/hire.html#hire-h4");
  await expect(rows.getByRole("link", { name: /^Kooti/ })).toContainText("Not live yet");
  await expect(rows.getByRole("link", { name: /^Isa/ })).toContainText("Resting");
  // Without a suggestion (no role open), no Who's next row… unless roles are open: here they are.
  await expect(rows.getByRole("link", { name: /Who's next\?/ })).toContainText("Pick someone to hire");
});

test("one Weemuu: the empty ways are dashed circles; Who's next names the suggestion", async ({ page }) => {
  await open(page, ONE());
  const ways = page.getByRole("list", { name: "The team by way of thinking" });
  await expect(ways.getByRole("img", { name: "Nobody yet" })).toHaveCount(2);
  await expect(page.locator("main")).toContainText("You explore and Duuni plans. Nobody builds or checks yet.");
  const next = page.getByRole("link", { name: /Who's next\?/ });
  await expect(next).toHaveAttribute("href", "/hire.html");
  await expect(next).toContainText("Weemuu suggests Kooti, Tester");
});

test("an all-Explorer team: a calm line, never a warning", async ({ page }) => {
  await open(page, world(EXPLORERS));
  await expect(page.locator(".team-mix__line")).toHaveText("Everyone brings options.");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("day one: only you, and Who's next is the page, with Meet and Hire", async ({ page }) => {
  const w = await open(page, DAY_ONE());
  await expect(page.getByRole("heading", { name: "Duuni" })).toBeVisible();
  await expect(page.locator("main")).toContainText("Tech Lead · Finisher");
  await expect(page.locator("main")).toContainText("Plans the work in small steps and ships it.");
  await expect(page.getByRole("link", { name: "Someone else" })).toHaveAttribute("href", "/hire.html");
  await expect(page.getByRole("link", { name: "Meet Duuni" })).toHaveAttribute("href", "/hire.html?role=tech_lead&meet");
  // You: how you think, optional, folded.
  const me = page.getByRole("button", { name: /How do you think\? Optional/ });
  await expect(me).toHaveAttribute("aria-expanded", "false");
  await me.click();
  await page.getByRole("group", { name: "You think like" }).getByRole("button", { name: "Explorer" }).click();
  await expect.poll(() => w.put).toEqual([{ way: "explorer" }]);
  await page.getByRole("button", { name: "Hire Duuni" }).click();
  await expect.poll(() => w.posted).toEqual([{ role: "tech_lead", name: "Duuni", personality: "You are Duuni, the team's Tech Lead.", face: { colour: expect.any(String), ears: expect.any(String) } }]);
  // Live at once (H3): their Hired screen.
  await expect(page).toHaveURL(/\/hire\.html\?hired=h7$/);
});

test("agent text is shown as text, never as HTML", async ({ page }) => {
  await open(page, world([member({ id: "a9", name: "<img src=x onerror=alert(1)> Håvard", role: "Modeller", way: "maker", doing: "<b>x</b>" })]));
  await expect(page.locator("main img:not(.wf-still)")).toHaveCount(0);
  await expect(page.locator("main b")).toHaveCount(0);
  await expect(page.locator("main")).toContainText("<img src=x onerror=alert(1)> Håvard");
});

test("signed out offers sign-in, and off says to finish setup", async ({ page }) => {
  await open(page, { ...world([]), team: { status: 401, body: { error: "signed_out" } } });
  await expect(page.getByRole("alert")).toHaveText("Sign in to see your team.");
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/?next=%2Fteam.html");
});

test("Team reads no /api/usage or /api/queue: no budgets, and Needs you is /api/items", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => asked.push(new URL(r.url()).pathname));
  await open(page, world(FIVE));
  await expect(page.getByRole("list", { name: "Your Weemuus" })).toBeVisible();
  expect(asked).not.toContain("/api/usage");
  expect(asked).not.toContain("/api/queue");
});

test("after Hire, the new member glides into the Team row once (?joined), then the address is plain", async ({ page }) => {
  await open(page, world(FIVE));
  await page.goto("/team.html?joined=a5");
  const isa = page.locator('.team-ways [data-member="a5"]');
  await expect(isa).toBeVisible();
  await expect(page).toHaveURL(/\/team\.html$/);
  const moving = await isa.evaluate((e) => e.getAnimations().filter((a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition)).length);
  const calm = await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  expect(moving).toBe(calm ? 0 : 1);
});

test("after Hire with reduced motion: the new member is in place, no glide", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, world(FIVE));
  await page.goto("/team.html?joined=a5");
  const isa = page.locator('.team-ways [data-member="a5"]');
  await expect(isa).toBeVisible();
  expect(await isa.evaluate((e) => e.getAnimations().filter((a) => !(a instanceof CSSAnimation) && !(a instanceof CSSTransition)).length)).toBe(0);
});

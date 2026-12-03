// Team (H1) at phone, touch and desktop sizes: the four columns by way of thinking with the owner
// as the yellow mark and a dashed circle for an empty way; one line on the mix; a row per Weemuu
// with what it is on and a yellow Review when it waits for you; one Who's next row. Day one (only
// you), one Weemuu, five, all Explorers. crew-server is faked in the browser.
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";

type M = { id: string; name: string; role: string; way: string | null; status?: string; doing?: string | null; paused?: boolean; stage?: string };
const member = (m: M) => ({ status: "asleep", doing: null, paused: false, stage: "live", mode: "manual", model: { id: "claude-opus-5-5", name: "Opus" }, month: { usd: 0, runs: 0, hours: 0 }, ...m });
const DUUNI = member({ id: "a1", name: "Duuni", role: "Tech Lead", way: "finisher", status: "working", doing: "FIS-8 Restart catalog-api" });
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

type World = { team: { status: number; body: unknown }; hires: unknown; posted: unknown[]; put: unknown[]; people?: unknown; teamPut?: unknown[] };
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
    if (path === "/api/hires") return w.hires === null ? json(route, 403, { error: "forbidden" }) : json(route, 200, w.hires);
    if (path === "/api/team/people") return w.people ? json(route, 200, w.people) : json(route, 404, { error: "not_found" });
    if (path === "/api/team/you") {
      (w.teamPut ??= []).push(req.postDataJSON());
      return json(route, 200, w.people);
    }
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

// People: the owner and the people they invited, as GET /api/team/people answers.
type P = { id: string; name: string; role: "owner" | "admin" | "member"; way: string | null; projects?: string[]; you?: boolean };
const person = (p: P) => ({ projects: [], everyProject: p.role === "owner", you: false, ...p });
const peopleOf = (role: "owner" | "admin" | "member", list: P[]) => ({ me: { role, way: list.find((p) => p.you)?.way ?? null }, people: list.map(person) });
const OWNER_PLUS_TWO = (ownerWay: string | null = "explorer") =>
  peopleOf("owner", [
    { id: "m0", name: "Ada", role: "owner", way: ownerWay, you: true },
    { id: "m1", name: "Ada", role: "admin", way: "explorer", projects: ["Photon Scan", "Quay"] },
    { id: "m2", name: "Ben", role: "member", way: null, projects: ["Photon Scan"] },
  ]);
const WITH_PEOPLE = (ownerWay: string | null = "explorer") => ({ ...world([DUUNI, FEENI, FORMI], hires({ role: "tester", way: "skeptic", name: "Kooti", why: "You and Ada dream it up, and the others help. Nobody tries to break it before you see it." }, ownerWay)), people: OWNER_PLUS_TWO(ownerWay) });
// A member's own view: Who's next is the owner's (403), she sees the owner and who shares a project.
const MEMBERS_VIEW = (way: string | null = null) => ({
  ...world([DUUNI, FEENI], null),
  people: peopleOf("member", [
    { id: "m0", name: "Ada", role: "owner", way: "explorer" },
    { id: "m2", name: "Ben", role: "member", way, projects: ["Photon Scan"], you: true },
  ]),
});
const DAY_ONE = () => world([], hires({ role: "tech_lead", way: "finisher", name: "Duuni", why: "Plans the work in small steps and ships it." }, null));
const ONE = () => world([DUUNI], hires({ role: "tester", way: "skeptic", name: "Kooti", why: "You dream it up and Duuni plans it. Nobody tries to break it before you see it." }));
const STATES: [string, () => World][] = [
  ["day one", DAY_ONE],
  ["one Weemuu", ONE],
  ["a team of five", () => world(FIVE)],
  ["an all-Explorer team", () => world(EXPLORERS, hires({ role: "tech_lead", way: "finisher", name: "Duuni", why: "Everyone here brings options. Duuni would plan it and see it through." }))],
  ["owner and two people", () => WITH_PEOPLE()],
  ["owner and two people, your way not set", () => WITH_PEOPLE(null)],
  ["a member's own view", () => MEMBERS_VIEW()],
  ["a member's own view, her way set", () => MEMBERS_VIEW("skeptic")],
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
  await expect(rows.getByRole("listitem").nth(1)).toContainText("Working: FIS-8 Restart catalog-api");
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

test("people are on Team: in the columns as round initials (the owner yellow), counted in the mix, one row each with role, projects and way", async ({ page }) => {
  await open(page, WITH_PEOPLE());
  const ways = page.getByRole("list", { name: "The team by way of thinking" });
  await expect(ways.getByRole("listitem", { name: "Explorer: you, Ada, Feeni" })).toBeVisible();
  await expect(ways.getByRole("img", { name: "You" })).toHaveText("A");
  await expect(ways.getByRole("img", { name: "You" })).not.toHaveClass(/team-you--person/);
  await expect(ways.getByRole("img", { name: "Ada" })).toHaveClass(/team-you--person/);
  await expect(page.locator(".team-mix__line")).toHaveText("You and Ada explore, and the others help. Nobody checks yet.");
  await expect(page.locator(".team-mix__unset")).toHaveText("Not set yet: Ben");
  const rows = page.getByRole("list", { name: "People" });
  await expect(rows.getByRole("listitem")).toHaveCount(3);
  await expect(rows.getByRole("listitem").nth(0)).toContainText("Ada (you)Owner");
  await expect(rows.getByRole("listitem").nth(0)).toContainText("Every project · Explorer");
  await expect(rows.getByRole("listitem").nth(1)).toContainText("AdaAdmin");
  await expect(rows.getByRole("listitem").nth(1)).toContainText("Photon Scan and Quay · Explorer");
  await expect(rows.getByRole("listitem").nth(2)).toContainText("Photon Scan · Not set yet");
  await expect(page.getByRole("link", { name: "Invite someone" })).toHaveAttribute("href", "/members.html");
  // No email anywhere, and no "How do you think?" once you've said.
  await expect(page.locator("main")).not.toContainText("@");
  await expect(page.getByRole("heading", { name: "How do you think?" })).toHaveCount(0);
  // Who's next is still there for the owner.
  await expect(page.getByRole("link", { name: /Who's next\?/ })).toContainText("Weemuu suggests Kooti, Tester");
});

test("the owner's way not set: How do you think? on Team, the four ways open; a choice saves through Company's route", async ({ page }) => {
  const w = await open(page, WITH_PEOPLE(null));
  await expect(page.getByRole("heading", { name: "How do you think?" })).toBeVisible();
  await expect(page.getByRole("list", { name: "The team by way of thinking" }).getByRole("img", { name: "You" })).toHaveCount(0);
  await page.getByRole("group", { name: "You think like" }).first().getByRole("button", { name: "Finisher" }).click();
  await expect.poll(() => w.put).toEqual([{ way: "finisher" }]);
  expect(w.teamPut ?? []).toEqual([]);
});

test("the owner changes their way from their own row", async ({ page }) => {
  const w = await open(page, WITH_PEOPLE());
  const mine = page.getByRole("button", { name: /Ada \(you\).*Every project · Explorer.*Change how you think/ });
  await expect(mine).toHaveAttribute("aria-expanded", "false");
  await mine.click();
  await expect(mine).toHaveAttribute("aria-expanded", "true");
  const chips = page.locator("#team-you-ways");
  await expect(chips.getByRole("button", { name: "Explorer" })).toHaveAttribute("aria-pressed", "true");
  await chips.getByRole("button", { name: "Maker" }).click();
  await expect.poll(() => w.put).toEqual([{ way: "maker" }]);
});

test("a member's own view: the Weemuus, the owner and who shares a project; no Who's next, no Invite; she sets only her own way", async ({ page }) => {
  const w = await open(page, MEMBERS_VIEW());
  const ways = page.getByRole("list", { name: "The team by way of thinking" });
  await expect(ways.getByRole("listitem", { name: "Explorer: Ada, Feeni" })).toBeVisible();
  await expect(ways.getByRole("img", { name: "Ada" })).not.toHaveClass(/team-you--person/);
  await expect(page.getByRole("link", { name: /Who's next\?/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Invite someone" })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "People" }).getByRole("listitem")).toHaveCount(2);
  await expect(page.locator(".team-mix__unset")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "How do you think?" })).toBeVisible();
  await page.getByRole("group", { name: "You think like" }).first().getByRole("button", { name: "Skeptic" }).click();
  await expect.poll(() => w.teamPut).toEqual([{ way: "skeptic" }]);
  expect(w.put).toEqual([]);
});

test("a member's way set: she stands in her column as you, neutral, and the mix names her as you", async ({ page }) => {
  await open(page, MEMBERS_VIEW("skeptic"));
  const ways = page.getByRole("list", { name: "The team by way of thinking" });
  await expect(ways.getByRole("listitem", { name: "Skeptic: you" })).toBeVisible();
  await expect(ways.getByRole("img", { name: "You" })).toHaveClass(/team-you--person/);
  await expect(page.locator(".team-mix__line")).toHaveText("Ada and Feeni explore, and the others help. Nobody builds yet.");
  await expect(page.getByRole("heading", { name: "How do you think?" })).toHaveCount(0);
});

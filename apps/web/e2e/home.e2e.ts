// All projects (Home) and the shell at all three sizes: the Foundations rules for sign-in and
// home in every state, sign-in itself, and the sidebar with its projects (nav.e2e.ts has the rest).
// crew-server is faked in the browser; its own tests cover the routes.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page, type Route } from "@playwright/test";
import { answeredBody, itemsBody } from "./shell-fixtures.ts";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";

type Fake = {
  signedIn: boolean;
  password: string;
  nextSent?: string | null;
  nextAnswer?: string | null;
  waiting: number;
  /** GET /api/home can't be read (the database is down). */
  homeDown: boolean;
  work: { inProgress: number; proposed: number } | "off";
  /** What hiring still needs, as GET /api/setup/readiness says; none by default. */
  missing?: { what: string; label: string; prepare?: boolean }[];
  /** The projects, with what each is doing and which waiting items are about it. */
  projects: FakeProject[];
  /** POST /api/items/:id/answer calls: [id, body]. */
  answered: [string, Record<string, unknown>][];
  /** GET /api/home's coffee (crew-server lean/coffee.ts readCoffee); null on a quiet day. */
  coffee?: unknown;
  /** GET /api/home's weather (lean/coffee-weather.ts forHome); null without earnest.io. */
  weather?: unknown;
  /** POST /api/coffee/chats bodies (C3). */
  coffeeStarts?: unknown[];
};

type FakeProject = { id: string; name: string; brand?: string; doing: { title: string; agent: string }[]; waitingItems: number[]; lastDone: string | null };

const fresh = (): Fake => ({
  signedIn: true,
  password: "right horse",
  waiting: 3,
  homeDown: false,
  answered: [],
  work: { inProgress: 2, proposed: 1 },
  projects: [
    { id: "earth", name: "earnest.io", doing: [{ title: "Tide legend", agent: "Feeni" }], waitingItems: [1], lastDone: null },
    { id: "map", name: "Photon Map", doing: [], waitingItems: [], lastDone: "Vessel tiles" },
    { id: "fish", name: "Print shop", doing: [], waitingItems: [], lastDone: null },
  ],
});

const itemId = (i: number) => `0000000${i}-0000-4000-8000-000000000000`;
// Item 1 is a task proposal (a one-tap yes); the others are records of something an agent did.
// Home's needs (GET /api/home), as lean/shell.ts gives them: item 1 a proposal (one-press yes),
// the rest stuck (only opened).
const item = (i: number) => ({ id: itemId(i), kind: i === 1 ? "proposal" : "stuck", agentId: "a1", taskId: i === 1 ? "t1" : null, title: `Item ${i}`, why: "Because.", status: "waiting", createdAt: new Date().toISOString(), sourceId: i === 1 ? "propose_task:t1" : "watchdog:e1" });

function projectStatus(p: FakeProject, waiting: number) {
  const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  const items = p.waitingItems.filter((i) => i <= waiting).map((i) => ({ itemId: itemId(i), kind: "proposal", title: `Item ${i}`, at: ago(5) }));
  return {
    doing: p.doing.map((d, n) => ({ taskId: `t-${p.id}-${n}`, title: d.title, agent: d.agent, since: ago(12) })),
    waiting: { count: items.length, first: items[0] ? { itemId: items[0].itemId, title: items[0].title } : null },
    lastDone: p.lastDone ? { taskId: `d-${p.id}`, title: p.lastDone, at: ago(60 * 26) } : null,
    month: { runs: 52, limit: 120 },
    waitingItems: items,
    events: [],
  };
}

async function fakeServer(page: Page, fake: Fake): Promise<void> {
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  const session = () => ({ signedIn: true, expiresAt: new Date(Date.now() + 8 * 3_600_000).toISOString() });
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === "/api/health") return json(route, 200, { status: "ok", service: "crew-server" });
    if (path === "/api/chats") return json(route, 200, { chats: [] });
    if (path === "/api/session") {
      if (req.method() === "POST") {
        const sent = req.postDataJSON() as { password: string; next?: string | null };
        if (sent.password !== fake.password) return json(route, 401, { error: "wrong_password" });
        fake.signedIn = true;
        fake.nextSent = sent.next ?? null;
        // The server answers with a path on this site only; a test can make it lie, to check the page too.
        return json(route, 200, { ...session(), next: fake.nextAnswer !== undefined ? fake.nextAnswer : (sent.next ?? null) });
      }
      if (req.method() === "DELETE") {
        fake.signedIn = false;
        return route.fulfill({ status: 204 });
      }
      return fake.signedIn ? json(route, 200, session()) : json(route, 401, { error: "signed_out" });
    }
    if (!fake.signedIn) return json(route, 401, { error: "signed_out" });
    const items = () => Array.from({ length: fake.waiting }, (_, i) => item(i + 1));
    const word = (p: FakeProject) => {
      const s = projectStatus(p, fake.waiting);
      return s.waiting.count > 0 ? "needs" : s.doing.length > 0 ? "moving" : "resting";
    };
    const brands = () => [...new Set(fake.projects.flatMap((p) => (p.brand ? [p.brand] : [])))];
    // GET /api/shell: the nav of every page, in one answer (crew-server lean/shell.ts).
    if (path === "/api/shell") {
      const row = (p: FakeProject) => {
        const s = projectStatus(p, fake.waiting);
        // The nav's activity, as the shell sends it: nobody's face here (the fake team is empty), the cards, an hour ago.
        return { id: p.id, name: p.name, state: word(p), working: [], waiting: s.waiting.count, lastActiveAt: new Date(Date.now() - 3_600_000).toISOString() };
      };
      return json(route, 200, {
        brands: brands().map((b) => ({ id: b, name: b, projects: fake.projects.filter((p) => p.brand === b).map(row) })),
        projects: fake.projects.filter((p) => !p.brand).map(row),
        waiting: fake.waiting,
        lessonWaits: false,
        team: [],
        leadId: null,
        mapWaiting: null,
        rulesOff: 0,
      });
    }
    // POST /api/coffee/chats: a coffee chat starts (C3), and the page opens it in Chat.
    if (path === "/api/coffee/chats") {
      (fake.coffeeStarts ??= []).push(req.postDataJSON());
      return json(route, 201, { thread: { id: "00000000-0000-4000-8000-0000000000c1" } });
    }
    // GET /api/home: Home in one answer.
    if (path === "/api/home") {
      if (fake.homeDown) return json(route, 503, { error: "no_database" });
      const missing = fake.missing ?? [];
      return json(route, 200, {
        needs: items(),
        team: [{ id: "a1", name: "Duuni", role: "Tech Lead", status: "waiting" }],
        projects: fake.projects.map((p) => ({ id: p.id, name: p.name, brandId: p.brand ?? null, status: projectStatus(p, fake.waiting) })),
        setup: { claimed: true, signedIn: true },
        readiness: { memory: { availableMb: 2400, totalMb: 3700 }, roles: [{ id: "tech_lead", ready: !missing.length, missing, fix: null }], prepare: { state: "idle", error: null } },
        coffee: fake.coffee ?? null,
        weather: fake.weather ?? null,
      });
    }
    // Needs you (part 6): GET /api/items, and the one answer route.
    if (path === "/api/items") return json(route, 200, itemsBody(items().map((i) => ({ id: i.id, kind: i.kind, title: i.title }))));
    const answered = /^\/api\/items\/([^/]+)\/answer$/.exec(path);
    if (answered) {
      fake.answered.push([decodeURIComponent(answered[1]!), req.postDataJSON() as Record<string, unknown>]);
      fake.waiting--;
      return json(route, 200, answeredBody({ id: decodeURIComponent(answered[1]!), kind: "proposal", title: "Item 1" }, { choice: "yes" }));
    }
    if (path === "/api/setup/readiness") {
      const missing = fake.missing ?? [];
      return json(route, 200, { memory: { availableMb: 2400, totalMb: 3700 }, roles: [{ id: "tech_lead", ready: !missing.length, missing, fix: null }], prepare: { state: "idle", error: null } });
    }
    if (path === "/api/setup/readiness/prepare") {
      fake.missing = [];
      return json(route, 202, { prepare: { state: "running", error: null } });
    }
    if (path === "/api/work") {
      if (fake.work === "off") return json(route, 503, { error: "work_off" });
      return json(route, 200, { inProgress: Array(fake.work.inProgress).fill({}), proposed: Array(fake.work.proposed).fill({}), done: [], doneTotal: 0 });
    }
    return json(route, 404, { error: "not_found" });
  });
}

async function open(page: Page, path: string, fake: Fake = fresh()): Promise<Fake> {
  await fakeServer(page, fake);
  await page.goto(path);
  await page.locator("main h1").first().waitFor({ state: "attached" });
  await page.evaluate(() => document.fonts.ready);
  return fake;
}

async function foundations(page: Page): Promise<void> {
  await expectNoAxeViolations(page);
  await expectNoAxeViolations(page, ["best-practice"]);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
}

const nav = (page: Page) => page.getByRole("navigation", { name: "Weemuu" });

const STATES: [string, (f: Fake) => void][] = [
  ["sign-in", (f) => void (f.signedIn = false)],
  ["home with things waiting", () => undefined],
  ["home with nothing going on", (f) => void ((f.waiting = 0), (f.work = { inProgress: 0, proposed: 0 }))],
  ["home that can't be read, with work off", (f) => void ((f.homeDown = true), (f.work = "off"))],
  ["home with two Weemuus at the coffee machine", (f) => void ((f.waiting = 0), (f.coffee = coffeeBody()))],
  ["home with the server to prepare", (f) => void (f.missing = [{ what: "seccomp", label: "the seccomp filter", prepare: true }])],
];

for (const [name, tweak] of STATES) {
  test(`${name} passes the Foundations rules`, async ({ page }) => {
    const fake = fresh();
    tweak(fake);
    await open(page, "/", fake);
    await foundations(page);
  });
}

/** Two Weemuus at the coffee machine, shaped as GET /api/home's coffee (lean/coffee.ts). */
function coffeeBody() {
  const yesterday = new Date(Date.now() - 24 * 3600_000);
  yesterday.setHours(21, 5, 0, 0);
  return {
    day: new Date().toISOString().slice(0, 10),
    lines: [
      { agentId: "a2", name: "Nuvi", role: "Designer", text: "I finished Oldbox's design library. Fun detail: menu.html uses brighter reds than the home page, on purpose, so the menu reads well on a phone in a dark room.", at: yesterday.toISOString(), ref: "HAR-7", projectId: "earth", plain: false },
      { agentId: "a1", name: "Duuni", role: "Tech Lead", text: "Quiet look at quillo. And I was wrong yesterday: the forest API is in earnest.io API, the project's first repo. Sorry for the detour.", at: yesterday.toISOString(), ref: null, projectId: null, plain: false },
    ],
  };
}

const greetingName = /^Good (morning|afternoon|evening)\.$/;
const menuButton = (page: Page) => page.getByRole("button", { name: /^Menu/ });
const isPhone = (page: Page) => page.viewportSize()!.width < 760;

/** The sidebar: beside the page, or in the drawer behind Menu on a phone. */
async function openSide(page: Page) {
  if (isPhone(page)) {
    await menuButton(page).click();
    await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
  }
  await expect(nav(page)).toBeVisible();
}

test("signing in: a wrong password says so, the right one opens All projects", async ({ page }) => {
  const fake = fresh();
  fake.signedIn = false;
  await open(page, "/", fake);
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to Weemuu" })).toBeVisible();
  await expect(menuButton(page)).toHaveCount(0);
  await expect(page.getByText("Weemuu is running.")).toBeVisible();
  await page.getByLabel("Owner password").fill("wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toHaveText("Wrong password.");
  await expect(page.getByLabel("Owner password")).toBeFocused();
  await foundations(page);
  await page.getByLabel("Owner password").fill("right horse");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { level: 1, name: greetingName })).toBeFocused();
  await expect(page.locator(".app-head__title")).toHaveText("All projects");
});

test("signing in keeps the link it came from, and never leaves the site (change 5)", async ({ page }) => {
  const fake = fresh();
  fake.signedIn = false;
  await open(page, `/?next=${encodeURIComponent("/team.html#x")}`, fake);
  await page.getByLabel("Owner password").fill("right horse");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/team\.html#x$/);
  expect(fake.nextSent).toBe("/team.html#x");
  // A next that isn't a path here is never sent, and a server answer that isn't one is ignored.
  for (const evil of ["https://evil.example/", "//evil.example/x", "/\\evil.example", "/.//evil.example/x", "/x/..//evil.example/x", "/%2e%2e//evil.example/x"]) {
    const f = fresh();
    f.signedIn = false;
    f.nextAnswer = evil;
    await page.unrouteAll();
    await open(page, `/?next=${encodeURIComponent(evil)}`, f);
    await page.getByLabel("Owner password").fill("right horse");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator(".app-head__title")).toHaveText("All projects");
    expect(page.url()).not.toContain("evil.example/x");
    expect(f.nextSent).toBeNull();
  }
});

test("a signed-in owner is never sent off the site by ?next=, even after the browser normalises it", async ({ page }) => {
  for (const evil of ["/.//evil.example/x", "/x/..//evil.example/x", "%2F.%2F%2Fevil.example/x", "/%2e%2e//evil.example/x", "/%2e//evil.example/x"]) {
    const f = fresh();
    await page.unrouteAll();
    await page.route("http://evil.example/**", (r) => r.fulfill({ status: 200, body: "left the site" }));
    await open(page, `/?next=${evil.includes("%") && !evil.startsWith("/") ? evil : encodeURIComponent(evil)}`, f);
    await expect(page.locator(".app-head__title")).toHaveText("All projects");
    expect(new URL(page.url()).host, evil).not.toBe("evil.example");
  }
});

test("opening the app lands on All projects, on a phone too", async ({ page }) => {
  await fakeServer(page, fresh());
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: greetingName })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test("All projects says what needs you, what moves and what rests, each linking on", async ({ page }) => {
  await open(page, "/");
  await expect(page.getByText("3 things need you. 1 project is moving, 2 are resting.")).toBeVisible();
  const needs = page.getByRole("region", { name: "Needs you" });
  await expect(needs.getByRole("listitem")).toHaveCount(3);
  const first = needs.getByRole("listitem").first();
  await expect(first).toContainText("earnest.io · Duuni · Proposal");
  await expect(first).toContainText("Should Duuni do this?");
  // The same yellow Approve as Needs you: yellow means your turn everywhere.
  await expect(first.getByRole("link", { name: "Approve: Item 1" })).toHaveClass(/pill--your-turn/);
  await expect(first.getByRole("link", { name: "Open it" })).toHaveAttribute("href", `/queue.html#all/${itemId(1)}`);
  // An item one press can't answer opens it on Needs you: the pill, and nothing else.
  const second = needs.getByRole("listitem").nth(1);
  await expect(second.getByRole("link")).toHaveCount(1);
  await expect(second.getByRole("link", { name: "Look: Item 2" })).toHaveAttribute("href", `/queue.html#all/${itemId(2)}`);
  // Section labels are 13 px sentence case, not uppercase kickers; and no decoration on the cards.
  const label = page.getByRole("heading", { name: "Needs you", level: 2 });
  expect(await label.evaluate((el) => [getComputedStyle(el).fontSize, getComputedStyle(el).textTransform])).toEqual(["13px", "none"]);
  await expect(page.locator(".all-cat, main svg[aria-hidden=true].all-cat")).toHaveCount(0);
  // Your projects: one short list (the coffee design's Home), the moving one first.
  const projects = page.getByRole("region", { name: "Your projects" });
  await expect(projects.getByRole("link")).toHaveCount(3);
  const first2 = projects.getByRole("link").first();
  await expect(first2).toHaveAttribute("href", "/conversations.html?id=earth");
  await expect(first2).toContainText("earnest.io");
  await expect(first2).toContainText("Feeni is on it");
  await expect(projects.getByRole("link", { name: /Photon Map/ })).toContainText("Resting");
  await expect(page.getByText(/crew-server/)).toHaveCount(0);
});

test("a one-tap yes decides the item in place, then the list is read again", async ({ page }) => {
  const fake = await open(page, "/");
  const needs = page.getByRole("region", { name: "Needs you" });
  await needs.getByRole("link", { name: "Approve: Item 1" }).click();
  await expect(needs.getByRole("status")).toHaveText("Yes, sent.");
  await expect(page.getByText(/^2 things need you\./)).toBeVisible({ timeout: 4000 });
  expect(fake.waiting).toBe(2);
  // Part 6: Home's yes goes to the one answer route, never the old queue.
  expect(fake.answered).toEqual([[itemId(1), { choice: "yes" }]]);
  await foundations(page);
});

test("the coffee machine: the date, who is there, and one line each with its link", async ({ page }) => {
  const fake = fresh();
  fake.coffee = coffeeBody();
  await open(page, "/", fake);
  await expect(page.locator(".all-intro__date")).toHaveText(/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) \d{1,2} [A-Z][a-z]+$/);
  await expect(page.locator(".all-intro__summary")).toContainText("Nuvi and Duuni are at the coffee machine.");
  const machine = page.getByRole("region", { name: "At the coffee machine" });
  await expect(machine.getByRole("listitem")).toHaveCount(2);
  const nuvi = machine.getByRole("listitem").first();
  await expect(nuvi).toContainText("Nuvi · Designer · last night");
  await expect(nuvi).toContainText("brighter reds");
  await expect(nuvi.getByRole("link", { name: "Open HAR-7" })).toHaveAttribute("href", "/n.html?HAR-7");
  // A line with no task or board has no link; the face is the real one, beside the name.
  await expect(machine.getByRole("listitem").nth(1).getByRole("link")).toHaveCount(0);
  await expect(nuvi.locator(".wf")).toHaveCount(1);
  // Needs you comes first; the machine sits above the projects.
  const order = await page.locator("main section h2").allTextContents();
  expect(order.indexOf("Needs you")).toBeLessThan(order.indexOf("At the coffee machine"));
  expect(order.indexOf("At the coffee machine")).toBeLessThan(order.indexOf("Your projects"));
  await expect(machine.getByRole("link", { name: "Go to the coffee room ›" })).toHaveAttribute("href", "/coffee-room.html");
});

test("Reply on a coffee line starts a coffee chat with that line, and opens it", async ({ page }) => {
  const fake = fresh();
  fake.coffee = coffeeBody();
  await open(page, "/", fake);
  const nuvi = page.getByRole("region", { name: "At the coffee machine" }).getByRole("listitem").first();
  await nuvi.getByRole("button", { name: "Reply" }).click();
  await page.waitForURL(/\/chat\.html\?thread=00000000-0000-4000-8000-0000000000c1$/);
  expect(fake.coffeeStarts).toEqual([{ members: ["a2"], seed: { agentId: "a2", text: (coffeeBody().lines[0] as { text: string }).text } }]);
});

test("the conversation starter: a question from the one talked to least, and an answer starts the chat", async ({ page }) => {
  const fake = fresh();
  fake.coffee = { ...coffeeBody(), starter: { agentId: "a3", name: "Kooti", role: "Tester", question: "If earnest.io could keep only one map layer, which one?", chips: ["Clouds", "Atlas", "Waves", "Something else"], quietDays: 9 } };
  await open(page, "/", fake);
  const card = page.getByRole("region", { name: "If earnest.io could keep only one map layer, which one?" });
  await expect(card).toContainText("Kooti · Tester · you two haven't talked for 9 days");
  await expect(card.getByRole("group", { name: "Your answer" }).getByRole("button")).toHaveText(["Clouds", "Atlas", "Waves", "Something else"]);
  await card.getByRole("button", { name: "Clouds" }).click();
  await page.waitForURL(/\/chat\.html\?thread=/);
  expect(fake.coffeeStarts).toEqual([{ members: ["a3"], seed: { agentId: "a3", text: "If earnest.io could keep only one map layer, which one?" }, answer: "Clouds" }]);
});

test("earnest.io's weather joins the date line, in a few words", async ({ page }) => {
  const fake = fresh();
  fake.weather = { city: "Bergen", tempC: 6, precip: "rain", fog: false, wind: "breezy", label: "Grey day", sky: { color: "#8a949b", sunElevation: 6.2 }, at: new Date().toISOString() };
  await open(page, "/", fake);
  await expect(page.locator(".all-intro__date")).toHaveText(/^\w+ \d{1,2} \w+ · Bergen, 6° and rain$/);
});

test("a quiet morning: the team is at the counter with their mugs, nothing said yet, the room one tap on", async ({ page }) => {
  await open(page, "/");
  await expect(page.locator(".all-intro__date")).toBeVisible();
  await expect(page.locator(".all-intro__summary")).not.toContainText("coffee machine");
  const machine = page.getByRole("region", { name: "At the coffee machine" });
  await expect(machine.locator(".all-counter__name")).toHaveText(["Duuni"]);
  await expect(machine.locator(".wf-mug")).toHaveCount(1);
  await expect(machine).toContainText("Duuni is in. Nothing said yet today.");
  await expect(machine.getByRole("link", { name: "Go to the coffee room ›" })).toHaveAttribute("href", "/coffee-room.html");
  // It comes before the projects.
  const order = await page.locator("main section h2").allTextContents();
  expect(order.indexOf("At the coffee machine")).toBeLessThan(order.indexOf("Your projects"));
  // The owner's say over it is still one tap away.
  await expect(page.getByRole("link", { name: "What they may bring up ›" })).toHaveAttribute("href", "/coffee.html");
});

test("All projects says plainly when it can't be read", async ({ page }) => {
  const fake = fresh();
  fake.homeDown = true;
  await open(page, "/", fake);
  await expect(page.getByText("Weemuu couldn't read what needs you right now.")).toBeVisible();
  await expect(page.getByText("Weemuu couldn't read your projects right now.")).toBeVisible();
});

test("Home is one request: GET /api/home, and the nav's GET /api/shell", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/api/")) asked.push(u.pathname);
  });
  await open(page, "/");
  await expect(page.getByRole("region", { name: "Needs you" })).toBeVisible();
  expect(asked.filter((p) => p === "/api/home")).toHaveLength(1);
  expect(asked.filter((p) => p === "/api/shell")).toHaveLength(1);
  for (const old of ["/api/queue", "/api/team", "/api/projects", "/api/project-states", "/api/setup/state", "/api/setup/readiness", "/api/agents/faces", "/api/watchdog/rules", "/api/organise/map", "/api/names/list"]) expect(asked, old).not.toContain(old);
  expect(asked.filter((p) => /^\/api\/projects\/[^/]+\/status$/.test(p))).toEqual([]);
});

test("no projects yet: New project is the way on", async ({ page }) => {
  const fake = fresh();
  fake.projects = [];
  fake.waiting = 0;
  await open(page, "/", fake);
  await expect(page.getByText("Nothing needs you. There are no projects yet.")).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "New project" })).toHaveAttribute("href", "/new-project.html");
  await foundations(page);
});

test("signing out from the workspace menu goes back to sign-in", async ({ page }) => {
  await open(page, "/");
  await openSide(page);
  await nav(page).getByRole("button", { name: "Weemuu" }).click();
  await nav(page).getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to Weemuu" })).toBeVisible();
});

test("the sidebar links only to pages that exist, with the waiting count", async ({ page }) => {
  await open(page, "/");
  if (isPhone(page)) await expect(menuButton(page)).toHaveAccessibleName("Menu, 3 waiting for you");
  await openSide(page);
  await expect(nav(page).getByRole("link", { name: "Needs you (3 waiting)" })).toBeVisible();
  const hrefs = await nav(page).getByRole("link", { includeHidden: true }).evaluateAll((as) => as.map((a) => a.getAttribute("href")!.split("?")[0]!));
  // vite preview answers every path, so look in the build itself.
  const dist = join(import.meta.dirname, "..", "dist");
  for (const href of new Set(hrefs)) expect(existsSync(join(dist, href === "/" ? "index.html" : href)), `${href} is built`).toBe(true);
  await foundations(page);
  if (isPhone(page)) {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Menu" })).toBeHidden();
    await expect(menuButton(page)).toBeFocused();
  }
});

test("the sidebar lists every project, each saying whether it needs you, moves or rests", async ({ page }) => {
  await open(page, "/");
  await openSide(page);
  const other = nav(page).getByRole("button", { name: /^Other/ });
  await expect(other).toHaveAttribute("aria-expanded", "true");
  await expect(nav(page).getByRole("link", { name: "earnest.io, waits for you" })).toHaveAttribute("href", "/conversations.html?id=earth");
  await expect(nav(page).getByRole("link", { name: "Photon Map, active 1 hour ago" })).toBeVisible();
  await expect(nav(page).getByRole("link", { name: "Print shop, active 1 hour ago" })).toBeVisible();
});

test("the queue page marks Needs you in the sidebar, with the count", async ({ page }) => {
  await open(page, "/queue.html");
  await openSide(page);
  const waiting = nav(page).getByRole("link", { name: /^Needs you/ });
  await expect(waiting).toHaveAttribute("aria-current", "page");
  await expect(waiting).toContainText("3");
});

test("home shows what hiring still needs, with Prepare this server, and drops it once it's done", async ({ page }) => {
  const fake = fresh();
  fake.missing = [{ what: "seccomp", label: "the seccomp filter", prepare: true }];
  await open(page, "/", fake);
  const prep = page.getByRole("region", { name: "Hiring isn't ready on this server" });
  await expect(prep).toContainText("Hiring here needs the seccomp filter.");
  await prep.getByRole("button", { name: "Prepare this server" }).click();
  await expect(page.getByRole("region", { name: "Preparing this server" })).toBeVisible();
  await expect(prep).toHaveCount(0, { timeout: 6000 });
});

test("home has no Prepare card when the server has everything", async ({ page }) => {
  await open(page, "/");
  await expect(page.getByRole("heading", { name: "Needs you" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Prepare this server" })).toHaveCount(0);
});

test("the sidebar groups projects under their main projects; each folds, and home lists them all", async ({ page }) => {
  const fake = fresh();
  fake.projects[0]!.brand = "earnest.io";
  fake.projects[1]!.brand = "Photon";
  await open(page, "/", fake);
  await openSide(page);
  const earth = nav(page).getByRole("button", { name: /^earnest\.io/ });
  await expect(earth).toHaveAttribute("aria-expanded", "true");
  await expect(nav(page).getByRole("button", { name: /^Photon/ })).toBeVisible();
  await expect(nav(page).getByRole("button", { name: /^Other/ })).toBeVisible();
  // Home still lists every project, also those under a main project.
  await expect(page.getByText(/1 project is moving, 2 are resting\./)).toBeVisible();
  await earth.click();
  await expect(earth).toHaveAttribute("aria-expanded", "false");
  await expect(earth).toHaveAccessibleName("earnest.io (something waits for you)");
  await foundations(page);
  await earth.click();
  await expect(nav(page).getByRole("link", { name: "earnest.io, waits for you" })).toHaveAttribute("href", "/conversations.html?id=earth");
});

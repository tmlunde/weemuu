// Show (review 2, "show") at phone, touch and desktop sizes, with crew-server faked: the gap as
// one question (Answer updates slide 1, Later puts it off), the deck's thumbnails, and Present:
// the slide alone on a dark ground, ← → or a click to move, Esc to leave, "n / 4" in the corner.
// The description: the Tech Lead's words under fixed headings, with Weemuu's links; Write it again.
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { describedState } from "./show-fixtures.ts";

const person = (id: string, name: string, role: string) => ({ id, name, role });
const count = (kind: string, real: number) => ({ kind, counts: { real, progress: 0, retired: 0 } });
const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const STATUS = {
  doing: [],
  waiting: { count: 0, first: null },
  lastDone: { taskId: "t1", title: "Stream uploads to disk", at: ago(60) },
  month: { runs: 52, limit: 120 },
  waitingItems: [],
  events: [
    { at: ago(5), kind: "started", text: "x", taskId: "t2" },
    { at: ago(15), kind: "handed_in", text: "x", taskId: "t1" },
  ],
};

const NONE = { description: null, writing: false, error: null, writer: { id: "a1", name: "Duuni" }, off: null };

type Fake = {
  about: string | null;
  /** PATCH /api/projects/:id bodies. */
  puts: unknown[];
  id?: string;
  name?: string;
  /** GET …/show's description, then GET …/description, in turn: the last one repeats. */
  described?: unknown[];
  /** POST …/description's answer. */
  write?: { status: number; body: unknown };
  posts?: number;
  /** GET /api/projects/:id/people, changed by PUT and DELETE. */
  people?: { people: { id: string; name: string; role: string; addedAt: string }[]; team: { id: string; name: string; role: string }[]; canEdit: boolean };
};

async function open(page: Page, f: Fake): Promise<void> {
  const id = f.id ?? "scan";
  await page.route("**/api/**", (route: Route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (p === `/api/projects/${id}/description`) {
      if (req.method() === "POST") {
        f.posts = (f.posts ?? 0) + 1;
        return json(f.write?.status ?? 202, f.write?.body ?? { ...NONE, writing: true });
      }
      const all = f.described ?? [NONE];
      return json(200, all.length > 1 ? all.shift() : all[0]);
    }
    const project = () => ({
      id,
      name: f.name ?? "Photon Scan",
      key: null,
      about: f.about,
      brand: null,
      brandId: null,
      access: { level: "read", at: null, by: "owner", words: "The team reads the code and answers. Nothing changes." },
      repos: [],
      servers: [],
      team: [person("a2", "Feeni", "designer"), person("a1", "Duuni", "tech_lead")],
      views: [count("architecture", 3), count("designs", 2)],
    });
    // PATCH /api/projects/:id {about} answers with the project.
    if (p === `/api/projects/${id}` && req.method() === "PATCH") {
      const b = req.postDataJSON() as { about: string };
      f.puts.push(b);
      f.about = b.about;
      return json(200, project());
    }
    // GET /api/projects/:id/show: the project, its status and the description, in one read.
    if (p === `/api/projects/${id}/show`) {
      const all = f.described ?? [NONE];
      return json(200, { project: project(), status: STATUS, description: all.length > 1 ? all.shift() : all[0] });
    }
    // The people on it: GET the list and the team to add from; PUT and DELETE answer with the list again.
    const people = f.people ?? (f.people = { people: [], team: [{ id: "m1", name: "Meri Koski", role: "member" }, { id: "m2", name: "Aino", role: "admin" }], canEdit: true });
    const one = /^\/api\/projects\/[^/]+\/people\/([^/]+)$/.exec(p);
    if (p === `/api/projects/${id}/people`) return json(200, people);
    if (one && req.method() === "PUT") {
      const m = people.team.find((x) => x.id === one[1])!;
      people.team = people.team.filter((x) => x.id !== m.id);
      people.people.push({ ...m, addedAt: ago(0) });
      return json(200, people);
    }
    if (one && req.method() === "DELETE") {
      const m = people.people.find((x) => x.id === one[1])!;
      people.people = people.people.filter((x) => x.id !== m.id);
      people.team.push({ id: m.id, name: m.name, role: m.role });
      return json(200, people);
    }
    return json(404, { error: "not_found" });
  });
  await page.goto(`/show.html?id=${id}`);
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

test("Show: the gap is one question from the Tech Lead; Answer fills slide 1", async ({ page }) => {
  const f: Fake = { about: null, puts: [] };
  await open(page, f);
  await expect(page.locator("main h1")).toHaveText("Photon Scan, tech review");
  const ask = page.getByRole("region", { name: "One thing before the review" });
  await expect(ask.getByText("What is Photon Scan, in a sentence or two? Slide 1 needs it.")).toBeVisible();
  await expect(ask.getByRole("img", { name: /Duuni/ })).toBeVisible();
  // One yellow on the page: Answer.
  await expect(page.locator(".pill--your-turn")).toHaveCount(1);
  await foundations(page);
  await page.screenshot({ path: test.info().outputPath("show-ask.png"), fullPage: true });
  // Nothing typed: it says what it needs, and sends nothing.
  await ask.getByRole("button", { name: "Answer" }).click();
  await expect(ask.getByRole("alert")).toHaveText("Say what Photon Scan is, in a sentence or two.");
  expect(f.puts).toEqual([]);
  await ask.getByRole("textbox", { name: "What is Photon Scan?" }).fill("Listens to fish farms and turns the sound into signals a farmer can act on.");
  await ask.getByRole("button", { name: "Answer" }).click();
  await expect(page.getByRole("region", { name: "One thing before the review" })).toHaveCount(0);
  expect(f.puts).toEqual([{ about: "Listens to fish farms and turns the sound into signals a farmer can act on." }]);
  await expect(page.locator(".show-deck .slide__text")).toHaveText("Listens to fish farms and turns the sound into signals a farmer can act on.");
  await expect(page.getByRole("status").filter({ hasText: "Slide 1 updated" })).toBeVisible();
});

test("Show: Later puts the question off for this visit; the deck's thumbnails pick a slide", async ({ page }) => {
  await open(page, { about: null, puts: [] });
  await page.getByRole("button", { name: "Later" }).click();
  await expect(page.getByRole("region", { name: "One thing before the review" })).toHaveCount(0);
  await expect(page.locator("main h1")).toBeFocused();
  await page.reload();
  await page.locator("main h1").waitFor();
  await expect(page.getByRole("region", { name: "One thing before the review" })).toHaveCount(0);
  const thumbs = page.getByRole("group", { name: "Slides" }).getByRole("button");
  await expect(thumbs).toHaveCount(4);
  await thumbs.nth(1).click();
  await expect(thumbs.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".show-deck .slide__big")).toHaveText("2 Weemuus");
  await expect(page.locator(".show-deck .slide__lines li")).toHaveText(["Feeni, Designer", "Duuni, Tech Lead"]);
  await foundations(page);
});

test("Present: the slide alone on a dark ground; arrows and a click move, the count is in the corner, Esc leaves", async ({ page }) => {
  await open(page, { about: "Listens to fish farms.", puts: [] });
  await expect(page.getByRole("region", { name: "One thing before the review" })).toHaveCount(0);
  const present = page.getByRole("button", { name: "Present" });
  await present.click();
  const deck = page.getByRole("dialog", { name: "Photon Scan, tech review" });
  await expect(deck).toBeVisible();
  await expect(deck.locator(".present__count")).toHaveText("1 / 4");
  await expect(deck.getByRole("heading", { level: 2 })).toHaveText("Photon Scan");
  expect(await deck.evaluate((d) => getComputedStyle(d).backgroundColor)).toBe("rgb(21, 26, 22)");
  // Nothing else on screen: the slide, the count and a way out.
  expect(await deck.evaluate((d) => [...d.children].map((c) => c.className))).toEqual(["present__stage", "present__count mono", "present__leave"]);
  await page.keyboard.press("ArrowRight");
  await expect(deck.locator(".present__count")).toHaveText("2 / 4");
  await deck.locator(".present__stage").click();
  await expect(deck.locator(".present__count")).toHaveText("3 / 4");
  await expect(deck.getByRole("heading", { level: 2 })).toHaveText("2 views");
  await page.keyboard.press("ArrowLeft");
  await expect(deck.locator(".present__count")).toHaveText("2 / 4");
  await page.screenshot({ path: test.info().outputPath("present.png") });
  await page.keyboard.press("Escape");
  await expect(deck).toHaveCount(0);
  await expect(present).toBeFocused();
  // The page's deck is where Present left it.
  await expect(page.locator(".show-deck .slide__big")).toHaveText("2 Weemuus");
  // Leave by its button too (a phone has no Esc).
  await present.click();
  await page.getByRole("button", { name: "Leave Present" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Show: the description in plain words, under fixed headings, with links to the code, the server's address and the API docs", async ({ page }) => {
  await open(page, { id: "cashbook", name: "Cashbook", about: null, puts: [], described: [describedState()] });
  const about = page.getByRole("region", { name: "About Cashbook" });
  await expect(about.getByRole("heading", { level: 3 })).toHaveText(["What it is", "Who it helps", "How it works", "Where it lives", "Its parts", "Words to know"]);
  await expect(about.getByText("Cashbook tells you how cloudy the sky will be. It looks at clouds high up and low down.")).toBeVisible();
  await expect(about.locator(".show-about__steps li")).toHaveCount(3);
  await expect(about.getByRole("link", { name: "cashbook.earnest.io" })).toHaveAttribute("href", "https://cashbook.earnest.io");
  await expect(about.getByRole("link", { name: "Code: example-org/cashbook" })).toHaveAttribute("href", "https://github.com/example-org/cashbook");
  await expect(about.getByRole("link", { name: "API docs" })).toHaveAttribute("href", "https://cashbook.earnest.io/docs");
  await expect(about.getByText("Runs gfs-cloud-api, gfs-fetcher.", { exact: false })).toBeVisible();
  await expect(about.getByText("No database found.")).toBeVisible();
  await expect(about.getByText("Written by Duuni on 30 Nov, from Weemuu's read of the project on 30 Nov.")).toBeVisible();
  await expect(about.getByRole("button", { name: "Write it again" })).toBeVisible();
  // Duuni's "What it is" fills slide 1, so there's nothing to ask; no yellow on the page.
  await expect(page.getByRole("region", { name: "One thing before the review" })).toHaveCount(0);
  await expect(page.locator(".show-deck .slide__text")).toHaveText("Cashbook tells you how cloudy the sky will be. It looks at clouds high up and low down.");
  await expect(page.locator(".pill--your-turn")).toHaveCount(0);
  await foundations(page);
  await page.screenshot({ path: test.info().outputPath("show-description.png"), fullPage: true });
});

test("Write it again: it says it's writing, then shows the new one; a stopped budget says why", async ({ page }) => {
  const written = describedState();
  const f: Fake = { id: "cashbook", name: "Cashbook", about: null, puts: [], described: [describedState({ description: null })] };
  await open(page, f);
  const about = page.getByRole("region", { name: "About Cashbook" });
  await expect(about.getByText("No description yet. Duuni writes one after Weemuu reads the project, or now if you ask.")).toBeVisible();
  // A stopped budget: the server's line, and nothing changes.
  f.write = { status: 409, body: { error: "budget_stopped", message: "Duuni's budget is stopped, so the description can't be written now. Raise it on Budgets, or wait for next month." } };
  await about.getByRole("button", { name: "Write it" }).click();
  await expect(about.getByRole("alert")).toHaveText("Duuni's budget is stopped, so the description can't be written now. Raise it on Budgets, or wait for next month.");
  await expect(about.getByRole("button", { name: "Write it" })).toBeEnabled();
  // Allowed: writing, then the poll finds the new one.
  f.write = { status: 202, body: describedState({ description: null, writing: true }) };
  f.described = [describedState({ description: null, writing: true }), written];
  await about.getByRole("button", { name: "Write it" }).click();
  await expect(about.getByRole("status").filter({ hasText: "Duuni is writing it. It takes about a minute." })).toBeVisible();
  await expect(about.getByRole("button")).toHaveCount(0);
  await expect(about.getByRole("heading", { name: "What it is" })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("status").filter({ hasText: "The description is written" })).toBeVisible();
  expect(f.posts).toBe(2);
});

test("Show: with no Tech Lead there is no Write it, and the card says who writes it", async ({ page }) => {
  await open(page, { id: "cashbook", name: "Cashbook", about: "Clouds for photographers.", puts: [], described: [describedState({ description: null, writer: null, off: "no_lead" })] });
  const about = page.getByRole("region", { name: "About Cashbook" });
  await expect(about.getByText("No description yet. A Tech Lead writes it; hire one on Team.")).toBeVisible();
  await expect(about.getByRole("button")).toHaveCount(0);
  await foundations(page);
});

test("Show: the owner puts a team member on the project and takes her off; a member only sees who is on it", async ({ page }) => {
  const f: Fake = { about: "Listens to fish farms.", puts: [] };
  await open(page, f);
  const people = page.getByRole("region", { name: "People" });
  await expect(people.getByText("No one from the team is on it yet. Add someone below.")).toBeVisible();
  await people.getByLabel("Add a person from the team").selectOption("m1");
  await people.getByRole("button", { name: "Add" }).click();
  await expect(people.getByRole("listitem")).toHaveText([/MK\s*Meri Koski\s*Member/]);
  await expect(people.getByRole("status")).toHaveText("Meri Koski is on Photon Scan.");
  await foundations(page);
  await people.getByRole("button", { name: "Take off Meri Koski" }).click();
  await expect(people.getByRole("listitem")).toHaveCount(0);

  const g: Fake = { about: "Listens to fish farms.", puts: [], people: { people: [{ id: "m1", name: "Meri Koski", role: "member", addedAt: ago(5) }], team: [], canEdit: false } };
  await page.unrouteAll();
  await open(page, g);
  const seen = page.getByRole("region", { name: "People" });
  await expect(seen.getByRole("listitem")).toHaveCount(1);
  await expect(seen.getByRole("button")).toHaveCount(0);
  await expect(seen.getByRole("combobox")).toHaveCount(0);
});

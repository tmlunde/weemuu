// Lessons (part 8; the app board WeemuuApp, Setup › Lessons) at phone, touch and desktop sizes:
// the count of 25, a Weemuu's proposed lesson with its three answers through its item and the
// done line with Undo, the lessons in use with each one's project, the owner's own lesson, Retire
// with the owner's own confirm, and the sidebar's Lessons row with its yellow dot while a lesson
// waits. crew-server is faked in the browser. With LESSON_SHOTS=<folder>, screenshots.
import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { LESSON_ITEM as ITEM, LESSON_PROJECTS, lesson, PROPOSED_LESSON as PROPOSED, SEED_LESSONS as SEED } from "./process-fixtures.ts";

/** The faked crew-server's lessons, and what was posted to it. */
type Fake = { proposed: Record<string, unknown>[]; active: Record<string, unknown>[]; posts: [string, unknown][]; undoRefused?: boolean };
const fresh = (): Fake => ({ proposed: [{ ...PROPOSED }], active: SEED.map((l, i) => lesson(`0000000${i}-0000-4000-8000-000000000000`, l)), posts: [] });

async function open(page: Page, f: Fake = fresh(), status = 200, path = "/lessons.html"): Promise<Fake> {
  await page.route("**/api/**", (route) => {
    const p = new URL(route.request().url()).pathname;
    const json = (s: number, body: unknown) => route.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(body) });
    const post = route.request().method() === "POST";
    if (p === "/api/shell") return json(200, { brands: [], projects: [], team: [], waiting: f.proposed.length, lessonWaits: f.proposed.length > 0, states: {} });
    if (p === "/api/lessons" && post) {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      f.posts.push(["write", body]);
      const l = lesson("55555555-5555-4555-8555-555555555555", [body.projectId ? "Photon Scan" : null, String(body.text), null]);
      f.active.unshift(l);
      return json(201, { lesson: l });
    }
    if (p === "/api/lessons") return status === 200 ? json(200, { proposed: f.proposed, active: f.active, max: 25, projects: LESSON_PROJECTS }) : json(status, { error: "signed_out" });
    const it = /^\/api\/items\/([0-9a-f-]+)\/(answer|undo)$/.exec(p);
    if (it && post) {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      f.posts.push([`${it[2]} ${it[1]}`, body]);
      if (it[2] === "answer") {
        f.proposed = [];
        if (body.choice === "yes") f.active.unshift({ ...PROPOSED, state: "active", activatedAt: "2026-12-01T10:00:00.000Z" });
        return json(200, { id: ITEM });
      }
      if (f.undoRefused) return json(409, { error: "stale", message: "That lesson was retired since, so this answer stands." });
      f.active = f.active.filter((x) => x.id !== PROPOSED.id);
      f.proposed = [{ ...PROPOSED }];
      return json(200, { id: ITEM });
    }
    const m = /^\/api\/lessons\/([0-9a-f-]+)\/retire$/.exec(p);
    if (m && post) {
      f.posts.push([`retire ${m[1]}`, route.request().postDataJSON()]);
      f.active = f.active.filter((x) => x.id !== m[1]);
      return json(200, { lesson: {} });
    }
    return json(404, { error: "not_found" });
  });
  await page.goto(path);
  await page.locator("main h1").waitFor();
  await page.evaluate(() => document.fonts.ready);
  return f;
}

const isPhone = (page: Page) => page.viewportSize()!.width < 760;
async function side(page: Page) {
  if (isPhone(page)) {
    await page.getByRole("button", { name: /^Menu/ }).click();
    await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
  }
  const nav = page.getByRole("navigation", { name: "Weemuu" });
  await expect(nav).toBeVisible();
  return nav;
}
const shot = async (page: Page, name: string) => {
  const dir = process.env.LESSON_SHOTS;
  if (dir) await page.mouse.move(0, 0);
  if (dir) await page.screenshot({ path: `${dir}/app-${page.viewportSize()!.width}-${name}.png`, fullPage: true });
};
const card = (page: Page) => page.getByRole("region", { name: "Proposed by Duuni · PHS-4" });

const STATES: [string, (page: Page) => Promise<void>][] = [
  ["the page with a proposed lesson", async () => undefined],
  ["Change it, with its note", async (page) => card(page).getByRole("button", { name: "Change it" }).click()],
  ["after Add the lesson", async (page) => card(page).getByRole("button", { name: "Add the lesson" }).click()],
  ["a row open to Retire it", async (page) => page.getByRole("button", { name: /^1 Compare built screens/ }).click()],
];
for (const [name, act] of STATES) {
  test(`${name} passes the Foundations rules`, async ({ page }) => {
    await open(page);
    await act(page);
    await expectNoAxeViolations(page);
    await expectNoAxeViolations(page, ["best-practice"]);
    await expectTouchTargets(page);
    await expectTextSizes(page);
    await expectNoSidewaysScroll(page);
  });
}

test("signed out passes the Foundations rules and says so", async ({ page }) => {
  await open(page, fresh(), 401);
  await expect(page.getByRole("alert")).toHaveText("Sign in to see the lessons.");
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectNoSidewaysScroll(page);
});

test("the page as the board: the count of 25, the proposed lesson, the lessons in use and the closing note", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Lessons");
  await expect(page.getByText("10 of 25 in use · every Weemuu reads them at the start of each run.")).toBeVisible();
  const c = card(page);
  await expect(c.locator(".lsn-chip")).toHaveText("Photon Scan");
  await expect(c.locator(".lsn-card__task")).toHaveText("PHS-4");
  await expect(c).toContainText("Restart the service after an env change.");
  await expect(c).toContainText("photon02 kept the old pool");
  await expect(c.getByRole("button")).toHaveText(["Add the lesson", "Change it", "Not a lesson"]);
  await expect(c.getByRole("button", { name: "Add the lesson" })).toHaveClass(/pill--your-turn/);
  const rows = page.getByRole("list", { name: "In use" }).getByRole("listitem");
  await expect(rows).toHaveCount(10);
  await expect(rows.first()).toContainText("1 Compare built screens to the design file itself, not to review notes. By Duuni · 27 Nov Every project");
  await expect(rows.nth(1).locator(".lsn-chip")).toHaveText("Photon Scan");
  await expect(page.getByText("A lesson counts only after your yes, because every Weemuu reads it at the start of each run. Retiring one needs your yes too. A lesson is read as a note: it never grants anything.")).toBeVisible();
  for (const b of await c.getByRole("button").all()) expect(Math.round((await b.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
  await shot(page, "lessons");
});

test("Add the lesson: its item's yes, the done line with Undo, the count, the new row first; Undo brings the card back", async ({ page }) => {
  const f = await open(page);
  await card(page).getByRole("button", { name: "Add the lesson" }).click();
  await expect(page.locator(".lsn-done")).toContainText("Added. Every run in Photon Scan reads it from now on.");
  await expect(page.getByRole("button", { name: "Undo" })).toBeFocused();
  await expect(page.getByText(/^11 of 25 in use · /)).toBeVisible();
  await expect(page.getByRole("list", { name: "In use" }).getByRole("listitem").first()).toContainText("1 Restart the service after an env change. By Duuni · 1 Dec");
  await expect(card(page)).toHaveCount(0);
  expect(f.posts).toEqual([[`answer ${ITEM}`, { choice: "yes" }]]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(card(page)).toBeVisible();
  await expect(page.getByText(/^10 of 25 in use · /)).toBeVisible();
  expect(f.posts.at(-1)).toEqual([`undo ${ITEM}`, {}]);
});

test("Change it asks what to change, then sends it back to its Weemuu with the note", async ({ page }) => {
  const f = await open(page);
  const c = card(page);
  await c.getByRole("button", { name: "Change it" }).click();
  const note = c.getByRole("textbox", { name: "What should change?" });
  await expect(note).toBeFocused();
  await c.getByRole("button", { name: "Send it back" }).click();
  await expect(page.getByRole("alert")).toHaveText("Say what to change.");
  expect(f.posts).toEqual([]);
  await c.getByRole("button", { name: "Cancel" }).click();
  await expect(c.getByRole("button", { name: "Change it" })).toBeFocused();
  await c.getByRole("button", { name: "Change it" }).click();
  await note.fill("Name the service.");
  await c.getByRole("button", { name: "Send it back" }).click();
  await expect(page.locator(".lsn-done")).toContainText("Sent back to Duuni with your note.");
  expect(f.posts).toEqual([[`answer ${ITEM}`, { choice: "no", note: "Name the service." }]]);
});

test("Not a lesson changes nothing; an Undo the server refuses says why", async ({ page }) => {
  const f = await open(page);
  f.undoRefused = true;
  await card(page).getByRole("button", { name: "Not a lesson" }).click();
  await expect(page.locator(".lsn-done")).toContainText("Not a lesson. Nothing changes.");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("alert")).toHaveText("That lesson was retired since, so this answer stands.");
  expect(f.posts).toEqual([[`answer ${ITEM}`, { choice: "no" }], [`undo ${ITEM}`, {}]]);
});

test("the owner writes a lesson for one project: in use at once", async ({ page }) => {
  const f = await open(page);
  await page.getByRole("button", { name: "Add it" }).click();
  await expect(page.getByRole("alert")).toHaveText("Write the lesson first.");
  await page.getByLabel("What every Weemuu should follow").fill("Say which server in every plan step.");
  await page.getByLabel("For", { exact: true }).selectOption({ label: "Photon Scan" });
  await page.getByRole("button", { name: "Add it" }).click();
  await expect(page.getByRole("list", { name: "In use" }).getByRole("listitem").first()).toContainText("1 Say which server in every plan step. Yours · 27 Nov Photon Scan");
  expect(f.posts).toEqual([["write", { text: "Say which server in every plan step.", projectId: LESSON_PROJECTS[0]!.id }]]);
});

test("a lesson in use is retired only with the owner's own confirm", async ({ page }) => {
  const f = await open(page);
  const row = page.getByRole("button", { name: /^1 Compare built screens/ });
  await expect(row).toHaveAttribute("aria-expanded", "false");
  await row.click();
  const confirm = page.getByRole("group", { name: "Retire lesson 1?" });
  await expect(confirm).toContainText("Runs from now on don't read it.");
  await confirm.getByRole("button", { name: "Keep it" }).click();
  await expect(confirm).toBeHidden();
  expect(f.posts).toEqual([]);
  await page.getByRole("button", { name: /^1 Compare built screens/ }).click();
  await page.getByRole("group", { name: "Retire lesson 1?" }).getByRole("button", { name: "Retire it" }).click();
  await expect(page.getByText(/^9 of 25 in use · /)).toBeVisible();
  expect(f.posts).toEqual([["retire 00000000-0000-4000-8000-000000000000", { confirm: true }]]);
});

test("the sidebar: Lessons in Setup, with a yellow dot while a lesson waits", async ({ page }) => {
  await open(page);
  const nav = await side(page);
  const setup = page.getByRole("list", { name: "Setup" });
  await expect(setup.getByRole("link")).toHaveText(["Connections", "Servers", "Tools", /^Lessons/, "Members"]);
  const row = nav.getByRole("link", { name: /^Lessons/ });
  await expect(row).toHaveAttribute("href", "/lessons.html");
  await expect(row).toHaveAttribute("aria-current", "page");
  await expect(row).toHaveAccessibleName("Lessons (a lesson waits for your yes)");
  await expect(row.locator(".app-side__dot")).toBeVisible();
  await shot(page, "sidebar-lessons");
  if (isPhone(page)) await page.keyboard.press("Escape");
  await card(page).getByRole("button", { name: "Not a lesson" }).click();
  await expect(page.locator(".lsn-done")).toBeVisible();
  await side(page);
  await expect(nav.getByRole("link", { name: /^Lessons/ })).toHaveAccessibleName("Lessons");
  await expect(nav.getByRole("link", { name: /^Lessons/ }).locator(".app-side__dot")).toHaveCount(0);
});

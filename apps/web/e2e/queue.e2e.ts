// Needs you (part 6) at phone and desktop sizes, over the one item table: the page loads in one
// request (GET /api/items), each ask is answered in place with the same card the thread shows,
// through the one answer route, and Undo works on every kind. crew-server is faked in the
// browser (items-fixtures.ts); its own tests cover the routes (lean/item-routes.db.test.ts).
import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTabsUnderTitle, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { at, DUUNI, FEENI, fakeItems, freshItems, OLLI, THREAD_ID, type ItemsFake } from "./items-fixtures.ts";
import { allowItem, type FakeItem } from "./shell-fixtures.ts";

const ALLOW = allowItem({ id: "11111111-1111-4111-8111-111111111111", agent: OLLI, server: "photon02", task: "PHS-41", chatId: THREAD_ID, chatTitle: "Pool size on catalog-api", commands: ["echo DB_POOL_MAX=10 >> /etc/catalog-api.env", "systemctl restart catalog-api"], createdAt: at(2) });
const QUESTION: FakeItem = { id: "22222222-2222-4222-8222-222222222222", kind: "question", title: "Which bucket should the clips go to?", why: "Two exist: photon-clips and photon-clips-eu.", agent: DUUNI, payload: { options: ["photon-clips", "photon-clips-eu"], recommended: 1 }, createdAt: at(3) };
const PLAN: FakeItem = { id: "33333333-3333-4333-8333-333333333333", kind: "plan", title: "Plan: read both pool names", agent: DUUNI, taskRef: "PHS-41", payload: { steps: ["Read DB_POOL_MAX and PG_POOL_SIZE", "Test under load"] }, createdAt: at(4) };
const PICK: FakeItem = { id: "44444444-4444-4444-8444-444444444444", kind: "design_pick", title: "Pick the map legend", agent: FEENI, payload: { options: [{ id: "a", title: "Ink legend" }, { id: "b", title: "Spruce legend" }] }, createdAt: at(5) };

async function open(page: Page, fake: ItemsFake): Promise<ItemsFake> {
  await fakeItems(page, fake);
  await page.goto("/queue.html");
  await page.locator("main h1").waitFor();
  if (fake.items.length) await page.locator(".item-card, .needs-row").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  return fake;
}
async function foundations(page: Page): Promise<void> {
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
}
const isPhone = (page: Page) => page.viewportSize()!.width < 760;
const card = (page: Page, title: string | RegExp) => page.getByRole("article", { name: title });

test("one request for the asks: GET /api/items, and the Allow card as the hero, as the thread shows it", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => asked.push(new URL(r.url()).pathname));
  await open(page, freshItems([{ ...ALLOW }]));
  const allow = card(page, "Olli wants to make changes on server photon02 for this task");
  await expect(allow).toBeVisible();
  await expect(allow.locator(".item-card__what li")).toHaveText(["echo DB_POOL_MAX=10 >> /etc/catalog-api.env", "systemctl restart catalog-api"]);
  await expect(allow.locator(".item-card__what")).toHaveClass(/mono/);
  await expect(allow.getByRole("button", { name: "Allow for this task" })).toHaveClass(/pill--your-turn/);
  await expect(allow.getByRole("button", { name: "No" })).toBeVisible();
  await expect(allow).toContainText("Asked once for PHS-41, then remembered until it's done. Reads on photon02 never ask.");
  // Beside it only the parties waiting (a task gone live), asked at the same time.
  expect(asked.filter((p) => p.startsWith("/api/") && !["/api/shell", "/api/session", "/api/names"].includes(p)).sort()).toEqual(["/api/items", "/api/party"]);
  for (const old of ["/api/queue", "/api/team", "/api/questions"]) expect(asked.some((p) => p.startsWith(old)), old).toBe(false);
  await foundations(page);
});

test("Allow for this task: answered in place through the one route; the line says what it did, with Undo", async ({ page }) => {
  const fake = await open(page, freshItems([{ ...ALLOW }]));
  await card(page, /Olli wants to make changes/).getByRole("button", { name: "Allow for this task" }).click();
  await expect(page.getByText("You let Olli change photon02 for PHS-41. Remembered until the task is done.")).toBeVisible();
  await expect(page.getByText("Nothing needs you.")).toBeVisible();
  expect(fake.posts).toEqual([[`/api/items/${ALLOW.id}/answer`, { choice: "yes" }]]);
  await page.getByRole("button", { name: /^Undo: You let Olli/ }).click();
  await expect(card(page, /Olli wants to make changes/)).toContainText("You undid your answer.");
  expect(fake.posts.at(-1)).toEqual([`/api/items/${ALLOW.id}/undo`, null]);
  await card(page, /Olli wants to make changes/).getByRole("button", { name: "No" }).click();
  await expect(page.getByText("You said no: Olli won't change photon02.")).toBeVisible();
});

test("a question: its options as buttons (the suggested one yellow), or your own words; Undo asks it again", async ({ page }) => {
  const fake = await open(page, freshItems([{ ...QUESTION }]));
  const q = card(page, QUESTION.title);
  await expect(q).toContainText("Two exist");
  await expect(q.getByRole("button", { name: "photon-clips-eu" })).toHaveClass(/pill--your-turn/);
  await expect(q.getByRole("button", { name: "photon-clips", exact: true })).toHaveClass(/pill--secondary/);
  await q.getByRole("button", { name: "photon-clips-eu" }).click();
  await expect(page.getByText("You answered: photon-clips-eu")).toBeVisible();
  await page.getByRole("button", { name: /^Undo: You answered/ }).click();
  await card(page, QUESTION.title).getByRole("textbox", { name: "Or answer in your own words" }).fill("Neither, make a new one");
  await card(page, QUESTION.title).getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("You answered: Neither, make a new one")).toBeVisible();
  expect(fake.posts.map(([p, b]) => [p.split("/").pop(), b])).toEqual([["answer", { choice: "photon-clips-eu" }], ["undo", null], ["answer", { text: "Neither, make a new one" }]]);
});

test("a plan OK and a design pick are items too; a refusal is said on the card and nothing changes", async ({ page }) => {
  const fake = await open(page, freshItems([{ ...PLAN }, { ...PICK }]));
  const plan = card(page, PLAN.title);
  await expect(plan.locator(".item-card__what li")).toHaveText(["Read DB_POOL_MAX and PG_POOL_SIZE", "Test under load"]);
  fake.fail = { status: 409, message: "This was answered already." };
  await plan.getByRole("button", { name: "OK the plan" }).click();
  await expect(plan.getByRole("alert")).toHaveText("This was answered already.");
  await plan.getByRole("button", { name: "OK the plan" }).click();
  await expect(page.getByText("You OK'd the plan.")).toBeVisible();
  await card(page, PICK.title).getByRole("button", { name: "Spruce legend" }).click();
  await expect(page.getByText("You picked Spruce legend.")).toBeVisible();
  expect(fake.posts.at(-1)).toEqual([`/api/items/${PICK.id}/answer`, { choice: "b" }]);
});

test("many asks: tabs, grouped by the conversation they came from, the picked one beside the list; J and K move", async ({ page }) => {
  test.skip(isPhone(page), "beside the list from 760 px");
  await open(page, freshItems([{ ...ALLOW }, { ...QUESTION }, { ...PLAN }, { ...PICK }]));
  const tabs = page.getByRole("tablist", { name: "Needs you" });
  await expectTabsUnderTitle(page, tabs);
  await expect(tabs.getByRole("tab")).toHaveText(["All4", "Plans3", "Results0", "Permissions1", "Stuck0"]);
  await expect(page.locator(".needs-group__head")).toHaveText(["Pool size on catalog-api 1", "Not from a conversation 3"]);
  const side = page.locator(".needs-detail");
  await expect(side.getByRole("heading", { level: 2 })).toHaveText("Olli wants to make changes on server photon02 for this task");
  await expect(side.getByRole("link", { name: "Open “Pool size on catalog-api”" })).toHaveAttribute("href", `/chat.html?thread=${THREAD_ID}`);
  await page.locator("body").press("j");
  await expect(side.getByRole("heading", { level: 2 })).toHaveText(QUESTION.title);
  await tabs.getByRole("tab", { name: /Permissions/ }).click();
  await expect(page.locator(".needs-row")).toHaveCount(1);
  await side.getByRole("button", { name: "Allow for this task" }).click();
  await expect(page.getByText("You let Olli change photon02 for PHS-41. Remembered until the task is done.").first()).toBeVisible();
  await foundations(page);
});

test("on a phone, with many asks, a row opens its card in place", async ({ page }) => {
  test.skip(!isPhone(page), "phone only");
  await open(page, freshItems([{ ...ALLOW }, { ...QUESTION }, { ...PLAN }, { ...PICK }]));
  await expect(page.locator(".item-card")).toHaveCount(0);
  await page.locator(".needs-row__pick", { hasText: PLAN.title }).click();
  await expect(card(page, PLAN.title).getByRole("button", { name: "OK the plan" })).toBeVisible();
  await foundations(page);
});

test("nothing waiting: the Weemuu and Nothing needs you; what was answered lately stays with Undo", async ({ page }) => {
  await open(page, freshItems([{ ...PLAN, state: "yes", answer: { choice: "yes" } }]));
  await expect(page.getByText("Nothing needs you.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Answered lately" })).toContainText("You OK'd the plan.");
  await expect(page.getByRole("button", { name: /^Undo/ })).toBeVisible();
  await foundations(page);
});

test("signed out links to sign in; a Weemuu's words are text, never HTML", async ({ page }) => {
  const fake = freshItems([{ ...QUESTION, title: "<b>Bold</b> bucket?", why: "<img src=x onerror=alert(1)>" }]);
  await open(page, fake);
  await expect(card(page, "<b>Bold</b> bucket?")).toContainText("<img src=x onerror=alert(1)>");
  await expect(page.locator(".item-card__title b, .item-card__why img")).toHaveCount(0);
  fake.signedIn = false;
  await page.reload();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
});

test("a task gone live waits under the title with its party until watched", async ({ page }) => {
  const fake = freshItems([{ ...ALLOW }]);
  await fakeItems(page, fake);
  await page.route("**/api/party", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ waiting: [{ ref: "EAR-1", title: "Tonight's light", project: "earnest.io web", liveAt: "2026-12-09T14:20:00.000Z", url: "https://app.earnest.io/" }] }) }),
  );
  await page.goto("/queue.html");
  const live = page.getByRole("region", { name: "Tonight's light is live" });
  await expect(live).toContainText("EAR-1 in earnest.io web, at app.earnest.io. The team made you a party.");
  await expect(live.getByRole("link", { name: "Watch the party" })).toHaveAttribute("href", "/party.html?task=EAR-1");
  // The asks stay as they were, under it.
  await expect(card(page, "Olli wants to make changes on server photon02 for this task")).toBeVisible();
  await foundations(page);
});

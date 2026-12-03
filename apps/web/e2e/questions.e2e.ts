// A Weemuu's question in one place (part 6: the question card is an item card of kind question,
// the same in the thread and on Needs you), at phone, touch and desktop sizes, with crew-server
// faked in the browser: the options as buttons (the suggested one in yellow), the owner's own
// words, one press through the one answer route, and Undo, which asks it again (the bug the old
// queue.decide had: no Undo for a question).
import { expect, test } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { at, FEENI, freshItems, openThread, THREAD_ID } from "./items-fixtures.ts";
import type { FakeItem } from "./shell-fixtures.ts";

const Q: FakeItem = { id: "e5000000-0000-4000-8000-000000000001", kind: "question", title: "Should the export include deleted clips?", why: "They're kept 30 days. Including them doubles the file.", agent: FEENI, chatId: THREAD_ID, taskRef: "PHS-16", payload: { options: ["Leave them out", "Include them"], recommended: 0 }, createdAt: at(2) };

test("in the thread: the options as buttons, the suggested one yellow; one press answers it, Undo asks again", async ({ page }) => {
  const fake = await openThread(page, freshItems([{ ...Q }]));
  const card = page.getByRole("article", { name: Q.title });
  await expect(card).toContainText("Including them doubles the file.");
  await expect(card.getByRole("button", { name: "Leave them out" })).toHaveClass(/pill--your-turn/);
  await card.getByRole("button", { name: "Include them" }).click();
  await expect(page.getByText("You answered: Include them")).toBeVisible();
  await page.getByRole("button", { name: /^Undo: You answered/ }).click();
  await expect(page.getByRole("article", { name: Q.title })).toContainText("You undid your answer.");
  expect(fake.posts.map(([p, b]) => [p.split("/").pop(), b])).toEqual([["answer", { choice: "Include them" }], ["undo", null]]);
});

test("own words answer it too", async ({ page }) => {
  const fake = await openThread(page, freshItems([{ ...Q }]));
  const card = page.getByRole("article", { name: Q.title });
  await card.getByRole("textbox", { name: "Or answer in your own words" }).fill("Only the last 7 days");
  await card.getByRole("textbox", { name: "Or answer in your own words" }).press("Enter");
  await expect(page.getByText("You answered: Only the last 7 days")).toBeVisible();
  expect(fake.posts).toEqual([[`/api/items/${Q.id}/answer`, { text: "Only the last 7 days" }]]);
});

test("Needs you: the same card, answered in place, with Open the conversation", async ({ page }) => {
  const fake = freshItems([{ ...Q, chatTitle: "Export clips" }]);
  await openThread(page, fake);
  await page.goto("/queue.html");
  const card = page.getByRole("article", { name: Q.title });
  await card.getByRole("button", { name: "Leave them out" }).click();
  await expect(page.getByText("You answered: Leave them out")).toBeVisible();
  expect(fake.posts).toEqual([[`/api/items/${Q.id}/answer`, { choice: "Leave them out" }]]);
});

// A question about a board shows
// each look's first screen over its answer, and each opens the board at that screen.
const LOOKS: FakeItem = {
  id: "e5000000-0000-4000-8000-000000000002",
  kind: "question",
  title: "Which direction for the main app: A Sky Strata or B Light Bloom?",
  why: "Build starts from the one you pick.",
  agent: FEENI,
  chatId: THREAD_ID,
  taskRef: "PHS-16",
  payload: { options: ["A · Sky Strata", "B · Light Bloom", "B, plus A's cloud strata in Conditions"], recommended: 2 },
  board: { ref: "PHS-16-B1", label: "PHS-16 · design", kind: "prototype", version: 1, screens: ["A · NOW", "A · Week", "B · NOW", "B · Week"] },
  createdAt: at(2),
};

test("Needs you: a question about two designs shows both, side by side, over their answers", async ({ page }) => {
  const fake = freshItems([{ ...LOOKS, chatTitle: "Fresh look" }]);
  await openThread(page, fake);
  const screens: string[] = [];
  await page.route("**/api/boards/**", (route) => {
    screens.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><body style='margin:0;background:#0b0f16;height:760px'></body>" });
  });
  await page.goto("/queue.html");
  const card = page.getByRole("article", { name: LOOKS.title });
  await expect(card).toContainText("Feeni made 2 designs. Pick one.");
  const looks = card.getByRole("list", { name: "The designs" }).getByRole("link");
  await expect(looks).toHaveText(["A · Sky Strata", "B · Light Bloom"]);
  await expect(looks.first()).toHaveAttribute("href", "/board.html?ref=PHS-16-B1#screen-1");
  await expect(looks.nth(1)).toHaveAttribute("href", "/board.html?ref=PHS-16-B1#screen-3");
  await expect(card.getByRole("link", { name: "See PHS-16 · design v1 ›" })).toHaveAttribute("href", "/board.html?ref=PHS-16-B1");
  await looks.nth(1).scrollIntoViewIfNeeded(); // the frames load lazily
  await expect.poll(() => [...new Set(screens)].sort()).toEqual(["/api/boards/PHS-16-B1/v/1/screen-1.html", "/api/boards/PHS-16-B1/v/1/screen-3.html"]);
  // Then the answers, as before; the suggested mix in yellow.
  await expect(card.getByRole("button", { name: "B, plus A's cloud strata in Conditions" })).toHaveClass(/pill--your-turn/);
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-question-looks.png`), fullPage: true });
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
});

// the work is split after the designs, with user stories and test criteria. The plan
// that splits it shows each part as a fold; the OK makes them.
test("Needs you: a plan that splits the work from the picked design shows its parts, each with its story and test criteria", async ({ page }) => {
  const plan: FakeItem = {
    id: "e5000000-0000-4000-8000-000000000003",
    kind: "plan",
    title: "Feeni's plan for PHS-16: Fresh look",
    why: "Two parts from the painted world, v3.",
    agent: FEENI,
    chatId: THREAD_ID,
    taskRef: "PHS-16",
    payload: { steps: ["Split from the picked design"], revision: 1, parts: [
      { title: "Today screen", story: "As a hiker, I want today's light at a glance, so that I pick when to go.", design: "PHS-16-B1 screens 1–2", api: "GET /light/today exists", tests: ["Shows today's golden hour", "Reads in 2 seconds on a phone"], who: "Feeni" },
      { title: "360° world", story: "As a photographer, I want to look around, so that I frame the shot.", design: "PHS-16-B1 screen 3", api: null, tests: ["Swipe turns the view"], who: null },
    ] },
    createdAt: at(2),
  };
  await openThread(page, freshItems([{ ...plan, chatTitle: "Fresh look" }]));
  await page.goto("/queue.html");
  const card = page.getByRole("article", { name: plan.title });
  await expect(card).toContainText("It splits into 2 parts. Your OK makes them, and each starts with its builder.");
  const parts = card.getByRole("list", { name: "The parts" }).getByRole("listitem").filter({ has: page.locator("details") });
  await expect(parts).toHaveCount(2);
  await card.getByText("1. Today screen · Feeni").click();
  await expect(parts.first()).toContainText("As a hiker, I want today's light at a glance");
  await expect(parts.first()).toContainText("Test criteria · 2");
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-plan-parts.png`), fullPage: true });
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
});

// A Weemuu's question in one place (part 6: the question card is an item card of kind question,
// the same in the thread and on Needs you), at phone, touch and desktop sizes, with crew-server
// faked in the browser: the options as buttons (the suggested one in yellow), the owner's own
// words, one press through the one answer route, and Undo, which asks it again (the bug the old
// queue.decide had: no Undo for a question).
import { expect, test } from "@playwright/test";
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

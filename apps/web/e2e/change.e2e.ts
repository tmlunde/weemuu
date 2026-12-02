// A change to a running task as an ask in the thread (part 6: the Change card is an item card of
// kind change; its revision and parts come back with the task model in part 7), at phone, touch
// and desktop sizes, with crew-server faked in the browser: Yes or No through the one answer
// route, the line with Undo, and a refused yes kept with the server's words.
import { expect, test } from "@playwright/test";
import { at, DUUNI, freshItems, openThread, THREAD_ID } from "./items-fixtures.ts";
import type { FakeItem } from "./shell-fixtures.ts";

const CHANGE: FakeItem = { id: "e3000000-0000-4000-8000-000000000001", kind: "change", title: "Change PHS-21: export as CSV and Excel", why: "You asked for Excel too. The export step changes; the rest stays.", agent: DUUNI, chatId: THREAD_ID, taskRef: "PHS-21", createdAt: at(2) };

test("the change card: what changes in words, Yes or No; Yes goes to the one answer route and leaves a line with Undo", async ({ page }) => {
  const fake = await openThread(page, freshItems([{ ...CHANGE }]));
  const card = page.getByRole("article", { name: CHANGE.title });
  await expect(card).toContainText("The export step changes; the rest stays.");
  await card.getByRole("button", { name: "Yes" }).click();
  await expect(page.getByText("You said yes.")).toBeVisible();
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect(page.getByRole("article", { name: CHANGE.title })).toContainText("You undid your answer.");
  expect(fake.posts.map(([p, b]) => [p.split("/").pop(), b])).toEqual([["answer", { choice: "yes" }], ["undo", null]]);
});

test("a yes the server refuses (the task moved on) keeps the card, with the server's words", async ({ page }) => {
  const fake = freshItems([{ ...CHANGE }]);
  fake.fail = { status: 409, message: "PHS-21 moved on to Ship; ask for a new task instead." };
  await openThread(page, fake);
  const card = page.getByRole("article", { name: CHANGE.title });
  await card.getByRole("button", { name: "Yes" }).click();
  await expect(card.getByRole("alert")).toHaveText("PHS-21 moved on to Ship; ask for a new task instead.");
});

// A question with no project (live bug, rc.56): in part 6 it is an item card in the thread it was
// asked from, the owner's own thread with the Tech Lead, so it is answered there, and Needs you
// links back to that thread. Before the fix both led back to the record.
import { expect, test } from "@playwright/test";
import { at, DUUNI, freshItems, openThread, THREAD_ID } from "./items-fixtures.ts";
import type { FakeItem } from "./shell-fixtures.ts";

const Q: FakeItem = { id: "e6000000-0000-4000-8000-000000000001", kind: "question", title: "Which region for the new bucket?", agent: DUUNI, chatId: THREAD_ID, chatTitle: "Duuni", payload: { options: ["eu-north-1", "eu-central-1"], recommended: 0 }, createdAt: at(2) };

test("no project: the card is in Duuni's thread; typed words answer it through the one route", async ({ page }) => {
  const base = freshItems([{ ...Q }]);
  const fake = await openThread(page, { ...base, thread: { ...base.thread, title: "Duuni", members: [DUUNI], task: null, project: null } });
  const card = page.getByRole("article", { name: Q.title });
  await card.getByRole("textbox", { name: "Or answer in your own words" }).fill("eu-north-1, like the rest");
  await card.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("You answered: eu-north-1, like the rest")).toBeVisible();
  expect(fake.posts).toEqual([[`/api/items/${Q.id}/answer`, { text: "eu-north-1, like the rest" }]]);
});

test("no project: Needs you's Open the conversation goes to Duuni's thread", async ({ page }) => {
  test.skip(page.viewportSize()!.width < 760, "the detail beside the list is wide only");
  const many = [0, 1, 2, 3].map((n) => ({ ...Q, id: `e600000${n}-0000-4000-8000-000000000002`, title: `${Q.title} (${n})`, createdAt: at(2 + n) }));
  await openThread(page, freshItems(many));
  await page.goto("/queue.html");
  await expect(page.locator(".needs-detail").getByRole("link", { name: "Open “Duuni”" })).toHaveAttribute("href", `/chat.html?thread=${THREAD_ID}`);
});

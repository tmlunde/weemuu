// A design pick in the thread (part 6: the design card's choice is an item card of kind
// design_pick), at phone, touch and desktop sizes, with crew-server faked in the browser: one
// button per design, the pick through the one answer route, the line it leaves with Undo, and
// the same card on Needs you. Renders and the full view come back with the task model (part 7).
import { expect, test } from "@playwright/test";
import { at, FEENI, freshItems, openThread, THREAD_ID } from "./items-fixtures.ts";
import type { FakeItem } from "./shell-fixtures.ts";

const PICK: FakeItem = { id: "e4000000-0000-4000-8000-000000000001", kind: "design_pick", title: "Pick the map legend", why: "Two takes on the legend for the tide layer.", agent: FEENI, chatId: THREAD_ID, payload: { options: [{ id: "ink", title: "Ink legend" }, { id: "spruce", title: "Spruce legend" }] }, createdAt: at(2) };

test("the pick: one button per design, the first in yellow; the pick goes to the one answer route", async ({ page }) => {
  const fake = await openThread(page, freshItems([{ ...PICK }]));
  const card = page.getByRole("article", { name: PICK.title });
  await expect(card.getByRole("button", { name: "Ink legend" })).toHaveClass(/pill--your-turn/);
  await card.getByRole("button", { name: "Spruce legend" }).click();
  await expect(page.getByText("You picked Spruce legend.")).toBeVisible();
  expect(fake.posts).toEqual([[`/api/items/${PICK.id}/answer`, { choice: "spruce" }]]);
});

test("Needs you shows the same card, and Undo there asks again", async ({ page }) => {
  const fake = freshItems([{ ...PICK, state: "yes", answer: { choice: "ink" } }]);
  await openThread(page, fake);
  await expect(page.getByText("You picked Ink legend.")).toBeVisible();
  await page.goto("/queue.html");
  await page.getByRole("button", { name: /^Undo: You picked Ink legend/ }).click();
  await expect(page.getByRole("article", { name: PICK.title }).getByRole("button", { name: "Spruce legend" })).toBeVisible();
});

// Several asks from one message (part 6: the group of briefs is several item cards now, each in
// the thread where it was asked), at phone, touch and desktop sizes, with crew-server faked in the
// browser: a card each, each answered on its own through the one answer route, no yes to all; a
// card the server refuses stays with the server's words, the others don't come back.
import { expect, test } from "@playwright/test";
import { at, DUUNI, freshItems, openThread, THREAD_ID } from "./items-fixtures.ts";
import type { FakeItem } from "./shell-fixtures.ts";

const plans: FakeItem[] = ["Export clips as CSV", "A legend on the map", "Faster tile cache"].map((title, n) => ({ id: `e200000${n}-0000-4000-8000-000000000000`, kind: "plan", title: `Plan: ${title}`, agent: DUUNI, chatId: THREAD_ID, payload: { steps: [title] }, createdAt: at(2 + n) }));

test("three plans from one message are three cards, each with its own OK; no OK to all", async ({ page }) => {
  const fake = await openThread(page, freshItems(plans.map((p) => ({ ...p }))));
  await expect(page.locator(".chat-item .item-card")).toHaveCount(3);
  await expect(page.locator(".chat-item").getByRole("button", { name: /all/i })).toHaveCount(0);
  await page.getByRole("article", { name: "Plan: A legend on the map" }).getByRole("button", { name: "OK the plan" }).click();
  await expect(page.getByText("You OK'd the plan.")).toBeVisible();
  await expect(page.locator(".chat-item article.item-card")).toHaveCount(2);
  expect(fake.posts).toEqual([[`/api/items/${plans[1]!.id}/answer`, { choice: "yes" }]]);
});

test("a card the server refuses stays with the server's words; the one that went through isn't sent again", async ({ page }) => {
  const fake = await openThread(page, freshItems(plans.map((p) => ({ ...p }))));
  await page.getByRole("article", { name: "Plan: Export clips as CSV" }).getByRole("button", { name: "No" }).click();
  await expect(page.getByText("You said no to the plan.")).toBeVisible();
  fake.fail = { status: 409, message: "Duuni replaced this plan." };
  const third = page.getByRole("article", { name: "Plan: Faster tile cache" });
  await third.getByRole("button", { name: "OK the plan" }).click();
  await expect(third.getByRole("alert")).toHaveText("Duuni replaced this plan.");
  expect(fake.posts.map(([p]) => p)).toEqual([`/api/items/${plans[0]!.id}/answer`, `/api/items/${plans[2]!.id}/answer`]);
});

// The asks around a server change and a result (part 6), at phone, touch and desktop sizes, with
// crew-server faked in the browser: the Allow card in the thread (Olli in Manual wants to change
// photon02 for PHS-41: Allow for this task / No, asked once, remembered), a result to review with
// Yes or No, and Undo on both. Verify's checks and the Ship card come back with the task model
// in part 7.
import { expect, test } from "@playwright/test";
import { expectNoAxeViolations, expectTouchTargets } from "./checks.ts";
import { at, OLLI, freshItems, openThread, THREAD_ID } from "./items-fixtures.ts";
import { allowItem, type FakeItem } from "./shell-fixtures.ts";

const ALLOW = allowItem({ id: "e7000000-0000-4000-8000-000000000001", agent: OLLI, server: "photon02", task: "PHS-41", chatId: THREAD_ID, chatTitle: "Pool size on catalog-api", commands: ["echo DB_POOL_MAX=10 >> /etc/catalog-api.env", "systemctl restart catalog-api"], createdAt: at(2) });
const RESULT: FakeItem = { id: "e7000000-0000-4000-8000-000000000002", kind: "result_to_review", title: "PHS-41 is done: the pool reads both names", agent: OLLI, chatId: THREAD_ID, taskRef: "PHS-41", createdAt: at(5) };

test("the Allow card in the thread: the face, the commands in mono, Allow for this task / No, the once-per-task line", async ({ page }) => {
  const fake = await openThread(page, freshItems([{ ...ALLOW }]));
  const card = page.getByRole("article", { name: "Olli wants to make changes on server photon02 for this task" });
  await expect(card.locator(".crew-avatar")).toHaveCount(1);
  await expect(card.locator(".item-card__title .mono")).toHaveText("photon02");
  await expect(card.getByRole("list", { name: "The commands" }).getByRole("listitem")).toHaveText(["echo DB_POOL_MAX=10 >> /etc/catalog-api.env", "systemctl restart catalog-api"]);
  await expect(card).toContainText("Asked once for PHS-41, then remembered until it's done. Reads on photon02 never ask.");
  // No accent stripe: a hairline all round.
  expect(await card.evaluate((el) => getComputedStyle(el).borderLeftWidth)).toBe("1px");
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await card.getByRole("button", { name: "Allow for this task" }).click();
  await expect(page.getByText("You let Olli change photon02 for PHS-41. Remembered until the task is done.")).toBeVisible();
  expect(fake.posts).toEqual([[`/api/items/${ALLOW.id}/answer`, { choice: "yes" }]]);
});

test("No, then Undo: the Allow card is back", async ({ page }) => {
  await openThread(page, freshItems([{ ...ALLOW }]));
  await page.getByRole("article", { name: /Olli wants to make changes/ }).getByRole("button", { name: "No" }).click();
  await expect(page.getByText("You said no: Olli won't change photon02.")).toBeVisible();
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect(page.getByRole("article", { name: /Olli wants to make changes/ }).getByRole("button", { name: "Allow for this task" })).toBeVisible();
});

test("a result to review: Done or Send back in the thread (part 7), after the Allow it followed", async ({ page }) => {
  const fake = await openThread(page, freshItems([{ ...ALLOW, state: "yes", answer: { choice: "yes" } }, { ...RESULT }]));
  await expect(page.locator(".chat-item")).toHaveCount(2);
  await page.getByRole("article", { name: RESULT.title }).getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("You took it: done.")).toBeVisible();
  expect(fake.posts).toEqual([[`/api/items/${RESULT.id}/answer`, { choice: "yes" }]]);
});

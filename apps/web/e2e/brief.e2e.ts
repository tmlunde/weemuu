// A plan to OK in a thread (part 6: the brief and plan cards of the project chat are item cards
// now, kind plan, in chat.html where they were asked), at phone, touch and desktop sizes, with
// crew-server faked in the browser (items-fixtures.ts): the card with its steps, OK the plan /
// No, the one answer route, the line it leaves with Undo, and a refused yes said in the card.
// The full brief (sources, path and cap, who does each stage, the strip) comes back with the task
// model in part 7.
import { expect, test } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTouchTargets } from "./checks.ts";
import { at, DUUNI, freshItems, openThread, THREAD_ID } from "./items-fixtures.ts";
import type { FakeItem } from "./shell-fixtures.ts";

const PLAN: FakeItem = { id: "e1000000-0000-4000-8000-000000000001", kind: "plan", title: "Plan: read both pool names", why: "The env file and the service disagree on the name.", agent: DUUNI, chatId: THREAD_ID, taskRef: "PHS-41", payload: { steps: ["Read DB_POOL_MAX and PG_POOL_SIZE in config.py", "Test under load on earnest03"] }, createdAt: at(2) };

test("the plan card in the thread: its steps, OK the plan in yellow, No; the yes goes to the one answer route", async ({ page }) => {
  const fake = await openThread(page, { ...freshItems([{ ...PLAN }]), thread: { ...freshItems().thread, members: [DUUNI] } });
  const card = page.getByRole("article", { name: PLAN.title });
  await expect(card).toContainText("The env file and the service disagree");
  await expect(card.getByRole("list", { name: "The steps" }).getByRole("listitem")).toHaveText(["Read DB_POOL_MAX and PG_POOL_SIZE in config.py", "Test under load on earnest03"]);
  await expect(card.getByRole("button", { name: "OK the plan" })).toHaveClass(/pill--your-turn/);
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectNoSidewaysScroll(page);
  await card.getByRole("button", { name: "OK the plan" }).click();
  await expect(page.getByText("You OK'd the plan.")).toBeVisible();
  expect(fake.posts).toEqual([[`/api/items/${PLAN.id}/answer`, { choice: "yes" }]]);
});

test("No, then Undo: the card is back and says so", async ({ page }) => {
  const fake = await openThread(page, freshItems([{ ...PLAN }]));
  await page.getByRole("article", { name: PLAN.title }).getByRole("button", { name: "No" }).click();
  await expect(page.getByText("You said no to the plan.")).toBeVisible();
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect(page.getByRole("article", { name: PLAN.title })).toContainText("You undid your answer.");
  expect(fake.posts.map(([p]) => p.split("/").pop())).toEqual(["answer", "undo"]);
});

test("a yes the server refuses keeps the card and says why in it", async ({ page }) => {
  const fake = freshItems([{ ...PLAN }]);
  fake.fail = { status: 409, message: "This plan was replaced by a newer one." };
  await openThread(page, fake);
  const card = page.getByRole("article", { name: PLAN.title });
  await card.getByRole("button", { name: "OK the plan" }).click();
  await expect(card.getByRole("alert")).toHaveText("This plan was replaced by a newer one.");
  await expect(card.getByRole("button", { name: "OK the plan" })).toBeEnabled();
});

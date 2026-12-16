// Your turn on Work with three cards: a plan to approve, a hand-in to ship, and an Allow for a server change.
import { at, DUUNI, fakeItems, freshItems, OLLI, THREAD_ID } from "../../web/e2e/items-fixtures.ts";
import { allowItem, type FakeItem } from "../../web/e2e/shell-fixtures.ts";
import { clockAt, shell, shoot, test } from "./shoot.ts";

const PLAN: FakeItem = { id: "33333333-3333-4333-8333-333333333333", kind: "plan", title: "Plan: read both pool names", why: "The service reads PG_POOL_SIZE, the env file sets DB_POOL_MAX.", agent: DUUNI, taskRef: "PHO-41", payload: { steps: ["Read DB_POOL_MAX and PG_POOL_SIZE", "Test under load"] }, createdAt: at(4) };
const SHIP: FakeItem = { id: "55555555-5555-4555-8555-555555555555", kind: "ship", title: "Duuni handed in PHO-38: Cache the catalog list", why: "The list now loads from a cache that clears on every change.", agent: DUUNI, taskRef: "PHO-38", payload: { branch: "work", files: [{ path: "src/catalog/cache.py", added: 42, removed: 3 }, { path: "tests/test_cache.py", added: 31, removed: 0 }], moreFiles: false, pr: null, pushedBranch: null, failed: null, report: { howToCheck: "Open the catalog twice: the second load is instant." } }, createdAt: at(3) };
const ALLOW = allowItem({ id: "11111111-1111-4111-8111-111111111111", agent: OLLI, server: "photon02", task: "PHO-41", chatId: THREAD_ID, chatTitle: "Pool size on catalog-api", commands: ["echo PG_POOL_SIZE=10 >> /etc/catalog-api.env", "systemctl restart catalog-api"], createdAt: at(2) });

test("needs-you", async ({ page }) => {
  await fakeItems(page, freshItems([{ ...PLAN }, { ...SHIP }, { ...ALLOW }]));
  await shell(page, { waiting: 3 });
  await clockAt(page, at(9));
  // Your turn on Work (Needs you's place now): no tasks, so the cards are the page.
  await page.route("**/api/work", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ inProgress: [], proposed: [], done: [], doneTotal: 0, proposals: { perWeek: 2, agents: [] }, choices: { projects: [], agents: [] } }) }));
  await page.goto("/work.html#active");
  await page.locator(".work-turn .item-card").first().waitFor();
  await shoot(page, "needs-you");
});

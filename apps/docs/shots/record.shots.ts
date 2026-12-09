// A task's page (n.html?EAR-1, part 7): the status line, what waits for you, the newest build beside
// its design, the parts and the conversation.
import { fakeTaskPage } from "../../web/e2e/task-page-fixtures.ts";
import { KOOTI, shell, shoot, test, WORLD } from "./shoot.ts";

test("record", async ({ page }) => {
  await fakeTaskPage(page);
  await shell(page, { team: [...WORLD.team, KOOTI] });
  await page.goto("/n.html?EAR-1");
  await page.getByRole("heading", { level: 1 }).waitFor();
  await page.locator(".tp-screens:not([hidden])").waitFor();
  await shoot(page, "record");
});

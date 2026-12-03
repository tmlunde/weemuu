// Work's Pipeline: six tasks across the steps, one waiting for you. On a phone, step tabs.
import { fakeWork } from "./fakes-work.ts";
import { KOOTI, shell, shoot, test, WORLD } from "./shoot.ts";

test("work-pipeline", async ({ page }) => {
  await fakeWork(page);
  await shell(page, { waiting: 1, team: [...WORLD.team, KOOTI] });
  await page.goto("/work.html");
  await page.locator(".pipe").waitFor();
  await shoot(page, "work-pipeline");
});

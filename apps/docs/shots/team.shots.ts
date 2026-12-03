// Team: the four ways of thinking with each Weemuu placed, a row per Weemuu, and Who's next.
import { fake, teamAnswers, SHELL_TEAM } from "./fakes-team.ts";
import { clockAt, desktopOnly, shell, shoot, test } from "./shoot.ts";

test("team", async ({ page }) => {
  desktopOnly();
  await fake(page, teamAnswers);
  await shell(page, { waiting: 1, team: SHELL_TEAM });
  await clockAt(page, "2026-12-01T09:10:00Z");
  await page.goto("/team.html");
  await page.locator("main h1").first().waitFor();
  await shoot(page, "team", { fullPage: true });
});

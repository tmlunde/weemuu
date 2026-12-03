// Members: the invite panel, the people with how they sign in and their role, and an open invite.
import { fake, membersAnswers } from "./fakes-team.ts";
import { clockAt, desktopOnly, shell, shoot, test } from "./shoot.ts";

test("members", async ({ page }) => {
  desktopOnly();
  await fake(page, membersAnswers);
  await shell(page);
  await clockAt(page, "2026-12-01T09:10:00Z");
  await page.goto("/members.html");
  await page.locator("main h1").first().waitFor();
  await shoot(page, "members", { fullPage: true });
});

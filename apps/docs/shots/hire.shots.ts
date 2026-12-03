// Who's next?: the suggested hire as the hero, with the other roles to pick from.
import { fake, HIRES, SHELL_TEAM } from "./fakes-team.ts";
import { clockAt, desktopOnly, shell, shoot, test } from "./shoot.ts";

test("hire", async ({ page }) => {
  desktopOnly();
  await fake(page, (p) => (p === "/api/hires" ? HIRES : p === "/api/setup/state" ? { signedIn: true, claude: { signedIn: true } } : undefined));
  await shell(page, { team: SHELL_TEAM });
  await clockAt(page, "2026-12-01T09:10:00Z");
  await page.goto("/hire.html");
  await page.locator("main h1").first().waitFor();
  await shoot(page, "hire");
});

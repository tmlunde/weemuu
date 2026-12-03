// A Weemuu's page: Duuni's hero, then the Mode row open with Mode and the sandbox switch.
import { DUUNI_ID, fake, weemuuAnswers, SHELL_TEAM } from "./fakes-team.ts";
import { clockAt, desktopOnly, shell, shoot, test } from "./shoot.ts";

test("weemuu-page", async ({ page }) => {
  desktopOnly();
  await fake(page, weemuuAnswers);
  await shell(page, { team: SHELL_TEAM });
  await clockAt(page, "2026-12-01T09:10:00Z");
  await page.goto(`/weemuu.html?id=${DUUNI_ID}`);
  await page.locator("main h1").waitFor();
  await shoot(page, "weemuu-page");
  const mode = page.locator("#wm-row-mode");
  if ((await mode.getAttribute("aria-expanded")) !== "true") await mode.click();
  await page.getByRole("group", { name: "Duuni's sandbox" }).waitFor();
  await mode.scrollIntoViewIfNeeded();
  await page.evaluate(() => scrollBy(0, -120));
  await shoot(page, "weemuu-page-mode");
});

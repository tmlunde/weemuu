import { test } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll } from "./checks.ts";

// weemuu.com (apps/site/public, served by playwright.config.ts): every page, at phone, touch
// and desktop sizes. The motion is turned off so every section is visible to axe.
const SITE = `http://127.0.0.1:${process.env.SITE_PORT ?? 4176}`;
const PAGES = ["/", "/about/", "/changelog/", "/privacy/", "/security/", "/terms/"];

test.use({ reducedMotion: "reduce" });

for (const path of PAGES) {
  test(`weemuu.com ${path} has no WCAG 2.2 AA violations and no sideways scroll`, async ({ page }) => {
    await page.goto(SITE + path);
    await page.evaluate(() => document.fonts.ready);
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
  });
}

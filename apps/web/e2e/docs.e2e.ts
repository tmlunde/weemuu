import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, HIT, isCoarse } from "./checks.ts";

// docs.weemuu.com (apps/docs, built by scripts/docs.ts and served by playwright.config.ts):
// one page of each kind, plus home and search, at phone, touch and desktop sizes.
const DOCS = `http://127.0.0.1:${process.env.DOCS_PORT ?? 4175}`;
const PAGES = ["/", "/start/first-hour/", "/how-to/answer-needs-you/", "/why/your-yes/", "/reference/needs-you-cards/", "/reference/agent-tools/"];

/** The site's own controls are big enough: 24 px with a mouse, 48 px on touch. Links inside
 *  running text (paragraphs, lists, tables of the article) are exempt, as WCAG 2.5.8 allows. */
async function expectDocsTargets(page: Page): Promise<void> {
  const min = (await isCoarse(page)) ? HIT.coarse : HIT.fine;
  const small = await page.$$eval(
    "a, button, input",
    (els, least) =>
      els
        .filter((e) => e.getClientRects().length > 0 && !e.closest(".d-article p, .d-article li, .d-article td, .d-article th"))
        .map((e) => ({ what: `${e.tagName.toLowerCase()} "${(e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 40)}"`, r: e.getBoundingClientRect() }))
        .filter(({ r }) => r.width + 0.5 < least || r.height + 0.5 < least)
        .map(({ what, r }) => `${what} hits ${Math.round(r.width)}×${Math.round(r.height)}`),
    min,
  );
  expect(small, `hit areas under ${min} px`).toEqual([]);
}

for (const path of PAGES) {
  test(`docs ${path} has no WCAG 2.2 AA violations, no sideways scroll, big enough targets`, async ({ page }) => {
    await page.goto(DOCS + path);
    await page.evaluate(() => document.fonts.ready);
    await expectNoAxeViolations(page);
    await expectNoSidewaysScroll(page);
    await expectDocsTargets(page);
  });
}

test("docs search finds a page and opens it with Enter", async ({ page }) => {
  await page.goto(`${DOCS}/`);
  await page.getByLabel("Search the docs").fill("sandbox");
  await expect(page.locator("#d-results a").first()).toContainText("sandbox");
  await page.getByLabel("Search the docs").press("Enter");
  await expect(page).toHaveURL(/\/how-to\/sandbox\/$/);
});

test("every docs page has a plain Markdown copy, listed in llms.txt", async ({ request }) => {
  const llms = await (await request.get(`${DOCS}/llms.txt`)).text();
  const md = [...llms.matchAll(/\]\((https:\/\/docs\.weemuu\.com[^)]+\.md)\)/g)].map((m) => m[1]!.replace("https://docs.weemuu.com", DOCS));
  expect(md.length).toBeGreaterThan(20);
  for (const url of md) expect((await request.get(url)).status(), url).toBe(200);
});

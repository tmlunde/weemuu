import { expect, test } from "@playwright/test";
import { font } from "@workforce/ui";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets, isCoarse } from "./checks.ts";

test.beforeEach(async ({ page }) => {
  await page.goto("/gallery.html");
  await page.locator("#gallery h1").waitFor();
  await page.evaluate(() => document.fonts.ready);
});

test("has no WCAG 2.2 AA violations", async ({ page }) => {
  await expectNoAxeViolations(page);
});

test("passes axe's best-practice rules too", async ({ page }) => {
  await expectNoAxeViolations(page, ["best-practice"]);
});

test("is under a coarse pointer exactly in the touch projects", async ({ page, hasTouch }) => {
  expect(await isCoarse(page)).toBe(hasTouch);
});

test("gives every link and button a big enough hit area: 48 px on touch, 24 px with a mouse", async ({ page }) => {
  await expectTouchTargets(page);
});

test("uses 15 px body and reading text and nothing under 13 px", async ({ page }) => {
  await expectTextSizes(page);
});

// The families the tokens name first (sans, mono, and the hand when there is one).
const families = [...new Set(Object.values(font).map((f) => /^"([^"]+)"/.exec(f)?.[1]).filter((f): f is string => !!f))];

test("loads every font family from the app, not the network", async ({ page, baseURL }) => {
  const elsewhere: string[] = [];
  page.on("request", (r) => {
    if (!r.url().startsWith(baseURL!)) elsewhere.push(r.url());
  });
  await page.reload();
  await page.evaluate(() => document.fonts.ready);
  // A face loads only when a page uses it; ask for each, from the app.
  for (const f of families) await page.evaluate((name) => document.fonts.load(`400 14px "${name}"`), f);
  expect(elsewhere).toEqual([]);
  const loaded = await page.evaluate((names) => names.map((n) => [n, document.fonts.check(`400 14px "${n}"`)]), families);
  expect(loaded).toEqual(families.map((n) => [n, true]));
  const sans = /^"([^"]+)"/.exec(font.sans)![1]!;
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(new RegExp(`^"${sans}"`));
});

test("shows a visible focus ring when tabbing", async ({ page }) => {
  await page.keyboard.press("Tab");
  const ring = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const s = getComputedStyle(el);
    return { tag: el.tagName, text: el.textContent, style: s.outlineStyle, width: s.outlineWidth };
  });
  expect(ring).toMatchObject({ tag: "BUTTON", text: "Approve", style: "solid", width: "2px" });
});

test("does not scroll sideways", async ({ page }) => {
  await expectNoSidewaysScroll(page);
});

// The Foundations rules every page must pass, shared by the a11y checks (design system v1).
import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

// WCAG 2.2 A and AA, as axe-core checks them.
export const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"];

/** The design's sizes: 15 px body, 15 px reading text (chat, a record), 13 px meta and never smaller. */
export const TEXT = { body: 15, reading: 15, least: 13 } as const;
/** Reading text: a chat's messages and anything a page marks as reading. */
export const READING = ".chat-msg__bubble, .crew-reading, [data-reading]";
/** Hit areas: 48 px on a touch screen (pointer: coarse); 24 px with a mouse, as WCAG 2.5.8 asks. */
export const HIT = { coarse: 48, fine: 24 } as const;

export async function expectNoAxeViolations(page: Page, tags: string[] = WCAG): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(tags).analyze();
  const summary = results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`);
  expect(summary).toEqual([]);
}

/** Whether the page is under a touch screen's coarse pointer (the phone and touch projects). */
export const isCoarse = (page: Page): Promise<boolean> => page.evaluate(() => matchMedia("(pointer: coarse)").matches);

/**
 * Every visible link and button has a hit area of 48 × 48 px or more on a touch screen, and
 * 24 × 24 px or more with a mouse (plus axe's target-size rule). The hit area is the element's
 * box grown by any negative inset of its ::after (the design pads 32 px pills and icon buttons
 * that way). Fields keep the same minimum as buttons.
 */
export async function expectTouchTargets(page: Page): Promise<void> {
  const coarse = await isCoarse(page);
  const min = coarse ? HIT.coarse : HIT.fine;
  const small = await page.$$eval(
    "button, a, input:not([type=hidden]), select, textarea",
    (els, least) =>
      els
        .filter((e) => e.getClientRects().length > 0)
        .map((e) => {
          const r = e.getBoundingClientRect();
          let w = r.width;
          let h = r.height;
          const after = getComputedStyle(e, "::after");
          // A ::after grows the hit area when it is absolutely placed against the element itself.
          if (after.content !== "none" && after.position === "absolute" && getComputedStyle(e).position !== "static") {
            const out = (v: string) => Math.max(0, -(parseFloat(v) || 0));
            w = Math.max(w, r.width + out(after.left) + out(after.right));
            h = Math.max(h, r.height + out(after.top) + out(after.bottom));
          }
          const what = `${e.tagName.toLowerCase()} "${(e.getAttribute("aria-label") || e.textContent || e.getAttribute("placeholder") || "").trim().slice(0, 40)}"`;
          return { what, w, h };
        })
        .filter((r) => r.w + 0.5 < least || r.h + 0.5 < least)
        .map((r) => `${r.what} hits ${Math.round(r.w)}×${Math.round(r.h)}`),
    min,
  );
  expect(small, `hit areas under ${min} px (${coarse ? "touch" : "mouse"})`).toEqual([]);
  if (!coarse) {
    const results = await new AxeBuilder({ page }).withRules(["target-size"]).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  }
}

/** 15 px body text and reading text, and nothing under 13 px. */
export async function expectTextSizes(page: Page): Promise<void> {
  expect(await page.evaluate(() => getComputedStyle(document.body).fontSize)).toBe(`${TEXT.body}px`);
  const tiny = await page.$$eval(
    "body *",
    (els, least) =>
      els
        .filter((e) => [...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim()))
        .filter((e) => !e.closest(".sr-only, .app-nav__sr, .crew-sr"))
        .map((e) => ({ text: e.textContent!.trim().slice(0, 30), px: parseFloat(getComputedStyle(e).fontSize) }))
        .filter((r) => r.px + 0.01 < least)
        .map((r) => `"${r.text}" is ${r.px}px`),
    TEXT.least,
  );
  expect(tiny).toEqual([]);
  const small = await page.$$eval(
    READING,
    (els, reading) =>
      els
        .filter((e) => e.getClientRects().length > 0)
        .map((e) => ({ text: e.textContent!.trim().slice(0, 30), px: parseFloat(getComputedStyle(e).fontSize) }))
        .filter((r) => r.px + 0.01 < reading)
        .map((r) => `reading text "${r.text}" is ${r.px}px`),
    TEXT.reading,
  );
  expect(small).toEqual([]);
}

export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const { over, wide } = await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll("body *")]
      .filter((e) => e.getBoundingClientRect().right > w + 0.5 && getComputedStyle(e).position !== "fixed")
      .slice(-3)
      .map((e) => `${e.tagName.toLowerCase()}.${[...e.classList].join(".")} ends at ${Math.round(e.getBoundingClientRect().right)}`);
    return { over: document.documentElement.scrollWidth - w, wide };
  });
  expect(over, `wider than the screen: ${wide.join("; ")}`).toBe(0);
}

/**
 * A tab or chip row sits under its page's title: its first tab starts where the title starts
 * (no 16 px offset), close under it (no empty band), and its tabs or chips don't touch.
 */
export async function expectTabsUnderTitle(page: Page, tablist: Locator, maxGap = 32): Promise<void> {
  const title = (await page.locator("main h1").first().boundingBox())!;
  const tabs = tablist.getByRole("tab");
  const first = (await tabs.first().boundingBox())!;
  expect(Math.abs(first.x - title.x), "the first tab starts where the title starts").toBeLessThanOrEqual(1);
  // Close under what sits right above the row: the title, or the title block's last line.
  const above = await tablist.evaluate((el) => {
    const row = el.closest(".page-tabs") ?? el;
    const prev = row.previousElementSibling;
    return prev ? prev.getBoundingClientRect().bottom : 0;
  });
  const list = (await tablist.boundingBox())!;
  expect(list.y - Math.max(above, title.y + title.height), "the tabs sit close under the title").toBeLessThanOrEqual(maxGap);
  const boxes = await tabs.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right, top: r.top })));
  for (let i = 1; i < boxes.length; i++) if (boxes[i]!.top === boxes[i - 1]!.top) expect(boxes[i]!.left - boxes[i - 1]!.right, "chips have a gap").toBeGreaterThanOrEqual(6);
}

/**
 * Each card's text column uses most of the card: wider than `share` of it (60 % by default), so
 * a tile or buttons beside it can't squeeze the words to one or two a line on a phone.
 */
export async function expectTextColumnsWide(page: Page, card: string, text: string, share = 0.6): Promise<void> {
  const narrow = await page.evaluate(
    ({ card, text, share }) =>
      [...document.querySelectorAll<HTMLElement>(card)].flatMap((c) => {
        const t = c.querySelector<HTMLElement>(text);
        if (!t || !c.offsetParent) return [];
        const cw = c.getBoundingClientRect().width;
        const tw = t.getBoundingClientRect().width;
        return tw > share * cw ? [] : [`${c.className}: text ${Math.round(tw)} of ${Math.round(cw)} px ("${(t.textContent ?? "").slice(0, 40)}")`];
      }),
    { card, text, share },
  );
  expect(narrow, `text columns squeezed in ${card}`).toEqual([]);
}

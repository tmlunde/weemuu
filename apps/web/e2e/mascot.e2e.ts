// A click or tap on a Weemuu face: the prototype's laugh (FacesMotion "Poke it": happy, one
// 560 ms boing), once, then back to its state. Never under reduced motion, and a face inside a
// button never takes the button's click. The gallery has the faces; no crew-server needed.
import { expect, test, type Page } from "@playwright/test";

async function open(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem("weemuu.creature", "on"));
  await page.route("**/api/**", (route) => route.fulfill({ status: 401, contentType: "application/json", body: '{"error":"signed_out"}' }));
  await page.goto("/gallery.html");
  await page.locator(".wf").first().waitFor();
}

test("a click laughs once (happy, a boing), then the face settles back to its state", async ({ page }) => {
  await open(page);
  const big = page.locator('.gallery tbody tr:first-child .wf[data-size="88"]');
  await big.scrollIntoViewIfNeeded();
  await expect(big).toHaveAttribute("data-state", "idle");
  await big.click();
  await expect(big).toHaveClass(/wf-laugh/);
  await expect(big).toHaveClass(/st-happy/);
  await expect(big).toHaveAttribute("data-state", "idle"); // the laugh shows over the state
  await page.waitForTimeout(220); // mid-boing
  await big.locator("xpath=ancestor::table").screenshot({ path: test.info().outputPath(`mascot-laugh-${test.info().project.name}.png`) });
  await expect(big).not.toHaveClass(/wf-laugh/, { timeout: 2000 });
  await expect(big).toHaveClass(/st-idle/);
  await expect(big).not.toHaveClass(/st-happy/);
});

test("a face inside a button laughs and the button still acts; the face is no extra keyboard stop", async ({ page }) => {
  await open(page);
  const btn = page.locator(".gallery__face-button");
  await btn.scrollIntoViewIfNeeded();
  const f = btn.locator(".wf");
  await f.click();
  await expect(btn).toHaveAttribute("data-clicks", "1");
  await expect(f).toHaveClass(/wf-laugh/);
  await expect(f).not.toHaveAttribute("tabindex");
  await expect(f).not.toHaveClass(/wf-laugh/, { timeout: 2000 });
  await expect(f).toHaveClass(/st-needs/);
});

test("under reduced motion a click doesn't laugh", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const big = page.locator('.gallery tbody tr:first-child .wf[data-size="88"]');
  await big.scrollIntoViewIfNeeded();
  await big.click();
  await page.waitForTimeout(100);
  await expect(big).not.toHaveClass(/wf-laugh/);
  await expect(big).not.toHaveClass(/st-happy/);
});

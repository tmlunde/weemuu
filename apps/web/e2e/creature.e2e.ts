// The WebGL creature behind face() (data-face-impl="webgl-v1"), in a real browser: one shared
// renderer; live only at 48 px or more, at most three, on screen; sprites below that; a still
// pose under reduced motion; the creature's baked still (png-v1) where WebGL2 is missing. The gallery shows every
// face size and state, with no crew-server needed.
import { expect, test, type Page } from "@playwright/test";

const hasWebGL2 = (page: Page) => page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"));

async function open(page: Page): Promise<void> {
  // Test browsers draw WebGL in software, where faces stay stills unless asked for.
  await page.addInitScript(() => localStorage.setItem("weemuu.creature", "on"));
  await page.route("**/api/**", (route) => route.fulfill({ status: 401, contentType: "application/json", body: '{"error":"signed_out"}' }));
  await page.goto("/gallery.html");
  await page.locator(".wf").first().waitFor();
}

test("faces are the creature: live only at 48 px or more, at most three, and only on screen", async ({ page }) => {
  await open(page);
  test.skip(!(await hasWebGL2(page)), "no WebGL2 in this browser");
  // The gallery's faces sit below the fold: nothing draws until they are on screen.
  await expect(page.locator('.wf[data-face-impl="webgl-v1"]').first()).toBeAttached();
  await expect(page.locator(".wf--gl")).toHaveCount(0);
  await page.locator(".gallery__face").first().scrollIntoViewIfNeeded();
  await expect(page.locator(".wf--gl").first()).toBeAttached();
  await expect(page.locator('.wf[data-face-impl="png-v1"]')).toHaveCount(0);
  await expect.poll(() => page.locator(".wf[data-live]").count()).toBeGreaterThan(0);
  const live = await page.locator(".wf[data-live]").evaluateAll((els) => els.map((e) => ({ size: Number((e as HTMLElement).dataset.size), top: e.getBoundingClientRect().top, bottom: e.getBoundingClientRect().bottom })));
  expect(live.length).toBeLessThanOrEqual(3);
  for (const f of live) {
    expect(f.size).toBeGreaterThanOrEqual(48);
    expect(f.bottom).toBeGreaterThan(0);
    expect(f.top).toBeLessThan(page.viewportSize()!.height);
  }
  // Scrolled away, those faces stop; the ones now on screen take over.
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect
    .poll(() => page.locator(".wf[data-live]").evaluateAll((els) => els.every((e) => e.getBoundingClientRect().bottom > 0 && e.getBoundingClientRect().top < innerHeight)))
    .toBe(true);
  await page.screenshot({ path: test.info().outputPath("gallery-creature.png"), fullPage: true });
});

test("under reduced motion no face is live, and each shows its state's still pose", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  test.skip(!(await hasWebGL2(page)), "no WebGL2 in this browser");
  await page.locator(".gallery__face").first().scrollIntoViewIfNeeded();
  await expect(page.locator(".wf--gl").first()).toBeAttached();
  await page.waitForTimeout(300);
  await expect(page.locator(".wf[data-live]")).toHaveCount(0);
});

test("personalities: a gesture plays on a live face, a new way redraws it, the controls say what is picked", async ({ page }) => {
  await open(page);
  test.skip(!(await hasWebGL2(page)), "no WebGL2 in this browser");
  const persona = page.locator("[data-testid=personalities]");
  await persona.scrollIntoViewIfNeeded();
  const stage = persona.locator(".gallery__persona-stage .wf");
  await expect(stage).toHaveAttribute("data-live", "true");
  await persona.getByRole("group", { name: "Gesture" }).getByRole("button", { name: "yawn", exact: true }).click();
  await expect(stage).toHaveAttribute("data-gesture", "yawn");
  // The yawn ends (an idle moment of its own may follow it at once).
  await expect(stage).not.toHaveAttribute("data-gesture", "yawn", { timeout: 8000 });
  const skeptic = persona.getByRole("group", { name: "Way" }).getByRole("button", { name: "skeptic", exact: true });
  await skeptic.click();
  await expect(skeptic).toHaveAttribute("aria-pressed", "true");
  await expect(persona.locator(".gallery__persona-stage .wf")).toHaveAttribute("data-live", "true");
  await page.screenshot({ path: test.info().outputPath("personalities.png") });
});

test("under reduced motion a gesture does nothing", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  test.skip(!(await hasWebGL2(page)), "no WebGL2 in this browser");
  const persona = page.locator("[data-testid=personalities]");
  await persona.scrollIntoViewIfNeeded();
  await persona.getByRole("group", { name: "Gesture" }).getByRole("button", { name: "stretch", exact: true }).click();
  await page.waitForTimeout(400);
  await expect(page.locator(".wf[data-gesture]")).toHaveCount(0);
  await expect(page.locator(".wf[data-live]")).toHaveCount(0);
});

test("without WebGL2 each face is the creature's baked still, never a drawing, with the needs-you mark", async ({ page }) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind === "webgl2" ? null : (get as (...a: unknown[]) => RenderingContext | null).call(this, kind, ...rest);
    } as typeof get;
  });
  await open(page);
  await expect(page.locator('.wf[data-face-impl="png-v1"]').first()).toBeVisible();
  await expect(page.locator('.wf[data-face-impl="webgl-v1"]')).toHaveCount(0);
  await expect(page.locator(".wf-gl")).toHaveCount(0);
  await expect(page.locator(".wf svg")).toHaveCount(0);
  // Every still loads: a picture of the creature, not a broken image.
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect
    .poll(() => page.locator(".wf-still").evaluateAll((els) => els.filter((e) => !(e as HTMLImageElement).complete || (e as HTMLImageElement).naturalWidth === 0).map((e) => e.getAttribute("src"))))
    .toEqual([]);
  // The needs-you mark shows on a face that needs you, and on no other.
  const mark = page.locator(".gallery__face-button .wf-mark");
  expect(await mark.evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
  expect(await page.locator(".gallery__face .wf-mark").first().evaluate((e) => getComputedStyle(e).opacity)).toBe("0");
  await page.screenshot({ path: test.info().outputPath("gallery-stills.png"), fullPage: true });
});

test("on a software renderer, unless asked for, the faces stay stills", async ({ page }) => {
  await page.route("**/api/**", (route) => route.fulfill({ status: 401, contentType: "application/json", body: '{"error":"signed_out"}' }));
  await page.goto("/gallery.html");
  const soft = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    return gl && info ? /swiftshader|llvmpipe|software/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))) : null;
  });
  test.skip(soft !== true, "this browser has a GPU, or no WebGL2");
  await expect(page.locator('.wf[data-face-impl="png-v1"]').first()).toBeAttached();
  await expect(page.locator('.wf[data-face-impl="webgl-v1"]')).toHaveCount(0);
});

// Shared by the docs screenshots (*.shots.ts): Playwright from the web package (apps/docs has no
// node_modules of its own), and shoot(), which waits for fonts, pictures and faces to settle and
// saves apps/docs/public/shots/<name>.png on desktop and <name>-phone.png on a phone.
// Every API answer is faked from apps/web/e2e's fixtures: made-up data only, never a real name.
import { fileURLToPath } from "node:url";
import { test, type Page } from "../../web/node_modules/@playwright/test/index.mjs";
import { shellBody, type ShellFake } from "../../web/e2e/shell-fixtures.ts";

export { expect, test, type Page, type Route } from "../../web/node_modules/@playwright/test/index.mjs";

const OUT = fileURLToPath(new URL("../public/shots/", import.meta.url));

export const isPhone = (page: Page): boolean => page.viewportSize()!.width < 760;

/** Run this test on desktop only: its phone layout is the same page, narrower. */
export function desktopOnly(): void {
  test.skip(test.info().project.name !== "desktop", "same layout on a phone");
}

/** Waits until the page is still (fonts, pictures, faces), then saves its PNG. */
export async function shoot(page: Page, name: string, o: { fullPage?: boolean } = {}): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  await page.waitForFunction(() => [...document.images].every((i) => i.complete));
  // Faces draw their still in a frame or two after they mount; give them, and any fade-in, time.
  await page.waitForTimeout(900);
  await page.mouse.move(0, 0);
  const file = `${OUT}${name}${isPhone(page) ? "-phone" : ""}.png`;
  await page.screenshot({ path: file, fullPage: o.fullPage ?? false, animations: "disabled", caret: "hide" });
}

/** The made-up company every shot's menu shows: two brands, a loose project, and a team of four. */
export const WORLD = {
  projects: {
    brands: [
      { id: "photon", name: "Photon", projects: [{ id: "p1", name: "Photon Scan" }, { id: "photon-map", name: "Photon Map" }] },
      { id: "earnestio", name: "earnest.io", projects: [{ id: "light", name: "Light API" }] },
    ],
    projects: [{ id: "hello", name: "Hello world" }],
  },
  states: { p1: "needs", "photon-map": "moving", light: "resting", hello: "resting" },
  team: [
    { id: "c5000000-0000-4000-8000-000000000002", name: "Duuni", role: "Tech Lead", status: "working", face: { colour: "#3D5FA8", ears: "nub" } },
    { id: "c5000000-0000-4000-8000-000000000003", name: "Feeni", role: "Designer", status: "waiting", face: { colour: "#B04A8C", ears: "flop" } },
    { id: "c5000000-0000-4000-8000-000000000001", name: "Olli", role: "Ops", status: "asleep", face: { colour: "#C2552D", ears: "tuft" } },
  ],
} satisfies ShellFake;

/** Kooti, the Tester: on the team in the Work shots (the Team shots suggest him as the next hire). */
export const KOOTI = { id: "kooti", name: "Kooti", role: "Tester", status: "working", face: null };

/**
 * Answers GET /api/shell (every page's menu) with WORLD, or WORLD with `over` laid on top. Call it
 * after the spec's own fake: the route added last is asked first.
 */
export async function shell(page: Page, over: ShellFake = {}): Promise<void> {
  await page.route("**/api/shell", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(shellBody({ ...WORLD, ...over })) }));
}

/** Sets the page's clock (Date only; timers still run), so "5 min ago" reads the same every run. */
export async function clockAt(page: Page, iso: string): Promise<void> {
  await page.clock.setSystemTime(new Date(iso));
}

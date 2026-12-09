// The release party (party.html) at phone, touch and desktop sizes, crew-server faked: the film
// from the task's real data (its title, the Weemuu who asked for Ship, the web at its address, the
// stores Not yet), sound off until asked, Skip to the end card with its real links, watched once
// (POST seen), reduced motion opening on the still end card with Play the party, the whole party
// in words for a screen reader, and a task that isn't live. With PARTY_SHOTS=<folder>, screenshots.
import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { PARTY } from "./party-fixtures.ts";


type Fake = { status?: number; seen: number };
async function open(page: Page, f: Fake = { seen: 0 }, query = ""): Promise<Fake> {
  await page.route("**/api/**", (route) => {
    const p = new URL(route.request().url()).pathname;
    const json = (s: number, body: unknown) => route.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(body) });
    if (p === "/api/party/EAR-1/seen" && route.request().method() === "POST") {
      f.seen++;
      return json(200, { seenAt: "2026-12-09T15:00:00.000Z" });
    }
    if (p === "/api/party/EAR-1") return f.status && f.status !== 200 ? json(f.status, { error: f.status === 409 ? "not_live" : "not_found" }) : json(200, PARTY);
    if (p === "/api/tasks/EAR-1/screens") return json(200, { screens: [], boards: [] });
    return json(404, { error: "not_found" });
  });
  await page.goto(`/party.html?task=EAR-1${query}`);
  await page.evaluate(() => document.fonts.ready);
  return f;
}
const ready = (page: Page) => page.waitForFunction(() => document.documentElement.dataset.ready === "1");
async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.PARTY_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}-${page.viewportSize()!.width}.png` });
}

test("plays the party from the task's own data, sound off, and marks it watched once", async ({ page }) => {
  const f = await open(page);
  await ready(page);
  await expect(page).toHaveTitle("EAR-1 is live · Release party · Weemuu");
  // The whole party in words, for a screen reader.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("EAR-1 is live: Tonight's light");
  await expect(page.locator("#party-told")).toHaveText(/It went live on the web at app\.earnest\.io on \d+ December 2026\. App Store and Google Play: not yet\. Made by you, with Duuni \(Tech Lead\), Nuvi \(Designer\), Rilo \(Writer\), Pemi \(Engineer\) and Kiko \(Tester\)\. You stepped in 4 times; it had 6 parts\./);
  // The film: Pemi asked for Ship; its card shows first. The stage is decoration only.
  await expect(page.locator(".party__ask-who")).toHaveText("Pemi, Engineer");
  await expect(page.locator(".party__ask-q")).toHaveText("Tonight's light is ready. Ship it?");
  await expect(page.locator(".party__stage")).toHaveAttribute("aria-hidden", "true");
  await expect(page.locator(".party__stage .wf")).toHaveCount(5);
  // Sound waits for a click.
  const sound = page.getByRole("button", { name: "Sound" });
  await expect(sound).toHaveAttribute("aria-pressed", "false");
  await sound.click();
  await expect(sound).toHaveAttribute("aria-pressed", "true");
  await sound.click();
  await expect(sound).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => f.seen).toBe(1);
  // Skip: the end card, with the web's real address and the stores not yet.
  await page.getByRole("button", { name: "Skip to the end" }).click();
  const end = page.getByRole("region", { name: "The end card" });
  await expect(end).toBeVisible();
  await expect(end.getByRole("link", { name: /Web/ })).toHaveAttribute("href", "https://app.earnest.io/");
  await expect(end.getByRole("listitem").filter({ hasText: "App Store" })).toHaveText("App Store · not yet");
  await expect(end.getByRole("listitem").filter({ hasText: "Google Play" })).toHaveText("Google Play · not yet");
  await expect(end.getByRole("link", { name: "Back to EAR-1" })).toHaveAttribute("href", "/n.html?EAR-1");
  await expect(page.getByRole("button", { name: "Skip to the end" })).toBeHidden();
  // Replay plays it again from the top.
  await end.getByRole("button", { name: "Replay the party" }).click();
  await expect(page.locator(".party__ask")).not.toHaveCSS("opacity", "0", { timeout: 3000 });
  expect(f.seen).toBe(1);
});

test("the stores never pretend: their stations say Not yet, and only the web is ticked", async ({ page }) => {
  await open(page, { seen: 0 }, "&t=9.4");
  await ready(page);
  const st = page.locator(".party__stn");
  await expect(st.nth(2)).toContainText("app.earnest.io");
  await expect(st.nth(1)).toContainText("Built on AWS Amplify");
  await expect(st.nth(3)).toContainText("Not yet");
  await expect(st.nth(4)).toContainText("Not yet");
  await shot(page, "party-way");
});

test("the party scene: the team on stage, the tester's list with the stores for later", async ({ page }) => {
  await open(page, { seen: 0 }, "&t=16.2");
  await ready(page);
  await expect(page.locator(".party__ptitle")).toHaveText("Tonight's light is live");
  await expect(page.locator(".party__check-h")).toHaveText("Kiko's list");
  await expect(page.locator(".party__later")).toHaveCount(2);
  await shot(page, "party-party");
  await expectNoAxeViolations(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
});

test("with reduced motion it opens still on the end card, and plays only when asked", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const f = await open(page);
  await ready(page);
  const end = page.getByRole("region", { name: "The end card" });
  await expect(end).toBeVisible();
  await expect(end.getByRole("button", { name: "Play the party" })).toBeVisible();
  await expect.poll(() => f.seen).toBe(1);
  await shot(page, "party-still");
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
  await end.getByRole("button", { name: "Play the party" }).click();
  await expect(end.getByRole("button", { name: "Replay the party" })).toBeAttached();
});

test("a task that isn't live has no party yet, and says the way back", async ({ page }) => {
  const f = await open(page, { status: 409, seen: 0 });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("EAR-1 isn't live yet.");
  await expect(page.getByRole("link", { name: "Back to EAR-1" })).toHaveAttribute("href", "/n.html?EAR-1");
  expect(f.seen).toBe(0);
  await expectNoAxeViolations(page);
});

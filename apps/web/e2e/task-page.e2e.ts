// The task page (part 7, board "Weemuu task page, simpler"), at phone and desktop sizes: one status
// line, what waits for you near the top, the newest build beside its sketch with its versions, Say
// what to change into the box, All screens, and the designs marked being built or archived; and on a
// board's own page, the same mark. crew-server is faked.
import { expect, test, type Page } from "@playwright/test";
import { atNoon } from "./noon-zone.ts";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { DUUNI, fakeItems, freshItems } from "./items-fixtures.ts";
import { PARTY } from "./party-fixtures.ts";
import { fakeTaskPage, json, SCREENS, SKETCH } from "./task-page-fixtures.ts";

atNoon();

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

async function open(page: Page): Promise<{ sent: unknown[] }> {
  const f = await fakeTaskPage(page);
  await page.goto("/n.html?EAR-1");
  await page.getByRole("heading", { level: 1 }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  return f;
}

async function foundations(page: Page): Promise<void> {
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
}

test("the task page: one status line, what waits for you first, the newest build beside its sketch, the parts in a line each", async ({ page }) => {
  await open(page);
  await expect(page.locator(".tp-status-line")).toHaveText("Build · 2 of 4 parts in · Kiko is on it · 3 h in it1 waits for you ↓");
  await expect(page.getByRole("link", { name: "1 waits for you ↓" })).toHaveAttribute("href", "#tp-waits");
  // What waits for you comes before the screens.
  const waits = page.getByRole("region", { name: "Waits for you · 1" });
  await expect(waits.locator(".item-card")).toContainText("Sunrise colour");
  // A long why is read: its list drawn, in the reading column (8 Dec, "like Medium").
  await expect(waits.locator(".item-card__why.prose li")).toHaveText(["The sketch, screen 2", "Kiko's build, v3"]);
  // The header row stays on top; once the title is gone it says the step and what waits.
  const mini = page.locator(".app-head .tp-mini");
  await expect(mini).toBeHidden();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.locator(".app-head")).toBeInViewport();
  await expect(mini.getByRole("link", { name: "1 waits for you ↓" })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(mini).toBeHidden();
  const screens = page.getByRole("region", { name: "Screens" });
  expect(await waits.evaluate((a, b) => !!(a.compareDocumentPosition(b!) & Node.DOCUMENT_POSITION_FOLLOWING), await screens.elementHandle())).toBe(true);
  // The slot: the sketch beside the newest build, what changed, New, its versions.
  await expect(screens.getByRole("heading", { level: 2 })).toHaveText("Where will you stand?");
  await expect(screens.locator(".tp-new")).toHaveText("New");
  await expect(screens.locator(".tp-side__cap")).toHaveText(["Design · EAR-1-B1 v3, screen 1", "Built v2 · 12 min ago"]);
  await expect(screens.locator(".tp-changed")).toContainText("Stand here is gold");
  await expect(screens.locator(".tp-status")).toHaveText("Being checked · v2");
  await expect(screens.locator(".tp-versions__said")).toHaveText("v2 of 2 · newest");
  await screens.getByRole("button", { name: "Older version" }).click();
  await expect(screens.locator(".tp-versions__said")).toHaveText("v1 of 2");
  await expect(screens.locator(".tp-changed")).toContainText("First build");
  // The parts, one line each; the owner's says You.
  const parts = page.getByRole("region", { name: "Parts" });
  await expect(parts.locator(".tp-part__state")).toHaveText(["Built, ships with the task", "Kiko · Verify", "Kiko · Build", "Built, ships with the task"]);
  // The conversation has the owner's words too, and the rest of the record is behind ⋯.
  await expect(page.getByRole("region", { name: "Conversation" })).toContainText("make Stand here gold");
  await expect(page.getByRole("region", { name: "Plan" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Asked and answered" })).toHaveCount(0);
  await screens.getByRole("button", { name: "Newer version" }).click();
  // The box to write in stays at the bottom of the screen, wherever the page is scrolled to.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByRole("textbox", { name: "Write to the team" })).toBeInViewport();
  await foundations(page);
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-task-page.png`), fullPage: true });
  await page.locator(".tp-more > summary").click();
  await expect(page.locator(".tp-more__panel").getByRole("link", { name: "Discuss in Chat" })).toBeVisible();
  await expect(page.locator(".tp-more__panel")).toContainText("You made it");
});

test("Say what to change puts the screen and version in the box, and Send posts it to the task's thread", async ({ page }) => {
  const { sent } = await open(page);
  await page.getByRole("button", { name: "Say what to change" }).click();
  const box = page.getByRole("textbox", { name: "Write to the team" });
  await expect(box).toBeFocused();
  await expect(box).toHaveValue("On Where will you stand? v2: ");
  await box.pressSequentially("the wedge is too faint");
  await page.locator("form.tp-say").getByRole("button", { name: "Send" }).click();
  await expect(box).toHaveValue("");
  expect(sent).toEqual([{ text: "On Where will you stand? v2: the wedge is too faint" }]);
});

test("All screens: every screen with its status, a screen opens in the slot, and the designs marked being built or archived", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "All screens · 3 ›" }).click();
  const screens = page.getByRole("region", { name: "Screens" });
  await expect(screens.getByRole("heading", { level: 2 })).toHaveText("All screens");
  await expect(screens.locator(".tp-count")).toHaveText("3 screens · 1 in · 1 being checked · 1 not built yet");
  await expect(screens.locator(".tp-card strong")).toHaveText(["Where will you stand?", "Stand here, 360°", "Wake me"]);
  await expect(screens.locator(".tp-card .tp-status")).toHaveText(["Being checked · v2", "Not built yet · Kiko on it", "✓ In · v1"]);
  // The designs: the one being built first, its older versions archived, then the archived one.
  const designs = screens.locator(".tp-boards");
  await expect(designs.locator(".tp-board .tp-mark")).toHaveText(["Being built", "Archived"]);
  await expect(designs.locator(".tp-board__old")).toHaveText("v1, v2 of it: Archived");
  await expect(designs.getByRole("link", { name: /EAR-1 · design Tomorrow's sky/ })).toHaveAttribute("href", "/board.html?ref=EAR-1-B1");
  await foundations(page);
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-task-page-all.png`), fullPage: true });
  await screens.getByRole("button", { name: /Stand here, 360°/ }).click();
  await expect(screens.getByRole("heading", { level: 2 })).toHaveText("Stand here, 360°");
  await expect(screens.locator(".tp-pic--empty")).toHaveText("Not built yet");
});

test("a design's own page says whether it is the one being built or archived", async ({ page }) => {
  const board = (ref: string, title: string, version: number) => ({
    ref,
    label: "EAR-1 · design",
    kind: "prototype",
    title,
    about: null,
    project: { id: "p1", name: "earnest.io app" },
    chat: null,
    by: { id: DUUNI.id, name: "Feeni" },
    version,
    versions: Array.from({ length: version }, (_, i) => ({ v: i + 1, note: null, at: ago(600 - i * 60) })),
    frames: null,
    flow: { screens: [{ title: "Where will you stand?", note: null }], taps: [] },
    files: [{ name: "screen-1.html", size: 400, type: "text/html", show: "screen", tool: null }],
    asks: [],
    answers: {},
    createdAt: ago(600),
    updatedAt: ago(480),
  });
  await fakeItems(page, freshItems([]));
  await page.route("**/api/tasks/EAR-1/screens", (route) => json(route, 200, SCREENS));
  await page.route("**/api/boards/EAR-1-B1", (route) => json(route, 200, { board: board("EAR-1-B1", "Tomorrow's sky", 3) }));
  await page.route("**/api/boards/EAR-1-B2", (route) => json(route, 200, { board: board("EAR-1-B2", "The painted world", 1) }));
  await page.route("**/api/boards/*/v/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: SKETCH }));
  await page.goto("/board.html?ref=EAR-1-B1");
  await expect(page.locator(".board-head__mark")).toHaveText("Being built Its v1, v2 are archived.");
  await expect(page.getByRole("region", { name: "Versions" }).locator(".tp-mark")).toHaveText(["Archived", "Archived", "Being built"]);
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-board-building.png`) });
  await page.goto("/board.html?ref=EAR-1-B2");
  await expect(page.locator(".board-head__mark")).toHaveText("Archived Not the design being built.");
});

test("done and live: the task page offers its release party until watched, then to watch again", async ({ page }) => {
  await fakeTaskPage(page, { state: "done" });
  let seenAt: string | null = null;
  await page.route("**/api/party/EAR-1", (route) => json(route, 200, { ...PARTY, seenAt }));
  await page.goto("/n.html?EAR-1");
  const watch = page.getByRole("link", { name: "Watch the party" });
  await expect(watch).toHaveAttribute("href", "/party.html?task=EAR-1");
  await expect(page.locator(".party-banner")).toContainText("It's live at app.earnest.io. The team made you a party.");
  // The line moves the waiting question's answer box to the screen's foot, under the sticky write
  // box; centred, as the owner would scroll to answer it.
  await page.locator(".item-card__input").evaluate((e) => e.scrollIntoView({ block: "center" }));
  await foundations(page);
  seenAt = "2026-12-09T15:00:00.000Z";
  await page.reload();
  await expect(page.getByRole("link", { name: "Watch the party again" })).toBeVisible();
});

test("a task not done asks nothing about a party", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => asked.push(new URL(r.url()).pathname));
  await open(page);
  await expect(page.locator(".party-banner")).toHaveCount(0);
  expect(asked.filter((p) => p.startsWith("/api/party"))).toEqual([]);
});

test("⋯ at Ship, as EAR-28 (12 Dec): what Merge again and Move did is said after the ⋯ closes, and Mark done asks about the unmerged pull request first", async ({ page }) => {
  const f = await fakeTaskPage(page, {
    state: "review",
    handIn: { branch: "ear-28", commit: "e23bff252".padEnd(40, "0"), files: [], pr: { number: 11, url: "https://github.com/example-org/catalog-api/pull/11" }, pushed: "weemuu/kiko/ear-28", failed: { code: "not_mergeable", reason: "GitHub says catalog-api#11 can't be merged: a conflict with the default branch." }, report: { changed: "Special moons.", howToCheck: "Ask it." } },
    process: { step: "ship", path: "full", stepAt: ago(27 * 60), inLine: false, parent: null, parts: [], waitsFor: null, cameFrom: "proposal" },
  }, [{ id: "ship-1", kind: "ship", title: "Ship EAR-1?", state: "yes", taskRef: "EAR-1", chatId: null, payload: {}, answer: { choice: "yes" } }]);
  await page.goto("/n.html?EAR-1");
  await page.getByRole("heading", { level: 1 }).waitFor();
  const more = page.locator(".tp-more");
  const panel = page.locator(".tp-more__panel");
  const toast = page.locator(".toast");
  // Merge again: the same conflict, said in a toast, not lost with the closed ⋯.
  await more.locator("summary").click();
  await panel.getByRole("button", { name: "Merge again" }).click();
  await expect(toast).toContainText("Still not merged: GitHub says catalog-api#11 can't be merged");
  // Move: the move is said too.
  await more.locator("summary").click();
  await panel.getByRole("combobox").selectOption("verify");
  await panel.getByRole("button", { name: "Move", exact: true }).click();
  await expect(toast).toContainText("EAR-1 moved to Verify.");
  // Done is the Move to list's last choice at Ship; Move with it is Mark done (answered no here).
  await more.locator("summary").click();
  await expect(panel.getByRole("combobox").locator("option")).toHaveText(["Brief", "Design", "Plan", "Build", "Verify", "Done"]);
  const asked: string[] = [];
  let answer = false;
  page.on("dialog", (d) => (asked.push(d.message()), answer ? d.accept() : d.dismiss()));
  await panel.getByRole("combobox").selectOption("done");
  await panel.getByRole("button", { name: "Move", exact: true }).click();
  await expect.poll(() => asked.length).toBe(1);
  // Mark done (the ⋯ is still open after a no): no, then yes, to the question about the pull request Weemuu hasn't merged.
  await panel.getByRole("button", { name: "Mark done" }).click();
  await expect.poll(() => asked.length).toBe(2);
  expect(asked[1]).toBe("catalog-api #11 isn't merged. Mark EAR-1 done anyway? Weemuu won't merge it, and the pull request stays open on GitHub.");
  // A no changes nothing, and the ⋯ stays open.
  answer = true;
  await panel.getByRole("button", { name: "Mark done" }).click();
  await expect(toast).toContainText("EAR-1 is done.");
  expect(f.task.posts.map(([p, b]) => `${p} ${JSON.stringify(b)}`)).toEqual([
    "/api/tasks/EAR-1/merge null",
    '/api/tasks/EAR-1/step {"step":"verify"}',
    "/api/tasks/EAR-1/finish {}",
    "/api/tasks/EAR-1/finish {}",
    "/api/tasks/EAR-1/finish {}",
    '/api/tasks/EAR-1/finish {"unmerged":true}',
  ]);
});

// Onboarding at phone, touch and desktop sizes (docs/plans/onboarding.md): the Foundations rules on
// every screen and state, and the flow from the install's link to Duuni's chat, with the map's drag
// and drop. crew-server is faked in the browser (onboarding-fixtures.ts), shaped like live data.
import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { at, CODE, fresh, ghApp, mapped, open, serverConn, type Fake } from "./onboarding-fixtures.ts";

async function foundations(page: Page): Promise<void> {
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
}

const posted = (f: Fake, path: string) => f.posts.filter((p) => p.path === path).map((p) => p.body);

const STATES: [string, string, () => Fake][] = [
  ["Create your Weemuu", `#code=${CODE}`, fresh],
  ["a used link", "#code=MUU-AAAA-BBBB", fresh],
  ["a link opened at another address", `#code=${CODE}`, () => ((f) => ((f.openAt = "http://127.0.0.1:3490"), f))(fresh())],
  ["Name your Weemuu", "#name", () => at("name")],
  ["You", "#you", () => at("you")],
  ["Claude, signed out", "#claude", () => at("claude")],
  ["Claude, not installed", "#claude", () => ((f) => ((f.claude.installed = false), f))(at("claude"))],
  ["GitHub, not connected", "#github", () => at("github")],
  ["GitHub, connected", "#github", () => ((f) => ((f.github = ghApp()), f))(at("github"))],
  ["Servers, none yet", "#servers", () => at("servers")],
  ["Servers, two", "#servers", () => ((f) => ((f.servers = [serverConn("s1", "eu-b-photon01"), serverConn("s2", "eu-a-earnest02")]), f))(at("servers"))],
  ["Telegram", "#telegram", () => at("telegram")],
  ["Telegram, paired", "#telegram", () => ((f) => ((f.telegram = { connected: true, bot: "weemuu_unheard_bot", paired: { name: "Kari" }, pairLink: null, pairExpires: null }), f))(at("telegram"))],
  ["the landing, with the map", "#land", () => mapped()],
  ["the end of onboarding, no map: Duuni's chat", "#land", () => ((f) => ((f.steps.telegram = { doneAt: "2026-11-29T10:00:00Z" }), f))(at("telegram"))],
  ["Setup's hub", "", () => mapped()],
];

for (const [name, hash, make] of STATES) {
  test(`${name}: the Foundations rules`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, hash, make());
    await page.waitForTimeout(150);
    await foundations(page);
  });
}

test("the install's link: Create your Weemuu, Name, Hello, then You", async ({ page }) => {
  const f = await open(page, `#code=${CODE}`, fresh());
  await expect(page).toHaveURL(/\/setup\.html$/);
  await page.getByLabel("Your name").fill("Kari Nordmann");
  await page.getByLabel("Password").fill("a long enough password");
  await page.getByRole("button", { name: "Create your Weemuu" }).click();
  await expect(page.getByRole("heading", { name: "Name your Weemuu" })).toBeVisible();
  // The address is this server's own for now (name.weemuu.lol is phase 2).
  await expect(page.getByText("203.0.113.24:3290")).toBeVisible();
  const create = page.getByRole("button", { name: /^Create/ });
  await expect(create).toBeDisabled();
  await page.getByLabel("Name", { exact: true }).fill("Unheard");
  await expect(create).toHaveText("Create Unheard");
  await create.click();
  // The name alone; the address kept as it is.
  // Hello: the creature and the wordmark's outlines (never the word re-typed).
  await expect(page.locator(".onb-hello svg.onb-word path")).toHaveCount(1);
  await expect(page.locator(".onb-hello svg.onb-word")).toBeVisible();
  expect(posted(f, "/api/setup/company")).toEqual([{ name: "Unheard" }]);
  expect(posted(f, "/api/setup/address")).toEqual([{ keepIp: true }]);
  // Hello waits out the restart a new company makes, then You.
  await expect(page.getByRole("heading", { name: "Who's the boss?" })).toBeVisible({ timeout: 8000 });
});

test("a link opened at another address says where to open it, and its button's words show", async ({ page }) => {
  const f = fresh();
  f.openAt = "http://127.0.0.1:3490";
  await open(page, `#code=${CODE}`, f);
  await expect(page.getByRole("heading", { name: "Open this link at Weemuu's address" })).toBeVisible();
  const go = page.getByRole("link", { name: "Open it there" });
  await expect(go).toHaveAttribute("href", `http://127.0.0.1:3490/setup.html#code=${CODE}`);
  // A pill's words aren't the page's link colour: on a fresh install they were Spruce on Spruce.
  const [color, background] = await go.evaluate((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]);
  expect(color).not.toBe(background);
});

test("a restart after Name: a tap on Hello waits for Weemuu to come back, then You loads", async ({ page }) => {
  const f = await open(page, "#name", at("name"));
  f.downMs = 3500;
  await page.getByLabel("Name", { exact: true }).fill("Unheard");
  await page.getByRole("button", { name: "Create Unheard" }).click();
  // The owner taps Hello at once, while nothing answers (30 Nov, earnest03 test copy).
  await page.getByRole("button", { name: "Continue to setup" }).click();
  await expect(page.getByRole("heading", { name: "Who's the boss?" })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Setup couldn't load this step")).toBeHidden();
});

test("a step opened while Weemuu restarts says so and loads by itself once it's back", async ({ page }) => {
  const f = at("you");
  f.downUntil = Date.now() + 3000;
  await open(page, "#you", f);
  await expect(page.getByRole("heading", { name: "One moment" })).toBeVisible();
  await expect(page.getByText("Weemuu is getting ready. This step loads by itself.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Who's the boss?" })).toBeVisible({ timeout: 10_000 });
});

test("behind nginx a restart answers 502: the step waits with Weemuu, never blames Paperclip", async ({ page }) => {
  const f = at("you");
  f.down502 = true;
  f.downUntil = Date.now() + 3000;
  await open(page, "#you", f);
  await expect(page.getByRole("heading", { name: "One moment" })).toBeVisible();
  await expect(page.getByText("Setup couldn't load this step")).toBeHidden();
  await expect(page.getByRole("heading", { name: "Who's the boss?" })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("can't reach Paperclip")).toBeHidden();
});

test("Install Claude: the step stays still while it installs, waits out the restart, then offers the sign-in", async ({ page }) => {
  const f = at("claude");
  f.claude.installed = false;
  f.installMs = 5000;
  f.downMs = 2500;
  f.down502 = true;
  await open(page, "#claude", f);
  await page.getByRole("button", { name: "Install Claude" }).click();
  const status = page.getByText("Installing Claude on this server.");
  await expect(status).toBeVisible();
  // The same screen, not a redraw every 2 s (redrawing made it flicker).
  await page.locator("h1").evaluate((e) => e.setAttribute("data-kept", "yes"));
  await page.waitForTimeout(4000);
  await expect(page.locator("h1[data-kept=yes]")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Sign in with Claude/ })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Setup couldn't load this step")).toBeHidden();
});

test("You: Duuni writes back as the owner types, and Continue saves the name and the role", async ({ page }) => {
  const f = await open(page, "#you", at("you"));
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Kari Nordmann");
  const preview = page.getByRole("complementary", { name: "Preview" });
  await page.getByLabel("What you do").fill("Backend engineer");
  if (await preview.isVisible()) await expect(preview).toContainText("A backend engineer!");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Connect Claude" })).toBeVisible();
  expect(posted(f, "/api/setup/profile")).toEqual([{ name: "Kari Nordmann", role: "Backend engineer" }]);
});

test("Duuni still being paused in Paperclip: he keeps joining by himself, no Try again", async ({ page }) => {
  const f = at("claude");
  f.claude.signedIn = true;
  f.claude.plan = "max";
  f.leadNotReady = 2;
  await open(page, "#claude", f);
  await expect(page.getByText("Duuni is joining")).toBeVisible();
  await expect(page.getByText("Duuni joined as your Tech Lead")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  expect(posted(f, "/api/setup/lead")).toHaveLength(3);
});

test("Claude: no Skip; a refused code says so; signed in, Duuni joins and the share is saved", async ({ page }) => {
  const f = await open(page, "#claude", at("claude"));
  await expect(page.getByRole("button", { name: "Skip" })).toHaveCount(0);
  await page.getByRole("button", { name: /Sign in with Claude/ }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual(["https://claude.com/cai/oauth/authorize?x=1"]);
  // One Sign in once the code field shows (there used to be two).
  await expect(page.getByRole("button", { name: /^Sign in/ })).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Open claude.ai again/ })).toBeVisible();
  await page.getByLabel("The code Claude showed you").fill("wrong-code");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Claude didn't accept that code")).toBeVisible();
  await page.getByLabel("The code Claude showed you").fill("good-code");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Signed in · Max plan · Normal share")).toBeVisible();
  const go = page.getByRole("button", { name: "Continue" });
  await expect(page.getByText("Duuni is joining")).toBeVisible();
  await expect(go).toBeDisabled();
  await expect(page.getByText("Duuni joined as your Tech Lead")).toBeVisible();
  expect(posted(f, "/api/setup/lead")).toHaveLength(1);
  const heavy = page.getByRole("button", { name: "Heavy" });
  if (await heavy.isVisible()) {
    await heavy.click();
    await expect(page.getByText("Signed in · Max plan · Heavy share")).toBeVisible();
    expect(posted(f, "/api/setup/plan")).toEqual([{ plan: "heavy" }]);
  }
  await go.click();
  await expect(page.getByRole("heading", { name: "Connect GitHub" })).toBeVisible();
  expect(posted(f, "/api/setup/progress")).toEqual([{ step: "claude", done: true }]);
});

test("Claude, with an agent user: the team's sign-in is the step's yellow primary action, and Continue doesn't look like it", async ({ page, isMobile }) => {
  const f = at("claude");
  f.claude.signedIn = true;
  f.claude.plan = "max";
  f.claude.team = { signedIn: false };
  await open(page, "#claude", f);
  const team = page.getByRole("button", { name: "Sign in for the team" });
  await expect(team).toBeVisible();
  await expect(team).toHaveClass(/pill--your-turn/);
  await expect(page.getByText("Your Weemuus' own Claude sign-in, so they run as their own user without your keys.")).toBeVisible();
  // Continue is there, quiet: it goes on without the team's sign-in, and doesn't look like it.
  const go = page.getByRole("button", { name: "Continue" });
  await expect(go).toBeEnabled();
  await expect(go).not.toHaveClass(/pill--(?:primary|your-turn)/);
  // A 44 px hit area at least (48 on touch), the pill's own reach (its ::after) included.
  const hit = await team.evaluate((e) => e.getBoundingClientRect().height + 2 * Math.max(0, -parseFloat(getComputedStyle(e, "::after").top) || 0));
  expect(hit).toBeGreaterThanOrEqual(44);
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  if (!isMobile) await page.screenshot({ path: test.info().outputPath("claude-team-sign-in.png"), fullPage: true });
  await team.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual(["https://claude.com/cai/oauth/authorize?team=1"]);
  await page.getByLabel("The code Claude showed you, for the team").fill("team-code");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Team sign-in: signed in")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in for the team" })).toHaveCount(0);
  // Signed in, Continue is the step's primary action again.
  await expect(page.getByRole("button", { name: "Continue" })).toHaveClass(/pill--primary/);
});

test("Claude, with an agent user whose Claude Code isn't installed: one button, Install for the team, shows the one line to run and Check again", async ({ page, isMobile }) => {
  const f = at("claude");
  f.claude.signedIn = true;
  f.claude.plan = "max";
  const line = "sudo -u weemuu-agent -H /bin/bash -c 'set -o pipefail; cd && curl -fsSL https://claude.ai/install.sh | bash -s 2.1.334'";
  f.claude.team = { signedIn: false, installed: false, version: null, installLine: line };
  await open(page, "#claude", f);
  await expect(page.getByText("Claude Code isn't installed for the team")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in for the team" })).toHaveCount(0);
  const install = page.getByRole("button", { name: "Install for the team" });
  await expect(install).toHaveClass(/pill--your-turn/);
  await expect(page.getByText(line)).toHaveCount(0);
  await install.click();
  await expect(page.getByText(line)).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Install for the team" })).toHaveCount(0);
  // The redraw replays the screen's rise: check once it has settled.
  await page.waitForFunction(() => document.getAnimations().every((x) => x.playState !== "running"));
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  if (!isMobile) await page.screenshot({ path: test.info().outputPath("claude-team-install.png"), fullPage: true });
  // Installed on the server: Check again, and the team's sign-in comes next.
  f.claude.team = { signedIn: false, installed: true, version: "2.1.334", installLine: null };
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(page.getByRole("button", { name: "Sign in for the team" })).toBeVisible();
});

test("Claude: when Duuni can't join yet, the step says why and goes on", async ({ page }) => {
  const f = at("claude");
  f.claude.signedIn = true;
  f.leadFail = { status: 409, error: "no_sandbox", message: "Weemuu needs its practice repo first." };
  await open(page, "#claude", f);
  await expect(page.getByText("Duuni couldn't join yet: Weemuu needs its practice repo first.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("GitHub: Connect posts the manifest and comes back to this step; Skip goes on to Servers", async ({ page }) => {
  const f = await open(page, "#github", at("github"));
  await page.route("https://github.com/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>GitHub</title>" }));
  await page.getByRole("button", { name: "Connect GitHub" }).click();
  await expect(page).toHaveURL(/github\.com\/settings\/apps\/new/);
  expect(posted(f, "/api/connections/github/app/start")).toEqual([{ back: "setup:github" }]);
  await open(page, "#github", f);
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByRole("heading", { name: "Connect your servers" })).toBeVisible();
});

test("Servers: when the scan is done, Duuni says so and that he's sorting it into projects", async ({ page }) => {
  const f = at("servers");
  f.github = ghApp();
  f.servers = [serverConn("s1", "eu-b-photon01")];
  await open(page, "#servers", f);
  await page.getByRole("button", { name: "Scan 1 server" }).click();
  await expect(page.getByText("✓ Read 1 server")).toBeVisible({ timeout: 8000 });
  const preview = page.locator(".onb-scan");
  if (await preview.isVisible()) await expect(preview.getByText(/^Done! I read 1 server: .* Now I'm sorting them into projects/)).toBeVisible();
});

test("Servers: add a host, copy its key, scan; one without the key says so; Duuni starts the map", async ({ page }) => {
  const f = at("servers");
  f.github = ghApp();
  f.servers = [serverConn("s1", "eu-b-photon01")];
  f.keyAdded = { s1: false };
  await open(page, "#servers", f);
  await page.getByLabel("Server", { exact: true }).fill("Deploy@x");
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.getByText("A user name is lower case")).toBeVisible();
  await page.getByLabel("Server", { exact: true }).fill("deploy@eu-a-earnest03");
  await page.getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("button", { name: "Show the key for eu-a-earnest03" })).toBeVisible();
  expect(posted(f, "/api/connections")).toEqual([{ kind: "server", host: "eu-a-earnest03", label: "eu-a-earnest03", mode: "existing", user: "deploy" }]);
  await page.getByRole("button", { name: "Copy key" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  expect((await page.evaluate(() => (window as unknown as { copied: string[] }).copied))[0]).toMatch(/ssh-ed25519 .* weemuu-eu-a-earnest03$/);
  await page.getByRole("button", { name: "Scan 2 servers" }).click();
  await expect(page.getByText("Read 1 of 2. Add the key on the others, then scan again.")).toBeVisible({ timeout: 8000 });
  // Duuni says how his first job went, beside the rows (the preview shows on wide screens).
  const preview = page.locator(".onb-scan");
  if (await preview.isVisible()) await expect(preview.getByText("I read 1 of 2. I can't get into the others yet")).toBeVisible();
  // With GitHub in, the scan asks Duuni for the map, with the main projects onboarding found.
  expect(posted(f, "/api/map-servers")).toEqual([{ brands: ["Photon", "Unheard"], note: null }]);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Connect Telegram" })).toBeVisible();
});

test("Telegram: BotFather, the token, the pairing link, then Open Weemuu lands in Duuni's chat (chat.html)", async ({ page }) => {
  const f = await open(page, "#telegram", at("telegram"));
  await expect(page.getByRole("link", { name: /Open BotFather/ })).toHaveAttribute("href", "https://t.me/BotFather");
  await page.getByLabel("The bot's token").fill("123456:ABC-DEF");
  await page.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByRole("link", { name: /Open in Telegram/ })).toHaveAttribute("href", /^https:\/\/t\.me\/weemuu_unheard_bot\?start=/);
  // Start pressed on the phone: the page notices by itself.
  f.telegram.paired = { name: "Kari" };
  await expect(page.getByText("Connected · @weemuu_unheard_bot · paired with Kari")).toBeVisible({ timeout: 8000 });
  await page.getByRole("button", { name: "Open Weemuu" }).click();
  await expect(page).toHaveURL(/\/chat\.html\?agent=duuni-1$/);
});

test("an install part way through the old setup lands on its first open step", async ({ page }) => {
  // Claimed, address and Claude done, no company yet: Name. Then with the company: You.
  const f = at("name");
  f.claude.signedIn = true;
  f.steps.claude = { doneAt: "2026-11-20T10:00:00Z" };
  await open(page, "", f);
  await expect(page.getByRole("heading", { name: "Name your Weemuu" })).toBeVisible();
  f.steps.name = { doneAt: "2026-11-20T10:00:00Z" };
  await open(page, "", f);
  await expect(page.getByRole("heading", { name: "Who's the boss?" })).toBeVisible();
});

test("the landing: drag a repo, make a new project, leave one out, Undo, then Create sends the edits", async ({ page, isMobile, hasTouch }) => {
  const f = await open(page, "#land", mapped());
  await expect(page.getByRole("group", { name: "Proposed projects" })).toBeVisible({ timeout: 5000 });
  // What runs comes first, ticked; a project from a repo alone waits under "On GitHub only", unticked.
  await expect(page.getByText("3 under 2 main ones")).toBeVisible();
  await expect(page.getByText("On GitHub only")).toBeVisible();
  await expect(page.getByRole("group", { name: "Photon insight" })).toBeHidden();
  await expect(page.getByText("photon-analyzer")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create 2 projects, place 1" })).toBeVisible();
  if (!isMobile && !hasTouch) {
    // A drag onto another project.
    await page.getByRole("button", { name: "Move oldbox" }).dragTo(page.getByRole("group", { name: "Photon receiver" }));
  } else {
    // Without a mouse: tap the chip, then Move here.
    await page.getByRole("button", { name: "Move oldbox" }).click();
    await page.getByRole("group", { name: "Photon receiver" }).getByRole("button", { name: "Move here" }).click();
  }
  await expect(page.getByText("Moved oldbox to Photon receiver.")).toBeVisible();
  // Tap, then a main project's New project (GitHub only opens for it).
  await page.getByRole("button", { name: "Move photon-camera" }).click();
  await expect(page.getByText("Moving photon-camera: tap Move here on a project")).toBeVisible();
  await page.getByRole("button", { name: "New Photon project with photon-camera" }).click();
  await expect(page.getByText("Made a new project from photon-camera, under Photon.")).toBeVisible();
  // Leave one out, then take it back with Undo.
  await page.getByRole("button", { name: "Move solar-api" }).click();
  await page.getByRole("button", { name: "Leave out" }).click();
  await expect(page.getByText("Moved solar-api to Couldn't place.")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("group", { name: "earnest.io APIs" }).getByRole("button", { name: "Move solar-api" })).toBeVisible();
  // A project there is already stays as it is, name and all.
  await expect(page.getByRole("button", { name: "photon-map, stays in this project" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Rename project Photon map" })).toHaveCount(0);
  // Rename a project and a main project: tap the name, type, Enter.
  await page.getByRole("button", { name: "Rename project Photon receiver" }).click();
  await page.getByLabel("New name for project Photon receiver").fill("Sound receiver");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("group", { name: "Sound receiver" })).toBeVisible();
  await page.getByRole("button", { name: "Rename main project Photon" }).first().click();
  await page.getByLabel("New name for main project Photon").fill("Photon AS");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Rename main project Photon AS" }).first()).toBeVisible();
  // Untick one, then Create.
  await page.getByRole("button", { name: "Keep earnest.io APIs" }).click();
  await page.getByRole("button", { name: "Create 2 projects, place 1" }).click();
  await expect(page.getByText(/Created \d+ projects? under/)).toBeVisible();
  // Made: the way on is Duuni's one thread, in chat.html.
  await expect(page.getByRole("link", { name: "Go to Duuni's chat" })).toHaveAttribute("href", "/chat.html?agent=duuni-1");
  expect(posted(f, "/api/map-servers/create")).toEqual([
    {
      proposalId: "0f0e0d0c-0b0a-4908-8706-050403020100",
      keys: ["p1", "m1"],
      repos: { p1: ["example-org/photon-receiver", "example-org/oldbox"] },
      add: [{ brand: "Photon", name: "photon-camera", repos: ["example-org/photon-camera"] }],
      names: { p1: "Sound receiver" },
      brandNames: { Photon: "Photon AS" },
    },
  ]);
});

test("the end of onboarding lands in chat.html, in Duuni's one thread: the same one Chat opens, no second thread", async ({ page, isMobile }) => {
  const f = at("telegram");
  f.telegram = { connected: true, bot: "weemuu_unheard_bot", paired: { name: "Kari" }, pairLink: null, pairExpires: null };
  // Duuni said hello in his thread before (one thread with him, the one Chat → Duuni opens).
  f.chats = [{ id: "00000000-0000-4000-8000-00000000d001", title: "Hello", messages: [{ id: "h1", author: "owner", text: "Hello Duuni", at: "2026-12-01T10:00:00.000Z" }] }];
  await open(page, "#telegram", f);
  await page.getByRole("button", { name: "Open Weemuu" }).click();
  // No map to work on: onboarding ends in the one chat page, Duuni's thread.
  await expect(page).toHaveURL(/\/chat\.html\?thread=00000000-0000-4000-8000-00000000d001$/);
  await expect(page.locator(".chat-msg--owner")).toContainText("Hello Duuni");
  if (!isMobile) await page.screenshot({ path: test.info().outputPath("onboarding-end-chat.png"), fullPage: true });
  const landed = page.url();
  // Chat in the nav, and Chat → Duuni, open the very same thread.
  await page.goto("/chat.html");
  await expect(page).toHaveURL(landed);
  await page.goto("/chat.html?agent=duuni-1");
  await expect(page).toHaveURL(landed);
  expect(f.chats).toHaveLength(1);
  expect(f.posts.filter((p) => p.path === "/api/chats")).toEqual([]);
});

test("with no thread yet, the end of onboarding opens Duuni's new conversation in chat.html, and sending makes the one thread", async ({ page }) => {
  const f = at("telegram");
  f.steps.telegram = { doneAt: "2026-11-29T10:00:00Z" };
  await open(page, "#land", f);
  await expect(page).toHaveURL(/\/chat\.html\?agent=duuni-1$/);
  await page.locator("#draft").fill("Plan a feature: offline maps");
  await page.locator(".chat__send").click();
  await expect(page).toHaveURL(/\/chat\.html\?thread=/);
  expect(f.chats).toHaveLength(1);
  const id = f.chats[0]!.id;
  await page.goto("/chat.html");
  await expect(page).toHaveURL(new RegExp(`thread=${id}$`));
});

test("while Duuni reads the servers, Ask Duuni writes in his one thread in chat.html, not a second one", async ({ page }) => {
  const f = mapped();
  f.map!.phase = "surveying";
  f.map!.proposal = null;
  f.chats = [{ id: "00000000-0000-4000-8000-00000000d001", title: "Hello", messages: [{ id: "h1", author: "owner", text: "Hello Duuni", at: "2026-12-01T10:00:00.000Z" }] }];
  await open(page, "#land", f);
  await page.getByLabel("Ask Duuni").fill("Plan a feature: offline maps");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/chat\.html\?thread=00000000-0000-4000-8000-00000000d001$/);
  expect(posted(f, "/api/chats/00000000-0000-4000-8000-00000000d001/messages")).toEqual([{ text: "Plan a feature: offline maps" }]);
  expect(f.chats).toHaveLength(1);
});

test("reduced motion: Hello still goes on to You, and nothing on the landing moves", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "#hello", at("you"));
  await expect(page.getByRole("heading", { name: "Who's the boss?" })).toBeVisible({ timeout: 5000 });
  await open(page, "#land", mapped());
  await expect(page.getByText("3 under 2 main ones")).toBeVisible();
  const moving = await page.evaluate(() => [...document.querySelectorAll(".onb *")].filter((e) => getComputedStyle(e).animationName !== "none").length);
  expect(moving).toBe(0);
});

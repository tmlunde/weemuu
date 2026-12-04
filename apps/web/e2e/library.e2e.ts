// The design library (docs/plans/design-library.md, sections 1 and 7), at phone, touch and
// desktop sizes, with crew-server faked by live-shaped answers (library-fixtures.ts): Photon's
// brand library, Map building on it, Scan using it as it is, a fresh project read from its repo,
// a brand with no library, Weemuu's own library with its creatures, and a failed load.
import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { EARNESTIO, EMPTY_FRESH_VIEW, replies, uuid, type Reply } from "./library-fixtures.ts";

async function open(page: Page, path: string, extra: Record<string, Reply> = {}): Promise<void> {
  const all = replies(extra);
  await page.unrouteAll();
  // No test reaches Google: a library's Google Fonts fail here, and the page says so.
  await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
  await page.route("**/api/**", (route) => {
    const r = all[new URL(route.request().url()).pathname] ?? { status: 404, body: { error: "not_found" } };
    return route.fulfill({ status: r.status, contentType: r.type ?? "application/json", body: typeof r.body === "string" ? r.body : JSON.stringify(r.body) });
  });
  await page.goto(path);
  await page.locator("main h1, main .empty__title").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}
const BRAND = "/library.html?brand=photon";
const MAP = "/project.html?id=photon-map&view=designs";

const STATES: [string, string, ((p: Page) => Promise<void>)?][] = [
  ["Photon's library", BRAND],
  ["a section with a pick", BRAND, async (p) => (await p.getByRole("tab", { name: /^Colour/ }).click(), await p.getByRole("button", { name: "Deep sea" }).click())],
  ["Present", BRAND, async (p) => void (await p.getByRole("button", { name: "Present" }).click())],
  ["Map's library", MAP],
  ["Map's own colours", MAP, async (p) => (await p.getByRole("radio", { name: "Only Map's own" }).click(), await p.getByRole("tab", { name: /^Colour/ }).click())],
  ["a library read from the repo", "/project.html?id=hello&view=designs"],
  ["a static site's library: its wordmark, palette and Google Fonts", "/project.html?id=ember&view=designs"],
  ["a static site's type", "/project.html?id=ember&view=designs", async (p) => void (await p.getByRole("tab", { name: /^Type/ }).click())],
  ["a project that uses its brand's as it is", "/project.html?id=photon-scan&view=designs"],
  ["a brand with no library", "/library.html?brand=earnestio"],
  ["Weemuu's creatures", "/library.html?brand=weemuu", async (p) => void (await p.getByRole("tab", { name: /^Weemuus/ }).click())],
  ["Weemuu's rules", "/library.html?brand=weemuu", async (p) => (await p.getByRole("tab", { name: /^Rules/ }).click(), await p.getByRole("button", { name: "Never", exact: true }).click())],
  ["Weemuu's space and motion", "/library.html?brand=weemuu", async (p) => void (await p.getByRole("tab", { name: /^Space and motion/ }).click())],
  ["Weemuu's icons", "/library.html?brand=weemuu", async (p) => void (await p.getByRole("tab", { name: /^Icons/ }).click())],
  ["Weemuu's logo", "/library.html?brand=weemuu", async (p) => void (await p.getByRole("tab", { name: /^Logo/ }).click())],
  ["Weemuu's example project", "/project.html?id=wee-example&view=designs"],
  ["an unknown brand", "/library.html?brand=nope"],
];

for (const [name, path, act] of STATES) {
  test(`${name} passes the Foundations rules`, async ({ page }) => {
    await open(page, path);
    if (act) await act(page);
    await expectNoAxeViolations(page);
    await expectNoAxeViolations(page, ["best-practice"]);
    await expectTouchTargets(page);
    await expectTextSizes(page);
    await expectNoSidewaysScroll(page);
  });
}

test("a brand's library: the head, the keeper line, every section with its count, and the overview card", async ({ page }) => {
  await open(page, BRAND);
  await expect(page).toHaveTitle("Photon design library · Weemuu");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Photon design library");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCSS("font-size", "22px");
  await expect(page.locator(".lib-line")).toHaveText("The look every Photon project starts from: logo and marks, colour, type, icons, voice and components. Projects inherit all of it and only add or override.");
  await expect(page.locator(".lib-kept")).toContainText("Feeni keeps it in step with the code after each merge · last synced after PR #41");
  await expect(page.getByRole("button", { name: "Download all" })).toBeVisible();
  await expect(page.getByRole("tab")).toHaveText(["Overview", "Logo4", "Colour6", "Type3", "Icons10", "Voice3", "Components5"]);
  await expect(page.getByRole("radiogroup")).toHaveCount(0);
  const ov = page.getByRole("region", { name: "Overview" });
  await expect(ov.locator(".lib-ov__kicker")).toHaveText("Photon · brand");
  await expect(ov.locator(".lib-ov__title")).toHaveText("Photon");
  await expect(ov.locator(".lib-ov__lead")).toHaveText("Calm, plain and site first: the look of every Photon product.");
  await expect(ov.locator(".lib-ov__swname")).toHaveText(["Deep sea", "Fjord", "Kelp", "Coral", "Foam", "Ink"]);
  await expect(ov.locator(".lib-ov__swratio").first()).toHaveText("11.4:1 on white");
  await expect(ov.locator(".lib-ov__chip")).toHaveText(["Overridden in Map"]);
  await expect(ov.locator(".lib-ov__fact")).toHaveText(["In the library31 items in 6 sections", "Lives inphoton-scan", "Kept byFeeni, after each merge"]);
  await expect(ov.locator(".lib-ov__usedrow")).toHaveText(["Photon Mapadds 13 · overrides 2Open ›", "Photon Scanuses it as it isOpen ›"]);
  await expect(ov.getByRole("link", { name: /Photon Map/ })).toHaveAttribute("href", "/project.html?id=photon-map&view=designs");
  // Nothing picked at first, and no panel in the overview.
  await expect(page.getByRole("complementary")).toHaveCount(0);
});

test("a section's cards: nothing picked at first; a click picks, rings and opens the panel; again closes it", async ({ page }) => {
  await open(page, BRAND);
  await page.getByRole("tab", { name: /^Colour/ }).click();
  await expect(page.getByRole("list", { name: "Colour" }).locator(".lib-card")).toHaveCount(6);
  await expect(page.getByRole("complementary")).toHaveCount(0);
  const deep = page.locator(".lib-card").filter({ hasText: "Deep sea" });
  await expect(deep).toContainText("#0B3D5C");
  await expect(deep).toContainText("Headers and primary buttons.");
  await expect(deep).toContainText(/On white 11\.4:1, AAA text · on Ink [0-9.]+:1/);
  await expect(deep).toContainText("Overridden in Map");
  await expect(deep.locator(".lib-card__path")).toHaveText("photon-scan:design/brand/colours.json");
  await page.getByRole("button", { name: "Deep sea" }).click();
  await expect(deep).toHaveClass(/is-picked/);
  const panel = page.getByRole("complementary", { name: "Deep sea" });
  await expect(panel.locator(".lib-panel__label")).toHaveText(["Value", "Where it lives", "Who keeps it", "Record"]);
  await expect(panel).toContainText("No change in flight.");
  await expect(panel).toContainText("Feeni, after each merge that touches it");
  await expect(panel.locator(".lib-panel__acts .pill")).toHaveText(["Copy #0B3D5C"]);
  await expect(panel.locator(".lib-panel__acts .pill--primary")).toHaveText("Copy #0B3D5C");
  await page.getByRole("button", { name: "Deep sea", exact: true }).click();
  await expect(page.getByRole("complementary")).toHaveCount(0);
  await expect(page.locator(".lib-card").filter({ hasText: "Coral" })).toContainText("decor only, never text");
});

test("Ask for a change opens Ask, prefilled", async ({ page }) => {
  await open(page, BRAND);
  await page.getByRole("tab", { name: /^Colour/ }).click();
  await page.getByRole("button", { name: "Deep sea" }).click();
  await page.getByRole("complementary").getByRole("button", { name: "Ask for a change" }).click();
  await expect(page.getByRole("dialog").locator("input.tell__input")).toHaveValue("Ask Feeni to change Deep sea in the Photon library: ");
});

test("each kind gets its own action row: SVG for a logo, Copy the import for a component, Copy for voice", async ({ page }) => {
  await open(page, BRAND);
  await page.getByRole("tab", { name: /^Logo/ }).click();
  await page.getByRole("button", { name: "Logo", exact: true }).click();
  await expect(page.getByRole("complementary").getByRole("link", { name: "SVG" })).toHaveAttribute("download", "logo.svg");
  await page.getByRole("tab", { name: /^Components/ }).click();
  await page.getByRole("button", { name: "Button", exact: true }).click();
  await expect(page.getByRole("complementary")).toContainText("States: default, hover, focus, disabled");
  await expect(page.getByRole("complementary").getByRole("button", { name: "Copy the import" })).toBeVisible();
  await page.getByRole("tab", { name: /^Voice/ }).click();
  await page.getByRole("button", { name: "Site first" }).click();
  await expect(page.getByRole("complementary").locator(".lib-panel__acts .pill")).toHaveText(["Copy"]);
});

test("Present leaves only the overview card on the darker ground, and Done presenting brings the rest back", async ({ page }) => {
  await open(page, BRAND);
  await page.getByRole("button", { name: "Present" }).click();
  await expect(page.getByRole("button", { name: "Done presenting" })).toBeFocused();
  await expect(page.locator(".lib")).toHaveClass(/lib--present/);
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(page.locator(".lib-head")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Overview" })).toBeVisible();
  await page.getByRole("button", { name: "Done presenting" }).click();
  await expect(page.getByRole("tab")).toHaveCount(7);
});

test("Download all saves the library as a zip of its files and a JSON", async ({ page }) => {
  await open(page, BRAND);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download all" }).click();
  const d = await download;
  expect(d.suggestedFilename()).toBe("photon-design-library.zip");
  const chunks: Buffer[] = [];
  for await (const c of await d.createReadStream()) chunks.push(c as Buffer);
  const buf = Buffer.concat(chunks);
  expect(buf.subarray(0, 4).toString("hex")).toBe("504b0304");
  expect(buf.includes(Buffer.from("library.json"))).toBe(true);
  expect(buf.includes(Buffer.from("logo/logo.svg"))).toBe(true);
});

test("a project's library: its brand's, its overrides right after what they replace, its own last; the scope and legend", async ({ page }) => {
  await open(page, MAP);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Photon Map design library");
  await expect(page.locator(".lib-line")).toHaveText("Everything Map looks like: Photon's library, plus what Map adds or overrides. Click anything to copy it, download it, or see where it lives in the repo.");
  await expect(page.locator(".lib-legend")).toHaveText("from Photoninherited, as it isMap onlyadded hereMap overridesreplaces a Photon item here");
  await expect(page.getByRole("tab")).toHaveText(["Overview", "Logo4", "Colour10", "Type4", "Icons13", "Voice4", "Components8", "Screens3"]);
  const ov = page.getByRole("region", { name: "Overview" });
  await expect(ov.locator(".lib-ov__kicker")).toHaveText("Map · builds on Photon");
  await expect(ov.locator(".lib-ov__fact")).toHaveText(["From Photon31 items", "Map adds13 items", "Map overrides2 items"]);
  await expect(ov.locator(".lib-flight")).toContainText("PMAP-4");
  await page.getByRole("tab", { name: /^Colour/ }).click();
  await expect(page.locator(".lib-card .lib-card__pick")).toHaveText(["Deep sea", "Sea at night", "Fjord", "Kelp", "Coral", "Foam", "Ink", "Vessel track", "Harbour", "Land"]);
  const night = page.locator(".lib-card").filter({ hasText: "Sea at night" });
  await expect(night.locator(".lchip")).toHaveText("Map overrides Deep sea");
  await expect(night).toContainText("PMAP-4 in flight");
  await expect(page.locator(".lib-card").filter({ hasText: "Fjord" }).locator(".lchip")).toHaveText("from Photon");
  await expect(page.locator(".lib-card").filter({ hasText: "Land" }).locator(".lchip")).toHaveText("Map only");
  await page.getByRole("button", { name: "Sea at night" }).click();
  const panel = page.getByRole("complementary", { name: "Sea at night" });
  await expect(panel.getByRole("link", { name: "Open PMAP-4" })).toBeVisible();
  await expect(panel).toContainText("Night mode for the map");
  await page.getByRole("radio", { name: "Only Map's own" }).click();
  await expect(page.getByRole("tab")).toHaveText(["Overview", "Logo0", "Colour4", "Type1", "Icons3", "Voice1", "Components3", "Screens3"]);
  await page.getByRole("tab", { name: /^Logo/ }).click();
  await expect(page.locator(".lib-none")).toHaveText("Map adds nothing here; it uses Photon's as it is.");
  // A draft can be approved, inside Record (decision 1).
  await page.getByRole("tab", { name: /^Components/ }).click();
  await page.getByRole("button", { name: "Layer toggle" }).click();
  await expect(page.getByRole("complementary").getByRole("button", { name: "Approve" })).toBeVisible();
});

test("a fresh project's library, read from its repo; with no main project there is no brand to read into", async ({ page }) => {
  await open(page, "/project.html?id=hello&view=designs");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hello world design library");
  await expect(page.getByRole("radiogroup")).toHaveCount(0);
  await expect(page.locator(".lib-kept")).toContainText("last synced today");
  await expect(page.getByRole("region", { name: "Overview" }).locator(".lib-ov__swname")).toHaveText(["Ink", "Violet", "Sky", "Coral"]);
  await page.getByRole("tab", { name: /^Colour/ }).click();
  await page.getByRole("button", { name: "Violet" }).click();
  await expect(page.getByRole("complementary")).toContainText("hello-world:web/src/theme.css:4");
  await expect(page.getByRole("complementary").getByRole("button", { name: "Approve" })).toHaveCount(0);
  // With no brand, Read the repo again reads the project's own repo into its own library.
  const posts: string[] = [];
  await page.route("**/api/projects/hello/library/read", (route) => (posts.push(route.request().method()), route.fulfill({ status: 200, contentType: "application/json", body: '{"items":9,"retired":0,"files":2,"partial":false}' })));
  await page.getByRole("button", { name: "Read the repo again" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Read the repo: 9 items." })).toBeVisible();
  expect(posts).toEqual(["POST"]);
});

test("a static site read from its repo: the header's name as the wordmark, the palette by use, a see-through line on its page, both fonts in their roles", async ({ page }) => {
  await open(page, "/project.html?id=ember&view=designs");
  await page.getByRole("tab", { name: /^Logo/ }).click();
  const word = page.locator(".lp-logo__word--read").first();
  await expect(word).toHaveText("Ember Grill");
  await expect(word).toHaveCSS("letter-spacing", /px$/);
  await expect(word).toHaveCSS("color", "rgb(236, 234, 228)");
  await expect(page.locator(".lp-logo--wordmark").first()).toHaveCSS("background-color", "rgb(10, 10, 11)");
  await page.getByRole("tab", { name: /^Colour/ }).click();
  await expect(page.locator(".lp-swatch__hex")).toHaveText(["#ECEAE4", "#BFA06A", "#ECEAE4 · 10 %", "#0A0A0B"]);
  await page.getByRole("tab", { name: /^Type/ }).click();
  const sample = page.locator(".lp-type__sample").first();
  await expect(sample).toHaveCSS("font-family", /Fraunces/);
  await expect(sample).toHaveCSS("font-size", "30px");
  // Google Fonts can't be reached here, and Fraunces isn't on this machine: the page says it's a stand-in.
  await expect(page.locator(".lp-standin").first()).toHaveText("Shown in a stand-in font: Fraunces didn't load here.");
  await page.getByRole("button", { name: "Fraunces" }).click();
  await expect(page.getByRole("complementary")).toContainText("Headings");
});

test("Who keeps it: Feeni keeps Photon's design system; the owner changes it here (PUT /api/brands/:id/keeper)", async ({ page }) => {
  const puts: unknown[] = [];
  await open(page, BRAND, { "/api/team": { status: 200, body: { members: [{ id: "lead", name: "Duuni", role: "Tech Lead", status: "working", stage: "live" }, { id: "des1", name: "Feeni", role: "Designer", status: "working", stage: "live" }] } } });
  await page.route("**/api/brands/photon/keeper", (route) => (puts.push(route.request().postDataJSON()), route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ designSystem: { id: "photon", name: "Photon", keeper: { id: "lead", name: "Duuni" } } }) })));
  const who = page.locator(".lib-who");
  await expect(who.getByRole("heading", { name: "Who keeps it" })).toBeVisible();
  await expect(who.locator(".kp-who__line")).toHaveText("Feeni keeps it");
  await who.getByRole("button", { name: "Change who keeps the Photon design system" }).click();
  const pick = page.getByLabel("Who keeps the Photon design system");
  await expect(pick.locator("option")).toHaveText(["No one", "Duuni", "Feeni"]);
  await pick.selectOption("lead");
  await who.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Duuni keeps the Photon design system now. It's logged.")).toBeVisible();
  expect(puts).toEqual([{ agentId: "lead" }]);
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
});

test("Read the repo again reads the brand's repos (POST /api/brands/:id/library/read) and names the projects it left out", async ({ page }) => {
  const posts: string[] = [];
  await open(page, MAP);
  await page.route("**/api/brands/photon/library/read", (route) => (posts.push(route.request().method()), route.fulfill({ status: 200, contentType: "application/json", body: '{"items":8,"retired":0,"files":3,"skipped":["Photon Scan"]}' })));
  await page.getByRole("button", { name: "Read the repo again" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Read the repo: 8 items. Not read: Photon Scan (Off, or no copy yet)." })).toBeVisible();
  expect(posts).toEqual(["POST"]);
});

test("empty: a brand asks Feeni to draft it, prefilled, or starts from Weemuu's library, free", async ({ page }) => {
  const posts: string[] = [];
  await open(page, "/library.html?brand=earnestio");
  await page.route("**/api/brands/earnestio/library/copy-template", (route) => (posts.push(route.request().method()), route.fulfill({ status: 200, contentType: "application/json", body: '{"copied":34}' })));
  await expect(page.getByRole("heading", { name: "earnest.io has no design library yet." })).toBeVisible();
  await expect(page.locator(".empty__body")).toHaveText("Feeni can draft one from the repo: the logo, colours, type, icons and components the code already uses, each with its file. Every earnest.io project then builds on it.");
  await expect(page.getByRole("button", { name: "Present" })).toHaveCount(0);
  await page.getByRole("button", { name: "Start from Weemuu's library" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Copied Weemuu's library: 34 items, now earnest.io's own." })).toBeVisible();
  expect(posts).toEqual(["POST"]);
  await page.getByRole("button", { name: "Ask Feeni to draft it" }).click();
  await expect(page.getByRole("dialog").locator("input.tell__input")).toHaveValue("Ask Feeni to draft a design library for earnest.io from the repos.");
});

test("Weemuu's own library is read only: no Approve, no comments, no Read the repo again", async ({ page }) => {
  await open(page, "/library.html?brand=weemuu");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Weemuu design library");
  await expect(page.getByRole("button", { name: "Read the repo again" })).toHaveCount(0);
  await page.getByRole("tab", { name: /^Colour/ }).click();
  await page.locator(".lib-card__pick").first().click();
  await expect(page.getByRole("complementary")).toBeVisible();
  await expect(page.getByRole("complementary").getByRole("button", { name: "Approve" })).toHaveCount(0);
  await expect(page.locator(".lib-comments")).toHaveCount(0);
});

test("empty, with no designer hired: offers to hire one on a trial, never names a Feeni who isn't on the team", async ({ page }) => {
  await open(page, "/library.html?brand=earnestio", { "/api/brands/earnestio/library": { status: 200, body: { ...EARNESTIO, keeper: null, designer: null } } });
  await expect(page.getByRole("heading", { name: "earnest.io has no design library yet." })).toBeVisible();
  await expect(page.locator(".empty__body")).toHaveText("There's no designer on the team yet. Hire one on a trial to draft it from the repos: the logo, colours, type, icons and components the code already uses, each with its file. Every earnest.io project then builds on it.");
  await expect(page.getByRole("link", { name: "Hire a designer" })).toHaveAttribute("href", "/hire.html");
  await expect(page.locator("main").getByText(/Feeni/)).toHaveCount(0);
});

test("empty: a project that uses its brand's, and a fresh one with no main project points at Weemuu's library", async ({ page }) => {
  await open(page, "/project.html?id=photon-scan&view=designs");
  await expect(page.getByRole("heading", { name: "Scan has no design library of its own yet." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open Photon's library" })).toHaveAttribute("href", "/library.html?brand=photon");
  await open(page, "/project.html?id=hello&view=designs", { "/api/projects/hello/made-of": { status: 200, body: EMPTY_FRESH_VIEW } });
  await expect(page.getByRole("link", { name: "See Weemuu's library" })).toHaveAttribute("href", "/library.html?brand=weemuu");
  await expect(page.getByRole("button", { name: "Start from Weemuu's library" })).toHaveCount(0);
});

test("Weemuu's library: the Weemuus tab between Logo and Colour, every Weemuu the creature, states on one face", async ({ page }) => {
  await open(page, "/library.html?brand=weemuu");
  await expect(page.getByRole("tab")).toHaveText([/^Overview/, /^Rules/, /^Logo/, /^Weemuus/, /^Sound/, /^Colour/, /^Type/, /^Space and motion/, /^Icons/, /^Voice/, /^Components/]);
  // The overview's logo is the horizontal lockup: the mark and the wordmark's outlines, never typed.
  await expect(page.locator(".lib-ov__logo img.lp-lu__mark")).toHaveAttribute("src", "/mark@2x.png");
  await expect(page.locator(".lib-ov__logo svg.lp-lu__word path")).toHaveCount(1);
  await page.getByRole("tab", { name: /^Weemuus/ }).click();
  const hero = page.getByRole("region", { name: "The brand Weemuu, live" });
  await expect(hero.locator(".lib-cr__name")).toHaveText("Weemuu");
  await hero.getByRole("button", { name: "Surprised" }).click();
  await expect(hero.locator(".wf").first()).toHaveAttribute("data-state", "surprised");
  await hero.getByRole("button", { name: "Feeni" }).click();
  await expect(hero.locator(".lib-cr__name")).toHaveText("Feeni");
  // Every face is the creature: live on WebGL, else its baked still, never a flat drawing.
  expect(await page.locator("main .wf").count()).toBeGreaterThan(20);
  await expect(page.locator("main svg.wf-svg")).toHaveCount(0);
  await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>("main .wf img.wf-still")].every((i) => i.complete && i.naturalWidth > 0));
  expect(await page.$$eval("main .wf", (fs) => fs.filter((f) => !f.querySelector("img.wf-still, canvas")).length)).toBe(0);
  await page.getByRole("button", { name: "The brand Weemuu", exact: true }).click();
  await expect(page.getByRole("complementary").getByRole("button", { name: "Copy the import" })).toBeVisible();
  await expect(page.getByRole("complementary")).toContainText("weemuu:packages/ui/src/face.ts");
});

test("Weemuu's library: ways of thinking, gestures and Suomu with the Weemuus; the Sound tab plays each voice from the panel", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await open(page, "/library.html?brand=weemuu");
  await page.getByRole("tab", { name: /^Weemuus/ }).click();
  await expect(page.getByRole("button", { name: "Ways of thinking", exact: true })).toBeVisible();
  await expect(page.locator(".lp-creature--team .lp-cap", { hasText: "Skeptic" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Gestures", exact: true })).toBeVisible();
  await expect(page.locator("img.lp-character__img")).toHaveAttribute("src", "/suomu.png");
  await page.getByRole("tab", { name: /^Sound/ }).click();
  // Each voice: its face and the sound's own shape; Play is in the panel, never on the card.
  for (const name of ["Weemuu's voice", "Feeni's voice", "Duuni's voice", "Kooti's voice", "Formi's voice", "The signature", "Weemuu sings hello", "The tune"]) await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  expect(await page.locator(".lp-sound__bar").count()).toBeGreaterThan(100);
  await expect(page.getByRole("button", { name: "Play" })).toHaveCount(0);
  await page.getByRole("button", { name: "Feeni's voice", exact: true }).click();
  const panel = page.getByRole("complementary");
  await expect(panel).toContainText("Airy, curious, shimmering");
  await expect(panel).toContainText("weemuu:packages/ui/src/voices.ts");
  await panel.getByRole("button", { name: "Play" }).click();
  await page.getByRole("button", { name: "The tune", exact: true }).click();
  await panel.getByRole("button", { name: "Play" }).click();
  // A mood plays in each Weemuu's own voice, as the design's table does.
  await page.getByRole("button", { name: "Mood: Grumpy", exact: true }).click();
  await expect(panel).toContainText("Two low huffs, falling.");
  await expect(panel.getByRole("button", { name: /^Play / })).toHaveText(["Play Weemuu", "Play Feeni", "Play Duuni", "Play Kooti", "Play Formi"]);
  await panel.getByRole("button", { name: "Play Duuni" }).click();
  // Try a sentence: the tags read as the server reads a reply; pick who says it; Play.
  await page.getByRole("button", { name: "How a reply is said: try a sentence", exact: true }).click();
  const tryIt = panel.getByRole("region", { name: "Try a sentence" });
  await expect(tryIt.locator(".lib-try__mood")).toHaveText(["happy", "ask"]);
  await expect(tryIt.locator("strong")).toHaveText(["works", "ship"]);
  await tryIt.getByLabel("Try a sentence").fill("It broke again.");
  await tryIt.getByRole("button", { name: "Add grumpy" }).click();
  await expect(tryIt.getByLabel("Try a sentence")).toHaveValue("It broke again. ⟪grumpy⟫");
  await tryIt.getByLabel("Try a sentence").fill("⟪grumpy⟫It ⟪^broke⟫ again.");
  await expect(tryIt.locator(".lib-try__mood")).toHaveText(["grumpy"]);
  await tryIt.getByRole("button", { name: "Duuni" }).click();
  await expect(tryIt.getByRole("button", { name: "Duuni" })).toHaveAttribute("aria-pressed", "true");
  await tryIt.getByRole("button", { name: "Play" }).click();
  await page.screenshot({ path: test.info().outputPath("library-try.png") });
  await expect(page.getByText(/totaka|burtt/i)).toHaveCount(0);
  expect(errors).toEqual([]);
  await expectNoAxeViolations(page);
});

test("Weemuu's library: the Logo tab is the logo's manual, every lockup drawn by the rule from the wordmark's outlines", async ({ page }) => {
  await open(page, "/library.html?brand=weemuu");
  await page.getByRole("tab", { name: /^Logo/ }).click();
  const logo = page.getByRole("list", { name: "Logo" });
  await expect(logo.locator(".lib-card__pick")).toHaveText(["Horizontal lockup", "Wordmark", "weemuu.lol", "Stacked lockup", "Word alone", "The Weemuu alone", "Proportion", "Clear space", "Minimum sizes", "Favicon", "Mark", "Home-screen icon", "Colours", "Don'ts", "Where it comes from"]);
  // No word set in a font: each is the outlines, in currentColor.
  await expect(logo.locator(".lp-logo__word")).toHaveCount(0);
  expect(await logo.locator("svg.lp-lu__word").count()).toBeGreaterThanOrEqual(10);
  // The rule, measured: beside the word the creature is 1.75 x (the mark's visible 60 of 64 px), 0.45 x from the word.
  const m = await logo.locator(".lp-logo--horizontal .lp-lu").first().evaluate((el) => {
    const r = (q: string) => el.querySelector(q)!.getBoundingClientRect();
    const [mk, w] = [r(".lp-lu__mark"), r(".lp-lu__word")];
    const x = (w.height * 100) / 104.7;
    return { creature: (mk.height * 60) / 64 / x, gap: (w.left - (mk.left + (mk.width * 57) / 64)) / x, feet: (mk.bottom - (mk.height * 2) / 64 - (w.top + (w.height * 102.4) / 104.7)) / x };
  });
  expect(m.creature).toBeCloseTo(1.75, 1);
  expect(m.gap).toBeCloseTo(0.45, 1);
  expect(m.feet).toBeCloseTo(0.03, 1);
  // The smallest lockup is at real size: a 14 px word.
  expect(Math.round((await logo.locator(".lp-lu--min .lp-lu__word").boundingBox())!.height)).toBe(14);
  await page.getByRole("button", { name: "Horizontal lockup" }).click();
  await expect(page.getByRole("complementary")).toContainText("packages/ui/brand/lockup-horizontal.svg");
});

test("Weemuu's library: the owner's rules first, Never in Do and Never words; space and motion drawn from the tokens", async ({ page }) => {
  await open(page, "/library.html?brand=weemuu");
  await page.getByRole("tab", { name: /^Rules/ }).click();
  const rules = page.getByRole("list", { name: "Rules" });
  await expect(rules.locator(".lib-card__pick")).toHaveText(["Never", "Selected and current", "Simple", "Yellow"]);
  await expect(rules.locator(".lib-card").first()).toContainText("never a thick dark stripe on the left of a row or card");
  await expect(rules.locator(".lp-voice--rule").first()).toContainText("✕ Never");
  await page.getByRole("button", { name: "Never", exact: true }).click();
  await expect(page.getByRole("complementary", { name: "Never" }).getByRole("button", { name: "Copy", exact: true })).toBeVisible();
  await page.getByRole("tab", { name: /^Space and motion/ }).click();
  const space = page.getByRole("list", { name: "Space and motion" });
  await expect(space.locator(".lib-card__pick")).toHaveText(["Spacing", "Corners", "Touch targets", "Focus ring", "Motion", "Reduced motion"]);
  await expect(space.locator(".lp-radius__box")).toHaveCount(4);
  await expect(space.locator(".lp-scale__bar")).toHaveCount(7);
});

test("Weemuu's example project: its Design library is Weemuu's own, with the Weemuus, read only", async ({ page }) => {
  await open(page, "/project.html?id=wee-example&view=designs");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Weemuu design library");
  await expect(page.getByRole("tab")).toHaveText([/^Overview/, /^Rules/, /^Logo/, /^Weemuus/, /^Sound/, /^Colour/, /^Type/, /^Space and motion/, /^Icons/, /^Voice/, /^Components/]);
  await expect(page.getByText("has no design library")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Start from Weemuu's library" })).toHaveCount(0);
  await page.getByRole("tab", { name: /^Weemuus/ }).click();
  await page.getByRole("button", { name: "Feeni", exact: true }).first().click();
  await expect(page.getByRole("region", { name: "The brand Weemuu, live" }).locator(".lib-cr__name")).toHaveText("Feeni");
});

test("a design's address opens it: #item= picks it in its section", async ({ page }) => {
  await open(page, `${BRAND}#item=${uuid("fjord")}`);
  await expect(page.getByRole("tab", { name: /^Colour/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("complementary", { name: "Fjord" })).toBeVisible();
});

test("an unknown brand says so", async ({ page }) => {
  await open(page, "/library.html?brand=nope");
  await expect(page.getByRole("alert")).toHaveText("There's no such main project. Pick one in the sidebar.");
});

test("on a phone the section tabs scroll sideways in their own row, and the panel sits under the cards", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  await open(page, BRAND);
  await expect(page.locator(".lib-tabs .page-tabs__list")).toHaveCSS("overflow-x", "auto");
  await page.getByRole("tab", { name: /^Colour/ }).click();
  await page.getByRole("button", { name: "Fjord" }).click();
  await expect(page.locator("#lib-panel-title")).toBeFocused();
  const grid = await page.locator(".lib-grid").boundingBox();
  const panel = await page.locator(".lib-panel").boundingBox();
  expect(panel!.y).toBeGreaterThan(grid!.y + grid!.height - 1);
});

// Company (docs/plans/company.md; the canvas page "Simple") at phone, touch and desktop sizes:
// one answer first (the sentence counts from the four weeks before, six bars, this week in ink),
// quiet when normal (one "Quality held"), at most one noticed card with one button and a small X
// (PUT /api/company/noticed), day one's three marks, an all-Explorer month, and the rows one tap
// deeper. Culture (#culture) keeps the picker: ink dots, at most two, "Make it our culture"
// (PUT /api/company/culture). crew-server is faked in the browser. With COMPANY_SHOTS=<folder>,
// screenshots.
import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { ACTS, DAY_ONE, EXPLORERS, NORMAL, SETTINGS, STYLES, teamView, TRIPPED, WAYS, WEEK } from "./company-fixtures.ts";

type Fake = { overview?: unknown; week?: unknown; settings?: Record<string, unknown>; styles: string[]; puts: [string, unknown][]; refuse?: number; role?: string; status?: number };
async function open(page: Page, f: Fake = { styles: ["learning", "results"], puts: [] }, hash = ""): Promise<Fake> {
  await page.route("**/api/**", (route) => {
    const p = new URL(route.request().url()).pathname;
    const method = route.request().method();
    const json = (s: number, body: unknown) => route.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(body) });
    const culture = () => ({ styles: f.styles, you: null, words: { styles: STYLES, ways: WAYS, max: 2 } });
    const team = teamView();
    if (p === "/api/shell") return json(200, { brands: [], projects: [], team: team.members, waiting: 1, states: {}, me: { role: f.role ?? "owner" } });
    if (p === "/api/team") return json(200, team);
    if (p === "/api/company" && method === "GET") return f.status ? json(f.status, { error: "x" }) : json(200, f.overview ?? NORMAL);
    if (p === "/api/company/acts" && method === "GET") return json(200, ACTS);
    if (p === "/api/company/week" && method === "GET") return json(200, f.week ?? WEEK);
    if (p === "/api/company/settings" && method === "GET") return json(200, f.settings ?? SETTINGS);
    if (p === "/api/company/culture" && method === "GET") return f.status ? json(f.status, { error: "x" }) : json(200, culture());
    if (method === "PUT" && p.startsWith("/api/company/")) {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      f.puts.push([p, body]);
      if (f.refuse) return json(f.refuse, { error: "x", message: "server words never shown" });
      if (p === "/api/company/culture") {
        f.styles = body.styles as string[];
        return json(200, culture());
      }
      if (p === "/api/company/noticed") return json(200, { dismissed: body.key });
      if (p === "/api/company/settings") {
        f.settings = { ...SETTINGS, ...(f.settings ?? {}), ...body, timeZoneSaved: true };
        return json(200, f.settings);
      }
    }
    return json(404, { error: "not_found" });
  });
  await page.goto(`/company.html${hash}`);
  await page.locator("main h1").waitFor();
  await page.evaluate(() => document.fonts.ready);
  return f;
}

const shots = process.env.COMPANY_SHOTS;
const shot = async (page: Page, name: string) => {
  if (!shots) return;
  await page.waitForTimeout(1600);
  await page.screenshot({ path: `${shots}/${name}-${page.viewportSize()!.width}.png`, fullPage: true });
};

for (const [name, overview] of [["normal", NORMAL], ["guard", TRIPPED], ["day-one", DAY_ONE], ["explorers", EXPLORERS]] as const)
  test(`passes the Foundations rules: ${name}`, async ({ page }) => {
    await open(page, { overview, styles: [], puts: [] });
    await page.waitForTimeout(1300);
    await expectNoAxeViolations(page);
    await expectNoAxeViolations(page, ["best-practice"]);
    await expectTouchTargets(page);
    await expectTextSizes(page);
    await expectNoSidewaysScroll(page);
    await shot(page, `company-${name}`);
  });

test("a normal month: one sentence, six bars with this week last, Quality held, quiet rows", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("heading", { level: 1, name: "The team needed you 1.6 times per thing it shipped." })).toBeVisible();
  await expect(page.locator(".cx-sub")).toHaveText("Down from 2.4 the four weeks before.");
  const fig = page.getByRole("img", { name: "Six weeks, falling from 2.9 to 1.6." });
  await expect(fig.locator(".nb-bar")).toHaveCount(6);
  await expect(fig.locator(".nb-bar--now")).toHaveText("1.6");
  await expect(page.locator(".nb-held")).toHaveText("Quality held");
  await expect(page.locator(".cx-card")).toHaveCount(0);
  const rows = page.getByRole("navigation", { name: "More" }).getByRole("link");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(2)).toContainText("Your week7 shipped");
  await expect(rows.nth(2)).toHaveAttribute("href", "#week");
  await expect(rows.nth(0)).toContainText("CultureLearning, Results");
  await expect(rows.nth(0)).toHaveAttribute("href", "#culture");
  await expect(rows.nth(1)).toHaveAttribute("href", "/team.html");
  await expect(rows.nth(1).getByRole("img", { name: "Duuni, Feeni, Formi, Kooti" })).toBeVisible();
  // The count lands on this month's number.
  await expect(page.locator(".nb-count")).toHaveText("1.6");
});

test("a tripped guard: one card under the answer, one button, dismissed with the X for this week", async ({ page }) => {
  const f = await open(page, { overview: TRIPPED, styles: ["learning"], puts: [] });
  const card = page.getByRole("article", { name: "But 4 of 10 hand-ins came back." });
  await expect(card).toBeVisible();
  await expect(card).toContainText("Fewer asks only helps if the work holds. The four weeks before: 1 of 9.");
  await expect(card.getByRole("link")).toHaveCount(1);
  await expect(card.getByRole("link", { name: "Who's next?" })).toHaveAttribute("href", "/hire.html");
  await expect(page.locator(".nb-held")).toHaveCount(0);
  await card.getByRole("button", { name: "Dismiss" }).click();
  await expect(card).toHaveCount(0);
  expect(f.puts).toEqual([["/api/company/noticed", { key: "sent_back:2026-11-30" }]]);
  await expect(page.getByRole("status").filter({ hasText: "Dismissed for this week." })).toBeAttached();
});

test("the card slides in the first time only; with reduced motion everything is still", async ({ page }) => {
  await open(page, { overview: TRIPPED, styles: [], puts: [] });
  await expect(page.locator(".cx-card")).toHaveClass(/cx-card--arrive/);
  await page.reload();
  await page.locator("main h1").waitFor();
  await expect(page.locator(".cx-card")).not.toHaveClass(/cx-card--arrive/);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator("main h1").waitFor();
  await expect(page.locator(".cx-card")).not.toHaveClass(/cx-card--arrive/);
  await expect(page.locator(".nb-count")).toHaveText("1.4");
  await expect(page.locator(".nb-bar").first()).toHaveClass(/nb-bar--still/);
});

test("day one: the numbers start after 3 shipped tasks; Duuni on the first; pick your culture meanwhile", async ({ page }) => {
  await open(page, { overview: DAY_ONE, styles: [], puts: [] });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your numbers start after 3 shipped tasks.");
  await expect(page.locator(".cx-sub")).toHaveText("Duuni is on the first one.");
  await expect(page.getByRole("img", { name: "0 of 3 shipped" }).locator(".cx-mark")).toHaveCount(3);
  await expect(page.locator(".nb-bars, .nb-held")).toHaveCount(0);
  await page.getByRole("link", { name: "Pick your culture" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pick your culture.");
  await expect(page.getByRole("group", { name: /The eight culture styles/ })).toBeVisible();
});

test("an all-Explorer month: ideas ran past what shipped; Who's next?; the team row says 3 Explorers", async ({ page }) => {
  await open(page, { overview: EXPLORERS, styles: ["learning"], puts: [] });
  await expect(page.getByRole("heading", { level: 1, name: "The team needed you 4.3 times per thing it shipped." })).toBeVisible();
  await expect(page.locator(".cx-sub")).toHaveText("Up from 2.1 the four weeks before.");
  const card = page.getByRole("article", { name: "31 ideas, 3 shipped." });
  await expect(card).toContainText("All Explorers. Grey is the four weeks before: 13 ideas, 11 shipped.");
  await expect(card.getByRole("img", { name: /^Ideas: 31 now, 13/ })).toBeVisible();
  await expect(card.getByRole("link", { name: "Who's next?" })).toHaveAttribute("href", "/hire.html");
  await expect(page.getByRole("navigation", { name: "More" }).getByRole("link").nth(1)).toContainText("3 Explorers");
});

test("a load that fails says why, with Sign in or Try again", async ({ page }) => {
  await open(page, { styles: [], puts: [], status: 401 });
  await expect(page.getByRole("alert")).toHaveText("Sign in to see your company.");
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expectNoAxeViolations(page);
});

/** Faces that cover a style's name or each other on the Culture map (none, after settle). */
const overlaps = (page: Page) =>
  page.evaluate(() => {
    const box = (e: Element) => e.getBoundingClientRect();
    const hit = (a: DOMRect, b: DOMRect) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    const faces = [...document.querySelectorAll(".cu-face")];
    const labels = [...document.querySelectorAll(".cu-style")];
    const out: string[] = [];
    faces.forEach((f, i) => {
      labels.forEach((l) => hit(box(f), box(l)) && out.push(`face ${i} on ${l.textContent}`));
      faces.slice(i + 1).forEach((g, j) => hit(box(f), box(g)) && out.push(`face ${i} on face ${i + j + 1}`));
    });
    return out;
  });

test("Culture passes the Foundations rules", async ({ page }) => {
  await open(page, { styles: ["learning", "results"], puts: [] }, "#culture");
  await page.waitForTimeout(1300);
  await expectNoAxeViolations(page);
  await expectNoAxeViolations(page, ["best-practice"]);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
  await shot(page, "culture");
});

test("Culture: one sentence, the two styles ringed, each placed face gliding from the aim to where it acts", async ({ page }) => {
  await open(page, { styles: ["learning", "results"], puts: [] }, "#culture");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your team is spread out, nearest Results.");
  await expect(page.locator(".cx-sub")).toHaveText("You asked for Learning too.");
  const map = page.getByRole("img", { name: /^Culture map\. Your styles: Learning and Results\. Duuni acts nearest Authority\./ });
  await expect(map.locator(".cu-style--on")).toHaveText(["Learning", "Results"]);
  await expect(map.locator(".cu-style")).toHaveCount(8);
  // Four placed; Kooti, with 2 tasks, isn't.
  await expect(map.locator(".cu-face")).toHaveCount(4);
  const duuni = map.locator(".cu-face").first();
  await expect(map.and(page.locator("[data-settled]"))).toHaveCount(1);
  await expect.poll(() => duuni.evaluate((e) => parseFloat((e as HTMLElement).style.left))).toBeGreaterThan(28);
  await page.waitForTimeout(1300);
  expect(await overlaps(page)).toEqual([]);
  await page.getByRole("button", { name: "How is this measured?" }).click();
  await expect(page.locator(".cu-fold__box:not([hidden])")).toContainText("Kooti: 2 tasks in four weeks, too few to place.");
  await expect(page.locator(".cu-fold__box:not([hidden])")).toContainText("Duuni: 6 tasks. Asked another Weemuu in 2, planned in steps in 5.");
  await page.getByRole("button", { name: "About the eight styles" }).click();
  await expect(page.getByText(/Groysberg, Lee, Price and Cheng/)).toBeVisible();
});

test("Culture with reduced motion: the faces start in place", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, { styles: ["learning", "results"], puts: [] }, "#culture");
  await expect(page.locator(".cu-map[data-settled]")).toHaveCount(1);
  expect(await overlaps(page)).toEqual([]);
});

test("Culture: eight styles as ink dots with names; the saved ones pressed; at most two; saved with Make it our culture", async ({ page }) => {
  const f = await open(page, { styles: ["learning"], puts: [] }, "#culture");
  await page.getByRole("button", { name: "Change styles" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Change styles");
  const map = page.getByRole("group", { name: /The eight culture styles/ });
  await expect(map.getByRole("button")).toHaveText(["Learning", "Purpose", "Enjoyment", "Caring", "Results", "Order", "Authority", "Safety"]);
  await expect(map.getByRole("button", { name: "Learning" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".co-pair")).toHaveText("Just Learning: simple and clear.");
  const colours = await map.locator(".co-dot").evaluateAll((ds) => [...new Set(ds.map((d) => getComputedStyle(d).boxShadow.replace(/ inset.*$/, "")))]);
  expect(colours).toHaveLength(1);
  await map.getByRole("button", { name: "Purpose" }).click();
  await expect(page.locator(".co-pair")).toHaveText("Learning and Purpose sit side by side on the map: they work well together.");
  await map.getByRole("button", { name: "Safety" }).click();
  await expect(map.getByRole("button", { name: "Learning" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".co-pair")).toContainText("Purpose and Safety sit far apart on the map");
  await page.getByRole("button", { name: "Make it our culture" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Purpose and Safety lead now." })).toBeAttached();
  expect(f.puts).toEqual([["/api/company/culture", { styles: ["purpose", "safety"] }]]);
  // Back on the map, with the new styles ringed.
  await expect(page.locator(".cu-style--on")).toHaveText(["Purpose", "Safety"]);
  await expect(page.locator(".cx-sub")).toHaveText("You asked for Purpose and Safety.");
});

test("Culture: Change styles, then Cancel, puts the map back unchanged", async ({ page }) => {
  const f = await open(page, { styles: ["learning", "results"], puts: [] }, "#culture");
  await page.getByRole("button", { name: "Change styles" }).click();
  await page.getByRole("button", { name: "Order" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator(".cu-style--on")).toHaveText(["Learning", "Results"]);
  expect(f.puts).toEqual([]);
});

test("Culture: a refused save says why in plain words and keeps the pick", async ({ page }) => {
  await open(page, { styles: [], puts: [], refuse: 403 }, "#culture");
  await page.getByRole("button", { name: "Order" }).click();
  await page.getByRole("button", { name: "Make it our culture" }).click();
  await expect(page.getByRole("alert").first()).toHaveText("Only the owner changes the culture. Nothing changed.");
  await expect(page.locator("main")).not.toContainText("server words never shown");
  await expect(page.getByRole("button", { name: "Order" })).toHaveAttribute("aria-pressed", "true");
});

test("the nav shows Company to the owner, and never to a member", async ({ page }) => {
  await open(page);
  // On a phone Company is in More (more.html), which shows each role's rows as the sidebar does.
  const isPhone = page.viewportSize()!.width < 760;
  if (isPhone) await page.goto("/more.html");
  await expect(page.getByRole("link", { name: "Company" }).first()).toBeVisible();
  await page.unrouteAll();
  await open(page, { styles: [], puts: [], role: "member" });
  if (isPhone) await page.goto("/more.html");
  await expect(page.getByRole("link", { name: "Team" }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Company" })).toHaveCount(0);
});

test("Your week passes the Foundations rules", async ({ page }) => {
  await open(page, { styles: [], puts: [] }, "#week");
  await page.waitForTimeout(1300);
  await expectNoAxeViolations(page);
  await expectNoAxeViolations(page, ["best-practice"]);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
  await shot(page, "week");
});

test("Your week: shipped and needed in one sentence, one dot per ask per day, the open dot explained, Quality held", async ({ page }) => {
  await open(page, { styles: [], puts: [] }, "#week");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("7 things shipped. You were needed 11 times.");
  await expect(page.locator(".cx-sub")).toHaveText("24 to 30 November");
  const fig = page.getByRole("img", { name: /^Asks per day: Tuesday 3; / });
  await expect(fig.locator(".wk-dot")).toHaveCount(11);
  await expect(fig.locator(".wk-dot--out")).toHaveCount(1);
  await expect(fig.locator(".wk-letter")).toHaveText(["T", "W", "T", "F", "S", "S", "M"]);
  await expect(page.locator(".wk-line")).toHaveText("The open dot: Sunday. It could have waited.");
  await expect(page.locator(".nb-held")).toHaveText("Quality held");
  await page.getByRole("button", { name: /What shipped/ }).click();
  await expect(page.getByRole("link", { name: "PHS-40" })).toHaveAttribute("href", "/n.html?PHS-40");
});

test("Your week: a tripped guard is one suggestion instead of Quality held", async ({ page }) => {
  await open(page, { week: { ...WEEK, guard: { guard: "sent_back", now: { n: 4, of: 10 }, before: { n: 1, of: 9 } } }, styles: [], puts: [] }, "#week");
  await expect(page.locator(".wk-guard")).toContainText("4 of 10 hand-ins came back this month.");
  await expect(page.locator(".wk-guard").getByRole("link", { name: "Who's next?" })).toBeVisible();
  await expect(page.locator(".nb-held")).toHaveCount(0);
});

test("Your week: the owner's hours and zone are saved together; the Monday message switches off", async ({ page }) => {
  const f = await open(page, { styles: [], puts: [] }, "#week");
  await page.getByRole("button", { name: /Your hours/ }).click();
  await page.locator("#wk-start").selectOption("7");
  await page.locator("#wk-end").selectOption("15");
  await page.getByRole("button", { name: "Save your hours" }).click();
  await expect(page.locator("#week-hours .cx-row__value")).toHaveText("Mon–Fri 07–15");
  expect(f.puts[0]).toEqual(["/api/company/settings", { hours: { start: 7, end: 15 }, timeZone: "Europe/Oslo" }]);
  const sw = page.getByRole("switch", { name: "Monday on Telegram" });
  await expect(sw).toHaveAttribute("aria-checked", "true");
  await sw.click();
  await expect(sw).toHaveAttribute("aria-checked", "false");
  expect(f.puts[1]).toEqual(["/api/company/settings", { weekTelegram: false }]);
});

test("Your hours opens from the after-hours suggestion", async ({ page }) => {
  await open(page, { week: { ...WEEK, guard: { guard: "after_hours", now: { n: 5, of: 10 }, before: { n: 0, of: 10 } } }, styles: [], puts: [] }, "#week");
  await page.getByRole("link", { name: "Set your hours" }).click();
  await expect(page.getByRole("button", { name: /Your hours/ })).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#wk-zone")).toHaveValue("Europe/Oslo");
});

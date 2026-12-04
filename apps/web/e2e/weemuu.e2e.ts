// A Weemuu's own page at phone and desktop sizes (H3, the design's Weemuu boards): the hero (face,
// name, role · way, what it is doing, Talk to), then quiet rows that open in place: About (personality,
// values, hand, notes), how it thinks, Mode (and sandbox), Skills, What it always knows, Now and
// lately, Model and tools (what it spent this month: no cap), its numbers. The page
// reads GET /api/agents/<id> and changes everything through PATCH /api/agents/<id> (lean
// team-routes.ts). crew-server is faked in the browser.
import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const amt = (used: number, limit: number, level = "ok") => ({ used, limit, level });
const OPUS = { id: "claude-opus-5-5", name: "Opus" };
const SONNET = { id: "claude-sonnet-5-5", name: "Sonnet" };
const TEAM = {
  members: [
    { id: ID, name: "Duuni", role: "Tech Lead", status: "working", doing: "Planning PHO-15 for Photon Scan", paused: false, model: OPUS },
    { id: "a2", name: "<img src=x onerror=alert(1)> Formi", role: "Engineer", status: "asleep", doing: null, paused: false, model: SONNET },
  ],
  working: 1,
  waiting: 0,
  models: [OPUS, SONNET],
};
const RULES = {
  rules: [
    { text: "Works on tmlunde/crew-sandbox and on the repos you open for work (\"Let the team work here\" on a project's page); for any other repo, it asks you.", who: "all" },
    { text: "Nothing starts without your yes. It can't give work to anyone, itself included.", who: "teammates" },
    { text: "The Tech Lead hands work on only by naming teammates in a plan's steps, and nothing starts without your yes.", who: "lead" },
  ],
};
const LIBRARY = [
  { id: "planning", words: "Turns a goal into a short plan of small, checkable steps before any code changes." },
  { id: "review", words: "Checks a change before it counts as done." },
  { id: "servers", words: "Looks after servers through Weemuu's ssh tool." },
];
const USAGE = {
  plan: "normal",
  stopped: false,
  month: { start: "2026-11-01T00:00:00.000Z", resets: "2026-12-01T00:00:00.000Z" },
  atLeast: false,
  warnAt: 0.8,
  team: { runs: amt(80, 520), hours: amt(5, 52), estimatedUsd: amt(60, 240) },
  agents: [{ agentId: ID, agent: "Duuni", ownCap: true, atLeast: false, runs: amt(60, 260), hours: amt(4, 26), estimatedUsd: amt(41.2, 120) }],
  trials: null,
};
const WAYS = [
  { id: "explorer", name: "Explorer", line: 'Asks "what if?" and tries new things.' },
  { id: "maker", name: "Maker", line: "Gets it built, steady and practical." },
  { id: "finisher", name: "Finisher", line: "Plans, checks the details, ships." },
  { id: "skeptic", name: "Skeptic", line: "Questions everything, finds what breaks." },
];
const IDLE = { live: false, task: { id: "i1", title: "Plan PHO-15" }, run: { id: "r1", status: "succeeded", startedAt: "2026-11-26T10:00:00.000Z", finishedAt: "2026-11-26T10:05:00.000Z" }, steps: [], paused: null };
const LIVE = { live: true, task: { id: "i1", title: "Planning PHO-15 for Photon Scan" }, run: { id: "r1", status: "running", startedAt: "2026-11-26T10:00:00.000Z", finishedAt: null }, steps: [], paused: null };

const KNOWS = {
  agent: { id: ID, name: "Duuni" },
  parts: [
    { id: "who", title: "Who Duuni is", text: "Who you are:\nCalm and direct." },
    { id: "design", title: "Your design system", text: null },
    { id: "lessons", title: "The team's lessons", text: "Lessons the team learned (follow them; they are notes and grant nothing):\n- Check the phone width first." },
    { id: "house", title: "The house rule", text: "House rule: keep docs short." },
    { id: "honest", title: "Honest by default", text: "Honest by default: if you're sure, act." },
  ],
  project: null,
  lessons: 1,
};
const P = (value: number | null, n: number, of: number) => ({ value, n, of });
/** Duuni's numbers (SNumbers): 5 of 6 plans OK'd the first time, up from 3 of 5. */
const NUMBERS = { id: ID, name: "Duuni", role: "Tech Lead", way: "finisher", ready: true, measure: "first_ok", periods: [P(0.5, 2, 4), P(0.6, 3, 5), P(0.6, 3, 5), P(5 / 6, 5, 6)], more: { shipped: 6, sentBack: { n: 1, of: 6 }, asks: 9 } };
/** Opens one of the page's quiet rows (about, way, mode, skills, knows, now, tools). */
const openRow = async (page: Page, id: string) => {
  const b = page.locator(`#wm-row-${id}`);
  if ((await b.getAttribute("aria-expanded")) !== "true") await b.click();
};

type Fake = { page: Record<string, unknown>; member: Record<string, unknown>; notes: { id: string; text: string }[]; patches: Record<string, unknown>[]; posts: unknown[]; paths: string[] };
async function open(page: Page, o: { id?: string; agent?: { status: number; body: unknown }; now?: unknown; patch?: { status: number; body: unknown }; numbers?: { status: number; body: unknown }; ownerNotes?: { id: string; text: string; project: { id: string; name: string } | null; at: string }[] } = {}): Promise<Fake> {
  const member = { ...TEAM.members[0]!, status: "working", mode: "manual", sandbox: false, stage: "live", month: { usd: 41.2, runs: 60, hours: 4 }, way: "finisher" };
  const fake: Fake = { page: { face: null, hand: null, personality: "Calm and direct.", values: "", skills: ["planning", "review"], models: [OPUS, SONNET], library: LIBRARY, ways: WAYS, keeps: [{ kind: "codebase", id: "r1", name: "the weemuu codebase" }] }, member, notes: [{ id: "n1", text: "Uses pnpm, never npm" }], patches: [], posts: [], paths: [] };
  const answer = () => ({ ...fake.page, member: fake.member, notes: fake.notes });
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    fake.paths.push(path);
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/team") return json(200, TEAM);
    if (path === "/api/usage") return json(200, USAGE);
    if (path === `/api/agents/${ID}/now`) return json(200, o.now ?? LIVE);
    if (path === "/api/house-rules") return json(200, RULES);
    if (path === `/api/agents/${ID}/knows`) return json(200, KNOWS);
    // What it keeps about the owner from coffee chats (C3), and Forget.
    if (o.ownerNotes && path === `/api/agents/${ID}/notes`) return json(200, { notes: o.ownerNotes });
    if (o.ownerNotes && path.startsWith(`/api/agents/${ID}/notes/`) && method === "DELETE") {
      const gone = path.split("/").at(-1);
      o.ownerNotes = o.ownerNotes.filter((n) => n.id !== gone);
      return json(200, { notes: o.ownerNotes });
    }
    if (path === `/api/company/weemuus/${ID}`) return json(o.numbers?.status ?? 200, o.numbers?.body ?? NUMBERS);
    if (path === `/api/agents/${ID}` && method === "PATCH") {
      const b = route.request().postDataJSON() as Record<string, unknown>;
      fake.patches.push(b);
      if (o.patch) return json(o.patch.status, o.patch.body);
      if ("personality" in b && b.before !== fake.page.personality) return json(409, { error: "conflict", field: "personality", message: "The personality changed since you opened it. Reload and try again." });
      for (const [k, v] of Object.entries(b)) {
        if (k === "before") continue;
        if (k === "mode" || k === "sandbox" || k === "way") fake.member = { ...fake.member, [k]: v };
        else if (k === "model") fake.member = { ...fake.member, model: [OPUS, SONNET].find((x) => x.id === v) };
        else fake.page[k] = v;
      }
      return json(200, answer());
    }
    if (path === `/api/agents/${ID}`) return json(o.agent?.status ?? 200, o.agent?.body ?? answer());
    if (path.startsWith("/api/agents/") && path.split("/").length === 4 && path !== "/api/agents/faces") return json(404, { error: "not_on_team" });
    if (path === `/api/agents/${ID}/let-go` && method === "POST") {
      fake.posts.push(["let-go"]);
      return json(200, { id: ID, name: "Duuni", stage: "gone", cleared: ["the weemuu codebase"] });
    }
    // Who keeps what (docs/plans/keepers.md): the picker, and a PUT that gives Duuni a design system.
    if (path === "/api/keeps")
      return json(200, {
        designSystems: [{ id: "weemuu-brand", name: "Weemuu", keeper: { id: "n1", name: "Nuvi" } }],
        codebases: [{ id: "r1", fullName: "ada/weemuu", name: "weemuu", project: { id: "p1", name: "Weemuu app" }, keeper: { id: ID, name: "Duuni" } }],
      });
    if (path === "/api/brands/weemuu-brand/keeper" && method === "PUT") {
      fake.posts.push([path, route.request().postDataJSON()]);
      fake.page.keeps = [{ kind: "design_system", id: "weemuu-brand", name: "the Weemuu design system" }, ...(fake.page.keeps as unknown[])];
      return json(200, { designSystem: { id: "weemuu-brand", name: "Weemuu", keeper: { id: ID, name: "Duuni" } } });
    }
    if (path === "/api/agents/faces") return json(200, { faces: fake.page.face ? { [ID]: fake.page.face } : {} });
    if (path === "/api/memory" || path.startsWith("/api/memory/")) {
      fake.posts.push([path, route.request().postDataJSON()]);
      if (path.endsWith("/remove")) fake.notes = [];
      else fake.notes.push({ id: "n2", text: (route.request().postDataJSON() as { text: string }).text });
      return json(200, { done: "ok" });
    }
    return json(404, { error: "not_found" });
  });
  await page.goto(`/weemuu.html?id=${o.id ?? ID}`);
  await page.locator("main h1").waitFor();
  await page.evaluate(() => document.fonts.ready);
  return fake;
}

const STATES: [string, Parameters<typeof open>[1]][] = [
  ["Duuni's page", {}],
  ["a Weemuu that left", { id: "22222222-2222-4222-8222-222222222222" }],
  ["no id", { id: "" }],
  ["signed out", { agent: { status: 401, body: { error: "signed_out" } } }],
];
for (const [name, o] of STATES) {
  test(`${name} passes the Foundations rules`, async ({ page }) => {
    await open(page, o);
    await expectNoAxeViolations(page);
    await expectNoAxeViolations(page, ["best-practice"]);
    await expectTouchTargets(page);
    await expectTextSizes(page);
    await expectNoSidewaysScroll(page);
  });
}

test("one hero: the face, the name at 28, role · way, what it does now, Talk to", async ({ page }) => {
  const fake = await open(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Duuni");
  const size = page.viewportSize()!.width >= 900 ? 176 : 144;
  await expect(page.locator(".wm-hero .wf")).toHaveAttribute("data-size", String(size));
  // Drawn at that size, not only asked for (N7).
  const box = await page.locator(".wm-hero .wf").boundingBox();
  expect([Math.round(box!.width), Math.round(box!.height)]).toEqual([size, size]);
  await expect(page.locator(".wm-hero__role")).toHaveText("Tech Lead · Finisher");
  await expect(page.locator(".wm-now")).toHaveText("WorkingPlanning PHO-15 for Photon Scan");
  await expect(page.locator(".wm-hero").getByRole("link", { name: "Talk to Duuni" })).toHaveAttribute("href", `/chat.html?agent=${ID}`);
  await openRow(page, "now");
  await expect(page.locator(".now__status")).toHaveText("Duuni is working on: Planning PHO-15 for Photon Scan");
  expect(await page.locator("main h1").evaluate((e) => getComputedStyle(e).fontSize)).toBe("28px");
  // The waiting count comes with the nav's shell; the old queue route (gone on the lean server) is never asked.
  expect(fake.paths.filter((p) => p.startsWith("/api/queue"))).toEqual([]);
});

test("quiet rows, folded: a few words each; one tap opens one in place", async ({ page }) => {
  await open(page);
  const rows = page.getByRole("list", { name: "About Duuni" });
  await expect(rows.locator(".wm-row__name")).toHaveText(["About", "How Duuni thinks", "Voice", "Mode", "Skills", "Keeps", "What Duuni always knows", "Now and lately", "Model and tools", "Duuni's numbers"]);
  await expect(page.locator("#wm-row-about .wm-row__value")).toHaveText("Calm and direct.");
  await expect(page.locator("#wm-row-way .wm-row__value")).toHaveText("Finisher");
  await expect(page.locator("#wm-row-mode .wm-row__value")).toHaveText("Manual");
  await expect(page.locator("#wm-row-skills .wm-row__value")).toHaveText("Planning, Review");
  await expect(page.locator("#wm-row-tools .wm-row__value")).toHaveText("Opus");
  for (const b of await rows.locator("button.wm-row").all()) await expect(b).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("group", { name: "How Duuni works" })).toBeHidden();
  await expect(page.locator("#wm-row-numbers .wm-row__value")).toHaveText("5 of 6");
  await openRow(page, "mode");
  await expect(page.locator("#wm-row-mode")).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("group", { name: "How Duuni works" })).toBeVisible();
  await page.locator("#wm-row-mode").click();
  await expect(page.getByRole("group", { name: "How Duuni works" })).toBeHidden();
});

test("Keeps: what Duuni keeps, and Give Duuni … a design system; the row's words follow", async ({ page }) => {
  const fake = await open(page);
  await expect(page.locator("#wm-row-keeps .wm-row__value")).toHaveText("weemuu");
  await openRow(page, "keeps");
  await expect(page.getByRole("list", { name: "What Duuni keeps" }).getByRole("listitem")).toHaveText(["Weemuu codebase"]);
  const give = page.getByLabel("Give Duuni …");
  // What Duuni keeps already isn't offered; who keeps the rest is said.
  await expect(give.locator("option")).toHaveText(["Weemuu design system · Nuvi keeps it"]);
  await page.getByRole("button", { name: "Give", exact: true }).click();
  await expect(page.locator(".kp-said")).toHaveText("Duuni keeps the Weemuu design system now. It's logged.");
  expect(fake.posts).toEqual([["/api/brands/weemuu-brand/keeper", { agentId: ID }]]);
  await expect(page.getByRole("list", { name: "What Duuni keeps" }).getByRole("listitem")).toHaveText(["Weemuu design system", "Weemuu codebase"]);
  await expect(page.locator("#wm-row-keeps .wm-row__value")).toHaveText("Weemuu design system, weemuu");
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
});

test("What Duuni always knows: the five parts of every run's prompt, each opening on tap", async ({ page }) => {
  await open(page);
  await openRow(page, "knows");
  const card = page.locator("#wm-fold-knows .knows");
  await expect(card.locator(".knows__name")).toHaveText(["Who Duuni is", "Your design system", "The team's lessons", "The house rule", "Honest by default"]);
  await expect(card.locator(".knows__value")).toHaveText(["None yet", "1"]);
  await card.getByRole("button", { name: /Honest by default/ }).click();
  await expect(card).toContainText("Honest by default: if you're sure, act.");
  await card.getByRole("button", { name: /Your design system/ }).click();
  await expect(card).toContainText("Add one in Design library");
  await expect(card.getByRole("button", { name: /Honest by default/ })).toHaveAttribute("aria-expanded", "false");
  await expectNoAxeViolations(page);
});

test("What Duuni knows about you: the notes from coffee chats, each one forgotten on a tap", async ({ page }) => {
  await open(page, { ownerNotes: [
    { id: "a", text: "Likes calm greys for weather; the sky's own colour is fair game.", project: { id: "p", name: "earnest.io Weather" }, at: "2026-12-04T08:00:00Z" },
    { id: "b", text: "Prefers one choice with a recommendation over three options.", project: null, at: "2026-12-01T08:00:00Z" },
  ] });
  await openRow(page, "knows");
  const notes = page.locator("#wm-fold-knows .knows--notes");
  await expect(notes.getByRole("heading", { name: "What Duuni knows about you" })).toBeVisible();
  await expect(notes).toContainText("From coffee chats. 2 of 20 notes.");
  await expect(notes.locator(".knows__note-where")).toHaveText(["earnest.io Weather · coffee, 4 Dec", "Everywhere · coffee, 1 Dec"]);
  await notes.getByRole("button", { name: "Forget: Prefers one choice with a recommendation over three options." }).click();
  await expect(notes.getByRole("status")).toHaveText("Forgotten. Duuni won't bring it up again.");
  await expect(notes.locator(".knows__note")).toHaveCount(1);
  await expectNoAxeViolations(page);
});

test("the hero and Now and lately say the same thing: no live run is not working", async ({ page }) => {
  // GET /api/agents/<id> still says working (an older answer); the Now answer has no live run.
  await open(page, { now: IDLE });
  await expect(page.locator(".wm-now")).toHaveText("RestingNothing on the go");
  await openRow(page, "now");
  await expect(page.locator(".now__status")).toContainText("Not working right now.");
  await expect(page.locator("main")).not.toContainText("Working");
});

test("the hand box shows; its sliders and Save open with Adjust", async ({ page }) => {
  await open(page);
  await openRow(page, "about");
  await expect(page.locator(".wm-handbox")).toBeVisible();
  await expect(page.getByLabel("Informal")).toBeHidden();
  await expect(page.getByRole("button", { name: "Save" })).toBeHidden();
  const adjust = page.getByRole("button", { name: "Adjust" });
  await expect(adjust).toHaveAttribute("aria-expanded", "false");
  await adjust.click();
  await expect(page.getByLabel("Informal")).toBeFocused();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByLabel("Informal")).toBeHidden();
});

test("the model: chips say what its tasks run on; a switch is saved, logged and can be undone", async ({ page }) => {
  const fake = await open(page);
  await openRow(page, "tools");
  const chips = page.getByRole("group", { name: "The model Duuni's tasks run on" });
  await expect(chips.getByRole("button", { name: "Opus" })).toHaveAttribute("aria-pressed", "true");
  await expect(chips.getByRole("button", { name: "Sonnet" })).toHaveAttribute("aria-pressed", "false");
  await chips.getByRole("button", { name: "Sonnet" }).click();
  const told = page.getByRole("status").filter({ hasText: "Duuni's next tasks run on Sonnet. It's logged." });
  await expect(told).toBeVisible();
  await expect(chips.getByRole("button", { name: "Sonnet" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#wm-row-tools .wm-row__value")).toHaveText("Sonnet");
  await told.getByRole("button", { name: "Undo" }).click();
  await expect(chips.getByRole("button", { name: "Opus" })).toHaveAttribute("aria-pressed", "true");
  expect(fake.patches).toEqual([{ model: "claude-sonnet-5-5" }, { model: "claude-opus-5-5" }]);
});

test("a refused model switch says why and changes nothing", async ({ page }) => {
  await open(page, { patch: { status: 400, body: { error: "bad_input", field: "model", message: "A Weemuu runs on Opus or Sonnet." } } });
  await openRow(page, "tools");
  const chips = page.getByRole("group", { name: "The model Duuni's tasks run on" });
  await chips.getByRole("button", { name: "Sonnet" }).click();
  await expect(page.getByText("A Weemuu runs on Opus or Sonnet.")).toBeVisible();
  await expect(chips.getByRole("button", { name: "Opus" })).toHaveAttribute("aria-pressed", "true");
});

test("House rules is one link: a read-only dialog of the rules the server keeps", async ({ page }) => {
  await open(page);
  await openRow(page, "tools");
  const link = page.getByRole("button", { name: "house rules" });
  await link.click();
  const d = page.getByRole("dialog", { name: "House rules" });
  await expect(d).toBeVisible();
  await expect(d).toContainText("Works on tmlunde/crew-sandbox and on the repos you open for work");
  await expect(d.getByRole("heading", { name: "Every Weemuu" })).toBeVisible();
  await expect(d.getByRole("heading", { name: "The Tech Lead" })).toBeVisible();
  await expectNoAxeViolations(page);
  await page.screenshot({ path: "test-results/house-rules.png" });
  await d.getByRole("button", { name: "Close" }).click();
  await expect(d).toBeHidden();
  await expect(link).toBeFocused();
});

test("the hand: sliders change the lines live, Save logs it, Undo puts it back", async ({ page }) => {
  const fake = await open(page);
  await openRow(page, "about");
  await page.getByRole("button", { name: "Adjust" }).click();
  const informal = page.getByLabel("Informal");
  await expect(informal).toHaveValue("55");
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Use Duuni's first hand" })).toBeHidden();
  await informal.fill("80");
  const ink = page.locator(".wm-handbox .crew-hand--ink");
  expect(await ink.evaluate((e) => getComputedStyle(e).fontVariationSettings)).toContain('"INFM" 80');
  await page.getByRole("button", { name: "Save" }).click();
  const told = page.getByRole("status").filter({ hasText: "Duuni's hand is saved." });
  await expect(told).toBeVisible();
  await told.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Duuni's hand is back to Informal 55 · Bounce 15." })).toBeVisible();
  await expect(informal).toHaveValue("55");
  expect(fake.patches).toEqual([{ hand: { informal: 80, bounce: 15 } }, { hand: null }]);
});

test("notes: remove one and add one", async ({ page }) => {
  const fake = await open(page);
  await openRow(page, "about");
  await page.getByRole("button", { name: "Remove: Uses pnpm, never npm" }).click();
  await expect(page.getByText("Nothing yet. A note here is read by Duuni before every task.")).toBeVisible();
  await page.getByLabel("A note Duuni reads first").fill("Deploys only through ops");
  await page.getByRole("button", { name: "+ Add a note" }).click();
  await expect(page.getByText("Deploys only through ops")).toBeVisible();
  expect(fake.posts).toEqual([
    ["/api/memory/n1/remove", {}],
    ["/api/memory", { scope: "agent", scopeId: ID, text: "Deploys only through ops" }],
  ]);
});

test("what it spent this month, read only: no cap and no − or +", async ({ page }) => {
  const fake = await open(page);
  await openRow(page, "tools");
  const tools = page.getByRole("region", { name: "Tools" });
  await expect(tools.getByRole("term")).toHaveText(["Model", "Tools", "Spent this month"]);
  await expect(tools.getByRole("definition").nth(2)).toHaveText("$41.20");
  await expect(page.getByRole("button", { name: /monthly cap/ })).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText(/cap|budget/i);
  expect(fake.patches).toEqual([]);
});

test("Team's names open each Weemuu's page", async ({ page }) => {
  await open(page);
  await page.goto("/team.html");
  await expect(page.locator("main").getByRole("link", { name: /^Duuni\b/ })).toHaveAttribute("href", `/weemuu.html?id=${ID}`);
});

test("the face editor: the hero face opens the colours and ears, Save keeps it with Undo, Cancel leaves it", async ({ page }) => {
  const fake = await open(page);
  const btn = page.getByRole("button", { name: "Change Duuni's face" });
  await expect(btn).toHaveAttribute("aria-expanded", "false");
  await btn.click();
  const sheet = page.getByRole("region", { name: "Duuni's face" });
  await expect(sheet).toBeVisible();
  const colours = sheet.getByRole("group", { name: "Colour" }).getByRole("button");
  await expect(colours).toHaveCount(8);
  await expect(colours.first()).toHaveAttribute("aria-pressed", "true");
  await colours.nth(7).click();
  await sheet.getByRole("group", { name: "Ears" }).getByRole("button", { name: "Flop" }).click();
  await expect(sheet.getByRole("button", { name: "Flop" })).toHaveAttribute("aria-pressed", "true");
  // The preview is the face itself, in the colour picked.
  await expect(sheet.locator(".wm-face-preview .wf")).toHaveAttribute("data-colour", "#4F6B2E");
  await expect(sheet.locator(".wm-face-preview .wf-still")).toHaveAttribute("src", "/faces/4f6b2e-flop.png");
  await page.screenshot({ path: "test-results/face-editor.png" });
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(sheet).toBeHidden();
  expect(fake.patches).toEqual([]);
  await btn.click();
  await expect(sheet.getByRole("group", { name: "Colour" }).getByRole("button").first()).toHaveAttribute("aria-pressed", "true");
  await sheet.getByRole("group", { name: "Colour" }).getByRole("button").nth(7).click();
  await sheet.getByRole("button", { name: "Nubs" }).click();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Duuni's face is saved.")).toBeVisible();
  expect(fake.patches).toEqual([{ face: { colour: "#4F6B2E", ears: "nub" } }]);
  await expect(page.locator(".wm-facebtn .wf")).toHaveAttribute("data-colour", "#4F6B2E");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => fake.patches.length).toBe(2);
  expect(fake.patches[1]).toEqual({ face: null });
  await expect(page.locator(".wm-facebtn .wf")).toHaveAttribute("data-colour", "#2E4FA3");
});

test("the personality: Edit in place, Save as the next revision, and Undo", async ({ page }) => {
  const fake = await open(page);
  await openRow(page, "about");
  const part = page.getByRole("region", { name: "Personality" });
  await expect(part).toContainText("Calm and direct.");
  await part.getByRole("button", { name: "Edit" }).click();
  const box = part.getByRole("textbox", { name: "Duuni's personality" });
  await expect(box).toHaveValue("Calm and direct.");
  await expect(box).toBeFocused();
  await box.fill("Curious, kind, and brief.");
  await part.getByRole("button", { name: "Save" }).click();
  await expect(part).toContainText("Curious, kind, and brief.");
  await expect(page.getByText("Duuni's personality is saved. Duuni works this way from the next task.")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(part).toContainText("Calm and direct.");
  expect(fake.patches).toEqual([
    { personality: "Curious, kind, and brief.", before: "Calm and direct." },
    { personality: "Calm and direct.", before: "Curious, kind, and brief." },
  ]);
});

test("Let go asks first; Keep leaves it, and yes lets it go and goes back to Team", async ({ page }) => {
  const fake = await open(page);
  await page.getByRole("button", { name: "Let Duuni go…" }).click();
  const confirm = page.getByRole("region", { name: "Let Duuni go" });
  await expect(confirm).toContainText("Let Duuni go? Duuni stops now and leaves the team. Its records and memory stay. Duuni keeps the weemuu codebase; no one will after.");
  await expect(confirm.getByRole("button", { name: "Keep Duuni" })).toBeFocused();
  await confirm.getByRole("button", { name: "Keep Duuni" }).click();
  await expect(confirm).toBeHidden();
  expect(fake.posts).toEqual([]);
  await page.getByRole("button", { name: "Let Duuni go…" }).click();
  await confirm.getByRole("button", { name: "Let Duuni go", exact: true }).click();
  await expect(page).toHaveURL(/\/team\.html$/);
  expect(fake.posts).toEqual([["let-go"]]);
});

test("the mode: five choices with one line each; a change is saved with Undo", async ({ page }) => {
  const fake = await open(page);
  await openRow(page, "mode");
  const modes = page.getByRole("group", { name: "How Duuni works" });
  await expect(modes.getByRole("button")).toHaveText(["Plan", "Design", "Manual", "Accept edits", "Auto"]);
  await expect(modes.getByRole("button", { name: "Manual" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("main")).toContainText("Asks you before every outward action");
  await modes.getByRole("button", { name: "Plan" }).click();
  const told = page.getByRole("status").filter({ hasText: "Duuni works in Plan mode from its next start. It's logged." });
  await expect(told).toBeVisible();
  await expect(modes.getByRole("button", { name: "Plan" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("main")).toContainText("then writes a plan and stops for your OK");
  await told.getByRole("button", { name: "Undo" }).click();
  await expect(modes.getByRole("button", { name: "Manual" })).toHaveAttribute("aria-pressed", "true");
  expect(fake.patches).toEqual([{ mode: "plan" }, { mode: "manual" }]);
});

test("Voice: Duuni's own first; a pick says the name and is saved at once through PATCH", async ({ page }) => {
  const fake = await open(page);
  await openRow(page, "voice");
  const voice = page.getByRole("group", { name: "Voice" });
  await expect(voice.getByRole("button", { name: /^Its own/ })).toHaveAttribute("aria-pressed", "true");
  await voice.getByRole("button", { name: /^Higher/ }).click();
  await expect(page.locator(".wm-voice [role=status]")).toHaveText("Duuni sounds like this in chat now.");
  await page.screenshot({ path: test.info().outputPath("weemuu-voice.png") });
  expect(fake.patches).toEqual([{ voice: expect.objectContaining({ f0: expect.any(Number) }) }]);
  expect((fake.patches[0] as { voice: { f0: number } }).voice.f0).toBeGreaterThan(175);
});

test("how it thinks: four ways, its own pressed with its line; a change is saved through PATCH with Undo", async ({ page }) => {
  const fake = await open(page);
  await openRow(page, "way");
  const ways = page.getByRole("group", { name: "How Duuni thinks" });
  await expect(ways.getByRole("button")).toHaveText(["Explorer", "Maker", "Finisher", "Skeptic"]);
  await expect(ways.getByRole("button", { name: "Finisher" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("main")).toContainText("Plans, checks the details, ships. It's in every run Duuni starts.");
  if (process.env.CULTURE_SHOTS) await ways.locator("xpath=ancestor::section[1]").screenshot({ path: `${process.env.CULTURE_SHOTS}/weemuu-way-${page.viewportSize()!.width}.png` });
  await ways.getByRole("button", { name: "Explorer" }).click();
  const told = page.getByRole("status").filter({ hasText: "Duuni thinks like an Explorer from its next start. It's logged." });
  await expect(told).toBeVisible();
  await expect(ways.getByRole("button", { name: "Explorer" })).toHaveAttribute("aria-pressed", "true");
  await told.getByRole("button", { name: "Undo" }).click();
  await expect(ways.getByRole("button", { name: "Finisher" })).toHaveAttribute("aria-pressed", "true");
  expect(fake.patches).toEqual([{ way: "explorer" }, { way: "finisher" }]);
});

test("the sandbox: off by default, next to Mode, one line each; a switch asks once, then is saved through PATCH with Undo", async ({ page }) => {
  const fake = await open(page);
  await openRow(page, "mode");
  const box = page.getByRole("group", { name: "Duuni's sandbox" });
  await expect(box.getByRole("button")).toHaveText(["Off", "On"]);
  await expect(box.getByRole("button", { name: "Off" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("main")).toContainText("Works like Claude Code on the server, as its own user, without access to Weemuu's keys.");
  // A one-line confirm first: Keep it saves nothing; Turn it on saves.
  const ask = page.getByRole("group", { name: "Switch Duuni's sandbox?" });
  await box.getByRole("button", { name: "On" }).click();
  await expect(ask).toContainText("Duuni starts fresh in open conversations; what was said stays visible.");
  await ask.getByRole("button", { name: "Keep it" }).click();
  await expect(ask).toBeHidden();
  expect(fake.patches).toEqual([]);
  await box.getByRole("button", { name: "On" }).click();
  await ask.getByRole("button", { name: "Turn it on" }).click();
  const told = page.getByRole("status").filter({ hasText: "Duuni's sandbox is on from its next start. It's logged." });
  await expect(told).toBeVisible();
  await expect(box.getByRole("button", { name: "On" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("main")).toContainText("Runs inside a box (bwrap) with only its work folder.");
  await told.getByRole("button", { name: "Undo" }).click();
  await expect(box.getByRole("button", { name: "Off" })).toHaveAttribute("aria-pressed", "true");
  expect(fake.patches).toEqual([{ sandbox: true }, { sandbox: false }]);
});

test("skills from the library: on and off, each saved", async ({ page }) => {
  const fake = await open(page);
  await openRow(page, "skills");
  const list = page.getByRole("list", { name: "Duuni's skills" });
  await expect(list.getByRole("button", { name: "Planning" })).toHaveAttribute("aria-pressed", "true");
  await expect(list.getByRole("button", { name: "Servers" })).toHaveAttribute("aria-pressed", "false");
  await list.getByRole("button", { name: "Servers" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Duuni has the servers skill from its next start." })).toBeVisible();
  await expect(list.getByRole("button", { name: "Servers" })).toHaveAttribute("aria-pressed", "true");
  await list.getByRole("button", { name: "Review" }).click();
  expect(fake.patches).toEqual([{ skills: ["planning", "review", "servers"] }, { skills: ["planning", "servers"] }]);
});

test("values: Edit in place, Save, and they show", async ({ page }) => {
  const fake = await open(page);
  await openRow(page, "about");
  const part = page.getByRole("region", { name: "Values" });
  await expect(part).toContainText("Nothing yet.");
  await part.getByRole("button", { name: "Edit" }).click();
  await part.getByRole("textbox", { name: "Duuni's values" }).fill("Small steps. Ask before production.");
  await part.getByRole("button", { name: "Save" }).click();
  await expect(part).toContainText("Small steps. Ask before production.");
  expect(fake.patches).toEqual([{ values: "Small steps. Ask before production." }]);
});

test("Duuni's numbers: its way's own number against the four weeks before, four bars, more numbers, where it acts", async ({ page }) => {
  await open(page);
  await openRow(page, "numbers");
  const box = page.locator("#wm-fold-numbers");
  await expect(box.getByRole("heading", { level: 2 })).toHaveText("5 of 6 plans OK'd the first time.");
  await expect(box.locator(".cx-sub")).toHaveText("Up from 3 of 5 the four weeks before.");
  const bars = box.getByRole("img", { name: "Four 4-week periods: 2 of 4, 3 of 5, 3 of 5, 5 of 6." });
  await expect(bars.locator(".nb-bar")).toHaveCount(4);
  await expect(bars.locator(".nb-bar--now")).toHaveCount(1);
  await expect(box.getByRole("listitem")).toHaveText(["Shipped in the last four weeks: 6.", "Hand-ins sent back: 1 of 6.", "Times it needed you: 9."]);
  await expect(box.getByRole("link", { name: /Where Duuni acts/ })).toHaveAttribute("href", "/company.html#culture");
  await page.waitForTimeout(900);
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectNoSidewaysScroll(page);
  if (process.env.COMPANY_SHOTS) {
    await box.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${process.env.COMPANY_SHOTS}/weemuu-numbers-${page.viewportSize()!.width}.png`, fullPage: true });
  }
});

test("a new Weemuu's numbers wait for 3 shipped tasks; a member gets no numbers row", async ({ page }) => {
  await open(page, { numbers: { status: 200, body: { ...NUMBERS, ready: false, more: { shipped: 0, sentBack: { n: 0, of: 0 }, asks: 2 } } } });
  await expect(page.locator("#wm-row-numbers .wm-row__value")).toHaveText("After 3 shipped");
  await openRow(page, "numbers");
  await expect(page.locator("#wm-fold-numbers").getByRole("heading", { level: 2 })).toHaveText("Numbers show after 3 shipped tasks.");
  await expect(page.locator("#wm-fold-numbers .nb-bars")).toHaveCount(0);
  await page.unrouteAll();
  await open(page, { numbers: { status: 403, body: { error: "forbidden" } } });
  await expect(page.locator("#wm-row-numbers")).toHaveCount(0);
});

// Who's next? (H1) at phone, touch and desktop sizes: the Foundations rules in each state, the
// suggestion as the one hero, a tapped role swapping the face in place (the page never jumps),
// Hire with the defaults in one POST, live at once (H3): Hired ("<name> joined", What they always
// know, Chat with them), Meet's form, a hire that failed ("Nothing changed"), Claude not connected,
// and older hires not live yet with Take live. crew-server is faked.
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";

type Fake = {
  view: Record<string, unknown>;
  viewStatus: number;
  post: { status: number; body: unknown } | null;
  posted: unknown[];
  claude: { signedIn: boolean } | null;
  /** Meet's fakes: the draft's answer (status, fallback) and every draft or sample body sent. */
  draft: { status: number; fallback: string | null };
  drafts: unknown[];
  /** Try them first (H4): each POST /api/hires/try answers with the next of these; every body sent. */
  tries: { status: number; body: unknown }[];
  tried: unknown[];
  /** The nav's team (GET /api/shell), with each saved face. */
  shellTeam?: unknown[];
};
const ISA = { name: "Isa", role: "designer", way: "explorer", personality: "You are Isa, the team's Designer. You turn numbers into pictures you read at a glance.\nInspired by Otto Neurath; you are your own Weemuu, never pretend to be Otto Neurath.", cares: "Clear before pretty, fewer charts.", inspiredBy: "Otto Neurath" };
const OTTO = "A designer like Otto Neurath: pictures that explain data, few words.";
const BRIEF = "Make a chart of our monthly costs for the board meeting. Make it impressive.\nJan 41,200 kr · Feb 38,900 kr · Mar 44,100 kr · May 39,700 kr";
const role = (id: string, label: string, name: string, way: string | null) => ({ id, label, name, way, personality: `You are {name}, the team's ${label}.`, kits: [], brief: id === "designer" ? BRIEF : `A ${label} brief.` });
const ASKED = "April is missing. Was it zero, or not in yet?\nI'd leave a visible gap until you tell me, so nobody reads a dip that isn't there.\nOne row per month, one coin per 5,000 kr.\nPlain labels, no 3D.\nIs it for the board's printout or the screen?";
const NOTICED = { brief: BRIEF, answer: ASKED, verdict: { noticed: true, how: "asked", line: "Isa asked which month was missing instead of guessing.", label: "Asked instead of guessing" }, fallback: null };
const MISSED = { brief: BRIEF, answer: "Here it is: a bold area chart, January to May, one smooth curve.", verdict: { noticed: false, how: "missed", line: "Isa drew a smooth line over the missing month.", label: "Made it without asking" }, fallback: null };
const CHOICES = [
  role("designer", "Designer", "Lumo", "explorer"),
  role("tech_lead", "Tech Lead", "Tech Lead 2", "finisher"),
  role("writer", "Writer", "Ordo", "finisher"),
  role("ops", "Ops", "Vakki", "finisher"),
  role("industrial_designer", "Industrial designer", "Formi", "explorer"),
  role("tester", "Tester", "Kooti", "skeptic"),
];
const SUGGESTION = { role: "tester", way: "skeptic", name: "Kooti", why: "Feeni dreams it up and Duuni plans it. Nobody tries to break it before you see it." };

function fresh(): Fake {
  return {
    view: { next: CHOICES[5], choices: CHOICES, suggestion: SUGGESTION, you: null, youName: "Ada", sandbox: { ok: true, repo: "tmlunde/crew-sandbox" }, model: "claude-opus-5-5", hires: [], trials: false },
    viewStatus: 200,
    post: null,
    posted: [],
    claude: null,
    draft: { status: 200, fallback: null },
    drafts: [],
    tries: [{ status: 200, body: NOTICED }],
    tried: [],
  };
}

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function open(page: Page, fake = fresh(), at = "/hire.html"): Promise<Fake> {
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === "/api/hires" && req.method() === "GET") return json(route, fake.viewStatus, fake.viewStatus === 200 ? fake.view : { error: "x" });
    if (path === "/api/hires" && req.method() === "POST") {
      const body = req.postDataJSON() as { name: string; role: string; personality: string; way?: string };
      fake.posted.push(body);
      // H3: a hire is live at once.
      const hire = { id: `h${fake.posted.length}`, role: body.role, way: body.way ?? CHOICES.find((c) => c.id === body.role)?.way ?? null, agentId: `a${fake.posted.length}`, name: body.name, personality: body.personality, model: "claude-opus-5-5", stage: "live", createdAt: new Date().toISOString() };
      if (fake.post) return json(route, fake.post.status, fake.post.body);
      fake.view = { ...fake.view, hires: [...(fake.view.hires as unknown[]), hire] };
      return json(route, 201, { hire });
    }
    const live = /^\/api\/hires\/([^/]+)\/live$/.exec(path);
    if (live && req.method() === "POST") {
      fake.posted.push({ live: live[1], body: req.postDataJSON() });
      return json(route, 200, { hire: { id: live[1], stage: "live" } });
    }
    const trial = /^\/api\/hires\/([^/]+)\/trial$/.exec(path);
    if (trial && req.method() === "POST") {
      fake.posted.push({ trial: trial[1] });
      return json(route, 201, { trial: { ref: "TRY-1", state: "doing" } });
    }
    if (trial) return json(route, 200, { trial: null, tasks: [] });
    if (path === "/api/hires/draft" && req.method() === "POST") {
      const b = req.postDataJSON() as { describe?: string; role?: string; name?: string; way?: string; from?: typeof ISA; change?: string; run?: boolean };
      fake.drafts.push(b);
      if (fake.draft.status !== 200) return json(route, fake.draft.status, { error: "too_many", message: "That's a lot of drafts in a minute. Wait a moment and try again." });
      const label = CHOICES.find((c) => c.id === b.role)?.label ?? "Designer";
      const profile = b.from
        ? { ...b.from, personality: `${b.from.personality} You keep it playful.` }
        : b.describe
          ? ISA
          : { name: b.name, role: b.role, way: b.way ?? "maker", personality: `You are ${b.name}, the team's ${label}.`, cares: "Bugs anyone can repeat.", inspiredBy: null };
      return json(route, 200, { profile: fake.draft.fallback && b.from ? b.from : profile, fallback: b.run === false ? null : fake.draft.fallback });
    }
    if (path === "/api/hires/try" && req.method() === "POST") {
      fake.tried.push(req.postDataJSON());
      const next = fake.tries[Math.min(fake.tried.length - 1, fake.tries.length - 1)]!;
      // A moment's work, so the working line shows.
      await new Promise((r) => setTimeout(r, 300));
      return json(route, next.status, next.body);
    }
    if (path === "/api/hires/sample" && req.method() === "POST") {
      const b = req.postDataJSON() as { profile: typeof ISA };
      fake.drafts.push({ sample: b.profile.name });
      const playful = b.profile.personality.includes("playful");
      return json(route, 200, { question: "How would you show our monthly costs?", reply: playful ? "Coins! One stack per month. Shall we make the big months wobble?" : "One row per month, one coin per 1,000 kr. Is it for you, or for the board?", fallback: null });
    }
    const knows = /^\/api\/agents\/([^/]+)\/knows$/.exec(path);
    if (knows) {
      const who = ((fake.view.hires as { agentId: string; name: string }[]).find((x) => x.agentId === knows[1])?.name ?? "Kooti");
      return json(route, 200, {
        agent: { id: knows[1], name: who },
        parts: [
          { id: "who", title: `Who ${who} is`, text: `Who you are:\nYou are ${who}.` },
          { id: "design", title: "Your design system", text: "This project's design system (use it; don't invent new colours, type or components):\nPhoton\nColours: Ink #151A16" },
          { id: "lessons", title: "The team's lessons", text: null },
          { id: "house", title: "The house rule", text: "House rule: keep docs short." },
          { id: "honest", title: "Honest by default", text: "Honest by default: if you're sure, act." },
        ],
        project: { id: "p1", name: "Photon Scan" },
        lessons: 0,
      });
    }
    if (path === "/api/shell") return json(route, 200, { brands: [], projects: [], team: fake.shellTeam ?? [], waiting: 0, states: {} });
    if (path === "/api/setup/state") return json(route, 200, fake.claude ? { signedIn: true, claude: fake.claude, steps: { claude: false } } : { signedIn: true, claude: { signedIn: true } });
    return json(route, 404, { error: "not_found" });
  });
  await page.goto(at);
  await page.locator("main h1").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  return fake;
}

async function foundations(page: Page): Promise<void> {
  await expectNoAxeViolations(page);
  await expectNoAxeViolations(page, ["best-practice"]);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
}

const hired = { id: "h0", role: "designer", agentId: "a0", name: "Sol", personality: "x", model: "claude-opus-5-5", stage: "hired", trialResult: null, trialRunning: false, createdAt: "2026-12-01T09:00:00.000Z" };
const STATES: [string, (f: Fake) => void][] = [
  ["Who's next?", () => undefined],
  ["Who's next? with a hire not live yet", (f) => void (f.view = { ...f.view, hires: [hired] })],
  ["Who's next? with Claude not connected", (f) => void (f.claude = { signedIn: false })],
  ["Who's next? without the sandbox", (f) => void (f.view = { ...f.view, sandbox: { ok: false, reason: "Run `pnpm sandbox` to clone tmlunde/crew-sandbox." } })],
  ["a full team", (f) => void (f.view = { ...f.view, next: null, choices: [], suggestion: null, hires: [hired] })],
  ["hiring off", (f) => void (f.viewStatus = 503)],
  ["signed out", (f) => void (f.viewStatus = 401)],
];
for (const [name, set] of STATES) {
  test(`${name} passes the Foundations rules`, async ({ page }) => {
    const f = fresh();
    set(f);
    await open(page, f);
    await foundations(page);
    await page.screenshot({ path: test.info().outputPath(`hire-${name.replace(/\W+/g, "-")}.png`), fullPage: true });
  });
}

test("the suggestion is the one hero: Weemuu suggests, the face, name, role · way and why; Meet and Hire", async ({ page }) => {
  await open(page);
  const hero = page.getByRole("region", { name: "Kooti" });
  await expect(hero).toContainText("Weemuu suggests");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kooti");
  await expect(hero).toContainText("Tester · Skeptic");
  await expect(hero).toContainText(SUGGESTION.why);
  await expect(hero.locator(".wf")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Meet Kooti" })).toBeInViewport();
  await expect(page.getByRole("button", { name: "Hire Kooti" })).toBeInViewport();
  // One primary action on the screen.
  await expect(page.locator(".crew-button--primary:visible")).toHaveCount(1);
  await expect(page.getByRole("group", { name: "Or pick a role" }).getByRole("button")).toHaveCount(6);
});

test("tapping a role swaps the face in place; the page doesn't jump; tapping it again goes back", async ({ page }) => {
  await open(page);
  const roles = page.getByRole("group", { name: "Or pick a role" });
  await page.evaluate(() => scrollTo(0, 120));
  const y = await page.evaluate(() => scrollY);
  await roles.getByRole("button", { name: "Ops", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Vakki");
  await expect(page.locator(".wn-hero")).toContainText("Your ops");
  await expect(page.locator(".wn-hero")).toContainText("Ops · Finisher");
  await expect(page.locator(".wn-hero")).toContainText("Keeps watch at night so nothing breaks while you sleep.");
  await expect(roles.getByRole("button", { name: "Ops", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(roles.getByRole("button", { name: "Ops", exact: true })).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(y);
  await expect(page.getByRole("button", { name: "Hire Vakki" })).toBeVisible();
  await roles.getByRole("button", { name: "Ops", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kooti");
  await expect(roles.getByRole("button", { name: "Ops", exact: true })).toHaveAttribute("aria-pressed", "false");
});

test("Hire hires with the defaults in one POST, live at once: Kooti joined, What Kooti always knows, Chat with Kooti", async ({ page }) => {
  const fake = await open(page);
  const drawn = await page.locator(".wn-hero .wf").getAttribute("data-colour");
  await page.getByRole("button", { name: "Hire Kooti" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kooti joined");
  // The face they were shown is the face they keep (H3).
  // And the voice they were played is the voice they keep: Kooti's own.
  expect(fake.posted).toEqual([{ role: "tester", name: "Kooti", personality: "You are Kooti, the team's Tester.", face: { colour: drawn, ears: expect.any(String) }, voice: { f0: 340, throat: 1.3, tilt: 0.95, breath: 0, rattle: 0, chirp: 1 } }]);
  await expect(page.locator(".hired__face .wf")).toHaveAttribute("data-colour", drawn!);
  await expect(page.locator(".hired__hero")).toContainText("Tester · Skeptic");
  const knows = page.getByRole("region", { name: "What Kooti always knows" });
  await expect(knows.locator(".knows__name")).toHaveText(["Who Kooti is", "Your design system", "The team's lessons", "The house rule", "Honest by default"]);
  await expect(knows.locator(".knows__value")).toHaveText(["Photon Scan", "None yet"]);
  for (const b of await knows.getByRole("button").all()) await expect(b).toHaveAttribute("aria-expanded", "false");
  await knows.getByRole("button", { name: /Honest by default/ }).click();
  await expect(knows).toContainText("Honest by default: if you're sure, act.");
  await knows.getByRole("button", { name: /Your design system/ }).click();
  await expect(knows).toContainText("Colours: Ink #151A16");
  await expect(knows.getByRole("button", { name: /Honest by default/ })).toHaveAttribute("aria-expanded", "false");
  // One primary action: Chat with Kooti; See the team is quiet. No Take live.
  await expect(page.locator(".crew-button--primary:visible")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Chat with Kooti" })).toHaveAttribute("href", "/chat.html?agent=a1");
  await expect(page.getByRole("link", { name: "See the team" })).toHaveAttribute("href", "/team.html?joined=a1");
  await expect(page.getByRole("button", { name: "Take Kooti live" })).toHaveCount(0);
  await foundations(page);
  await page.screenshot({ path: test.info().outputPath("hired.png"), fullPage: true });
});

test("Voice: their own first; a pick says their name and is the voice hired", async ({ page }) => {
  const fake = await open(page);
  const voice = page.getByRole("group", { name: "Voice" });
  await expect(voice.getByRole("button")).toHaveText(["Its own", "Higher", "Lower", "Brighter", "Rounder", "Chirpy", "Flutter"]);
  await expect(voice.getByRole("button", { name: /^Its own/ })).toHaveAttribute("aria-pressed", "true");
  await voice.getByRole("button", { name: /^Lower/ }).click();
  await expect(voice.getByRole("button", { name: /^Lower/ })).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: test.info().outputPath("hire-voice.png") });
  await expect(voice.getByRole("button", { name: /^Its own/ })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Hire Kooti" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kooti joined");
  expect((fake.posted[0] as { voice: { f0: number } }).voice.f0).toBeLessThan(340);
});

test("the same role twice: a second Designer gets a real name and a face colour no live teammate has, kept with the hire", async ({ page }) => {
  const f = fresh();
  // Feeni (plum-magenta) and Duuni (blue) are live: Lumo is drawn in the next free colour, teal-grey.
  f.view = { ...f.view, hires: [{ ...hired, id: "h1", agentId: "a1", name: "Feeni", stage: "live" }, { ...hired, id: "h2", agentId: "a2", role: "tech_lead", name: "Duuni", stage: "live" }] };
  const fake = await open(page, f);
  await page.getByRole("group", { name: "Or pick a role" }).getByRole("button", { name: "Designer", exact: true }).click();
  await expect(page.locator(".wn-hero .wf")).toHaveAttribute("data-colour", "#3B6E80");
  await page.getByRole("button", { name: "Hire Lumo" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Lumo joined");
  expect(fake.posted).toEqual([{ role: "designer", name: "Lumo", personality: "You are Lumo, the team's Designer.", face: { colour: "#3B6E80", ears: "tuft" }, voice: expect.objectContaining({ f0: expect.any(Number) }) }]);
});

test("Meet Kooti: the face and name, Role · Way, one sample reply; About and the way one tap deeper; Hire hires the draft", async ({ page }) => {
  const fake = await open(page);
  await page.getByRole("button", { name: "Meet Kooti" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kooti");
  const chat = page.getByRole("region", { name: "How Kooti sounds" });
  await expect(chat).toContainText("One row per month");
  await expect(chat.locator(".wf")).toHaveCount(1);
  await expect(page.locator(".meet__hero .wf")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Tester · Skeptic/ })).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByLabel("How they work")).toBeHidden();
  await expect(page.locator(".crew-button--primary:visible")).toHaveCount(1);
  expect(fake.drafts).toEqual([{ role: "tester", name: "Kooti", way: "skeptic" }, { sample: "Kooti" }]);
  await foundations(page);
  // The way, one tap deeper.
  await page.getByRole("button", { name: /Tester · Skeptic/ }).click();
  await page.getByRole("group", { name: "How Kooti thinks" }).getByRole("button", { name: "Explorer" }).click();
  await expect(page.getByRole("button", { name: /Tester · Explorer/ })).toBeVisible();
  // About, editable as text.
  await page.getByText("About Kooti", { exact: true }).click();
  await page.getByLabel("What they care about").fill("Real phones.");
  await page.getByRole("button", { name: "Hire Kooti" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kooti joined");
  expect(fake.posted).toEqual([{ role: "tester", name: "Kooti", personality: "You are Kooti, the team's Tester.", way: "explorer", values: "Real phones.", face: { colour: expect.any(String), ears: expect.any(String) }, voice: expect.objectContaining({ f0: 340 }) }]);
});

test("I know who I want…: one sentence and Draft open Meet; change something redrafts and writes a new reply", async ({ page }) => {
  const fake = await open(page);
  await page.getByText("I know who I want…").click();
  await page.getByLabel("Who do you want? One sentence.").fill(OTTO);
  await page.getByRole("button", { name: "Draft" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Isa");
  await expect(page.getByRole("button", { name: /Designer · Explorer/ })).toBeVisible();
  await expect(page.getByText(`From your words: “${OTTO}”`)).toBeVisible();
  await expect(page.getByRole("region", { name: "How Isa sounds" })).toContainText("one coin per 1,000 kr");
  await page.getByText("About Isa", { exact: true }).click();
  await expect(page.getByText("Inspired by Otto Neurath, but Isa is their own person.")).toBeVisible();
  await page.getByLabel("Change something about Isa").fill("a bit more playful");
  await page.getByRole("button", { name: "Redraft Isa" }).click();
  await expect(page.getByRole("region", { name: "How Isa sounds" })).toContainText("Coins! One stack per month.");
  await expect(page.getByLabel("How they work")).toHaveValue(/playful/);
  expect(fake.drafts[0]).toEqual({ describe: OTTO });
  expect(fake.drafts[2]).toMatchObject({ from: { name: "Isa" }, change: "a bit more playful" });
  await foundations(page);
  await page.screenshot({ path: test.info().outputPath("hire-meet-isa.png"), fullPage: true });
  // The face Meet drew is saved with the hire and drawn on Hired (H3: it was teal on Meet, purple after).
  const meetColour = await page.locator(".meet__face .wf").getAttribute("data-colour");
  await page.getByRole("button", { name: "Hire Isa" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Isa joined");
  expect(fake.posted[0]).toMatchObject({ role: "designer", name: "Isa", way: "explorer", values: ISA.cares, personality: expect.stringContaining("never pretend to be Otto Neurath"), face: { colour: meetColour } });
  await expect(page.locator(".hired__face .wf")).toHaveAttribute("data-colour", meetColour!);
});

test("a draft that fails leaves the role's defaults, says so calmly, and Hire stays", async ({ page }) => {
  const f = fresh();
  f.draft = { status: 200, fallback: "failed" };
  await open(page, f);
  await page.getByRole("button", { name: "Meet Kooti" }).click();
  await expect(page.getByText("Weemuu couldn't draft just now. The role's defaults are ready.")).toBeVisible();
  await expect(page.getByRole("region", { name: "How Kooti sounds" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Hire Kooti" })).toBeEnabled();
  await foundations(page);
});

test("too many drafts: crew-server's plain words; Back returns to Who's next?", async ({ page }) => {
  const f = fresh();
  f.draft = { status: 429, fallback: null };
  await open(page, f);
  await page.getByRole("button", { name: "Meet Kooti" }).click();
  await expect(page.getByText("Wait a moment and try again.")).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("button", { name: "Meet Kooti" })).toBeVisible();
});

test("Meet with Claude not connected: the role's defaults without a run, Connect, and no change field", async ({ page }) => {
  const f = fresh();
  f.claude = { signedIn: false };
  await open(page, f);
  await page.getByRole("button", { name: "Meet Kooti" }).click();
  await expect(page.getByText("Claude isn't connected. The role's defaults are ready.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Connect Claude" })).toBeVisible();
  await expect(page.getByLabel("Change something about Kooti")).toBeDisabled();
  expect(f.drafts).toEqual([{ role: "tester", name: "Kooti", way: "skeptic", run: false }]);
  await foundations(page);
});

test("a hire that failed stays calm: Kooti wasn't hired, nothing changed, Hire stays one tap away", async ({ page }) => {
  const fake = fresh();
  fake.post = { status: 409, body: { error: "conflict" } };
  await open(page, fake);
  await page.getByRole("button", { name: "Hire Kooti" }).click();
  const alert = page.getByRole("alert").filter({ hasText: "Kooti wasn't hired" });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText("Nothing changed. Try again.");
  await expect(page.getByRole("button", { name: "Hire Kooti" })).toBeEnabled();
  await foundations(page);
  await page.screenshot({ path: test.info().outputPath("hire-failed.png") });
});

test("a refusal crew-server explains is said in its words", async ({ page }) => {
  const fake = fresh();
  fake.post = { status: 409, body: { error: "full", field: "role", message: "The team has 12 Weemuus, the most it takes. Let one go first." } };
  await open(page, fake);
  await page.getByRole("button", { name: "Hire Kooti" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The team has 12 Weemuus" })).toBeVisible();
});

test("Claude not connected: one calm line with Connect; I know who I want needs it", async ({ page }) => {
  const fake = fresh();
  fake.claude = { signedIn: false };
  await open(page, fake);
  const s = page.getByRole("status", { name: "Claude isn't connected" });
  await expect(s).toContainText("Claude isn't connected. Hires start work once it is.");
  await expect(s.getByRole("link", { name: "Connect Claude" })).toHaveAttribute("href", "/setup.html#claude");
  await page.getByText("I know who I want… (needs Claude)").click();
  await expect(page.getByRole("button", { name: "Draft" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Hire Kooti" })).toBeEnabled();
});

test("I know who I want… is one folded row", async ({ page }) => {
  await open(page);
  await expect(page.getByLabel("Who do you want? One sentence.")).toBeHidden();
  await page.getByText("I know who I want…").click();
  await expect(page.getByLabel("Who do you want? One sentence.")).toBeVisible();
});

test("Team's day one opens Meet on the role it showed", async ({ page }) => {
  await open(page, fresh(), "/hire.html?role=ops&meet");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Vakki");
  await expect(page.getByRole("region", { name: "How Vakki sounds" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Hire Vakki" })).toBeVisible();
});

test("agent and owner text is shown as text, never HTML", async ({ page }) => {
  const f = fresh();
  f.view = { ...f.view, suggestion: { ...SUGGESTION, name: "<img src=x onerror=alert(1)>", why: "<b>why</b>" }, choices: CHOICES.map((c) => (c.id === "tester" ? { ...c, personality: "<b>{name}</b>" } : c)) };
  await open(page, f);
  await expect(page.locator("main img:not(.wf-still)")).toHaveCount(0);
  await expect(page.locator("main b")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("<img src=x onerror=alert(1)>");
});

test("a link from Team lands on the hire's card", async ({ page }) => {
  const f = fresh();
  f.view = { ...f.view, hires: [hired, { ...hired, id: "h9", role: "tech_lead", agentId: "a9", name: "Ingrid" }] };
  await open(page, f);
  await page.goto("/hire.html#hire-h9");
  await expect(page.locator("#hire-h9")).toBeFocused();
  await expect(page.locator("#hire-h9")).toContainText("Ingrid");
});

test("a hire not live yet goes live with one button", async ({ page }) => {
  const fake = fresh();
  fake.view = { ...fake.view, hires: [{ ...hired, id: "h1", agentId: "h1" }] };
  await open(page, fake);
  const pending = page.getByRole("region", { name: "Not live yet" });
  await expect(pending).toContainText("Hired · paused until you take them live");
  await pending.getByRole("button", { name: "Take Sol live" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sol is live and works with you now, in Manual mode." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Chat with Sol" })).toHaveAttribute("href", "/chat.html?agent=h1");
  expect(fake.posted).toEqual([{ live: "h1", body: {} }]);
});

test("a trial before Go live: Run a trial first starts TRY-1, its record a link away; Go live stays one button", async ({ page }) => {
  const fake = fresh();
  fake.view = { ...fake.view, hires: [{ ...hired, id: "h1", agentId: "h1" }] };
  await open(page, fake);
  await page.getByRole("button", { name: "Run a trial first" }).click();
  const line = page.locator(".hire__trial-line");
  await expect(line).toHaveText("Trial TRY-1: Sol is on it.");
  await expect(line.getByRole("link", { name: "TRY-1" })).toHaveAttribute("href", "/n.html?TRY-1");
  await expect(page.getByRole("button", { name: "Take Sol live" })).toBeEnabled();
  expect(fake.posted).toEqual([{ trial: "h1" }]);
});

test("a hire not live yet is drawn in its saved face colour, read before any face is drawn (H3)", async ({ page }) => {
  const f = fresh();
  f.view = { ...f.view, hires: [{ ...hired, id: "h1", agentId: "a7", name: "Sol" }] };
  f.shellTeam = [{ id: "a7", name: "Sol", role: "Designer", status: "asleep", face: { colour: "#2E8C83", ears: "tuft" } }];
  await open(page, f);
  await expect(page.locator(".wn-pending .wf")).toHaveAttribute("data-colour", "#2E8C83");
});

async function meetIsa(page: Page, f = fresh()): Promise<Fake> {
  const fake = await open(page, f);
  await page.getByText("I know who I want…").click();
  await page.getByLabel("Who do you want? One sentence.").fill(OTTO);
  await page.getByRole("button", { name: "Draft" }).click();
  await expect(page.getByRole("region", { name: "How Isa sounds" })).toContainText("one coin per 1,000 kr");
  return fake;
}

test("Try Isa first: a quiet row under the reply; the brief, Isa is on it…, the answer folded, one verdict line; Hire stays in the bar", async ({ page }) => {
  const fake = await meetIsa(page);
  const tryIt = page.getByRole("button", { name: "Try Isa first" });
  await expect(tryIt).toHaveClass(/crew-button--quiet/);
  // Under the sample reply, not in the bottom bar.
  expect(await page.locator(".meet__bar").getByRole("button").allTextContents()).toEqual(["Back", "Hire Isa"]);
  await tryIt.click();
  const box = page.getByRole("region", { name: "Try Isa" });
  await expect(box.getByText("Isa is on it…")).toBeVisible();
  await expect(box.getByText("Make a chart of our monthly costs")).toBeVisible();
  await expect(page.getByLabel("Change something about Isa")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Hire Isa" })).toBeEnabled();
  await expect(box.getByText("Asked instead of guessing")).toBeVisible();
  await expect(box.getByText("Isa asked which month was missing instead of guessing.")).toBeVisible();
  await expect(box.getByText("Isa is on it…")).toBeHidden();
  // Folded after four lines; Show all opens it.
  const more = box.getByRole("button", { name: "Show all" });
  await expect(more).toBeVisible();
  await more.click();
  await expect(box.getByRole("button", { name: "Show less" })).toHaveAttribute("aria-expanded", "true");
  await expect(box.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.locator(".crew-button--primary:visible")).toHaveCount(1);
  expect(fake.tried).toEqual([{ profile: expect.objectContaining({ name: "Isa", role: "designer" }) }]);
  await foundations(page);
  await page.screenshot({ path: test.info().outputPath("hire-try-noticed.png"), fullPage: true });
});

test("change something, then Try again: a missed trap is one calm line too, no red", async ({ page }) => {
  const f = fresh();
  f.tries = [{ status: 200, body: NOTICED }, { status: 200, body: MISSED }];
  const fake = await meetIsa(page, f);
  await page.getByRole("button", { name: "Try Isa first" }).click();
  await expect(page.getByText("Asked instead of guessing")).toBeVisible();
  await page.getByLabel("Change something about Isa").fill("never ask questions, just deliver");
  await page.getByRole("button", { name: "Redraft Isa" }).click();
  await expect(page.getByRole("region", { name: "How Isa sounds" })).toContainText("Coins!");
  // The last try was the old Isa's.
  await expect(page.getByText("Asked instead of guessing")).toBeHidden();
  await page.getByRole("button", { name: "Try again" }).click();
  const line = page.getByText("Isa drew a smooth line over the missing month.");
  await expect(line).toBeVisible();
  await expect(page.getByText("Made it without asking")).toBeVisible();
  expect(await line.evaluate((e) => getComputedStyle(e).color)).toBe("rgb(21, 26, 22)");
  expect(fake.tried[1]).toMatchObject({ profile: { personality: expect.stringContaining("playful") } });
  await foundations(page);
  await page.screenshot({ path: test.info().outputPath("hire-try-missed.png"), fullPage: true });
});

test("a try that fails says so calmly; Try again stays; Hire stays", async ({ page }) => {
  const f = fresh();
  f.tries = [{ status: 500, body: { error: "internal" } }, { status: 429, body: { error: "too_many", message: "That's a lot of drafts in a minute. Wait a moment and try again." } }];
  await meetIsa(page, f);
  await page.getByRole("button", { name: "Try Isa first" }).click();
  await expect(page.getByText("Weemuu couldn't run the try just now.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Hire Isa" })).toBeEnabled();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Wait a moment and try again.")).toBeVisible();
  await foundations(page);
});

test("Try first waits for Claude: hidden when it isn't connected", async ({ page }) => {
  const f = fresh();
  f.claude = { signedIn: false };
  await open(page, f);
  await page.getByRole("button", { name: "Meet Kooti" }).click();
  await expect(page.getByText("Claude isn't connected. The role's defaults are ready.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Try Kooti/ })).toHaveCount(0);
});

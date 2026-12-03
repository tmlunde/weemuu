// The coffee room (coffee-room.html, coffee C4) at all three sizes: the Foundations rules; the
// window (the real sky's colour, rain, the weather pill); who comes in and when (the finisher
// first, the explorer drifting in), each with the mug of their way; today's lines said one by one
// with typing; Bob asleep in the corner; reduced motion: all at once; a member turned away.
// crew-server is faked in the browser (lean/coffee.ts readRoom's shape).
import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";

const DUUNI = "11111111-1111-4111-8111-111111111111";
const NUVI = "22222222-2222-4222-8222-222222222222";
const KOOTI = "33333333-3333-4333-8333-333333333333";
const BOB = "44444444-4444-4444-8444-444444444444";

const ROOM = () => ({
  day: new Date().toISOString().slice(0, 10),
  open: true,
  team: [
    { id: DUUNI, name: "Duuni", role: "Tech Lead", way: "finisher", asleep: false, arrivedAt: null },
    { id: NUVI, name: "Nuvi", role: "Designer", way: "explorer", asleep: false, arrivedAt: null },
    { id: KOOTI, name: "Kooti", role: "Tester", way: "skeptic", asleep: false, arrivedAt: null },
    { id: BOB, name: "Bob", role: "Engineer", way: "maker", asleep: true, arrivedAt: null },
  ],
  coffee: {
    day: new Date().toISOString().slice(0, 10),
    lines: [
      { agentId: DUUNI, name: "Duuni", role: "Tech Lead", text: "Quiet night on all three servers. Rain all day: a good day for the tiles to be fast.", at: new Date(Date.now() - 12 * 3600_000).toISOString(), ref: null, projectId: null, plain: false },
      { agentId: NUVI, name: "Nuvi", role: "Designer", text: "I finished Oldbox's library. The sky's grey today; I'm stealing it.", at: new Date(Date.now() - 10 * 3600_000).toISOString(), ref: "HAR-7", projectId: "p", plain: false },
    ],
  },
  palette: ["#8a949b", "#c9ced1", "#3e4545", "#cf9d6c"],
  weather: { city: "Bergen", tempC: 6, precip: "rain", fog: false, wind: "breezy", label: "Grey day", sky: { color: "#8a949b", sunElevation: 6.2 }, at: new Date().toISOString() },
});

const CHAT = "00000000-0000-4000-8000-0000000000c1";
let looks = 0;
const row = () => ({ id: CHAT, title: "Coffee", members: [{ id: DUUNI, name: "Duuni", role: "Tech Lead" }], pinned: false, closed: false, at: new Date().toISOString(), peer: null });
const msg = (id: string, author: string, kind: string, text: string, agent: unknown) => ({ id, author, agent, kind, text, stop: null, at: new Date().toISOString(), tools: null, ask: null });

async function open(page: Page, o: { room?: unknown; status?: number; starts?: unknown[] } = {}): Promise<void> {
  await page.route("**/api/**", (route) => {
    const p = new URL(route.request().url()).pathname;
    const json = (s: number, body: unknown) => route.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(body) });
    if (p === "/api/shell") return json(200, { brands: [], projects: [], team: [], waiting: 0, states: {}, me: { role: o.status === 403 ? "member" : "owner" } });
    if (p === "/api/coffee/chats") {
      o.starts?.push(route.request().postDataJSON());
      return json(201, { thread: row(), message: { ...msg("o1", "owner", "text", "Rainy here. Good day to stay in?", null) } });
    }
    if (p === `/api/chats/${CHAT}/files`) return json(201, { file: { id: "f0000001-0000-4000-8000-000000000000", name: decodeURIComponent(route.request().headers()["x-file-name"] ?? ""), type: "image/png", size: 70, show: "image" } });
    if (p === `/api/chats/${CHAT}/messages`) {
      o.starts?.push(route.request().postDataJSON());
      return json(202, { message: msg("o2", "owner", "text", "Ha.", null) });
    }
    if (p === `/api/chats/${CHAT}`) {
      looks++;
      // First look: Duuni is typing; then his line, Nuvi's surprised face, Kooti passing.
      const messages = looks < 2 ? [msg("o1", "owner", "text", "Rainy here. Good day to stay in?", null)] : [msg("o1", "owner", "text", "Rainy here. Good day to stay in?", null), msg("a1", "agent", "text", "Rain all day: the tiles get to be fast.", { id: DUUNI, name: "Duuni", role: "Tech Lead" }), msg("a2", "agent", "reaction", "surprised", { id: NUVI, name: "Nuvi", role: "Designer" }), msg("a3", "agent", "pass", "", { id: KOOTI, name: "Kooti", role: "Tester" })];
      return json(200, { thread: { ...row(), mode: null, agentMode: "manual", readOnly: false, parent: null }, messages, replying: looks < 2 ? { id: DUUNI, name: "Duuni" } : null, waiting: [], items: [], siblings: [] });
    }
    if (p === "/api/coffee/room") return o.status ? json(o.status, { error: "forbidden" }) : json(200, o.room ?? ROOM());
    return json(404, { error: "not_found" });
  });
  await page.goto("/coffee-room.html");
  await page.locator("main h1").waitFor();
  await page.evaluate(() => document.fonts.ready);
}

const who = (page: Page, name: string) => page.locator(".cr-who").filter({ has: page.locator(".cr-who__name", { hasText: name }) });

for (const [name, room] of [
  ["a rainy morning with three in", ROOM()],
  ["a quiet evening", { ...ROOM(), open: false, coffee: null, weather: null }],
] as const)
  test(`passes the Foundations rules: ${name}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, { room });
    await expectNoAxeViolations(page);
    await expectNoAxeViolations(page, ["best-practice"]);
    await expectTouchTargets(page);
    await expectTextSizes(page);
    await expectNoSidewaysScroll(page);
  });

test("the window: the real sky's colour, fine rain, the weather in a few words", async ({ page }) => {
  await open(page);
  const w = page.getByRole("img", { name: /^The window: .*fine rain$/ });
  await expect(w).toHaveAttribute("data-weather", "rain");
  await expect(w).toHaveText("Bergen, 6° and rain");
  expect(await w.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(138, 148, 155)");
});

test("they come in by habit, each with the mug of their way; Bob is asleep in the corner", async ({ page }) => {
  await open(page);
  const counter = page.getByRole("region", { name: "Who's here" });
  await expect(counter.locator(".cr-who__name")).toHaveText(["Duuni", "Kooti", "Nuvi"]);
  // The finisher is in at once; the explorer drifts in a little later.
  await expect(who(page, "Duuni")).not.toHaveClass(/cr-who--out/);
  await expect(who(page, "Nuvi")).toHaveClass(/cr-who--out/);
  await expect(who(page, "Nuvi")).not.toHaveClass(/cr-who--out/, { timeout: 5000 });
  await expect(who(page, "Duuni").locator(".wf-mug")).toHaveAttribute("data-way", "finisher");
  await expect(who(page, "Kooti").locator(".wf-mug__chip")).toHaveCount(1);
  // The explorer's mug is painted with today's sky first.
  await expect(who(page, "Nuvi").locator(".wf-mug rect").first()).toHaveAttribute("fill", "#8a949b");
  await expect(page.getByText("Bob is asleep in the corner.")).toBeVisible();
  await expect(counter.getByText("Bob")).toHaveCount(0);
});

test("today's lines are said one by one, with typing first", async ({ page }) => {
  await open(page);
  const said = page.getByRole("region", { name: "What's said" });
  await expect(page.getByText("Duuni is typing…")).toBeVisible({ timeout: 8000 });
  await expect(said.locator(".cr-line")).toHaveCount(1, { timeout: 8000 });
  await expect(said.locator(".cr-line").first()).toContainText("Quiet night on all three servers.");
  await expect(said.locator(".cr-line")).toHaveCount(2, { timeout: 10000 });
  await expect(said.locator(".cr-line__who")).toHaveText(["Duuni", "Nuvi"]);
  await expect(page.locator(".cr-typing")).toHaveText("");
});

test("reduced motion: everyone in, every line there, no typing", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await expect(page.locator(".cr-who--out")).toHaveCount(0);
  await expect(page.locator(".cr-line")).toHaveCount(2);
  await expect(page.locator(".cr-typing")).toHaveText("");
});

test("a quiet room says why", async ({ page }) => {
  await open(page, { room: { ...ROOM(), open: false, coffee: null, weather: null } });
  await expect(page.getByText("The machine is quiet now: it speaks on your work days, within your hours.")).toBeVisible();
  await expect(page.getByRole("img", { name: /^The window: / })).toHaveAttribute("data-weather", "plain");
});

test("the room is the owner's", async ({ page }) => {
  await open(page, { status: 403 });
  await expect(page.getByText("The coffee room is the owner's.")).toBeVisible();
});

test("Say something, here at the counter: the reply, a face and a pass play in the room", async ({ page }) => {
  const starts: unknown[] = [];
  looks = 0;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, { starts });
  const box = page.getByRole("textbox", { name: "Say something to who's here" });
  await box.fill("Rainy here. Good day to stay in?");
  await page.getByRole("button", { name: "Say it" }).click();
  const said = page.getByRole("region", { name: "What's said" });
  await expect(said.locator(".cr-line--you")).toHaveText("YouRainy here. Good day to stay in?");
  await expect(page.locator(".cr-typing")).toHaveText("Duuni is typing…");
  await expect(said.locator(".cr-line").last()).toHaveText("DuuniRain all day: the tiles get to be fast.");
  await expect(said.locator(".cr-note")).toHaveText(["Nuvi looks surprised", "Kooti passes, and sips"]);
  await expect(page.getByRole("link", { name: "Open in Chat ›" })).toHaveAttribute("href", `/chat.html?thread=${CHAT}`);
  expect(starts).toEqual([{ members: [DUUNI, KOOTI, NUVI], answer: "Rainy here. Good day to stay in?" }]);
  // The next line goes into the same chat.
  await box.fill("Ha.");
  await box.press("Enter");
  await expect(said.locator(".cr-line--you")).toHaveCount(2);
  expect(starts[1]).toEqual({ text: "Ha." });
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-room-talk.png`), fullPage: true });
});

test("Nuvi's palette from the sky: its swatches under the line, named for screen readers", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const room = ROOM();
  room.coffee.lines.push({ agentId: NUVI, name: "Nuvi", role: "Designer", text: "I made a palette from today's sky over Bergen, just for fun.", at: new Date(Date.now() - 3600_000).toISOString(), ref: null, projectId: null, plain: true, ...{ kind: "palette", palette: ["#8a949b", "#c9ced1", "#3e4545", "#cf9d6c"] } });
  await open(page, { room });
  const sw = page.getByRole("img", { name: /^A palette of 4 colours/ });
  await expect(sw).toHaveAccessibleName("A palette of 4 colours: #8a949b, #c9ced1, #3e4545, #cf9d6c");
  await expect(sw.locator(".cm-swatch")).toHaveCount(4);
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-room-palette.png`), fullPage: true });
});


test("a picture for the room: pasted, then the chat, the file and the line go together", async ({ page }) => {
  const starts: unknown[] = [];
  await open(page, { starts });
  await page.locator("#cr-say").evaluate((el) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "image.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.getByRole("list", { name: "Files to send" }).getByRole("listitem")).toHaveCount(1);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await page.locator("#cr-say").fill("Look at this sky");
  await page.getByRole("button", { name: "Say it" }).click();
  await expect.poll(() => starts).toEqual([{ members: expect.arrayContaining([DUUNI]) }, { text: "Look at this sky", files: ["f0000001-0000-4000-8000-000000000000"] }]);
  await expect(page.getByText("Look at this sky · a file")).toBeVisible();
  await expect(page.getByRole("list", { name: "Files to send" })).toBeHidden();
});

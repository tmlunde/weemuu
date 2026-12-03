// Boards (docs/plans/boards.md) at phone, touch and desktop sizes: a board's card in its thread with
// miniatures and its one action, and the board's page by kind: a design library with questions the
// owner answers, a prototype's player (screens in the sandbox; taps as Weemuu's buttons), a file's
// preview. crew-server is faked.
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { chatPaneBody, chatThreadBody, shellBody } from "./shell-fixtures.ts";

const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const NUVI = { id: "44444444-4444-4444-8444-444444444444", name: "Nuvi", role: "Designer", face: { colour: "#C2459A", ears: "tuft" } };
const P = { id: "55555555-5555-4555-8555-555555555555", name: "Oldbox" };
const T = "00000000-0000-4000-8000-000000000011";
const base = { project: P, chat: { id: T, title: "Oldbox on a phone" }, by: { id: NUVI.id, name: "Nuvi" }, about: null, createdAt: at(30), updatedAt: at(5) };
const LIB = {
  ...base,
  ref: "HAR-7",
  kind: "library",
  title: "Oldbox design library",
  about: "Only what's in index.html and menu.html.",
  version: 1,
  versions: [{ v: 1, note: null, at: at(30) }],
  frames: { sections: [{ id: "s1", title: "Colours", kind: "colours", items: [{ name: "Gold", value: "#BFA06A", where: "menu.html:115" }, { name: "Blade", value: "#B8352E", where: "menu.html:114" }, { name: "Black", value: "#0A0A0B", where: "menu.html:108" }] }, { id: "s2", title: "Type", kind: "type", items: [{ family: "Fraunces", role: "Headings, prices", where: "index.html:105" }] }, { id: "s3", title: "Loose ends", kind: "list", items: ["The home nav has no Menu link."] }] },
  flow: null,
  files: [],
  asks: [{ id: "q1", text: "Which colours are the standard?", options: ["menu.html", "index.html"] }, { id: "q2", text: "Add Menu to the home nav?", options: ["Yes", "No"] }],
  answers: {} as Record<string, string>,
};
const PROTO = {
  ...base,
  ref: "HAR-9",
  kind: "prototype",
  title: "Menu page on a phone",
  version: 2,
  versions: [{ v: 2, note: "Tabs are 44 px", at: at(5) }, { v: 1, note: null, at: at(20) }],
  frames: null,
  flow: { screens: [{ title: "Home", note: "The new Menu link leads on." }, { title: "Menu", note: null }], taps: [{ from: 0, label: "See the menu", to: 1 }, { from: 1, label: "Back", to: 0 }] },
  files: [{ name: "screen-1.html", size: 400, type: "text/html", show: "screen", tool: null }, { name: "screen-2.html", size: 400, type: "text/html", show: "screen", tool: null }],
  asks: [],
  answers: {},
};
const FILE = { ...base, ref: "HAR-12", kind: "file", title: "Price list", version: 1, versions: [{ v: 1, note: null, at: at(3) }], frames: null, flow: null, files: [{ name: "prices.csv", size: 40, type: "text/csv", show: "text", tool: "jq" }], asks: [], answers: {} };

async function serve(page: Page): Promise<{ answers: unknown[] }> {
  const fake = { answers: [] as unknown[] };
  const lib = structuredClone(LIB);
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === "/api/shell") return json(route, 200, shellBody({ projects: { brands: [{ id: "b1", name: "Oldbox", projects: [P] }] }, team: [{ ...NUVI, status: "asleep" }] }));
    if (path === "/api/setup/state") return json(route, 200, { claimed: true, signedIn: true, next: null, claude: { installed: true, signedIn: true } });
    if (path === "/api/boards/HAR-7/answers") {
      const b = req.postDataJSON() as { askId: string; answer: string };
      fake.answers.push(b);
      lib.answers[b.askId] = b.answer;
      return json(route, 200, { board: lib });
    }
    if (path === "/api/boards/HAR-7") return json(route, 200, { board: lib });
    if (path === "/api/boards/HAR-9") return json(route, 200, { board: PROTO });
    if (path === "/api/boards/EAR-1-B1") return json(route, 200, { board: { ...PROTO, ref: "EAR-1-B1", label: "EAR-1 · design" } });
    if (path === "/api/boards/HAR-12") return json(route, 200, { board: FILE });
    const screen = /^\/api\/boards\/(?:HAR-9|EAR-1-B1)\/v\/2\/screen-(\d)\.html$/.exec(path);
    if (screen) return route.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><html><body style="margin:0;background:#0A0A0B;color:#ECEAE4;font-family:serif;padding:24px"><h1>Screen ${screen[1]}</h1></body></html>` });
    if (path === "/api/boards/HAR-12/v/1/prices.csv") return route.fulfill({ status: 200, contentType: "text/plain", body: 'dish,price\n"Nigiri, two",120\nThe Chef\'s Wish,695' });
    if (path === "/api/chats") return json(route, 200, chatPaneBody({ threads: [{ id: T, title: "Oldbox on a phone", members: [NUVI], project: P }], agents: [NUVI], projects: [{ ...P, leadId: null }] }));
    if (path === `/api/chats/${T}`)
      return json(
        route,
        200,
        chatThreadBody({ id: T, title: "Oldbox on a phone", members: [NUVI], project: P }, [
          { id: "m1", author: "owner", text: "Can you draft Oldbox's design library?", at: at(31) },
          { id: "m2", author: "agent", agent: NUVI, kind: "board", text: "HAR-7 · Oldbox design library", at: at(30), board: { ref: "HAR-7", kind: "library", title: "Oldbox design library", version: 1, colours: [{ name: "Gold", value: "#BFA06A" }, { name: "Blade", value: "#B8352E" }, { name: "Black", value: "#0A0A0B" }], files: [], screens: 0, asks: 2, answered: 0 } },
          { id: "m3", author: "agent", agent: NUVI, kind: "board", text: "HAR-9 · Menu page on a phone", at: at(5), board: { ref: "HAR-9", kind: "prototype", title: "Menu page on a phone", version: 2, colours: [], files: [1, 2, 3, 4, 5, 6].map((n) => ({ name: `screen-${n}.html`, show: "screen", size: 400 })), screens: 6, asks: 0, answered: 0 } },
        ]),
      );
    if (path.startsWith(`/api/chats/${T}/live`)) return json(route, 200, { live: null });
    return json(route, 200, {});
  });
  return fake;
}

const shot = async (page: Page, name: string) => {
  if (process.env.BOARD_SHOTS) await page.screenshot({ path: `${process.env.BOARD_SHOTS}/${name}-${test.info().project.name}.png`, fullPage: true });
};

test("a board's card in its thread: its ID, miniatures and one action (your turn while questions wait)", async ({ page }) => {
  await serve(page);
  await page.goto(`/chat.html?thread=${T}`);
  const lib = page.getByRole("region", { name: "HAR-7 Oldbox design library" });
  await expect(lib.locator(".bcard__swatch")).toHaveCount(3);
  await expect(lib.getByRole("link", { name: "Answer 2 questions" })).toHaveAttribute("href", "/board.html?ref=HAR-7#questions");
  await expect(lib).toContainText("3 colours · 2 questions for you");
  const proto = page.getByRole("region", { name: "HAR-9 Menu page on a phone" });
  await expect(proto.locator("iframe.bcard__screen")).toHaveCount(4);
  // Six screens never push the card past the screen's edge (a phone, 3 Dec): they scroll inside it.
  const box = (await proto.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await expect(proto.locator("iframe.bcard__screen").first()).toHaveAttribute("sandbox", "allow-scripts");
  await expect(proto.getByRole("link", { name: "Click through it" })).toHaveAttribute("href", "/board.html?ref=HAR-9");
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await shot(page, "board-cards");
});

test("a design library: its sections, then the questions; the last answer says it went to the maker", async ({ page }) => {
  const fake = await serve(page);
  await page.goto("/board.html?ref=HAR-7");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Oldbox design library");
  await expect(page.locator(".board-colour")).toHaveCount(3);
  await expect(page.getByText("menu.html:115")).toBeVisible();
  const q = page.getByRole("region", { name: "2 questions for you" });
  await q.getByRole("radiogroup", { name: "Which colours are the standard?" }).getByRole("radio", { name: "menu.html" }).click();
  await expect(page.getByRole("region", { name: "1 question for you" })).toBeVisible();
  await page.getByRole("radiogroup", { name: "Add Menu to the home nav?" }).getByRole("radio", { name: "Yes" }).click();
  await expect(page.getByText("All answered. Nuvi has them in the thread.")).toBeVisible();
  expect(fake.answers).toEqual([{ askId: "q1", answer: "menu.html" }, { askId: "q2", answer: "Yes" }]);
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
  await shot(page, "board-library");
});

test("a prototype: the screen in the sandbox, its taps as buttons that move the player", async ({ page }) => {
  await serve(page);
  await page.goto("/board.html?ref=HAR-9");
  const phone = page.locator(".board-player__phone iframe");
  await expect(phone).toHaveAttribute("sandbox", "allow-scripts");
  await expect(page.frameLocator(".board-player__phone iframe").getByRole("heading")).toHaveText("Screen 1");
  await page.getByRole("button", { name: "See the menu → Menu" }).click();
  await expect(page.frameLocator(".board-player__phone iframe").getByRole("heading")).toHaveText("Screen 2");
  await expect(page.getByRole("button", { name: "2 · Menu" })).toHaveAttribute("aria-current", "true");
  await expect(page.locator(".board-rows")).toContainText("Tabs are 44 px");
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await shot(page, "board-prototype");
});

test("a board named under its task opens, at the screen asked for", async ({ page }) => {
  await serve(page);
  await page.goto("/board.html?ref=EAR-1-B1#screen-2");
  await expect(page.locator(".board-head__line .bcard__id")).toHaveText("EAR-1 · design v2");
  await expect(page.frameLocator(".board-player__phone iframe").getByRole("heading")).toHaveText("Screen 2");
});

test("a file: its preview drawn as text (a csv as a table), and Download", async ({ page }) => {
  await serve(page);
  await page.goto("/board.html?ref=HAR-12");
  await expect(page.locator(".board-table tr")).toHaveCount(3);
  await expect(page.locator(".board-table")).toContainText("Nigiri, two");
  await expect(page.getByRole("link", { name: "Download" })).toHaveAttribute("href", "/api/boards/HAR-12/v/1/prices.csv");
  await expect(page.getByText("prices.csv · 40 B · made with jq")).toBeVisible();
  await shot(page, "board-file");
});

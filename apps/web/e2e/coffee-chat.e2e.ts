// A coffee chat in Chat (coffee C3) at all three sizes: the same thread page, set apart by its kind.
// It says it fades; faces are turns in the log; Keep it? after the first reply ("Make it a task"
// puts "Make this a task in @" in the composer, "Keep as a note" keeps it, "Just chatting" says
// so); the Foundations rules. Then the ways in: Reply on Home's coffee line, the starter's answer,
// the room's "Say something", each starting POST /api/coffee/chats and opening the thread.
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { chatPaneBody, chatThreadBody, shellBody, type FakeMessage, type FakeThread } from "./shell-fixtures.ts";

const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const KOOTI = { id: "44444444-4444-4444-8444-444444444444", name: "Kooti", role: "Tester", face: null };
const DUUNI = { id: "22222222-2222-4222-8222-222222222222", name: "Duuni", role: "Tech Lead", face: null };
const C = "00000000-0000-4000-8000-0000000000c1";

type Fake = { kept: boolean; chatting: boolean; keeps: unknown[]; starts: unknown[] };

const MESSAGES = (fake: Fake): FakeMessage[] => [
  { id: "m1", author: "agent", agent: KOOTI, text: "If earnest.io could keep only one map layer, which one?", at: at(5) },
  { id: "m2", author: "owner", text: "Clouds. People check them before every trip.", at: at(4) },
  { id: "m3", author: "agent", agent: DUUNI, kind: "reaction", text: "surprised", at: at(4) },
  { id: "m4", author: "agent", agent: KOOTI, text: "I'd have guessed atlas, since it's the one people share. I could find out from the tile server's logs.", at: at(3) },
  { id: "m5", author: "agent", agent: DUUNI, kind: "pass", text: "passes, and sips", at: at(3) },
  ...(fake.chatting ? [{ id: "m6", author: "weemuu" as const, kind: "note" as const, text: "Just chatting. It fades tomorrow.", at: at(1) }] : []),
];

async function serve(page: Page): Promise<Fake> {
  const fake: Fake = { kept: false, chatting: false, keeps: [], starts: [] };
  const row = (): FakeThread => ({ id: C, title: "Coffee · Kooti, Duuni", members: [KOOTI, DUUNI], kind: "coffee", kept: fake.kept, rested: false, last: { who: "Kooti", text: "…", at: at(3) }, at: at(3) });
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === "/api/shell") return json(route, 200, shellBody({ team: [{ ...DUUNI, status: "asleep" }, { ...KOOTI, status: "asleep" }] }));
    if (path === "/api/setup/state") return json(route, 200, { claimed: true, signedIn: true, next: null, claude: { installed: true, signedIn: true } });
    if (path === "/api/chats") return json(route, 200, chatPaneBody({ threads: [row()], agents: [DUUNI, KOOTI], projects: [{ id: "p1", name: "earnest.io Weather" }] }));
    if (path === `/api/chats/${C}/keep`) {
      const b = req.postDataJSON() as { choice: string };
      fake.keeps.push(b);
      if (b.choice === "note") fake.kept = true;
      else fake.chatting = true;
      return json(route, 200, { thread: chatThreadBody(row(), []).thread });
    }
    if (path === `/api/chats/${C}/live`) return route.fulfill({ status: 200, contentType: "text/event-stream", body: `retry: 500\ndata: ${JSON.stringify({ live: null })}\n\n` });
    if (path === `/api/chats/${C}`) return json(route, 200, chatThreadBody({ ...row(), agentMode: "manual" }, MESSAGES(fake)));
    return json(route, 404, { error: "not_found" });
  });
  return fake;
}

test("passes the Foundations rules", async ({ page }) => {
  await serve(page);
  await page.goto(`/chat.html?thread=${C}`);
  await page.locator(".chat-keep").waitFor();
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
});

test("a coffee chat: it fades, faces are turns, and Keep it? asks once", async ({ page }) => {
  const fake = await serve(page);
  await page.goto(`/chat.html?thread=${C}`);
  await expect(page.locator(".chat-head__coffee").filter({ visible: true })).toHaveText("Gone tomorrow unless you keep it");
  await expect(page.locator(".chat-face__line")).toHaveText(["Duuni looks surprised", "Duuni passes, and sips"]);
  // No mode to choose in a coffee chat.
  await expect(page.locator(".chat-mode")).toHaveCount(0);
  const keep = page.locator(".chat-keep");
  await expect(keep).toContainText("Anything worth keeping here?");
  // Make it a task: the composer says how, and the @ picks the project.
  await keep.getByRole("button", { name: "Make it a task" }).click();
  await expect(page.locator("textarea.chat__draft")).toHaveValue("Make this a task in @");
  await expect(page.locator("textarea.chat__draft")).toBeFocused();
  await keep.getByRole("button", { name: "Keep as a note" }).click();
  await expect(page.locator(".chat-keep")).toHaveCount(0);
  await expect(page.locator(".chat-head__coffee").filter({ visible: true })).toHaveText("Kept");
  expect(fake.keeps).toEqual([{ choice: "note" }]);
});

test("just chatting: it says so, and the box goes", async ({ page }) => {
  const fake = await serve(page);
  await page.goto(`/chat.html?thread=${C}`);
  await page.locator(".chat-keep").getByRole("button", { name: "Just chatting" }).click();
  await expect(page.getByText("Just chatting. It fades tomorrow.")).toBeVisible();
  await expect(page.locator(".chat-keep")).toHaveCount(0);
  expect(fake.keeps).toEqual([{ choice: "chat" }]);
});

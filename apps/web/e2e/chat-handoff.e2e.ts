// A handoff in a task's thread (docs/plans/process.md; board Handoff): Weemuu's handoff line is a
// card, the baton passing from Duuni's face to Nuvi's; while Nuvi works, "Nuvi is designing now ·
// See Nuvi work" takes you to the live trail; when Nuvi is done, "See what Nuvi made" to the board.
// An open task's thread keeps listening, so Nuvi's turn shows up without a reload.
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTextSizes, expectTouchTargets } from "./checks.ts";
import { chatPaneBody, chatThreadBody, shellBody, type FakeMessage, type FakeThread } from "./shell-fixtures.ts";

const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const DUUNI = { id: "22222222-2222-4222-8222-222222222222", name: "Duuni", role: "Tech Lead", face: null };
const NUVI = { id: "33333333-3333-4333-8333-333333333333", name: "Nuvi", role: "Designer", face: null };
const C = "00000000-0000-4000-8000-0000000000e1";

type Phase = "between" | "working" | "done";

const MESSAGES = (phase: Phase): FakeMessage[] => [
  { id: "n1", author: "weemuu", kind: "note", text: "EAR-1: Brief, Duuni has it", at: at(8) },
  { id: "n2", author: "weemuu", kind: "note", text: 'EAR-1: Brief → Design, Nuvi has it. "Make 2–3 sketches of the main app and ask the owner to pick one."', at: at(7) },
  { id: "m1", author: "agent", agent: DUUNI, text: "EAR-1 is now with Nuvi, who will make the sketches.", at: at(7) },
  ...(phase === "done" ? [{ id: "b1", author: "agent" as const, agent: NUVI, text: "Board", at: at(1) }, { id: "m2", author: "agent" as const, agent: NUVI, text: "Two looks on the board; pick one.", at: at(1) }] : []),
];

async function serve(page: Page): Promise<{ phase: Phase }> {
  const fake = { phase: "between" as Phase };
  const row = (): FakeThread => ({ id: C, title: "EAR-1 · Fresh look for the earnest.io main app", members: [NUVI, DUUNI], task: "EAR-1", project: { id: "p1", name: "earnest.io app" }, at: at(1) });
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/shell") return json(route, 200, shellBody({ team: [{ ...DUUNI, status: "asleep" }, { ...NUVI, status: "asleep" }] }));
    if (path === "/api/setup/state") return json(route, 200, { claimed: true, signedIn: true, next: null, claude: { installed: true, signedIn: true } });
    if (path === "/api/chats") return json(route, 200, chatPaneBody({ threads: [row()], agents: [DUUNI, NUVI], projects: [{ id: "p1", name: "earnest.io app" }], tasks: [{ ref: "EAR-1", projectId: "p1", threads: 1 }] }));
    if (path === `/api/chats/${C}/live`) return route.fulfill({ status: 200, contentType: "text/event-stream", body: `retry: 500\ndata: ${JSON.stringify({ live: null })}\n\n` });
    if (path === `/api/chats/${C}`) return json(route, 200, chatThreadBody({ ...row(), agentMode: "manual" }, MESSAGES(fake.phase), { replying: fake.phase === "working" ? NUVI : null }));
    return json(route, 404, { error: "not_found" });
  });
  return fake;
}

test("the handoff is a card; Nuvi's turn shows up by itself, then what Nuvi made", async ({ page }) => {
  const fake = await serve(page);
  await page.goto(`/chat.html?thread=${C}`);
  const card = page.getByRole("region", { name: "Handoff: Brief to Design" });
  await expect(card).toContainText("Duuni hands EAR-1 to Nuvi");
  await expect(card).toContainText('"Make 2–3 sketches of the main app and ask the owner to pick one."');
  await expect(card.locator(".chat-handoff__face")).toHaveCount(2);
  await expect(card.locator(".chat-handoff__status")).toHaveText("Nuvi starts in a moment");
  // The first assignment is a card too, with one face.
  await expect(page.getByRole("region", { name: "Handoff: Brief", exact: true })).toContainText("Duuni has EAR-1");
  // Nobody is replying, and still the thread listens: Nuvi's turn appears without a reload.
  fake.phase = "working";
  await expect(card.locator(".chat-handoff__status")).toHaveText("Nuvi is designing now · See Nuvi work ›", { timeout: 12_000 });
  await page.screenshot({ path: test.info().outputPath(`app-${page.viewportSize()!.width}-handoff-working.png`), fullPage: true });
  fake.phase = "done";
  await expect(card.getByRole("link", { name: "See what Nuvi made ›" })).toBeVisible({ timeout: 12_000 });
  await card.getByRole("link", { name: "See what Nuvi made ›" }).click();
  await expect(page.locator('[data-id="m2"]')).toBeInViewport();
});

test("passes the Foundations rules", async ({ page }) => {
  const fake = await serve(page);
  fake.phase = "working";
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/chat.html?thread=${C}`);
  await page.locator(".chat-handoff").first().waitFor();
  await expectNoAxeViolations(page);
  await expectTouchTargets(page);
  await expectTextSizes(page);
  await expectNoSidewaysScroll(page);
});

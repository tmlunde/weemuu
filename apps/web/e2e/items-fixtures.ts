// A fake crew-server for Needs you and the cards in a thread (part 6, lean/items.ts): GET
// /api/items, POST /api/items/<id>/answer and /undo, and the chat routes a thread with cards
// reads (GET /api/chats, GET /api/chats/<id>). The items change as the owner answers, so a spec
// sees what the server would answer. Nothing leaves the browser.
import type { Page, Route } from "@playwright/test";
import { chatPaneBody, chatThreadBody, itemBody, itemsBody, shellBody, type FakeItem, type FakeMessage, type FakeThread } from "./shell-fixtures.ts";

export const OLLI = { id: "c5000000-0000-4000-8000-000000000001", name: "Olli", role: "Ops", face: { colour: "#C2552D", ears: "tuft" } };
export const DUUNI = { id: "c5000000-0000-4000-8000-000000000002", name: "Duuni", role: "Tech Lead", face: { colour: "#3D5FA8", ears: "nub" } };
export const FEENI = { id: "c5000000-0000-4000-8000-000000000003", name: "Feeni", role: "Designer", face: { colour: "#B04A8C", ears: "flop" } };
export const THREAD_ID = "d5000000-0000-4000-8000-000000000001";

export interface ItemsFake {
  signedIn: boolean;
  items: FakeItem[];
  /** [path, body] of every POST. */
  posts: [string, unknown][];
  /** The next answer fails with this status and message. */
  fail: { status: number; message: string } | null;
  thread: FakeThread & { mode?: string | null };
  messages: FakeMessage[];
}

const t0 = Date.parse("2026-12-01T08:00:00Z");
export const at = (min: number) => new Date(t0 + min * 60_000).toISOString();

export function freshItems(items: FakeItem[] = []): ItemsFake {
  return {
    signedIn: true,
    items,
    posts: [],
    fail: null,
    thread: { id: THREAD_ID, title: "Pool size on catalog-api", members: [OLLI], task: "PHS-41", project: { id: "p1", name: "Photon Scan" }, at: at(3) },
    messages: [
      { id: "m1", author: "owner", text: "The catalog API times out under load. Fix the pool size on photon02.", at: at(0) },
      { id: "m2", author: "agent", agent: OLLI, text: "The env file says DB_POOL_MAX but the service reads PG_POOL_SIZE. I need to change the env file and restart it.", at: at(1) },
    ],
  };
}

export async function fakeItems(page: Page, fake: ItemsFake): Promise<void> {
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (!fake.signedIn) return json(route, 401, { error: "signed_out" });
    if (path === "/api/session") return json(route, 200, { signedIn: true, expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    const waiting = () => fake.items.filter((i) => (i.state ?? "open") === "open" || i.state === "undone");
    if (path === "/api/shell") return json(route, 200, shellBody({ waiting: waiting().length, team: [OLLI, DUUNI, FEENI].map((m) => ({ ...m, status: "waiting" })) }));
    if (path === "/api/items") return json(route, 200, itemsBody(fake.items));
    const one = /^\/api\/items\/([^/]+)(?:\/(answer|undo))?$/.exec(path);
    if (one) {
      const i = fake.items.find((x) => x.id === decodeURIComponent(one[1]!));
      if (!i) return json(route, 404, { error: "not_found" });
      if (!one[2]) return json(route, 200, { item: itemBody(i) });
      const body = req.postDataJSON() as { choice?: string; text?: string } | null;
      fake.posts.push([path, body]);
      if (fake.fail) {
        const f = fake.fail;
        fake.fail = null;
        return json(route, f.status, { error: "refused", message: f.message });
      }
      if (one[2] === "answer") {
        if (i.state === "yes" || i.state === "no") return json(route, 409, { error: "answered", message: "This was answered already." });
        i.state = body?.choice === "no" ? "no" : "yes";
        i.answer = body?.choice ? { choice: body.choice } : { text: body?.text ?? "" };
      } else {
        i.state = "undone";
        i.answer = null;
      }
      return json(route, 200, { item: itemBody(i) });
    }
    if (path === "/api/chats") return json(route, 200, chatPaneBody({ threads: [{ ...fake.thread, needsYou: waiting().find((i) => i.chatId === fake.thread.id)?.title ?? null }], agents: [OLLI, DUUNI, FEENI], leadId: DUUNI.id }));
    if (path === `/api/chats/${fake.thread.id}`) return json(route, 200, chatThreadBody(fake.thread, fake.messages, { items: fake.items.filter((i) => i.chatId === fake.thread.id) }));
    if (path.endsWith("/live")) return json(route, 200, { live: null });
    if (path === "/api/names") return json(route, 200, { entries: [], keys: [] });
    return json(route, 404, { error: "not_found" });
  });
}

/** chat.html on the fake thread, its messages drawn. */
export async function openThread(page: Page, fake: ItemsFake): Promise<ItemsFake> {
  await fakeItems(page, fake);
  await page.goto(`/chat.html?thread=${fake.thread.id}`);
  await page.locator(".chat-msg").first().waitFor();
  return fake;
}

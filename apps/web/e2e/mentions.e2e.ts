// Names in chat.html's composer (Part 5's one chat page, the @ list back): "@nu" opens the list of
// Weemuus, projects and tasks above the composer, a pick is a chip under the text and a ✓ in the
// found line, and the sent line draws its names as links. A Weemuu named at the start who isn't
// in the conversation joins it and answers ("Nuvi joins and answers this one ×"); × lets the
// conversation's own Weemuu answer. In a thread and in a new conversation, at phone, touch and
// desktop sizes, with axe. crew-server is faked (shell-fixtures.ts); screenshots go to
// test-results/mentions/ (MENTIONS_SHOTS overrides).
import { expect, test, type Page, type Route } from "@playwright/test";
import { expectNoAxeViolations, expectNoSidewaysScroll, expectTouchTargets } from "./checks.ts";
import { chatPaneBody, chatThreadBody, shellBody, type FakeMessage, type FakeThread } from "./shell-fixtures.ts";

const SHOTS = process.env.MENTIONS_SHOTS ?? "test-results/mentions";
const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const DUUNI = { id: "22222222-2222-4222-8222-222222222222", name: "Duuni", role: "Tech Lead", face: { colour: "#2E4FA3", ears: "nub" } };
const NUVI = { id: "44444444-4444-4444-8444-444444444444", name: "Nuvi", role: "Designer", face: { colour: "#7A4FA3", ears: "tuft" } };
const P = { id: "33333333-3333-4333-8333-333333333333", name: "Photon Scan" };
const T = "00000000-0000-4000-8000-000000000001";
const NEW = "00000000-0000-4000-8000-000000000009";

// GET /api/names as lean/shell.ts names() answers it: projects and live Weemuus, and the keys.
const NAMES = {
  entries: [
    { id: `project:${P.id}`, kind: "project", name: P.name, key: "PHO", terms: [], group: null },
    { id: `weemuu:${DUUNI.id}`, kind: "weemuu", name: "Duuni", terms: [], role: "Tech Lead", status: "asleep" },
    { id: `weemuu:${NUVI.id}`, kind: "weemuu", name: "Nuvi", terms: [], role: "Designer", status: "asleep" },
  ],
  keys: ["PHO"],
};
const RECORDS = [
  { name: "PHO-41", title: "502 on map.photon.example" },
  { name: "PHO-12", title: "Tuesday test run" },
];

type Fake = { posts: { path: string; body: Record<string, unknown> }[]; patches: Record<string, unknown>[]; members: (typeof DUUNI)[]; messages: FakeMessage[] };

async function serve(page: Page): Promise<Fake> {
  const fake: Fake = { posts: [], patches: [], members: [DUUNI], messages: [{ id: "m1", author: "agent", agent: DUUNI, text: "The plan for PHO-41 is ready.", at: at(9) }] };
  const row = (): FakeThread => ({ id: T, title: "Scan upload retries", members: fake.members, project: P, last: null, at: at(9) });
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const path = u.pathname;
    const method = req.method();
    if (path === "/api/shell") return json(route, 200, shellBody({ projects: { brands: [], projects: [P] }, team: [{ ...DUUNI, status: "asleep" }, { ...NUVI, status: "asleep" }] }));
    if (path === "/api/setup/state") return json(route, 200, { claimed: true, signedIn: true, next: null, claude: { installed: true, signedIn: true } });
    if (path === "/api/names") return json(route, 200, NAMES);
    if (path === "/api/names/records") {
      const q = (u.searchParams.get("q") ?? "").toLowerCase();
      return json(route, 200, { records: RECORDS.filter((r) => r.name.toLowerCase().startsWith(q) || r.title.toLowerCase().split(" ").some((w) => w.startsWith(q))) });
    }
    if (path === "/api/connections") return json(route, 200, { connections: [] });
    if (path === "/api/chats" && method === "POST") {
      const b = req.postDataJSON() as Record<string, unknown>;
      fake.posts.push({ path, body: b });
      return json(route, 201, { thread: chatThreadBody({ id: NEW, title: "New", members: [DUUNI] }, []).thread, message: null });
    }
    if (path === "/api/chats") return json(route, 200, chatPaneBody({ threads: [row()], agents: [DUUNI, NUVI], projects: [{ ...P, leadId: DUUNI.id }], tasks: [{ ref: "PHO-41", projectId: P.id, threads: 0 }], leadId: DUUNI.id }));
    const m = /^\/api\/chats\/([^/]+)(\/messages|\/live)?$/.exec(path);
    if (m) {
      if (m[2] === "/live") return json(route, 200, { live: null });
      if (m[2] === "/messages") {
        const b = req.postDataJSON() as Record<string, unknown>;
        fake.posts.push({ path, body: b });
        const msg: FakeMessage = { id: `o${fake.posts.length}`, author: "owner", text: String(b.text), at: at(0) };
        fake.messages.push(msg);
        return json(route, 202, { message: { kind: "text", stop: null, tools: null, ask: null, agent: null, ...msg } });
      }
      if (method === "PATCH") {
        const b = req.postDataJSON() as { members?: string[] };
        fake.patches.push(b);
        if (b.members) fake.members = b.members.map((id) => [DUUNI, NUVI].find((a) => a.id === id)!);
        return json(route, 200, { thread: chatThreadBody(row(), []).thread });
      }
      return json(route, 200, chatThreadBody(row(), m[1] === T ? fake.messages : []));
    }
    return json(route, 404, { error: "not_found" });
  });
  return fake;
}

const size = () => ({ phone: 390, touch: 1024, desktop: 1440 })[test.info().project.name] ?? 0;
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/${name}-${size()}.png` });
const mouse = () => test.info().project.name === "desktop";

/** Types like a person would, so the list opens on input. */
async function type(page: Page, text: string): Promise<void> {
  await page.locator("#draft").focus();
  await page.keyboard.type(text);
}

/** Picks a row: ↓ and ↵ with a mouse and keyboard, a tap on a touch screen. */
async function pick(page: Page, name: string): Promise<void> {
  const list = page.getByRole("listbox", { name: "Names" });
  await expect(list).toBeVisible();
  const opt = list.getByRole("option").filter({ has: page.locator(".names-opt__name", { hasText: new RegExp(`^${name}$`) }) });
  await expect(opt).toHaveCount(1);
  if (mouse()) {
    // ↓ until it is the one selected, then ↵.
    for (let i = 0; i < 8 && (await opt.getAttribute("aria-selected")) !== "true"; i++) await page.keyboard.press("ArrowDown");
    await expect(opt).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
  } else await opt.tap();
  await expect(list).toBeHidden();
}

test("@nu opens the list above the composer, Nuvi is picked as a chip, and the sent line links to Nuvi", async ({ page }) => {
  const fake = await serve(page);
  await page.goto(`/chat.html?thread=${T}`);
  await page.locator(".names-field").waitFor();
  await type(page, "Hi @nu");
  const list = page.getByRole("listbox", { name: "Names" });
  await expect(list).toBeVisible();
  await expect(list.locator(".names-group__head")).toHaveText(["Weemuus"]);
  await expect(list.getByRole("option").first()).toContainText("Nuvi");
  await expect(list.getByRole("option").first()).toContainText("Designer");
  // The list sits above the composer, not under it (where a phone's keyboard is).
  const pop = await page.locator(".names-pop").boundingBox();
  const form = await page.locator(".chat__compose").boundingBox();
  expect(pop!.y + pop!.height).toBeLessThanOrEqual(form!.y + 1);
  expect(pop!.y).toBeGreaterThanOrEqual(0);
  await expectNoAxeViolations(page);
  await shot(page, "list-open");
  await pick(page, "Nuvi");
  await expect(page.locator("#draft")).toHaveValue("Hi @Nuvi ");
  await expect(page.locator(".names-chip--chip")).toHaveText("@Nuvi");
  await expect(page.locator(".names-found .names-n")).toContainText("Nuvi");
  await page.keyboard.type("can you look at the icons?");
  // Not at the start: a link only; nobody joins.
  await expect(page.locator(".names-who")).toBeHidden();
  await page.locator(".chat__send").click();
  await expect.poll(() => fake.posts.length).toBe(1);
  expect(fake.posts[0]).toEqual({ path: `/api/chats/${T}/messages`, body: { text: "Hi @Nuvi can you look at the icons?" } });
  expect(fake.patches).toEqual([]);
  const sent = page.locator(".chat-msg--owner").last();
  await expect(sent.locator("a.names-sent")).toHaveText("@Nuvi");
  await expect(sent.locator("a.names-sent")).toHaveAttribute("href", `/chat.html?agent=${NUVI.id}`);
  // Weemuu's own lines link task refs too.
  await expect(page.locator(".chat-msg--agent a.name-link")).toHaveText("PHO-41");
  await expectTouchTargets(page);
  await expectNoSidewaysScroll(page);
});

test("a project and a task ref from the list, both links once sent", async ({ page }) => {
  const fake = await serve(page);
  await page.goto(`/chat.html?thread=${T}`);
  await page.locator(".names-field").waitFor();
  await type(page, "Is @pho");
  const list = page.getByRole("listbox", { name: "Names" });
  // Tasks come from the server by what was typed.
  await expect(list.locator(".names-group__head")).toHaveText(["Projects", "Records"]);
  await pick(page, "Photon Scan");
  await page.keyboard.type("done with @pho-4");
  // A phone adds "Keep as text".
  await expect(list.getByRole("option")).toHaveCount(size() === 390 ? 2 : 1);
  await expect(list.getByRole("option").first()).toContainText("502 on map.photon.example");
  await pick(page, "PHO-41");
  await expect(page.locator(".names-chip--chip")).toHaveText(["@Photon Scan", "@PHO-41"]);
  await page.keyboard.type("?");
  await page.locator(".chat__send").click();
  await expect.poll(() => fake.posts.length).toBe(1);
  expect(fake.posts[0]!.body).toEqual({ text: "Is @Photon Scan done with @PHO-41 ?" });
  const links = page.locator(".chat-msg--owner").last().locator("a.names-sent");
  await expect(links).toHaveText(["@Photon Scan", "@PHO-41"]);
  await expect(links.first()).toHaveAttribute("href", `/conversations.html?id=${P.id}`);
  await expect(links.last()).toHaveAttribute("href", "/n.html?PHO-41");
  await shot(page, "sent-links");
  await expectNoAxeViolations(page);
});

test("after Make it a task, Weemuu's note in the thread links to the new task, and so does the Weemuu's reply (WEEM-1)", async ({ page }) => {
  const fake = await serve(page);
  fake.messages.push(
    { id: "n1", author: "weemuu", kind: "note", text: "PHO-41 is set up: Fix the broken picture preview.", at: at(2) },
    { id: "m2", author: "agent", agent: DUUNI, text: "Thanks. PHO-41 is set up, and I'll do the work there.", at: at(1) },
  );
  await page.goto(`/chat.html?thread=${T}`);
  const note = page.locator(".chat-note__line").last();
  await expect(note).toContainText("is set up: Fix the broken picture preview.");
  await expect(note.getByRole("link", { name: "PHO-41" })).toHaveAttribute("href", "/n.html?PHO-41");
  await expect(page.locator(".chat-msg").last().getByRole("link", { name: "PHO-41" })).toHaveAttribute("href", "/n.html?PHO-41");
  await shot(page, "task-link");
  await expectNoAxeViolations(page);
});

test("a Weemuu at the start who isn't in the conversation joins and answers; × lets its own Weemuu answer", async ({ page }) => {
  const fake = await serve(page);
  await page.goto(`/chat.html?thread=${T}`);
  await page.locator(".names-field").waitFor();
  await type(page, "@nu");
  await pick(page, "Nuvi");
  await expect(page.locator(".names-who")).toContainText("Nuvi joins and answers this one");
  await page.keyboard.type("what do you think?");
  await page.locator(".chat__send").click();
  await expect.poll(() => fake.posts.length).toBe(1);
  expect(fake.patches).toEqual([{ members: [DUUNI.id, NUVI.id] }]);
  expect(fake.posts[0]!.body).toEqual({ text: "@Nuvi what do you think?" });
  // The draft clears once the answer is back, after the fake has counted the post: wait for it,
  // or the next "@nu" can be typed first and wiped.
  await expect(page.locator("#draft")).toHaveValue("");
  // Nuvi is in it now: the next "@Nuvi" answers without joining; × lets Duuni answer.
  await type(page, "@nu");
  await pick(page, "Nuvi");
  await expect(page.locator(".names-who")).toContainText("Nuvi answers this one");
  await page.getByRole("button", { name: "Let Nuvi not answer: the chat's own Weemuu answers" }).click();
  await expect(page.locator(".names-who")).toBeHidden();
  await page.keyboard.type("and Duuni?");
  await page.locator(".chat__send").click();
  await expect.poll(() => fake.posts.length).toBe(2);
  expect(fake.posts[1]!.body).toEqual({ text: "@Nuvi and Duuni?", to: "host" });
  expect(fake.patches).toHaveLength(1);
});

test("a new conversation has the list too; a Weemuu at the start joins it", async ({ page }) => {
  const fake = await serve(page);
  await page.goto(`/chat.html?new=1&project=${P.id}`);
  await page.locator(".names-field").waitFor();
  await type(page, "@nu");
  await pick(page, "Nuvi");
  await expect(page.locator(".names-who")).toContainText("Nuvi joins and answers this one");
  await page.keyboard.type("hello");
  await page.locator(".chat__send").click();
  await expect.poll(() => fake.posts.length).toBe(1);
  expect(fake.posts[0]).toEqual({ path: "/api/chats", body: { members: [DUUNI.id, NUVI.id], projectId: P.id, task: null, text: "@Nuvi hello" } });
});

test("Esc keeps it as text; an e-mail address never opens the list", async ({ page }) => {
  await serve(page);
  await page.goto(`/chat.html?thread=${T}`);
  await page.locator(".names-field").waitFor();
  await type(page, "mail me@nu");
  await expect(page.getByRole("listbox", { name: "Names" })).toBeHidden();
  await page.keyboard.type(" or @nu");
  await expect(page.getByRole("listbox", { name: "Names" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox", { name: "Names" })).toBeHidden();
  await expect(page.locator("#draft")).toHaveValue("mail me@nu or @nu");
});

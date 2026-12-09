// The 17 journeys of the one fixed process (plan "One fixed process", section 5), each walked as
// the owner walks it: click, see what it did, Back where the journey has one. Every size: phone,
// touch and desktop. crew-server is faked in the browser by one small server (a `world` and one
// route handler), fed with the shapes the real server sends (the *-fixtures.ts modules).
// The older navigation journeys are in nav-journeys.e2e.ts.
//
// Open findings these tests leave alone (the plan's verification, VERIFY-process.md):
//   S2: a short task's Ship card draws a stage strip; S3: when the owner verifies, the strips show
//   Verify done before it is ticked. Neither is asserted either way. The Ship card's merge, CI and
//   pull request words are being rewritten, so only the card, its two answers and that the merge
//   switch changes its line are checked.
import { expect, test, type Page, type Route } from "@playwright/test";
// First, so the fixtures below are built in the noon zone (see noon-zone.ts).
import { atNoon } from "./noon-zone.ts";
import { briefs, queueItem as groupItem } from "./briefs-fixtures.ts";
import { DESIGN_ITEM_BODY, pictures, renderSite, SITE } from "./design-fixtures.ts";
import {
  AT,
  AT_SHIP,
  DESIGN_BODY,
  FAILED,
  PROPOSED_LESSON,
  STUCK,
  stuckItem,
  VERIFY_FULL,
} from "./process-fixtures.ts";
import { NEXT_UP, NEXT_UP_MOVED, NEXT_UP_STUCK, USAGE, WORK_FULL } from "./work-fixtures.ts";
import { DUUNI, fakeItems, freshItems, openThread, THREAD_ID, type ItemsFake } from "./items-fixtures.ts";
import { fakeTask, freshTask } from "./task-fixtures.ts";
import type { FakeItem } from "./shell-fixtures.ts";
import { answeredBody, itemsBody } from "./shell-fixtures.ts";

// Times from today must print as HH:MM at any hour, also just after midnight.
atNoon();

// ---------- The fake crew-server ----------

type Item = { id: string; kind: string; title: string; status: string } & Record<string, unknown>;
type Msg = { id: string; from: "owner" | "agent"; text: string; at: string; item: null; about?: string | null };
type Write = { method: string; path: string; body: unknown };
type Answer = [number, unknown];

const SCAN_CHAT = { kind: "project", id: "scan", name: "Photon Scan" };
const MAP_CHAT = { kind: "project", id: "map", name: "Photon Map" };
const TEAM = [
  { id: "lead", name: "Duuni", role: "Tech Lead" },
  { id: "feeni", name: "Feeni", role: "Designer" },
  { id: "kooti", name: "Kooti", role: "Tester" },
];

interface World {
  messages: Msg[];
  /** Every queue item; /api/queue lists the waiting ones. */
  items: Item[];
  /** GET /api/names/<name>: each record as it is now. */
  records: Record<string, () => unknown>;
  plans: Record<string, unknown>;
  /** GET /api/work-items/PHO-21/design */
  design: unknown;
  tasks: { name: string; title: string; stage: string; you: boolean }[];
  events: { at: string; kind: string; text: string; taskId: null; about: string | null }[];
  team: typeof TEAM;
  nextUp: unknown;
  lessons: { proposed: Record<string, unknown>[]; active: Record<string, unknown>[] };
  /** Verify's checks the owner ticked (journey 14). */
  ticked: string[];
  /** Every write the page sent. */
  writes: Write[];
  /** A decision's answer instead of taking it (an item answered elsewhere). */
  refuse?: (item: Item) => Answer | null;
  /** What a taken decision changes in the world. */
  after?: (item: Item, body: { decision: string; note?: string }) => void;
  /** An owner message in the project chat: what the Tech Lead does with it. */
  onMessage?: (text: string) => void;
}

const world = (over: Partial<World> = {}): World => ({
  messages: [],
  items: [],
  records: {},
  plans: {},
  design: null,
  tasks: [],
  events: [],
  team: TEAM,
  nextUp: NEXT_UP,
  lessons: { proposed: [], active: [] },
  ticked: [],
  writes: [],
  ...over,
});

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const STATUS_OF: Record<string, string> = { approve: "approved", send_back: "sent_back", drop: "dropped" };
const inScan = (i: Item) => (i.chat as { id?: string } | undefined)?.id === "scan" || (i.project as { id?: string } | undefined)?.id === "scan";

async function fake(page: Page, w: World): Promise<void> {
  await page.route("**/api/**", async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    const m = req.method();
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    const body = m !== "GET" && req.postData() ? (req.postDataJSON() as Record<string, unknown>) : null;
    if (m !== "GET") w.writes.push({ method: m, path: p, body });
    const waiting = () => w.items.filter((i) => i.status === "waiting");

    if (p === "/api/session") return json(200, { signedIn: true, expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    if (p === "/api/health") return json(200, { status: "ok", service: "crew-server" });
    if (p === "/api/team") return json(200, { members: w.team.map((t) => ({ ...t, status: "working", paused: false, doing: null, waitingFor: null, lastActive: AT, budget: null })), working: w.team.length, waiting: 0 });
    if (p === "/api/projects") return json(200, { brands: [{ id: "photon", name: "Photon", projects: [{ id: "scan", name: "Photon Scan" }, { id: "map", name: "Photon Map" }] }], projects: [] });

    // The project chat and its status line.
    if (p === "/api/projects/scan/chat") return json(200, { project: { id: "scan", name: "Photon Scan", canRead: true }, lead: { id: "lead", name: "Duuni" }, messages: w.messages, updates: [], replying: false, activity: [], live: null, replyError: null });
    if (p === "/api/projects/scan/chat/messages" && m === "POST") {
      const sent = body as { text: string; about?: string };
      const own: Msg = { id: `m${w.messages.length + 1}`, from: "owner", text: sent.text, at: new Date().toISOString(), item: null, about: sent.about ?? null };
      w.messages.push(own);
      w.onMessage?.(sent.text);
      return json(202, { message: own });
    }
    if (p === "/api/projects/scan/status") {
      const mine = waiting().filter(inScan);
      return json(200, {
        doing: [],
        waiting: { count: mine.length, first: mine[0] ? { itemId: mine[0].id, title: mine[0].title } : null },
        lastDone: null,
        month: { runs: 52, limit: 120 },
        waitingItems: mine.map((i) => ({ itemId: i.id, kind: i.kind, title: i.title, at: i.createdAt ?? AT, about: i.name ?? (i.words as { name?: string } | undefined)?.name ?? null, group: i.group ?? null })),
        events: w.events,
        tasks: w.tasks,
      });
    }

    // Needs you over the item table (part 6): the waiting asks as items, and the one answer route.
    if (p === "/api/items") {
      const who = (id: unknown) => w.team.find((t) => t.id === id);
      return json(200, itemsBody(waiting().map((i) => {
        const a = who(i.agentId);
        const c = i.chat as { kind?: string; id?: string; name?: string } | undefined;
        return { id: i.id, kind: i.kind, title: i.title, why: i.why as string, agent: a ? { id: a.id, name: a.name, role: a.role } : null, chatId: c?.id ?? null, chatTitle: c?.name ?? null, taskRef: (i.name as string | undefined) ?? null, createdAt: (i.createdAt as string | undefined) ?? AT };
      })));
    }
    const answered = /^\/api\/items\/([^/]+)\/answer$/.exec(p);
    if (answered && m === "POST") {
      // A proposed lesson is answered as its item (part 8).
      const l = w.lessons.proposed.find((x) => x.itemId === answered[1]);
      const lessonItem = answered[1]!;
      if (l) {
        w.lessons.proposed = w.lessons.proposed.filter((x) => x !== l);
        if ((body as { choice?: string }).choice === "yes") w.lessons.active.unshift({ ...l, state: "active", activatedAt: "2026-12-01T10:00:00.000Z" });
        return json(200, answeredBody({ id: lessonItem, kind: "lesson", title: String(l.text) }, { choice: (body as { choice?: string }).choice ?? "yes" }));
      }
      const item = w.items.find((i) => i.id === answered[1]);
      if (!item || item.status !== "waiting") return json(409, { error: "answered", message: "This was answered already." });
      const choice = (body as { choice?: string }).choice;
      Object.assign(item, { status: choice === "no" ? "dropped" : "approved" });
      return json(200, answeredBody({ id: item.id, kind: item.kind, title: item.title }, { choice: choice ?? "yes" }));
    }
    if (p === "/api/queue") return json(200, { items: waiting() });
    const one = /^\/api\/queue\/([^/]+)$/.exec(p);
    if (one) {
      const item = w.items.find((i) => i.id === one[1]);
      return item ? json(200, { item }) : json(404, { error: "not_found" });
    }
    const decide = /^\/api\/queue\/([^/]+)\/(decision|answers)$/.exec(p);
    if (decide && m === "POST") {
      const item = w.items.find((i) => i.id === decide[1]);
      if (!item) return json(404, { error: "not_found" });
      const refused = w.refuse?.(item);
      if (refused) return json(...refused);
      if (item.status === "withdrawn") return json(409, { error: "replaced", message: `This was replaced by revision ${String(item.replacedBy)} of ${String(item.name)}. Nothing changed.` });
      if (item.status !== "waiting") return json(409, { error: "already_decided" });
      const d = decide[2] === "answers" ? { decision: (body as { answers: { plan: string } }).answers.plan === "approve" ? "approve" : "send_back" } : (body as { decision: string; note?: string });
      Object.assign(item, { status: STATUS_OF[d.decision], decidedBy: "owner", decidedAt: new Date().toISOString(), note: d.note ?? null });
      w.after?.(item, d);
      return json(200, { item });
    }
    const plan = /^\/api\/plans\/([0-9a-f-]{36})$/.exec(p);
    if (plan) return w.plans[plan[1]!] ? json(200, w.plans[plan[1]!]) : json(404, { error: "not_found" });

    // Records by name.
    if (p === "/api/names") return json(200, { keys: ["PHO", "PMAP"] });
    const name = /^\/api\/names\/([A-Z]+-\d+)$/.exec(p);
    if (name) return w.records[name[1]!] ? json(200, w.records[name[1]!]!()) : json(404, { error: "not_found" });

    // A task's own routes: its design, its pictures, the owner's ticks, its place in Next up.
    if (p === "/api/work-items/PHO-21/design") return w.design ? json(200, w.design) : json(404, { error: "not_found" });
    const pic = /\/render\/(1-(?:390|1280)-(?:light|dark)\.png)$/.exec(p);
    if (pic) return route.fulfill({ status: 200, contentType: "image/png", body: pictures.get(pic[1]!)! });
    if (/\/design\/r1\/file\/\d$/.test(p)) return route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", headers: { "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'; sandbox" }, body: SITE(false) });
    if (/^\/api\/work-items\/[A-Z]+-\d+\/ticks$/.test(p) && m === "POST") {
      const t = body as { check: string; ok: boolean };
      w.ticked = t.ok ? [...new Set([...w.ticked, t.check])] : w.ticked.filter((k) => k !== t.check);
      return json(200, { checks: VERIFY_FULL.map(([k]) => ({ key: k, ok: w.ticked.includes(k) })) });
    }
    if (p === "/api/work-items/PHO-25/rank" && m === "PUT") return json(200, (w.nextUp = NEXT_UP_MOVED));
    if (/^\/api\/work-items\/[A-Z]+-\d+\/rank$/.test(p) && m === "PUT") return json(409, { error: "waits", message: "PHO-23 waits for PHO-24, so it can't go ahead of it." });

    // Work.
    if (p === "/api/next-up") return json(200, w.nextUp);
    if (p === "/api/usage") return json(200, USAGE);
    if (p === "/api/chats") return json(200, { chats: [{ agentId: "lead", name: "Duuni", role: "Tech Lead", lastMessage: null, waiting: 0 }] });
    if (p === "/api/work") return json(200, { inProgress: [], proposed: [], done: [], doneTotal: 0, proposals: { perWeek: 2, agents: [] } });

    // Lessons.
    if (p === "/api/lessons") return json(200, { proposed: w.lessons.proposed, active: w.lessons.active, max: 25, projects: [] });
    return json(404, { error: "not_found" });
  });
}

async function go(page: Page, w: World, path: string): Promise<void> {
  await page.goto(path);
  await page.locator("main h1").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}

const isPhone = (page: Page) => page.viewportSize()!.width < 760;

// ---------- Part 7: tasks over lean.task, asks as item cards, Work's one answer ----------

/** The items fake with Duuni's task thread (PHS-41). */
const leanFake = (items: FakeItem[]): ItemsFake => {
  const f = freshItems(items);
  f.thread = { ...f.thread, members: [DUUNI], task: "PHS-41" };
  f.messages = [{ id: "m1", author: "agent", agent: DUUNI, text: "On it.", at: f.thread.at ?? AT }];
  return f;
};
const leanRow = (ref: string, title: string, stage: string) => ({ id: ref, title, name: ref, project: { id: "p1", name: "Photon Scan" }, process: null, agent: "Duuni", agentId: DUUNI.id, goal: "", stage, doneWhen: [], limits: [], stuck: null, note: null, sentBack: false, proof: null, updatedAt: AT });
/** GET /api/work as part 7 answers it: rows, Now, this month and New task's choices. */
async function leanWork(page: Page, rows: unknown[], lanes: unknown = null): Promise<void> {
  await page.route("**/api/work", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ inProgress: rows, proposed: [], done: [], doneTotal: 0, proposals: { perWeek: 0, agents: [] }, ...(lanes ? { lanes: { ...(lanes as object), lanes: [] }, month: USAGE } : {}), choices: { projects: [{ id: "p1", name: "Photon Scan", access: "ship" }, { id: "p2", name: "Photon Map", access: "read" }], agents: [{ id: DUUNI.id, name: "Duuni", role: "Tech Lead" }] } }),
    }),
  );
}
const strip = (page: Page) => page.getByRole("list", { name: "Stages" });
const shot = async (page: Page, name: string) => {
  if (test.info().project.name !== "touch") await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
};
/** The record's facts: at the side on a wide window, under the strip on a phone. */
const facts = (page: Page, name: string) => (isPhone(page) ? page.getByRole("group", { name: `About ${name}` }) : page.getByRole("complementary", { name: `About ${name}` }));

// ---------- The journeys ----------

test("1. A task born in a thread: the Weemuu proposes it, the owner makes it a task, and Work lists it", async ({ page }) => {
  const fake = leanFake([{ id: "prop-1", kind: "proposal", title: "Duuni proposes: Upload health per photo kiosk", why: "Customers ask which posts are sending.", agent: DUUNI, chatId: THREAD_ID, taskRef: null, payload: { title: "Upload health per photo kiosk", projectId: "p1" } }]);
  await openThread(page, fake);
  const c = page.locator(".item-card--proposal");
  await expect(c.getByRole("heading")).toHaveText("Duuni proposes: Upload health per photo kiosk");
  await shot(page, "01-proposal");
  await c.getByRole("button", { name: "Make it a task" }).click();
  await expect(page.locator(".item-card--done")).toContainText("You made it a task.");
  expect(fake.posts).toEqual([["/api/items/prop-1/answer", { choice: "yes" }]]);
  await leanWork(page, [leanRow("PHS-42", "Upload health per photo kiosk", "approved")]);
  await go(page, world(), "/work.html");
  await expect(page.getByRole("tabpanel").getByRole("link", { name: /PHS-42/ })).toHaveAttribute("href", "/n.html?PHS-42");
});

test("2. The record: the strip, a click on each stage, and its checks", async ({ page }) => {
  const w = world({ records: { "PHO-21": () => WORK_FULL } });
  await fake(page, w);
  await go(page, w, "/n.html?PHO-21");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Upload health per photo kiosk");
  await expect(strip(page).getByRole("button")).toHaveCount(8);
  await expect(strip(page).getByRole("button", { name: "Build, now" })).toHaveAttribute("aria-pressed", "true");
  // Each stage, pressed in turn, shows its own panel with its own checks.
  const checks: [string, number][] = [["Brief", 4], ["Design", 2], ["Review", 1], ["Plan", 2], ["Build", 4], ["Verify", 4], ["Use", 1], ["Ship", 3]];
  for (const [stage, n] of checks) {
    const b = strip(page).getByRole("button", { name: new RegExp(`^${stage},`) });
    await b.click();
    await expect(b).toHaveAttribute("aria-pressed", "true");
    await expect(strip(page).locator("[aria-pressed=true]")).toHaveCount(1);
    const panel = page.getByRole("region", { name: stage, exact: true });
    await expect(panel.getByRole("heading", { level: 2 })).toHaveText(stage);
    await expect(panel.getByRole("listitem")).toHaveCount(n);
  }
  // Who ticked: the Brief's yes was the owner's, Build's first check Duuni's, Verify's not yet.
  await strip(page).getByRole("button", { name: /^Brief,/ }).click();
  await expect(page.getByRole("region", { name: "Brief", exact: true })).toContainText(/You · \d\d:\d\d/);
  await strip(page).getByRole("button", { name: /^Verify,/ }).click();
  await expect(page.getByRole("region", { name: "Verify", exact: true })).toContainText("Screenshots side by side with Weemuu's renders of the design");
  await expect(page.getByRole("region", { name: "Verify", exact: true })).toContainText("not yet");
  await shot(page, "02-record-verify");
});

test("3. The plan card: OK in the thread, the record shows the plan OK'd, and Back returns to the thread", async ({ page }) => {
  const fake = leanFake([{ id: "plan-1", kind: "plan", title: "Duuni's plan for PHS-41: Pool size on catalog-api", why: "Read the env file, then set PG_POOL_SIZE.", agent: DUUNI, chatId: THREAD_ID, taskRef: "PHS-41", payload: { steps: ["Read the env file", "Set PG_POOL_SIZE and restart"] } }]);
  const t = freshTask({ plan: { revision: 1, summary: "Read the env file, then set PG_POOL_SIZE.", steps: ["Read the env file", "Set PG_POOL_SIZE and restart"], itemId: "plan-1" } });
  await openThread(page, fake);
  await fakeTask(page, fake, t);
  const c = page.locator(".item-card--plan");
  await expect(c.getByRole("list", { name: "The steps" }).locator("li")).toHaveText(["Read the env file", "Set PG_POOL_SIZE and restart"]);
  await shot(page, "03-plan-card");
  await c.getByRole("button", { name: "OK the plan" }).click();
  await expect(page.locator(".item-card--done")).toContainText("You OK'd the plan.");
  await page.getByRole("link", { name: "Open PHS-41" }).click();
  await expect(page).toHaveURL(/\/n\.html\?PHS-41$/);
  await expect(page.getByRole("region", { name: "Plan" }).locator(".record-steps__state").first()).toHaveText("OK'd");
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`chat\\.html\\?thread=${THREAD_ID}$`));
});

test("4. Verify's screenshot pairs and Use, as the record shows them today", async ({ page, browser }) => {
  await renderSite(browser);
  const w = world({ records: { "PHO-21": () => AT_SHIP(false) }, design: DESIGN_BODY });
  await fake(page, w);
  await go(page, w, "/n.html?PHO-21");
  await strip(page).getByRole("button", { name: /^Verify,/ }).click();
  const verify = page.getByRole("region", { name: "Verify", exact: true });
  await expect(verify).toContainText("Kooti");
  for (const [, text] of VERIFY_FULL) await expect(verify).toContainText(text);
  await expect(verify.getByText(/^Kooti · \d\d:\d\d$/)).toHaveCount(4);
  // S4: the screenshot pairs Kooti compared aren't shown on the record yet; nothing asserts them here.
  await strip(page).getByRole("button", { name: /^Use,/ }).click();
  const use = page.getByRole("region", { name: "Use", exact: true });
  await expect(use).toContainText("Every journey clicked through on the test stack, with screenshots");
  await expect(use.getByText(/^Feeni · \d\d:\d\d$/)).toBeVisible();
  // What Verify compares against: Weemuu's renders of the design, on Review, and full size.
  await strip(page).getByRole("button", { name: /^Review,/ }).click();
  const review = page.getByRole("region", { name: "Review", exact: true });
  await expect(review.getByRole("img")).toHaveCount(4);
  await expect(review).toContainText("Rendered by Weemuu from Feeni's hand-in");
  await shot(page, "04-review");
  await review.getByRole("button", { name: "Open full size", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "PHO-21, the design, full size" });
  await expect(dlg).toBeVisible();
  await page.goBack();
  await expect(dlg).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Upload health per photo kiosk");
});

test("5. Handed in at Ship and at Work: Ship it merges, Done takes it, and the cards say so differently", async ({ page }) => {
  const files = [{ path: "src/config.py", added: 6, removed: 2 }];
  const pr = { number: 7, url: "https://github.com/example-org/catalog-api/pull/7" };
  const fake = leanFake([
    { id: "ship-1", kind: "ship", title: "Duuni handed in PHS-41: Pool size", agent: DUUNI, chatId: THREAD_ID, taskRef: "PHS-41", payload: { branch: "work", files, pr, pushedBranch: "weemuu/duuni/phs-41" } },
    { id: "rev-1", kind: "result_to_review", title: "Duuni handed in PHS-43: README line", agent: DUUNI, chatId: THREAD_ID, taskRef: "PHS-43", payload: { branch: "work", files, pr: { ...pr, number: 8 }, pushedBranch: "weemuu/duuni/phs-43" } },
  ]);
  await openThread(page, fake);
  const ship = page.locator(".item-card--ship");
  const review = page.locator(".item-card--result_to_review");
  await expect(ship).toContainText("Ship it merges the pull request once its checks pass.");
  await expect(review).not.toContainText("merges");
  await expect(ship.getByRole("link", { name: /Pull request #7/ })).toHaveAttribute("href", pr.url);
  await shot(page, "05-ship-and-review");
  await ship.getByRole("button", { name: "Ship it" }).click();
  await review.getByRole("button", { name: "Done" }).click();
  await expect(page.locator(".item-card--done")).toHaveText(["You said ship it: Weemuu merges it.Undo", "You took it: done.Undo"]);
  expect(fake.posts.map((x) => x[0])).toEqual(["/api/items/ship-1/answer", "/api/items/rev-1/answer"]);
});

test("6. A failed check: a repair step and Verify again; then three misses, Stuck, and the task's Stuck item", async ({ page }) => {
  let rec: unknown = FAILED;
  const w = world({ records: { "PHO-21": () => rec } });
  await fake(page, w);
  await go(page, w, "/n.html?PHO-21");
  // The miss, in words, on Verify; the repair Weemuu added, then Verify again.
  const verify = page.getByRole("region", { name: "Verify", exact: true });
  await expect(verify).toContainText("Differs · phone, journey 1: “No clip for 34 min” wraps onto two lines.");
  await expect(verify).toContainText("Repair 1 of 2 in Verify. Weemuu added step PHO-21.6 for Duuni");
  const steps = page.getByRole("region", { name: "Steps in Verify" }).getByRole("listitem");
  await expect(steps).toHaveText([/^PHO-21\.3Verify\b.*Failed 1 check$/, /^PHO-21\.6Repair: keep the quiet line on one line at 390 px · repair, added by Weemuu/, /^PHO-21\.7Verify again\b.*Next$/]);
  await expect(facts(page, "PHO-21")).toContainText("Verify again · Kooti");
  await shot(page, "06-repair");
  // The third miss: Stuck. The plan stops and the owner gets one Stuck item.
  rec = STUCK;
  w.items = [stuckItem];
  await go(page, w, "/n.html?PHO-21");
  await expect(facts(page, "PHO-21")).toContainText("Stuck · waits for you");
  await expect(facts(page, "PHO-21")).toContainText("2 of 2");
  // The Stuck item waits on Needs you (part 6: one item table, answered in place with the card).
  await go(page, w, "/queue.html");
  const card = page.getByRole("article", { name: stuckItem.title });
  await expect(card).toContainText(/Verify failed a third time/);
  await shot(page, "06-stuck-needs");
  await card.getByRole("button", { name: "Yes" }).click();
  await expect(page.getByText("You said yes.")).toBeVisible();
  expect(w.writes.filter((x) => x.path.endsWith("/answer")).map((x) => x.body)).toEqual([{ choice: "yes" }]);
});

test("7. A task from to do to done, with no stage strip: its state in words", async ({ page }) => {
  const fake = leanFake([]);
  const t = freshTask({ state: "todo" });
  await fakeItems(page, fake);
  await fakeTask(page, fake, t);
  await go(page, world(), "/n.html?PHS-41");
  await expect(strip(page)).toHaveCount(0);
  await expect(page.locator(".record-state")).toContainText("Waiting to start.");
  await page.getByRole("button", { name: "Start PHS-41" }).click();
  t.running = true;
  await page.reload();
  await expect(page.locator(".record-state")).toContainText("Duuni is working on it.");
  t.state = "review";
  t.running = false;
  await page.reload();
  await expect(page.locator(".record-state")).toContainText("Handed in: it waits for your review.");
  t.state = "done";
  await page.reload();
  await expect(page.locator(".record-state")).toContainText("Done and merged.");
  // Done: nothing to start or push again; only Delete for good (task-delete.ts).
  await expect(page.locator(".record-actions").getByRole("button")).toHaveText(["Delete for good"]);
  await shot(page, "07-done");
});

test("8. A send-back: the hand-in goes back to Duuni with the owner's word, and Undo brings the card back", async ({ page }) => {
  const fake = leanFake([{ id: "rev-1", kind: "result_to_review", title: "Duuni handed in PHS-41: Pool size", agent: DUUNI, chatId: THREAD_ID, taskRef: "PHS-41", payload: { branch: "work", files: [{ path: "src/config.py", added: 6, removed: 2 }] } }]);
  await openThread(page, fake);
  const c = page.locator(".item-card--result_to_review");
  await c.getByRole("button", { name: "Send back" }).click();
  await expect(page.locator(".item-card--done")).toContainText("You sent it back to Duuni.");
  await page.locator(".item-card--done").getByRole("button", { name: /^Undo/ }).click();
  await expect(page.locator(".item-card--result_to_review").getByRole("button", { name: "Done" })).toBeVisible();
  expect(fake.posts.map((x) => x[0])).toEqual(["/api/items/rev-1/answer", "/api/items/rev-1/undo"]);
});

test("9. A plan revised: version 2 on the record, one card for it", async ({ page }) => {
  const fake = leanFake([{ id: "plan-2", kind: "plan", title: "Duuni's plan for PHS-41: Pool size", why: "Also the phone layout.", agent: DUUNI, chatId: THREAD_ID, taskRef: "PHS-41", payload: { steps: ["Read the env file", "Set PG_POOL_SIZE", "Check the phone layout"], revision: 2 } }]);
  const t = freshTask({ plan: { revision: 2, summary: "Also the phone layout.", steps: ["Read the env file", "Set PG_POOL_SIZE", "Check the phone layout"], itemId: "plan-2" } });
  await fakeItems(page, fake);
  await fakeTask(page, fake, t);
  await go(page, world(), "/n.html?PHS-41");
  await expect(page.getByRole("region", { name: "Plan (version 2)" }).getByRole("listitem")).toHaveCount(3);
  await expect(page.getByRole("region", { name: "Waits for you" }).locator(".item-card")).toHaveCount(1);
});

test("10. Three proposals in Needs you: each answered on its own, no approve-all", async ({ page }) => {
  const prop = (n: number) => ({ id: `prop-${n}`, kind: "proposal", title: `Duuni proposes: idea ${n}`, agent: DUUNI, chatId: THREAD_ID, taskRef: null, payload: { title: `idea ${n}`, projectId: "p1" } });
  const fake = leanFake([prop(1), prop(2), prop(3)]);
  await fakeItems(page, fake);
  await go(page, world(), "/queue.html");
  await expect(page.getByRole("button", { name: /approve all|yes to all/i })).toHaveCount(0);
  await page.locator(".item-card--proposal").first().getByRole("button", { name: "Make it a task" }).click();
  await expect.poll(() => fake.posts.length).toBe(1);
  expect(fake.items.filter((i) => i.state === "yes").map((i) => i.id)).toEqual(["prop-1"]);
});

test("11. One project's Work: its tasks only, and New task starts in that project", async ({ page }) => {
  await leanWork(page, [leanRow("PHS-41", "Pool size on catalog-api", "working"), { ...leanRow("PMAP-4", "Night mode", "working"), project: { id: "p2", name: "Photon Map" } }]);
  await go(page, world(), "/work.html?project=p1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Photon Scan · Work");
  await expect(page.getByRole("tabpanel").getByRole("link", { name: /PMAP-4/ })).toHaveCount(0);
  await page.getByRole("button", { name: "New task" }).click();
  await expect(page.getByRole("form", { name: "New task" }).getByLabel("Project")).toHaveValue("p1");
});

test("12. Needs you grouped by chat, each ask answered on its own, no approve-all", async ({ page }) => {
  const b = briefs()[0]!;
  const brief = { ...groupItem(b, 0, ago(60)), kind: "plan", chat: SCAN_CHAT, project: { id: "scan", name: "Photon Scan" } };
  const designItem = { ...DESIGN_ITEM_BODY, createdAt: ago(55), chat: SCAN_CHAT, project: { id: "scan", name: "Photon Scan" } };
  const map = { id: "33333333-3333-4333-8333-333333333333", kind: "proposal", agentId: "lead", taskId: null, name: "PMAP-4", title: "Proposal: Night mode for the map", why: "Night mode for the map.", status: "waiting", createdAt: ago(50), chat: MAP_CHAT };
  const access = { id: "55555555-5555-4555-8555-555555555500", kind: "access", agentId: "lead", taskId: null, title: "Read access to photon-licemodel", why: "Read only, for the LENS-6 brief.", status: "waiting", createdAt: ago(30) };
  const w = world({ items: [brief, designItem, map, access] });
  await fake(page, w);
  await go(page, w, "/queue.html");
  await expect(page.getByText("4 waiting · each answered on its own · no “approve all”")).toBeVisible();
  await expect(page.locator(".needs-group__head")).toHaveText([/^Photon Scan/, /^Photon Map/, /^Not from a conversation/]);
  await expect(page.getByRole("button", { name: /approve all|all of them/i })).toHaveCount(0);
  await shot(page, "12-needs");
  if (page.viewportSize()!.width < 760) return;
  // The picked ask (the oldest) is answered beside the list; three left: the next is the hero.
  await page.locator(".needs-detail").getByRole("button", { name: "OK the plan" }).click();
  await expect(page.getByRole("list", { name: "Answered lately" })).toContainText("You OK'd the plan.");
  await expect(page.locator(".needs-hero .item-card")).toHaveCount(1);
  expect(w.writes.filter((x) => x.path.endsWith("/answer")).map((x) => x.path)).toEqual([`/api/items/${brief.id}/answer`]);
});


test("13. Work: Now per Weemuu, and a stuck task holding Duuni", async ({ page }) => {
  await leanWork(page, [], NEXT_UP);
  // Work opens on the Pipeline; Now per Weemuu is on the List tab.
  await go(page, world(), "/work.html#active");
  const now = page.getByRole("list", { name: /^Now/ }).getByRole("listitem");
  await expect(now.first()).toContainText("Duuni · PHO-11 Scan API: retry on 502");
  await expect(page.getByRole("heading", { name: /^Next up for/ })).toHaveCount(0);
  await shot(page, "13-work");
  await page.unrouteAll();
  await leanWork(page, [], NEXT_UP_STUCK);
  // The same address again: only its hash differs, so a blank page first makes it a real load.
  await page.goto("about:blank");
  await go(page, world(), "/work.html#active");
  await expect(page.getByText("LENS-5 is stuck, and its work lives in Duuni's copy.")).toBeVisible();
  await expect(now.first()).toContainText("Held by LENS-5, which is stuck");
  await page.getByRole("link", { name: "Answer LENS-5" }).click();
  await expect(page).toHaveURL(/\/n\.html\?item=q-stuck-1$/);
});

test("14. Only Duuni on the team: New task offers Duuni alone, and the record says Duuni does it", async ({ page }) => {
  await leanWork(page, []);
  await go(page, world(), "/work.html");
  await page.getByRole("button", { name: "New task" }).click();
  await expect(page.getByRole("form", { name: "New task" }).getByLabel("Who does it").locator("option")).toHaveText(["Duuni · Tech Lead"]);
  const fake = leanFake([]);
  await page.unrouteAll();
  await fakeItems(page, fake);
  await fakeTask(page, fake, freshTask());
  await go(page, world(), "/n.html?PHS-41");
  await expect(page.locator(".record-state")).toContainText("Duuni");
});

test("15. Lessons: a Weemuu's proposed one, the owner's yes through its item, and it is in use", async ({ page }) => {
  const w = world({ lessons: { proposed: [{ ...PROPOSED_LESSON }], active: [] } });
  await fake(page, w);
  await go(page, w, "/lessons.html");
  const proposed = page.getByRole("region", { name: "Proposed by Duuni · PHS-4" });
  await expect(proposed).toContainText("Restart the service after an env change.");
  await shot(page, "15-proposed");
  await proposed.getByRole("button", { name: "Add the lesson" }).click();
  await expect(page.getByText("Added. Every run in Photon Scan reads it from now on.").first()).toBeVisible();
  await expect(page.getByRole("list", { name: "In use" }).getByRole("listitem").first()).toContainText("Restart the service after an env change.");
  expect(w.writes.map((x) => [x.path, x.body])).toEqual([[`/api/items/${String(PROPOSED_LESSON.itemId)}/answer`, { choice: "yes" }]]);
  await shot(page, "15-in-use");
});

// Journey 16 is Telegram's: Approve on a brief and on Ship, only "Open" on a design-and-plan card,
// and a press on an item answered or replaced meanwhile. No Telegram buttons exist in the web; the
// buttons themselves are covered by crew-server's notify/telegram.db.test.ts. This walks the same
// rule as the web shows it, on Needs you.
test("16. An ask answered elsewhere (Telegram) reads as answered in the web", async ({ page }) => {
  const fake = leanFake([{ id: "plan-1", kind: "plan", title: "Duuni's plan for PHS-41", agent: DUUNI, chatId: THREAD_ID, taskRef: "PHS-41", payload: { steps: ["a"] } }]);
  await openThread(page, fake);
  fake.fail = { status: 409, message: "This was answered already." };
  await page.locator(".item-card--plan").getByRole("button", { name: "OK the plan" }).click();
  await expect(page.locator(".item-card--plan [role=alert]")).toHaveText("This was answered already.");
});

test("17. Old links at rollout: an ask's link lands on its task's record, at its card", async ({ page }) => {
  const fake = leanFake([{ id: "plan-1", kind: "plan", title: "Duuni's plan for PHS-41", agent: DUUNI, chatId: THREAD_ID, taskRef: "PHS-41", payload: { steps: ["a"] } }]);
  await fakeItems(page, fake);
  await fakeTask(page, fake, freshTask({ plan: { revision: 1, summary: "s", steps: ["a"], itemId: "plan-1" } }));
  await go(page, world(), "/n.html?item=plan-1");
  await expect(page).toHaveURL(/\/n\.html\?PHS-41#record-answer-plan-1$/);
  await expect(page.getByRole("region", { name: "Waits for you" }).locator(".item-card--plan")).toBeVisible();
});

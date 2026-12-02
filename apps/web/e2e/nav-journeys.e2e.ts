// The ten journeys of the navigation review (step 14), each as the owner walks it: click,
// check where it lands, press Back, check the page is back in place. Every size: phone,
// touch and desktop. crew-server is faked in the browser; no server is ever reached.
import { expect, test, type Page, type Route } from "@playwright/test";
import { DESIGNS, LIST } from "./projects-fixtures.ts";
import { agentPageBody, chatPaneBody, chatThreadBody, itemsBody, shellBody, type FakeItem } from "./shell-fixtures.ts";

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const AT = new Date(Date.now() - 30 * 60_000).toISOString();
const P = "photon-map";
const S1 = "aaaaaaaa-1111-4111-8111-111111111111";
const PLAN_ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const uuid = (n: number) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
// The designs, with real ids, so one design has its own address.
const ids = new Map(DESIGNS.items.map((i, n) => [i.id, uuid(n + 1)]));
const DESIGN_VIEW = { ...DESIGNS, items: DESIGNS.items.map((i) => ({ ...i, id: ids.get(i.id)!, overrides: (i as { overrides?: string }).overrides ? ids.get((i as { overrides?: string }).overrides!) : undefined, picture: i.title === "Gallery detail panel" })) };
const GALLERY = ids.get("gallery")!;

const member = (id: string, name: string, role: string) => ({ id, name, role, status: "working", paused: false, doing: null, waitingFor: null, lastActive: AT, budget: null });
// "Test Lead" isn't a cast name, and has a cast role: its face must still be one face (finding 9).
const TEAM = { members: [member("lead", "Duuni", "Tech Lead"), member("formi", "Formi", "Industrial designer"), member("tl2", "Test Lead", "Tech Lead")], working: 3, waiting: 0 };
const PLAN = {
  id: PLAN_ID, goal: "Winch drum. A model and a drawing.", summary: "Formi models the drum.", status: "approved", leadAgentId: "lead",
  steps: [{ id: "s1", title: "3D model", goal: "STEP and STL", agentId: "formi", doneWhen: ["x"], review: true, taskId: "t1", stage: "working" }],
  ownerDecisions: [], doneWhen: ["STEP and STL of the drum"], costCapUsd: 15, costSoFarUsd: 4.1, branch: "plan/0f0e", approvedAt: AT,
};
const project = { id: P, name: "Photon Map" };
const ask = (n: number, kind: string, name: string | null, over: Record<string, unknown> = {}): { id: string; kind: string; agentId: string; title: string; name?: string; chatId?: string; chatTitle?: string } & Record<string, unknown> => ({ id: uuid(100 + n), kind, agentId: "lead", taskId: null, title: `Plan: thing ${n}`, why: "Because.", status: "waiting", createdAt: AT, ...(name ? { name, project } : {}), ...over });

interface World {
  /** The task's thread in Chat (part 5): closed once its task is done (part 7). */
  closed: boolean;
  threadItems: FakeItem[];
  signedIn: boolean;
  asks: ReturnType<typeof ask>[];
  chat: { id: string; from: string; text: string; at: string; item: null }[];
  posts: { path: string; body: unknown }[];
}
const world = (over: Partial<World> = {}): World => ({
  closed: false,
  threadItems: [],
  signedIn: true,
  asks: [],
  chat: [
    { id: "m1", from: "owner", text: "How is the map server?", at: AT, item: null },
    { id: "m2", from: "agent", text: "photon01 is at 81% disk, fix it. Also look at the new Gallery detail panel.", at: AT, item: null },
  ],
  posts: [],
  ...over,
});

const SERVER = {
  connection: { id: S1, kind: "server", provider: "ssh", label: "photon01", status: "ok", statusReason: null, roles: [], readable: true, testedAt: AT, lastUsedAt: null, createdAt: AT, updatedAt: AT, secretHint: null, config: { host: "203.0.113.11", user: "weemuu", port: 22, access: "read_only", flags: {} } },
  checkedAt: AT, checking: false, error: null,
  memory: { usedPct: 40, used: 1, total: 2 }, disk: { usedPct: 81, used: 65 * 2 ** 30, total: 80 * 2 ** 30 }, load: { one: 0.2, five: 0.2, fifteen: 0.2 },
  services: [{ name: "api", kind: "docker", group: "app", state: "running", detail: null, restarts24h: null }],
  deploys: [], flags: {}, schedule: { everyHours: null },
  projects: [{ id: P, name: "Photon Map", services: ["api"], urls: ["https://map.photon.example"] }],
};
const MAP = { projectId: P, checkedAt: AT, parts: [{ name: "api", fromRepo: true, server: { id: S1, label: "photon01" }, service: "api", state: "running", deploy: null, issue: null, declaredIn: "deploy/compose.yml" }], servers: [{ id: S1, label: "photon01", checkedAt: AT }] };
/** GET /api/projects/:id (lean projects.ts ProjectDetail): the chat's column and crumb read it. */
const DETAIL = {
  id: P,
  name: "Photon Map",
  key: "PMAP",
  about: "Albums, studios and galleries on one map",
  brand: { id: "photon", name: "Photon" },
  brandId: "photon",
  access: { level: "read", at: AT, by: "owner", words: "The team reads the code and answers. Nothing changes." },
  repos: [{ fullName: "example-org/photon-map", position: 0, cloned: true }],
  servers: [{ id: S1, label: "photon01" }],
  team: [{ id: "lead", name: "Duuni", role: "tech_lead" }, { id: "des1", name: "Ingrid", role: "designer" }],
  views: [{ kind: "designs", counts: { real: 2, progress: 2, retired: 1 } }, { kind: "architecture", counts: { real: 1, progress: 0, retired: 0 } }],
};
/** Made of › Architecture, with where it runs (what map.html showed). */
const ARCH_VIEW = { project: { id: P, name: "Photon Map", brand: { id: "photon", name: "Photon" } }, kind: "architecture", keeper: null, checkedAt: AT, refreshing: false, otherViews: ["designs"], items: [], differs: [], sources: { files: [], partial: false }, designer: null, access: "read", runs: MAP };
const SHOW = {
  project: DETAIL,
  status: { doing: [], waiting: { count: 0, first: null }, lastDone: null, month: null },
  description: { description: null, writing: false, error: null, writer: { id: "lead", name: "Duuni" }, off: null },
};
const RECORD = { name: "PHO-12", kind: "plan", planId: PLAN_ID, taskId: null, of: null, project, plan: PLAN, task: null, who: { formi: "Formi", lead: "Duuni" }, stepNames: { s1: "PHO-12.1" } };
// A lone task (a proposal, not a plan step) by Test Lead: \`who\` holds only the plan's names, so the
// record must take the task's own agentId for the face and the link (N1).
const LONE_TASK = {
  name: "WEE-1", kind: "task", planId: null, taskId: "t9", of: null, project: null, plan: null, who: { formi: "Formi", lead: "Duuni" }, stepNames: {},
  task: {
    task: { id: "t9", title: "Add a README", agent: "Test Lead", agentId: "tl2", goal: "A README for the repo.", stage: "proposed", doneWhen: [{ text: "A README", ticked: false }], limits: [], stuck: null, note: null, sentBack: false, proof: null, updatedAt: AT },
    report: null, timeline: [], timelineTotal: 0,
  },
};
const UPDATES = [{ id: "t1:5", taskId: "t1", at: AT, kind: "pr", text: "Draft pull request #12 opened on GitHub", detail: null, link: { href: "https://github.com/example-org/photon-map/pull/12", label: "Open it on GitHub" }, pictures: [], name: "PHO-12" }];
const CONTEXT = { repos: [{ repo: "example-org/photon-map", branch: "main", pulledAt: AT, cloned: true, usedBy: [{ id: "crew", name: "Weemuu" }] }], servers: [{ id: S1, label: "photon01", checkedAt: AT, ok: true, load: 0.2 }], tools: [], designs: [] };

async function fake(page: Page, w: World): Promise<void> {
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    const m = req.method();
    if (m !== "GET") w.posts.push({ path: p, body: req.postData() ? JSON.parse(req.postData()!) : null });
    if (p === "/api/session") {
      if (m === "POST") {
        w.signedIn = true;
        const sent = req.postDataJSON() as { next?: string | null };
        return json(route, 200, { signedIn: true, expiresAt: new Date(Date.now() + 3_600_000).toISOString(), next: sent.next ?? null });
      }
      return w.signedIn ? json(route, 200, { signedIn: true, expiresAt: new Date(Date.now() + 3_600_000).toISOString() }) : json(route, 401, { error: "signed_out" });
    }
    if (p === "/api/health") return json(route, 200, { status: "ok", service: "crew-server" });
    if (!w.signedIn) return json(route, 401, { error: "signed_out" });
    if (p === "/api/shell") return json(route, 200, shellBody({ projects: LIST, team: TEAM, waiting: w.asks.length }));
    if (p === "/api/projects") return json(route, 200, LIST);
    if (p === "/api/team") return json(route, 200, TEAM);
    if (/^\/api\/agents\/[^/]+$/.test(p) && p !== "/api/agents/faces") {
      const a = agentPageBody(TEAM, p.split("/")[3]!);
      return a ? json(route, 200, a) : json(route, 404, { error: "not_on_team" });
    }
    if (p === "/api/queue") return json(route, 200, { items: w.asks });
    // Needs you over the item table (part 6): the asks as items, each with its Weemuu.
    if (p === "/api/items")
      return json(route, 200, itemsBody(w.asks.map((a) => {
        const m = TEAM.members.find((x) => x.id === a.agentId);
        return { id: a.id, kind: a.kind, title: a.title, agent: m ? { id: m.id, name: m.name, role: m.role } : null, chatId: a.chatId ?? null, chatTitle: a.chatTitle ?? null, taskRef: a.name ?? null };
      })));
    const one = /^\/api\/queue\/([0-9a-f-]{36})$/.exec(p);
    if (one) return json(route, 200, { item: w.asks.find((a) => a.id === one[1]) });
    if (p === "/api/names") {
      if (url.searchParams.get("task") === "t1") return json(route, 200, { name: "PHO-12.1" });
      return json(route, 200, { keys: ["PHO", "WEE"] });
    }
    if (p === "/api/names/PHO-12" || p === "/api/names/PHO-14") return json(route, 200, { ...RECORD, name: p.slice(11) });
    if (p === "/api/names/WEE-1") return json(route, 200, LONE_TASK);
    if (p === "/api/connections") return json(route, 200, { connections: [SERVER.connection] });
    if (p === "/api/servers") return json(route, 200, { servers: [SERVER] });
    if (p === `/api/projects/${P}`) return json(route, 200, DETAIL);
    if (p === `/api/projects/${P}/show`) return json(route, 200, SHOW);
    if (p === `/api/projects/${P}/context`) return json(route, 200, CONTEXT);
    if (p === `/api/projects/${P}/made-of`) return json(route, 200, url.searchParams.get("view") === "designs" ? DESIGN_VIEW : ARCH_VIEW);
    if (p.startsWith("/api/design-items/") && p.endsWith("/picture")) return route.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#1F6E8C"/></svg>' });
    if (/^\/api\/projects\/[a-z0-9-]+\/chat\/messages$/.test(p)) {
      const msg = { id: `m${w.chat.length + 1}`, from: "owner", text: (req.postDataJSON() as { text: string }).text, at: new Date().toISOString(), item: null };
      w.chat.push(msg);
      return json(route, 202, { message: msg });
    }
    const chat = /^\/api\/projects\/([a-z0-9-]+)\/chat$/.exec(p);
    if (chat) {
      const pr = [...LIST.brands.flatMap((b) => b.projects), ...LIST.projects].find((x) => x.id === chat[1]);
      return json(route, 200, { project: { id: chat[1], name: pr?.name ?? chat[1], canRead: true }, lead: { id: "lead", name: "Duuni" }, messages: chat[1] === P ? w.chat : [], updates: chat[1] === P ? UPDATES : [], replying: false, activity: [], live: null, replyError: null });
    }
    // The task's thread (chat.html?thread=), part 5's routes.
    const DUUNI = { id: "lead", name: "Duuni", role: "Tech Lead" };
    const thread = { id: THREAD, title: "PHO-12 · Winch drum", members: [DUUNI], task: "PHO-12", project, closed: w.closed, at: AT };
    if (p === "/api/chats" && m === "GET") return json(route, 200, chatPaneBody({ threads: [thread], agents: [DUUNI], leadId: "lead" }));
    if (p === `/api/chats/${THREAD}`) return json(route, 200, chatThreadBody(thread, [{ id: "m1", author: "owner", text: "How is PHO-12 going?", at: AT }, { id: "m2", author: "agent", agent: DUUNI, text: "Formi has the model; the drawing sheet is next.", at: AT }], { items: w.threadItems }));
    if (p.endsWith("/live")) return json(route, 200, { live: null });
    const answer = /^\/api\/items\/([^/]+)\/answer$/.exec(p);
    if (answer) {
      const i = w.threadItems.find((x) => x.id === answer[1])!;
      Object.assign(i, { state: "yes", answer: { choice: (req.postDataJSON() as { choice: string }).choice } });
      return json(route, 200, { item: { ...i, why: "", chatTitle: null, taskRef: "PHO-12", project: null, answeredAt: AT, answeredBy: "owner", createdAt: AT, agent: { ...DUUNI, face: null } } });
    }
    if (p === "/api/chats/formi") return json(route, 200, { agent: { id: "formi", name: "Formi", role: "Industrial designer" }, messages: [], replying: false });
    if (p === "/api/chats") return json(route, 200, { chats: [{ agentId: "lead", name: "Duuni", role: "Tech Lead", lastMessage: null, waiting: 0 }, { agentId: "formi", name: "Formi", role: "Industrial designer", lastMessage: null, waiting: 0 }] });
    if (p === "/api/work")
      return json(route, 200, {
        inProgress: [{ id: "t1", title: "Winch drum", name: "PHO-12", project, process: null, agent: "Formi", agentId: "formi", goal: "A model and a drawing.", stage: "working", doneWhen: [], limits: [], stuck: null, note: null, sentBack: false, proof: null, updatedAt: AT }],
        proposed: [], done: [], doneTotal: 0, proposals: { perWeek: 0, agents: [] },
        choices: { projects: [{ id: P, name: "Photon Map", access: "work" }], agents: [{ id: "formi", name: "Formi", role: "Industrial designer" }] },
      });
    return json(route, 404, { error: "not_found" });
  });
}

async function go(page: Page, path: string, w: World = world()): Promise<World> {
  await fake(page, w);
  await page.goto(path);
  await page.locator("main").first().waitFor();
  return w;
}
const isPhone = (page: Page) => page.viewportSize()!.width < 760;
/** With JOURNEY_SHOTS=<folder>, a screenshot at each step, to look at (step 14's click-through). */
async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.JOURNEY_SHOTS;
  if (!dir) return;
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${dir}/${name}-${test.info().project.name}.png` });
}
const THREAD = "d7000000-0000-4000-8000-000000000012";
/** PHO-12's thread in Chat (was the project chat page, project-chat.html). */
const projectChat = `/chat.html?thread=${THREAD}`;
/** The project chat once its messages (and the names and servers in them) are drawn. */
async function chatReady(page: Page): Promise<void> {
  await expect(page.locator(".chat-msg--agent").first()).toBeVisible();
}

test("1. A task's thread opens its record, and Back returns to the thread", async ({ page }) => {
  await go(page, projectChat);
  await chatReady(page);
  await shot(page, "j1-a-thread");
  await page.getByRole("link", { name: "Open PHO-12" }).click();
  await expect(page).toHaveURL(/\/n\.html\?PHO-12$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Winch drum");
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${projectChat.replace("?", "\\?")}$`));
  await chatReady(page);
});

test("2. A record's Discuss opens Chat about its task, and Back returns to the record", async ({ page }) => {
  await go(page, "/n.html?PHO-12");
  await page.getByRole("heading", { level: 1 }).waitFor();
  await page.locator(".app-head").getByRole("link", { name: "Discuss" }).click();
  await expect(page).toHaveURL(new RegExp(`/chat\\.html\\?task=PHO-12&project=${P}$`));
  await shot(page, "j2-a-discuss");
  await page.goBack();
  await expect(page).toHaveURL(/\/n\.html\?PHO-12$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Winch drum");
});

test("3. Look at the designs on a pick card in the thread, pick one, and the card says which", async ({ page }) => {
  const w = world({ threadItems: [{ id: "pick-1", kind: "design_pick", title: "Pick the gallery panel", agent: { id: "lead", name: "Duuni", role: "Tech Lead" }, chatId: THREAD, taskRef: "PHO-12", payload: { options: [{ id: GALLERY, title: "Gallery detail panel", picture: `/api/design-items/${GALLERY}/picture` }, { id: uuid(9), title: "Plain list" }] } }] });
  await go(page, projectChat, w);
  await chatReady(page);
  const card = page.locator(".item-card--design_pick");
  await expect(card.getByRole("img", { name: "Gallery detail panel" })).toBeVisible();
  await shot(page, "j3-a-pick");
  await card.getByRole("button", { name: "Gallery detail panel" }).click();
  await expect(page.locator(".item-card--done")).toContainText("You picked Gallery detail panel.");
});

test("4. Work's row opens its record, and Back returns to Work", async ({ page }) => {
  await go(page, "/work.html");
  await page.getByRole("link", { name: /Winch drum/ }).click();
  await expect(page).toHaveURL(/\/n\.html\?PHO-12$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/work\.html$/);
  await expect(page.getByRole("link", { name: /Winch drum/ })).toBeVisible();
});

test("5. A server's projects: What runs where, its address in a new tab, and Back to the server", async ({ page }) => {
  await go(page, `/servers.html#${S1}`);
  const here = page.getByRole("region", { name: "Projects here" });
  await expect(here.getByRole("link", { name: "map.photon.example" })).toHaveAttribute("target", "_blank");
  await shot(page, "j5-a-server-projects");
  await here.getByRole("link", { name: "What runs where" }).click();
  await expect(page).toHaveURL(new RegExp(`/project\\.html\\?id=${P}&view=architecture#runs$`));
  await expect(page.getByRole("heading", { name: "Where it runs" })).toBeVisible();
  await shot(page, "j5-b-map");
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/servers\\.html#${S1}$`));
  await expect(page.getByRole("region", { name: "Projects here" })).toBeVisible();
});

test("6. Needs you: open an ask's conversation, Back to the same tab and ask", async ({ page }) => {
  test.skip(isPhone(page), "beside the list from 760 px; a phone opens the card in place (queue.e2e)");
  const chat = { chatId: uuid(90), chatTitle: "Winch drum" };
  const asks = [ask(1, "plan", "PHO-14", chat), ask(2, "plan", "PHO-12", chat), ask(3, "result_to_review", null), ask(4, "always_ask", null), ask(5, "stuck", null)];
  await go(page, "/queue.html", world({ asks }));
  await page.getByRole("tab", { name: /^Plans/ }).click();
  await page.locator(".needs-row__pick").filter({ hasText: "PHO-12" }).click();
  await expect(page).toHaveURL(new RegExp(`#plans/${asks[1]!.id}$`));
  await shot(page, "j6-a-needs-you");
  await page.getByRole("link", { name: "Open “Winch drum”" }).click();
  await expect(page).toHaveURL(new RegExp(`/chat\\.html\\?thread=${uuid(90)}$`));
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`#plans/${asks[1]!.id}$`));
  await expect(page.locator(".needs-row.is-on")).toContainText("PHO-12");
  await shot(page, "j6-b-back-in-place");
});


test("7. A record and its Weemuu's page link to each other, and Back returns", async ({ page }) => {
  await go(page, "/n.html?PHO-12");
  await page.getByRole("complementary", { name: "About PHO-12" }).or(page.locator(".record-side")).first().getByRole("link", { name: "Formi" }).click();
  await expect(page).toHaveURL(/\/weemuu\.html\?id=formi$/);
  await shot(page, "j7-a-weemuu-page");
  await expect(page.getByRole("link", { name: "Talk to Formi" })).toHaveAttribute("href", "/chat.html?agent=formi");
  await page.goBack();
  await expect(page).toHaveURL(/\/n\.html\?PHO-12$/);
});

test("8. Show and Present: Back closes Present, then returns to the task's thread", async ({ page }) => {
  await go(page, projectChat);
  await chatReady(page);
  await page.goto(`/show.html?id=${P}`);
  await page.getByRole("button", { name: "Present" }).click();
  const present = page.getByRole("dialog", { name: /tech review/ });
  await expect(present).toBeVisible();
  await shot(page, "j8-b-present");
  await page.goBack();
  await expect(present).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/show\\.html\\?id=${P}$`));
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${projectChat.replace("?", "\\?")}$`));
});

test("9. Signed out on a deep link: Sign in comes back to it; on a phone Back closes the drawer first", async ({ page }) => {
  const w = world({ signedIn: false });
  await go(page, "/n.html?PHO-12", w);
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/?next=%2Fn.html%3FPHO-12");
  await shot(page, "j9-a-signed-out");
  await page.getByRole("link", { name: "Sign in" }).click();
  await page.getByLabel("Owner password").fill("x");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/n\.html\?PHO-12$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Winch drum");
  if (!isPhone(page)) return;
  await page.getByRole("button", { name: /^Menu/ }).click();
  const drawer = page.getByRole("dialog", { name: "Menu" });
  await expect(drawer).toBeVisible();
  await shot(page, "j9-c-drawer");
  await page.goBack();
  await expect(drawer).toBeHidden();
  await expect(page).toHaveURL(/\/n\.html\?PHO-12$/);
});

test("10. A done task's thread is read-only: it says so, and its record is a link away", async ({ page }) => {
  await go(page, projectChat, world({ closed: true }));
  await chatReady(page);
  await expect(page.locator(".chat-readonly")).toBeVisible();
  await expect(page.getByRole("textbox", { name: /Message/ })).toHaveCount(0);
  await shot(page, "j10-a-read-only");
  await page.getByRole("link", { name: "Open PHO-12" }).click();
  await expect(page).toHaveURL(/\/n\.html\?PHO-12$/);
});

test("11. One face per Weemuu: the same colour and ears on Team, Needs you, its own page and a task's record", async ({ page }) => {
  const looks: string[] = [];
  const look = async () => {
    await expect(page.locator("main").getByText("Test Lead").first()).toBeAttached();
    await expect(page.locator("main .wf[data-colour]").first()).toBeAttached();
    return page.evaluate(() => {
      // Test Lead's own face: from the words naming Test Lead (and no one else), the nearest face
      // around them. Not the first face on the page: that is Duuni's, and it once hid N1.
      const names = [...document.querySelectorAll<HTMLElement>("main *")].filter((el) => el.children.length === 0 && /Test Lead/.test(el.textContent ?? "") && !/Duuni|Formi/.test(el.textContent ?? ""));
      for (const n of names) {
        for (let p = n.parentElement; p && p.tagName !== "MAIN"; p = p.parentElement) {
          const mine = p.querySelector<HTMLElement>(".wf[data-colour]");
          if (mine) return `${mine.dataset.colour}/${mine.dataset.ears}`;
        }
      }
      return "none";
    });
  };
  await go(page, "/team.html");
  looks.push(await look());
  await go(page, "/queue.html", world({ asks: [ask(1, "plan", null, { agentId: "tl2", title: "Test Lead's plan" })] }));
  looks.push(await look());
  await go(page, "/weemuu.html?id=tl2");
  looks.push(await look());
  // A lone task's record: the Who face is the same, and its link opens Test Lead's own page.
  await go(page, "/n.html?WEE-1");
  const who = page.locator(".record-who");
  await expect(who.getByRole("link", { name: "Test Lead" })).toBeVisible();
  looks.push(await who.locator(".wf[data-colour]").first().evaluate((el: HTMLElement) => `${el.dataset.colour}/${el.dataset.ears}`));
  expect(looks).not.toContain("none");
  // Not Duuni's face, whichever page: the test must look at Test Lead's own.
  expect(looks[0]).not.toMatch(/^#2E4FA3/i);
  expect(new Set(looks).size, looks.join(" | ")).toBe(1);
  await who.getByRole("link", { name: "Test Lead" }).click();
  await expect(page).toHaveURL(/\/weemuu\.html\?id=tl2$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Test Lead");
});

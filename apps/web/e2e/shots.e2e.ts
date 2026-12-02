// Screenshots of the shell for a look by eye: Needs you, a project chat and Team, at each size.
// Skipped unless SHOTS_DIR names a folder: SHOTS_DIR=/tmp/shots pnpm a11y e2e/shots.e2e.ts
import { test, type Route } from "@playwright/test";
import { agentPageBody } from "./shell-fixtures.ts";

const dir = process.env.SHOTS_DIR;
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

const PROJECTS = {
  brands: [
    { id: "photon", name: "Photon", projects: [{ id: "scan", name: "Photon Scan", team: [], views: [] }, { id: "map", name: "Photon Map", team: [], views: [] }] },
    { id: "earnestio", name: "earnest.io", projects: [{ id: "light", name: "Light API", team: [], views: [] }] },
    { id: "weemuu", name: "Weemuu", projects: [{ id: "app", name: "Weemuu app", team: [], views: [] }] },
  ],
  projects: [],
};
const TEAM = {
  members: [
    { id: "d", name: "Duuni", role: "Tech Lead", status: "working", doing: "Reading deploy/compose.yml", paused: false },
    { id: "f", name: "Feeni", role: "Designer", status: "waiting", doing: "Proposal: the analyzer dashboard, version B", paused: false },
    { id: "o", name: "Formi", role: "Industrial designer", status: "working", doing: "Drawing sheet for PHO-12.2", paused: false },
    { id: "k", name: "Kooti", role: "Tester", status: "asleep", doing: null, paused: false },
  ],
  working: 2,
  waiting: 1,
};
const ITEMS = [
  { id: "11111111-1111-4111-8111-111111111111", kind: "proposal", agentId: "d", taskId: null, title: "Proposal: Stream uploads to disk", why: "The api container passes its memory limit on long uploads.", status: "waiting", createdAt: ago(12) },
  { id: "22222222-2222-4222-8222-222222222222", kind: "result_to_review", agentId: "f", taskId: null, title: "Review the analyzer dashboard", why: "Two versions, side by side.", status: "waiting", createdAt: ago(40) },
  { id: "33333333-3333-4333-8333-333333333333", kind: "access", agentId: "o", taskId: null, title: "Read access to photon-scan", why: "To check the flange sizes in cad/winch_drum.py.", status: "waiting", createdAt: ago(90) },
];
const THREAD = {
  project: { id: "scan", name: "Photon Scan", canRead: true },
  lead: { id: "d", name: "Duuni" },
  messages: [
    { id: "m1", from: "owner", text: "Uploads to Photon Scan sometimes fail with a 502. Why?", at: ago(30), item: null },
    { id: "m2", from: "agent", text: "The 502s come from Caddy on eu-b-photon01: the api container passes its memory limit on long uploads and restarts. I have written the fix up as a plan for you to approve.", at: ago(28), item: null },
  ],
  replying: false,
  activity: [],
  replyError: null,
};
const STATUS = {
  doing: [{ taskId: "t2", title: "Stream uploads to disk", agent: "Duuni", since: ago(5) }],
  waiting: { count: 1, first: { itemId: "q1", title: "Plan: stream uploads to disk" } },
  lastDone: null,
  month: { runs: 52, limit: 120 },
  waitingItems: [{ itemId: "q1", kind: "plan", title: "Plan: stream uploads to disk", at: ago(2) }],
  events: [],
};

const amt = (used: number, limit: number, level = "ok") => ({ used, limit, level });
const USAGE = {
  plan: "normal",
  stopped: false,
  month: { start: "2026-11-01T00:00:00.000Z", resets: "2026-12-01T00:00:00.000Z" },
  atLeast: false,
  warnAt: 0.8,
  team: { runs: amt(120, 520), hours: amt(8.5, 52), estimatedUsd: amt(76.1, 240) },
  agents: [
    { agentId: "d", agent: "Duuni", ownCap: true, atLeast: false, runs: amt(60, 260), hours: amt(4, 26), estimatedUsd: amt(41.2, 120) },
    { agentId: "o", agent: "Formi", ownCap: false, atLeast: false, runs: amt(40, 260), hours: amt(3, 26), estimatedUsd: amt(22.1, 60) },
    { agentId: "f", agent: "Feeni", ownCap: false, atLeast: false, runs: amt(20, 260), hours: amt(1.5, 26), estimatedUsd: amt(12.8, 60) },
  ],
  trials: null,
};
const STOPS = {
  stops: [
    { at: "2026-11-25T22:14:00.000Z", action: "budget.agent_paused", agentId: "o", summary: "Paused Formi at its monthly cost cap ($60)." },
    { at: "2026-11-21T10:02:00.000Z", action: "watchdog.self_wake", agentId: "d", summary: "Duuni woke itself: the run was cancelled and Duuni paused." },
  ],
};

for (const [name, path] of [
  ["needs-you", "/queue.html"],
  ["chat", "/chat.html?project=scan"],
  ["team", "/team.html"],
  ["weemuu", "/weemuu.html?id=d"],
] as const) {
  test(`shot: ${name}`, async ({ page }, info) => {
    test.skip(!dir, "SHOTS_DIR not set");
    await page.route("**/api/**", (route: Route) => {
      const p = new URL(route.request().url()).pathname;
      const json = (status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
      if (p === "/api/projects") return json(200, PROJECTS);
      if (p === "/api/project-states") return json(200, { states: { scan: "needs", map: "resting", light: "moving", app: "resting" } });
      if (p === "/api/queue") return json(200, { items: ITEMS });
      if (p === "/api/team") return json(200, TEAM);
          if (/^\/api\/agents\/[^/]+$/.test(p) && p !== "/api/agents/faces") {
      const a = agentPageBody(TEAM, p.split("/")[3]!);
      return a ? json(200, a) : json(404, { error: "not_on_team" });
    }
      if (p === "/api/usage") return json(200, USAGE);
      if (p === "/api/budgets/stops") return json(200, STOPS);
      if (p === "/api/agents/d/hand") return json(200, { hand: null });
      if (p === "/api/agents/d/now") return json(200, { live: false, task: { id: "t2", title: "Stream uploads to disk" }, run: { id: "r1", status: "succeeded", startedAt: ago(30), finishedAt: ago(25) }, steps: [], paused: null });
      if (p === "/api/projects/scan/chat") return json(200, THREAD);
      if (p === "/api/projects/scan/status") return json(200, STATUS);
      if (p === "/api/names") return json(200, { keys: ["PHO"] });
      if (p === "/api/memory") return json(200, { notes: [{ id: "n1", text: "Deploys go through ops, after a yes." }, { id: "n2", text: "photon01 and photon02 are production: read only." }] });
      if (p === "/api/memory/lines") return json(200, { lines: [] });
      if (p === "/api/changes") return json(200, { lines: [] });
      if (p === "/api/projects/scan/chat/live") return json(200, { live: null });
      return json(404, { error: "not_found" });
    });
    await page.goto(path);
    await page.locator(".app-head").waitFor({ state: "attached" });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${dir}/${name}-${info.project.name}.png` });
    // On a phone, the drawer too (once, over Needs you).
    if (name === "needs-you" && info.project.name === "phone") {
      await page.getByRole("button", { name: /^Menu/ }).click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${dir}/drawer-phone.png` });
    }
  });
}

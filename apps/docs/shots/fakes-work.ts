// Fakes for the chat and Work shots, copied from apps/web/e2e/chat.e2e.ts and pipeline.e2e.ts
// (their fakes are inline there) with the test-only rows taken out and the names made the docs'
// made-up team. Read-only: a shot never posts.
import { allowItem, chatPaneBody, chatThreadBody, type FakeMessage, type FakeThread } from "../../web/e2e/shell-fixtures.ts";
import { CHOICES } from "../../web/e2e/work-fixtures.ts";
import type { Page, Route } from "./shoot.ts";

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

// Chat (chat.e2e.ts).
const OLLI = { id: "c5000000-0000-4000-8000-000000000001", name: "Olli", role: "Ops", face: { colour: "#C2552D", ears: "tuft" } };
const DUUNI = { id: "c5000000-0000-4000-8000-000000000002", name: "Duuni", role: "Tech Lead", face: { colour: "#3D5FA8", ears: "nub" } };
const P = { id: "p1", name: "Photon Scan" };
export const T1 = "00000000-0000-4000-8000-000000000001";
const T2 = "00000000-0000-4000-8000-000000000002";
const T3 = "00000000-0000-4000-8000-000000000003";
const PEER = "00000000-0000-4000-8000-000000000004";
const DONE = "00000000-0000-4000-8000-000000000005";

const threads = (): FakeThread[] => [
  { id: T1, title: "502 on map.photon.example", members: [OLLI], project: P, task: "PHO-41", needsYou: "Wants to change photon02 · Allow?", last: { who: "Olli", text: "I need your yes once.", at: ago(4) }, at: ago(4) },
  { id: PEER, title: "Was PG_POOL_SIZE renamed?", members: [OLLI, DUUNI], project: P, task: "PHO-41", peer: { from: OLLI, to: DUUNI }, last: { who: "Duuni", text: "Yes, in PR #212.", at: ago(7) }, at: ago(7) },
  { id: T2, title: "Ops, day to day", members: [OLLI], pinned: true, last: { who: "You", text: "Remind me Friday", at: ago(60 * 24) }, at: ago(60 * 24) },
  { id: T3, title: "Analyzer into the compose stack", members: [DUUNI], project: P, last: { who: "Duuni", text: "The plan is ready.", at: ago(60 * 30) }, at: ago(60 * 30) },
  { id: DONE, title: "Tuesday test run", members: [DUUNI], project: P, task: "PHO-12", closed: true, last: { who: "Duuni", text: "All passed.", at: ago(60 * 90) }, at: ago(60 * 90) },
];

const T1_MESSAGES = (): FakeMessage[] => [
  { id: "m1", author: "owner", text: "map.photon.example gives 502 since this morning. Can you look?", at: ago(10) },
  { id: "m2", author: "agent", agent: OLLI, text: "Found it. `catalog-api` stops at start with **KeyError**.", at: ago(9), tools: { calls: 5, seconds: 41, what: "Looked at photon02", items: [
    { t: "say", text: "Let me look at the service." },
    { t: "step", id: "a", tool: "ssh", arg: "photon02, systemctl status catalog-api", result: "exit 3 · 12 lines", ok: true },
    { t: "step", id: "b", tool: "Read", arg: "deploy/compose.yml", result: "54 lines", ok: true },
    { t: "step", id: "c", tool: "Read", arg: "src/site_data/config.py", result: "88 lines", ok: true },
    { t: "step", id: "d", tool: "Bash", arg: "git log -S PG_POOL_SIZE", result: "No such command", ok: false },
  ] } },
  { id: "m3", author: "agent", agent: OLLI, kind: "ask", text: "Was PG_POOL_SIZE renamed in the last deploy?", at: ago(8), ask: { chatId: PEER, from: { ...OLLI }, to: { ...DUUNI }, status: "answered", messages: 2 } },
  { id: "m4", author: "agent", agent: OLLI, text: "Duuni says it was renamed in PR #212, but the env file on photon02 still sets the old name. I'd add the new name and restart the service: that needs your yes once.", at: ago(5) },
];

/**
 * Chat with five threads and thread T1 (a 502 on photon02) open, with its Allow card. `narrow`
 * leaves out the ask card and the "1 more on PHO-41" pill, which run past a phone's edge today.
 */
export async function fakeChat(page: Page, narrow = false): Promise<void> {
  const pane = chatPaneBody({ threads: threads(), agents: [DUUNI, OLLI], projects: [{ ...P, leadId: DUUNI.id }], tasks: [{ ref: "PHO-41", projectId: P.id, threads: 2 }, { ref: "PHO-12", projectId: P.id, threads: 1, done: true }], leadId: DUUNI.id });
  const messages: Record<string, FakeMessage[]> = { [T1]: T1_MESSAGES().filter((m) => !narrow || m.kind !== "ask") };
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/setup/state") return json(route, 200, { claimed: true, signedIn: true, next: null, claude: { installed: true, signedIn: true } });
    if (path === "/api/chats") return json(route, 200, pane);
    const m = /^\/api\/chats\/([^/]+)(\/live)?$/.exec(path);
    if (m) {
      if (m[2]) return json(route, 200, { live: null });
      const id = m[1]!;
      const row = threads().find((t) => t.id === id) ?? threads()[0]!;
      return json(route, 200, chatThreadBody({ ...row, agentMode: "manual" }, messages[id] ?? [], { items: id === T1 ? [allowItem({ id: "i1", agent: OLLI, server: "photon02", task: "PHO-41", chatId: T1, commands: ["echo PG_POOL_SIZE=10 >> /etc/catalog-api.env", "systemctl restart catalog-api"], createdAt: ago(3) })] : [], siblings: id === T1 && !narrow ? [threads()[1]!] : [] }));
    }
    if (path === "/api/names") return json(route, 200, { entries: [], keys: [] });
    return json(route, 404, { error: "not_found" });
  });
}

// Work's Pipeline (pipeline.e2e.ts, alive.e2e.ts): the floor and each card's honest line.
const row = (o: Record<string, unknown>) => ({ goal: "", doneWhen: [], limits: [], stuck: null, note: null, sentBack: false, proof: null, process: null, updatedAt: ago(5), stage: "working", path: "full", running: false, turnDue: false, inLine: false, parent: null, parts: [], waitsFor: null, asks: 0, askKinds: [], forOwner: false, paused: false, nudges: 0, quietSince: ago(2), lastRun: null, live: null, shippingWhy: null, ...o });
const live = (kind: string, what: string, o: Record<string, unknown> = {}) => ({ phase: "tool", kind, what, startedAt: ago(8), stepAt: ago(0.7), lastAt: ago(0.2), open: false, test: null, ...o });
const mate = (agentId: string, name: string, role: string, roleWord: string) => ({ agentId, name, role, roleWord, paused: false, dri: null, heldBy: null, task: null });
const SCAN = { id: "p1", name: "Photon Scan" };
const MAP = { id: "photon-map", name: "Photon Map" };
const LIGHT = { id: "light", name: "Light API" };
export const PIPELINE = {
  inProgress: [
    row({ id: "1", name: "LIG-3", title: "Calm grey palette for the light chart", project: LIGHT, agent: "Duuni", agentId: "lead", step: "brief", stepAt: ago(5), running: true, live: live("read", "Reading docs/palette.md") }),
    row({ id: "2", name: "PMAP-4", title: "Night mode for the map", project: MAP, agent: "Feeni", agentId: "feeni", step: "design", stepAt: ago(180), stage: "review" }),
    row({ id: "3", name: "PHO-15", title: "Lens chart legend", project: SCAN, agent: "Kooti", agentId: "kooti", step: "brief", stepAt: ago(40), stage: "approved", inLine: true, turnDue: true, waitsFor: { name: "PHO-14", handedIn: false } }),
    row({ id: "4", name: "PHO-14", title: "Upload health per photo kiosk", project: SCAN, agent: "Kooti", agentId: "kooti", step: "build", stepAt: ago(60), running: true, live: live("write", "Editing src/kiosk.ts") }),
    row({ id: "5", name: "PHO-22", title: "Typo on the upload page", project: SCAN, agent: "Duuni", agentId: "lead", step: "verify", path: "small", stepAt: ago(20), turnDue: true }),
    row({ id: "6", name: "PHO-11", title: "Scan API: retry on 502", project: SCAN, agent: "Duuni", agentId: "lead", step: "plan", stepAt: ago(90), stuck: { reason: "Stopped: the server restarted", note: null, code: "lost", at: ago(12) }, lastRun: { status: "lost", endedAt: ago(12) } }),
  ],
  proposed: [],
  done: [],
  doneTotal: 0,
  proposals: { perWeek: 2, agents: [] },
  choices: CHOICES,
  lanes: { now: [mate("lead", "Duuni", "tech_lead", "Tech Lead"), mate("feeni", "Feeni", "designer", "Designer"), mate("kooti", "Kooti", "tester", "Tester")], lanes: [], stuck: [], summary: { working: 2, waiting: 1 } },
};

export async function fakeWork(page: Page): Promise<void> {
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/names") return json(route, 200, { entries: [], keys: [] });
    return json(route, 200, PIPELINE);
  });
}

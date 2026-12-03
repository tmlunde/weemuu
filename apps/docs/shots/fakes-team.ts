// Fakes for the docs shots of Team, a Weemuu's page, Who's next?, Lessons and Members, copied from
// the inline fakes in apps/web/e2e (team.e2e.ts, weemuu.e2e.ts, hire.e2e.ts, lessons.e2e.ts,
// members.e2e.ts) with only made-up names, and read-only: no POST changes anything.
import { LESSON_PROJECTS, lesson, PROPOSED_LESSON, SEED_LESSONS } from "../../web/e2e/process-fixtures.ts";
import type { Page, Route } from "./shoot.ts";

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

/** Answers every API call from `answers` (path → body); anything else is a 404. */
export async function fake(page: Page, answers: (path: string, method: string) => unknown): Promise<void> {
  await page.route("**/api/**", (route) => {
    const req = route.request();
    const body = answers(new URL(req.url()).pathname, req.method());
    return body === undefined ? json(route, 404, { error: "not_found" }) : json(route, 200, body);
  });
}

// Team (team.e2e.ts).
const OPUS = { id: "claude-opus-5-5", name: "Opus" };
const SONNET = { id: "claude-sonnet-5-5", name: "Sonnet" };
type M = { id: string; name: string; role: string; way: string | null; status?: string; doing?: string | null; paused?: boolean; stage?: string };
const member = (m: M) => ({ status: "asleep", doing: null, paused: false, stage: "live", mode: "manual", model: OPUS, month: { usd: 0, runs: 0, hours: 0 }, ...m });
export const DUUNI_ID = "11111111-1111-4111-8111-111111111111";
export const TEAM_MEMBERS = [
  member({ id: DUUNI_ID, name: "Duuni", role: "Tech Lead", way: "finisher", status: "working", doing: "PHS-41 Pool size on catalog-api" }),
  member({ id: "a2", name: "Feeni", role: "Designer", way: "explorer", status: "waiting", doing: "PHS-4 Dashboard, version B" }),
  member({ id: "a3", name: "Formi", role: "Industrial designer", way: "maker" }),
  member({ id: "a4", name: "Olli", role: "Ops", way: "finisher", status: "working", doing: "Reading the catalog-api logs" }),
];
/** The nav's team (GET /api/shell) for these pages: the same ids, each with its saved face. */
const FACES: Record<string, { colour: string; ears: string }> = {
  [DUUNI_ID]: { colour: "#3D5FA8", ears: "nub" },
  a2: { colour: "#B04A8C", ears: "flop" },
  a3: { colour: "#2E8B6A", ears: "tuft" },
  a4: { colour: "#C2552D", ears: "tuft" },
};
export const SHELL_TEAM = TEAM_MEMBERS.map((m) => ({ id: m.id, name: m.name, role: m.role, status: m.status, face: FACES[m.id]! }));
const role = (id: string, label: string, name: string, way: string | null) => ({ id, label, name, way, personality: `You are {name}, the team's ${label}.`, kits: [], brief: `A ${label} brief.` });
export const CHOICES = [
  role("designer", "Designer", "Lumo", "explorer"),
  role("tech_lead", "Tech Lead", "Tech Lead 2", "finisher"),
  role("writer", "Writer", "Ordo", "finisher"),
  role("ops", "Ops", "Vakki", "finisher"),
  role("industrial_designer", "Industrial designer", "Formi", "explorer"),
  role("tester", "Tester", "Kooti", "skeptic"),
];
const SUGGESTION = { role: "tester", way: "skeptic", name: "Kooti", why: "Feeni dreams it up and Duuni plans it. Nobody tries to break it before you see it." };
export const HIRES = { next: CHOICES[5], choices: CHOICES, suggestion: SUGGESTION, you: "explorer", youName: "Ada", sandbox: { ok: true, repo: "example/crew-sandbox" }, model: "claude-opus-5-5", hires: [], trials: false };
const ASK = { id: "11111111-1111-4111-8111-111111111112", kind: "design_pick", state: "open", title: "Dashboard, version B", why: "Two versions, side by side.", agent: { id: "a2", name: "Feeni", role: "Designer", face: null }, chatId: "c1", chatTitle: null, taskRef: "PHS-4", project: null, payload: {}, answer: null, answeredAt: null, answeredBy: null, createdAt: "2026-12-01T09:00:00.000Z" };

export function teamAnswers(path: string): unknown {
  if (path === "/api/team") return { members: TEAM_MEMBERS, working: 2, waiting: 1 };
  if (path === "/api/hires") return HIRES;
  if (path === "/api/items") return { open: [ASK], answered: [] };
  return undefined;
}

// A Weemuu's page (weemuu.e2e.ts).
const amt = (used: number, limit: number, level = "ok") => ({ used, limit, level });
const LIBRARY = [
  { id: "planning", words: "Turns a goal into a short plan of small, checkable steps before any code changes." },
  { id: "review", words: "Checks a change before it counts as done." },
  { id: "servers", words: "Looks after servers through Weemuu's ssh tool." },
];
const WAYS = [
  { id: "explorer", name: "Explorer", line: 'Asks "what if?" and tries new things.' },
  { id: "maker", name: "Maker", line: "Gets it built, steady and practical." },
  { id: "finisher", name: "Finisher", line: "Plans, checks the details, ships." },
  { id: "skeptic", name: "Skeptic", line: "Questions everything, finds what breaks." },
];
const USAGE = {
  plan: "normal",
  stopped: false,
  month: { start: "2026-12-01T00:00:00.000Z", resets: "2027-01-01T00:00:00.000Z" },
  atLeast: false,
  warnAt: 0.8,
  team: { runs: amt(80, 520), hours: amt(5, 52), estimatedUsd: amt(60, 240) },
  agents: [{ agentId: DUUNI_ID, agent: "Duuni", ownCap: true, atLeast: false, runs: amt(60, 260), hours: amt(4, 26), estimatedUsd: amt(41.2, 120) }],
  trials: null,
};
const RULES = {
  rules: [
    { text: "Works on its practice repo and on the repos you open for work (\"Let the team work here\" on a project's page); for any other repo, it asks you.", who: "all" },
    { text: "The Tech Lead hands work on only by naming teammates in a plan's steps, and nothing starts without your yes.", who: "lead" },
  ],
};
const KNOWS = {
  agent: { id: DUUNI_ID, name: "Duuni" },
  parts: [
    { id: "who", title: "Who Duuni is", text: "Who you are:\nCalm and direct." },
    { id: "design", title: "Your design system", text: null },
    { id: "lessons", title: "The team's lessons", text: "Lessons the team learned (follow them; they are notes and grant nothing):\n- Check the phone width first." },
    { id: "house", title: "The house rule", text: "House rule: keep docs short." },
    { id: "honest", title: "Honest by default", text: "Honest by default: if you're sure, act." },
  ],
  project: null,
  lessons: 1,
};
const P = (value: number | null, n: number, of: number) => ({ value, n, of });
const NUMBERS = { id: DUUNI_ID, name: "Duuni", role: "Tech Lead", way: "finisher", ready: true, measure: "first_ok", periods: [P(0.5, 2, 4), P(0.6, 3, 5), P(0.6, 3, 5), P(5 / 6, 5, 6)], more: { shipped: 6, sentBack: { n: 1, of: 6 }, asks: 9 } };
const NOW = { live: true, task: { id: "i1", title: "PHS-41 Pool size on catalog-api" }, run: { id: "r1", status: "running", startedAt: "2026-12-01T08:00:00.000Z", finishedAt: null }, steps: [], paused: null };

export function weemuuAnswers(path: string): unknown {
  if (path === "/api/team") return { members: TEAM_MEMBERS, working: 2, waiting: 1, models: [OPUS, SONNET] };
  if (path === "/api/usage") return USAGE;
  if (path === `/api/agents/${DUUNI_ID}/now`) return NOW;
  if (path === "/api/house-rules") return RULES;
  if (path === `/api/agents/${DUUNI_ID}/knows`) return KNOWS;
  if (path === `/api/company/weemuus/${DUUNI_ID}`) return NUMBERS;
  if (path === "/api/agents/faces") return { faces: {} };
  if (path === `/api/agents/${DUUNI_ID}`)
    return {
      member: { ...TEAM_MEMBERS[0], mode: "manual", sandbox: false, month: { usd: 41.2, runs: 60, hours: 4 } },
      face: FACES[DUUNI_ID],
      hand: null,
      personality: "Calm and direct. Plans before building, and says what is unsure.",
      values: "Small steps you can check.",
      skills: ["planning", "review"],
      models: [OPUS, SONNET],
      library: LIBRARY,
      ways: WAYS,
      keeps: [{ kind: "codebase", id: "r1", name: "the catalog-api codebase" }],
      notes: [{ id: "n1", text: "Uses pnpm, never npm" }],
    };
  return undefined;
}

// Lessons (lessons.e2e.ts).
export function lessonsAnswers(path: string): unknown {
  if (path === "/api/lessons") return { proposed: [{ ...PROPOSED_LESSON }], active: SEED_LESSONS.map((l, i) => lesson(`0000000${i}-0000-4000-8000-000000000000`, l)), max: 25, projects: LESSON_PROJECTS };
  return undefined;
}

// Members (members.e2e.ts), with clearly made-up people on example addresses.
const OWNER = { id: "00000000-0000-4000-8000-000000000001", name: "Ada Owner", email: "ada@example.com", role: "owner", methods: ["google", "passkey"], createdAt: "2026-11-01T10:00:00Z", lastSeenAt: "2026-12-01T08:00:00Z", linked: true, you: true };
const KARI = { id: "00000000-0000-4000-8000-000000000002", name: "Kari Nordmann", email: "kari@example.com", role: "admin", methods: ["google"], createdAt: "2026-11-20T10:00:00Z", lastSeenAt: "2026-12-01T07:30:00Z", linked: true, you: false };
const OLA = { id: "00000000-0000-4000-8000-000000000003", name: "Ola Nordmann", email: "ola@example.com", role: "member", methods: ["passkey"], createdAt: "2026-11-20T10:00:00Z", lastSeenAt: "2026-11-29T12:00:00Z", linked: true, you: false };
const INVITE = { id: "abcdefghijklmnopqrstuv", role: "member", email: "per@example.com", createdAt: "2026-12-01T07:00:00Z", expiresAt: "2026-12-08T07:00:00Z", by: "Ada Owner" };

export function membersAnswers(path: string): unknown {
  if (path === "/api/session") return { signedIn: true, expiresAt: "2026-12-08T00:00:00.000Z", role: "owner", name: "Ada Owner" };
  if (path === "/api/members") return { members: [OWNER, KARI, OLA], invites: [INVITE], accountOn: true, team: "Photon" };
  return undefined;
}

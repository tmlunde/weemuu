// Work items for the record's e2e tests (one fixed process, step 3): PHO-21 on the full path in
// Build, PHO-22 a short task in Verify, as GET /api/names/<name> sends them.
const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const project = { id: "scan", name: "Photon Scan" };
const ck = (key: string, text: string, by: string, mark: string, tick: { by: string; byId: string | null; at: string } | null = null) => ({ key, text, by, mark, tick });
const stage = (name: string, mark: string, doer: string | null, checks: ReturnType<typeof ck>[]) => ({ stage: name, mark, doer, checks });
const wPlan = (id: string, role: string, cap: number, spent: number, branch: string, steps: { title: string; agentId: string; taskId: string | null; stage: string | null }[]) => ({ id, role, status: "approved", costCapUsd: cap, costSoFarUsd: spent, branch, approvedAt: ago(200), steps: steps.map((st, i) => ({ id: `s${i + 1}`, ...st })) });
const DESIGN_ID = "d0000000-0000-4000-8000-000000000001";
const BUILD_ID = "b0000000-0000-4000-8000-000000000002";
export const WORK_FULL = {
  name: "PHO-21",
  kind: "work",
  planId: BUILD_ID,
  workItemId: "w1",
  taskId: null,
  of: null,
  project,
  who: { lead: "Duuni", feeni: "Feeni", kooti: "Kooti" },
  work: {
    item: { title: "Upload health per photo kiosk", result: "On a site's page, each photo kiosk shows when its last clip arrived. A post with no clip for 30 minutes says so in words.", why: "It adds a screen part and a new route.", path: "full", phase: "build", leadAgentId: "lead" },
    stages: [
      stage("brief", "done", "agent:lead", [ck("result", "The result in one sentence you can check", "agent", "ok", { by: "agent", byId: "lead", at: ago(190) }), ck("read", "What I read: every source readable, or left out by your choice", "machine", "ok", { by: "machine", byId: null, at: ago(190) }), ck("path", "Path chosen", "agent", "ok", { by: "agent", byId: "lead", at: ago(190) }), ck("yes", "Your yes", "owner", "ok", { by: "owner", byId: "owner", at: ago(182) })]),
      stage("design", "done", "agent:feeni", [ck("sources", "Read the sources the brief lists, before drawing", "agent", "ok", { by: "agent", byId: "feeni", at: ago(170) }), ck("refs", "Every file:line it cites exists", "machine", "ok", { by: "machine", byId: null, at: ago(126) })]),
      stage("review", "done", "agent:feeni", [ck("yes", "Your yes", "owner", "ok", { by: "owner", byId: "owner", at: ago(100) })]),
      stage("plan", "done", "agent:lead", [ck("verifier", "The verifier has no build step", "machine", "ok", { by: "machine", byId: null, at: ago(96) }), ck("yes", "Your yes", "owner", "ok", { by: "owner", byId: "owner", at: ago(92) })]),
      stage("build", "now", "agent:lead", [ck("tests_first", "Tests written first", "agent", "ok", { by: "agent", byId: "lead", at: ago(40) }), ck("checks", "All checks pass: pnpm check, a11y", "machine", "now"), ck("flaky", "No new flaky tests: the new ones pass 3 runs in a row", "agent", "not_yet"), ck("branch", "Every step on the branch", "machine", "not_yet")]),
      stage("verify", "later", "agent:kooti", [ck("shots", "Screenshots side by side with Weemuu's renders of the design", "agent", "not_yet"), ck("journeys", "A test per journey", "agent", "not_yet"), ck("security", "A security read of new routes", "agent", "not_yet"), ck("vc", "Would we show this to a VC?", "agent", "not_yet")]),
      stage("use", "later", "agent:feeni", [ck("clicked", "Every journey clicked through on the test stack, with screenshots", "agent", "not_yet")]),
      stage("ship", "later", "agent:lead", [ck("yes", "Your yes", "owner", "not_yet"), ck("merged", "Merged into main at the verified commit", "machine", "not_yet"), ck("retro", "Retro, only if a check failed or you sent something back", "machine", "not_yet")]),
    ],
    current: "build",
    plans: [
      wPlan(DESIGN_ID, "design", 3, 2.5, "plan/d0000000", [{ title: "Draw the site page", agentId: "feeni", taskId: "td1", stage: "done" }, { title: "Draft the plan", agentId: "lead", taskId: "td2", stage: "done" }]),
      wPlan(BUILD_ID, "build", 12, 3.2, "weemuu/duuni/pho-21", [{ title: "Route: the last clip per post", agentId: "lead", taskId: "tb1", stage: "done" }, { title: "Site page: one row per post", agentId: "lead", taskId: "tb2", stage: "working" }, { title: "The quiet line, and its test", agentId: "lead", taskId: null, stage: null }]),
    ],
    sources: [],
    yeses: [{ what: "brief", at: ago(182) }, { what: "design_plan", at: ago(92) }],
    waiting: false,
  },
};
export const WORK_SHORT = {
  ...WORK_FULL,
  name: "PHO-22",
  planId: BUILD_ID,
  work: {
    item: { title: "Typo on the upload page", result: "“recieved” becomes “received” on the upload page.", why: "One word changes: no new screen, no new route, no safety part. Your yes on the brief covered the fix.", path: "short", phase: "verify", leadAgentId: "lead" },
    stages: [
      stage("brief", "done", "agent:lead", [ck("read", "What I read: every source readable, or left out by your choice", "machine", "ok", { by: "machine", byId: null, at: ago(30) }), ck("yes", "Your yes", "owner", "ok", { by: "owner", byId: "owner", at: ago(30) })]),
      stage("build", "done", "agent:lead", [ck("checks", "All checks pass: pnpm check, a11y", "machine", "ok", { by: "machine", byId: null, at: ago(9) }), ck("tests_first", "Tests written first", "agent", "ok", { by: "agent", byId: "lead", at: ago(9) })]),
      stage("verify", "now", "agent:kooti", [ck("shots", "Screenshot side by side with the page before", "agent", "ok", { by: "agent", byId: "kooti", at: ago(3) }), ck("test", "A test for the change", "agent", "ok", { by: "agent", byId: "kooti", at: ago(2) }), ck("vc", "Would we show this to a VC?", "agent", "now")]),
      stage("ship", "later", "agent:lead", [ck("yes", "Your yes", "owner", "not_yet")]),
    ],
    current: "verify",
    plans: [wPlan(BUILD_ID, "short", 2, 0.4, "weemuu/duuni/pho-22", [{ title: "Fix the word", agentId: "lead", taskId: "ts1", stage: "done" }])],
    sources: [],
    yeses: [{ what: "brief", at: ago(30) }],
    waiting: false,
  },
};


// Work's Now and Next up (one fixed process, step 12), as GET /api/next-up sends them: the
// board's section 9, running and with a stuck task holding Duuni.
const nowRow = (agentId: string, name: string, role: string, roleWord: string, dri: string | null, task: { name: string; title: string; stage: string; stuck?: boolean } | null, heldBy: string | null = null) => ({
  agentId,
  name,
  role,
  roleWord,
  dri,
  task: task ? { stuck: false, workItem: true, ...task } : null,
  heldBy,
});
const next = (names: string[]) => {
  const all: Record<string, [string, string]> = {
    "PHO-24": ["Export a site's clips as CSV", "After your answer on its design and plan"],
    "PHO-23": ["Filter the clip list by post", "Waits for PHO-24: both change the clip list screen"],
    "PHO-25": ["Email the weekly CSV", "Waits for PHO-24: it sends that file"],
  };
  return names.map((n, i) => ({ workItemId: `w-${n}`, name: n, title: all[n]![0], why: all[n]![1], first: i === 0, last: i === names.length - 1 }));
};
const lanesOf = (order: string[]) => [
  { agentId: "lead", name: "Duuni", next: next(order) },
  { agentId: "kooti", name: "Kooti", next: [] },
  { agentId: "feeni", name: "Feeni", next: [] },
  { agentId: "formi", name: "Formi", next: [] },
];
const OTHERS = [
  nowRow("kooti", "Kooti", "tester", "Tester", "Verify", { name: "PHO-22", title: "Typo on the upload page", stage: "Verify · short" }),
  nowRow("feeni", "Feeni", "designer", "Designer", "Design", { name: "PMAP-4", title: "Night mode for the map", stage: "Design" }),
  nowRow("formi", "Formi", "industrial_designer", "Industrial designer", null, null),
];
export const NEXT_UP = {
  now: [nowRow("lead", "Duuni", "tech_lead", "Tech Lead", "Build", { name: "PHO-11", title: "Scan API: retry on 502", stage: "Build · step 3 of 4" }), ...OTHERS],
  lanes: lanesOf(["PHO-24", "PHO-23", "PHO-25"]),
  stuck: [],
  summary: { working: 3, waiting: 1 },
};
export const NEXT_UP_MOVED = { ...NEXT_UP, lanes: lanesOf(["PHO-24", "PHO-25", "PHO-23"]) };
export const NEXT_UP_STUCK = {
  ...NEXT_UP,
  now: [nowRow("lead", "Duuni", "tech_lead", "Tech Lead", null, { name: "LENS-5", title: "Lens counts per pen", stage: "Stuck · LENS-5", stuck: true }, "LENS-5"), ...OTHERS],
  stuck: [{ name: "LENS-5", agent: "Duuni", agentId: "lead", waiting: ["PHO-24", "PHO-23", "PHO-25"], itemId: "q-stuck-1" }],
  summary: { working: 2, waiting: 2 },
};
export const USAGE = {
  team: { runs: { used: 412, limit: 520, level: "ok" }, hours: { used: 30, limit: 80, level: "ok" }, estimatedUsd: { used: 96, limit: 260, level: "ok" } },
};

// What New task offers (part 7), as GET /api/work's choices.
export const CHOICES = {
  projects: [
    { id: "scan", name: "Photon Scan", access: "work" },
    { id: "map", name: "Photon Map", access: "read" },
  ],
  agents: [{ id: "lead", name: "Duuni", role: "Tech Lead" }],
};

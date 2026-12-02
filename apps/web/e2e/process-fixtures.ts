// Fixtures of the one fixed process that several e2e files share (ship.e2e.ts, change.e2e.ts,
// lessons.e2e.ts, journeys.e2e.ts), as crew-server sends them: a full task at Verify and Ship
// (GET /api/names/PHO-21), its Ship item, a Change to it, and the lessons. Moved here from those
// files so journeys.e2e.ts can use them without importing a test file.

// ---- Verify, repairs and Ship (from ship.e2e.ts; board sections 4, 5 and 8).
export const T = (h: number, m: number) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };
export const AT = new Date(Date.now() - 600_000).toISOString();
export const SHIP = "77777777-7777-4777-8777-777777777777";
export const BUILD = "b0000000-0000-4000-8000-000000000002";
export const DESIGN = "d0000000-0000-4000-8000-000000000001";
export const W = "66666666-6666-4666-8666-666666666666";
export const WHO = { lead: "Duuni", feeni: "Feeni", kooti: "Kooti" };

export type Ck = { key: string; text: string; by: string; mark: string; tick: { by: string; byId: string | null; at: string; evidence?: Record<string, unknown> } | null };
export const ok = (key: string, text: string, by: string, byId: string | null, at: string, kind = "agent"): Ck => ({ key, text, by: kind, mark: "ok", tick: { by, byId, at, evidence: {} } });
export const openCk = (key: string, text: string, kind = "agent", mark = "not_yet"): Ck => ({ key, text, by: kind, mark, tick: null });
export const VERIFY_FULL = [
  ["shots", "Screenshots side by side with Weemuu's renders of the design"],
  ["journeys", "A test per journey"],
  ["security", "A security read of new routes"],
  ["vc", "Would we show this to a VC?"],
] as const;

/** A full task: earlier stages done; `build`, `verify`, `use` and `ship` as given. */
export function shipRecord(o: { phase: string; current: string | null; marks: Record<string, string>; verify: Ck[]; use?: Ck[]; ship?: Ck[]; steps: Record<string, unknown>[]; repairCounts?: Record<string, number>; sendBacks?: number; cost?: number; cast?: Record<string, string>; waiting?: boolean; github?: Record<string, unknown> | null }) {
  const cast = o.cast ?? { brief: "agent:lead", design: "agent:feeni", review: "agent:feeni", plan: "agent:lead", build: "agent:lead", verify: "agent:kooti", use: "agent:feeni", ship: "agent:lead" };
  const stage = (s: string, checks: Ck[]) => ({ stage: s, mark: o.marks[s] ?? "done", doer: cast[s] ?? null, checks });
  return {
    name: "PHO-21",
    kind: "work",
    planId: BUILD,
    workItemId: W,
    taskId: null,
    of: null,
    project: { id: "scan", name: "Photon Scan" },
    who: WHO,
    work: {
      item: { id: W, title: "Upload health per photo kiosk", result: "On a site's page, each photo kiosk shows when its last clip arrived. A post with no clip for 30 minutes says so in words.", why: "It adds a screen part and a route.", path: "full", phase: o.phase, revision: 1, leadAgentId: "lead", cast, repairCounts: o.repairCounts ?? {}, sendBacks: o.sendBacks ?? 0, stuckReason: null },
      sources: [],
      stages: [
        stage("brief", [ok("result", "The result in one sentence you can check", "agent", "lead", T(9, 4)), ok("yes", "Your yes", "owner", "owner", T(9, 12), "owner")]),
        stage("design", [ok("journeys", "Every journey drawn", "agent", "feeni", T(10, 2)), ok("refs", "Every file:line it cites exists", "machine", null, T(10, 6), "machine")]),
        stage("review", [ok("answers", "Yes or No per change", "owner", "owner", T(10, 40), "owner"), ok("yes", "Your yes", "owner", "owner", T(10, 40), "owner")]),
        stage("plan", [ok("steps", "Steps with who does each, then Verify, Use and Retro", "machine", null, T(10, 31), "machine"), ok("yes", "Your yes", "owner", "owner", T(10, 40), "owner")]),
        stage("build", [ok("tests_first", "Tests written first", "agent", "lead", T(11, 52)), ok("branch", "Every step on the branch", "machine", null, T(13, 58), "machine")]),
        stage("verify", o.verify),
        stage("use", o.use ?? [openCk("clicked", "Every journey clicked through on the test stack, with screenshots")]),
        stage("ship", o.ship ?? [openCk("yes", "Your yes", "owner"), openCk("merged", "Merged into main at the verified commit", "machine"), openCk("retro", "Retro, only if a check failed or you sent something back", "machine")]),
      ],
      current: o.current,
      plans: [
        { id: DESIGN, role: "design", status: "done", costCapUsd: 3, costSoFarUsd: 2.4, branch: "plan/d0000000", approvedAt: T(9, 12), steps: [{ id: "s1", title: "Design it", agentId: "feeni", taskId: "td1", stage: "done" }, { id: "s2", title: "Draft the plan", agentId: "lead", taskId: "td2", stage: "done" }] },
        { id: BUILD, role: "build", status: "approved", costCapUsd: 12, costSoFarUsd: o.cost ?? 7.1, branch: "plan/b0000000", approvedAt: T(10, 40), steps: o.steps },
      ],
      yeses: [{ what: "brief", at: T(9, 12) }, { what: "design_plan", at: T(10, 40) }],
      waiting: o.waiting ?? false,
      github: o.github ?? null,
      trail: [
        { at: T(10, 40), action: "work.phase", by: "owner", summary: "You said yes to the design and the plan: change 1 yes, change 2 yes; cap $12. Moved to Build" },
        { at: T(14, 1), action: "work.phase", by: null, summary: "Moved to Verify · Kooti" },
      ],
    },
  };
}

export const step = (id: string, title: string, agentId: string, kind: string, stage: string | null, extra: Record<string, unknown> = {}) => ({ id, title, agentId, kind, taskId: stage ? `t-${id}` : null, stage, ...extra });

/** Board section 5: Kooti's miss, repair PHO-21.6 for Duuni under way, then Verify again. */
export const FAILED = shipRecord({
  phase: "build",
  current: "build",
  marks: { build: "now", verify: "failed", use: "later", ship: "later" },
  repairCounts: { verify: 1 },
  verify: [
    { key: "shots", text: VERIFY_FULL[0][1], by: "agent", mark: "failed", tick: { by: "agent", byId: "kooti", at: T(14, 20), evidence: { words: "phone, journey 1: “No clip for 34 min” wraps onto two lines. The design keeps it on one.", kind: "differs" } } },
    ok("journeys", "A test per journey", "agent", "kooti", T(14, 12)),
    ok("security", "A security read of new routes", "agent", "kooti", T(14, 16)),
    openCk("vc", "Would we show this to a VC?"),
  ],
  steps: [
    step("s1", "Route: the last clip per post", "lead", "build", "done"),
    step("s2", "The quiet line, and its test", "lead", "build", "done"),
    step("s3", "Verify", "kooti", "verify", "done"),
    step("s6", "Repair: keep the quiet line on one line at 390 px", "lead", "repair", "working", { repairOf: "s3" }),
    step("s7", "Verify again", "kooti", "verify", null),
    step("s4", "Use", "feeni", "use", null),
    step("s5", "Retro", "lead", "retro", null),
  ],
});

export const shipWhy = (you: boolean) =>
  [
    you ? "No one but Duuni could verify it, so Verify's 4 checks are yours to tick in Weemuu before you say yes." : "Verify: 4 of 4 checks, by Kooti, who built nothing here.",
    you ? "Used on the test stack by Duuni: every journey clicked through (3 of 3 journeys)." : "Used on the test stack by Feeni: every journey clicked through (3 of 3 journeys).",
    "The work is on plan/b0000000 at 4f2a9c1, in Weemuu's own copy. Your yes ships it: nothing is pushed, merged or deployed from here yet.",
    "Cost: $8.90 of $12.00.",
    you ? "Open it in Weemuu: tick the checks, then say yes or send it back." : "Approve to ship it, or send it back with what to change.",
  ].join("\n\n");
export const shipItem = (you: boolean) => ({ id: SHIP, kind: "plan", agentId: "lead", taskId: null, paperclipApprovalId: null, title: "Ship PHO-21: Upload health per photo kiosk", why: shipWhy(you), status: "waiting", decidedBy: null, decidedAt: null, note: null, sourceId: `plan_done:${BUILD}${you ? ":you" : ""}`, createdAt: AT, name: "PHO-21", workItemId: W, revision: 1 });
export const allSteps = [step("s1", "Route: the last clip per post", "lead", "build", "done"), step("s2", "The quiet line, and its test", "lead", "build", "done"), step("s3", "Verify", "kooti", "verify", "done"), step("s4", "Use", "feeni", "use", "done"), step("s5", "Retro", "lead", "retro", null)];
/** On GitHub since Verify started (step 9): crew-sandbox#52 at 4f2a9c1, the repo's switch as given. */
/** At Ship, before the yes (S11): nothing on GitHub yet; the repo is where the yes pushes. */
export const GH = (mergeOn: boolean) => ({ repo: "octo/crew-sandbox", branch: null, pr: null, verifyCommit: "4f2a9c1".padEnd(40, "0"), pushedCommit: null, verifiedCommit: null, pushFailed: null, mergeOn, noCi: false, merge: null, merged: null });
export const AT_SHIP = (you: boolean, ticked: string[] = [], mergeOn = true) =>
  shipRecord({
    github: GH(mergeOn),
    phase: "ship",
    current: "ship",
    waiting: true,
    cost: 8.9,
    marks: { build: "done", verify: "done", use: "done", ship: "you" },
    ...(you ? { cast: { brief: "agent:lead", design: "agent:lead", review: "agent:lead", plan: "agent:lead", build: "agent:lead", verify: "owner", use: "agent:lead", ship: "agent:lead" } } : {}),
    verify: VERIFY_FULL.map(([k, t]) => (you ? (ticked.includes(k) ? ok(k, t, "owner", "owner", T(16, 2)) : openCk(k, t)) : ok(k, t, "agent", "kooti", T(15, 58)))),
    use: [ok("clicked", "Every journey clicked through on the test stack, with screenshots", "agent", you ? "lead" : "feeni", T(16, 10))],
    ship: [openCk("yes", "Your yes", "owner", "you"), openCk("merged", "Merged into main at the verified commit", "machine"), openCk("retro", "Retro, only if a check failed or you sent something back", "machine")],
    steps: you ? allSteps.filter((s) => s.kind !== "verify") : allSteps,
  });

export const rbase = "/api/work-items/PHO-21/design/r1";
export const DESIGN_BODY = {
  name: "PHO-21",
  title: "Upload health per photo kiosk",
  item: null,
  design: {
    revision: 1,
    agentId: "feeni",
    commit: "a".repeat(40),
    journeys: [{ name: "A post goes quiet", states: ["All sending"] }],
    changes: [{ n: 1, text: "A health dot per photo kiosk on the site page", answer: "yes" }],
    files: [{ n: 1, url: `${rbase}/file/1`, kind: "page", journey: 1, state: "All sending", scripts: false, renders: ["1280-light", "1280-dark", "390-light", "390-dark"].map((x) => ({ width: Number(x.split("-")[0]), theme: x.split("-")[1], name: `1-${x}.png`, url: `${rbase}/render/1-${x}.png` })) }],
    renderNote: null,
    refs: { count: 1, commit: "b".repeat(40), at: AT },
  },
  plan: null,
};

// ---- A change to a running task (from change.e2e.ts; board section 7): PHO-21 in Build.
export const CHANGE_ITEM = "88888888-8888-4888-8888-888888888888";
export const CHANGE = "99999999-9999-4999-8999-999999999999";
export const CHANGE_PARTS = [
  { part: "Result", stage: "brief", changes: true, how: "30 → 20 minutes" },
  { part: "Journeys, screens, states", stage: "design", changes: false, how: "stays" },
  { part: "Done-when line 1", stage: "plan", changes: false, how: "stays" },
  { part: "Done-when line 2", stage: "plan", changes: true, how: "“a post with no clip for 30 minutes” → “a post with no clip for 20 minutes”" },
  { part: "Step PHO-21.1, Route: the last clip per post", stage: "build", changes: false, how: "done; it stays" },
  { part: "Step PHO-21.2, The site page", stage: "build", changes: false, how: "running; it carries on" },
  { part: "Step PHO-21.3, The quiet line", stage: "plan", changes: true, how: "30 → 20 minutes; it hasn't started" },
  { part: "Cap", stage: "plan", changes: false, how: "$12" },
];
const FULL_STAGES = ["brief", "design", "review", "plan", "build", "verify", "use", "ship"];
/** GET /api/names/PHO-21 while a Change waits (revised false) and after its yes (true). */
export const changeRecord = (revised: boolean) => ({
  name: "PHO-21",
  kind: "work",
  workItemId: W,
  project: { id: "scan", name: "Photon Scan" },
  work: {
    item: { id: W, title: "Upload health per photo kiosk", result: "A post with no clip for 30 minutes says so.", why: "w", path: "full", phase: "build", revision: revised ? 2 : 1, leadAgentId: "lead", cast: {}, repairCounts: {}, sendBacks: 0, stuckReason: null },
    sources: [],
    stages: FULL_STAGES.map((s, i) => ({ stage: s, mark: i < 4 ? "done" : i === 4 ? "now" : "later", doer: null, checks: [] })),
    current: "build",
    plans: [],
    yeses: [],
    waiting: !revised,
    github: null,
    change: revised ? null : { id: CHANGE, revision: 1, reentry: "plan", origin: "lead", why: "Make the quiet limit 20 minutes, not 30.", parts: CHANGE_PARTS, path: "full", designCapUsd: null },
    trail: revised ? [{ at: AT, action: "work.revised", by: "owner", summary: "You said yes to the change: revision 2. PHO-21.2 carries on; PHO-21.3 starts with the new text. 1 older yes for PHO-21 was withdrawn." }] : [],
  },
});
export const changeItem = { id: CHANGE_ITEM, kind: "change", agentId: "lead", taskId: null, paperclipApprovalId: null, title: "Change PHO-21: Upload health per photo kiosk", why: "Make the quiet limit 20 minutes, not 30.", status: "waiting", decidedBy: null, decidedAt: null, note: null, sourceId: `change:${CHANGE}`, createdAt: AT, name: "PHO-21", workItemId: W, revision: 1 };

// ---- Lessons (from lessons.e2e.ts): the ten in use, and the PHO-21 retro's proposed Design lesson.
// Lessons in use (part 8: GET /api/lessons, crew-server lean/lessons.ts): [project or null, text, who wrote it or null].
export const SEED_LESSONS: [string | null, string, string | null][] = [
  [null, "Compare built screens to the design file itself, not to review notes.", "Duuni"],
  ["Photon Scan", "Check that every rule and piece of data a design shows exists on the server.", null],
  [null, "Check the limits of real systems early.", null],
  [null, "Verify by someone other than the builder, including a security read of new routes.", "Duuni"],
  [null, "Passing tests doesn't mean the quality is good. Look at the work.", null],
  ["Photon Scan", "Review navigation as journeys at design time.", null],
  [null, "Verify a bug before reporting it.", null],
  [null, "Don't tolerate flaky tests.", null],
  [null, "A fix claimed in a commit message isn't proof. Check it again, independently.", null],
  [null, "A brief must say what it read. If it can't read what you referenced, it says so and asks.", null],
];
export const LESSON_PID = "99999999-9999-4999-8999-999999999999";
export const LESSON_ITEM = "88888888-8888-4888-8888-888888888888";
export const LESSON_PROJECTS = [{ id: "77777777-7777-4777-8777-777777777777", name: "Photon Scan" }];
export const lesson = (id: string, [project, text, by]: [string | null, string, string | null], o: Record<string, unknown> = {}) => ({
  id,
  text,
  why: "",
  project: project ? { id: LESSON_PROJECTS[0]!.id, name: project } : null,
  state: "active",
  by: by ? { agentId: "lead1", name: by } : null,
  taskRef: null,
  itemId: null,
  createdAt: "2026-11-27T10:00:00.000Z",
  activatedAt: "2026-11-27T10:00:00.000Z",
  ...o,
});
export const PROPOSED_LESSON = lesson(LESSON_PID, ["Photon Scan", "Restart the service after an env change.", "Duuni"], {
  why: "photon02 kept the old pool until catalog-api restarted. Caught by: the owner's check after PHS-4",
  state: "proposed",
  taskRef: "PHS-4",
  itemId: LESSON_ITEM,
  activatedAt: null,
});

// ---- New states for journeys.e2e.ts, built from the server's shapes (crew-server process/repair.ts,
// process/ship.ts, process/revise.ts, plans/steps.ts, work-items/work-items.ts, process/item-words.ts).
type Rec = { name: string; work: { item: Record<string, unknown>; stages: { stage: string; mark: string; doer: string | null; checks: unknown[] }[] } & Record<string, unknown> } & Record<string, unknown>;
const SCAN_CHAT = { kind: "project", id: "scan", name: "Photon Scan" } as const;
const SCAN = { id: "scan", name: "Photon Scan" };

/** A brief's record once the owner said yes (brief-fixtures' briefRecord): Brief done, the next stage now. */
export function afterBriefYes<R extends Rec>(rec: R): R {
  const at = new Date().toISOString();
  const stages = rec.work.stages.map((s, i) => ({
    ...s,
    mark: i === 0 ? "done" : i === 1 ? "now" : "later",
    checks: i === 0 ? (s.checks as Ck[]).map((c) => (c.key === "yes" ? { ...c, mark: "ok", tick: { by: "owner", byId: "owner", at } } : c)) : s.checks,
  }));
  const next = stages[1]!.stage;
  const plans = (rec.work.plans as Record<string, unknown>[]).map((p) => ({ ...p, status: "approved", approvedAt: at }));
  return { ...rec, work: { ...rec.work, item: { ...rec.work.item, phase: next }, stages, current: next, plans, yeses: [{ what: "brief", at }], waiting: false } };
}

// Journey 6: Verify failed a third time (repair.ts, stick): the task is Stuck, its plan stopped, one Stuck item.
export const STUCK_ITEM = "44444444-4444-4444-8444-444444444444";
const STUCK_WHY = "Verify failed a third time: phone, journey 1: “No clip for 34 min” still wraps onto two lines.";
const failedShots = (at: string) => ({ key: "shots", text: VERIFY_FULL[0][1], by: "agent", mark: "failed", tick: { by: "agent", byId: "kooti", at, evidence: { words: "phone, journey 1: “No clip for 34 min” still wraps onto two lines.", kind: "differs" } } });
const stuckBase = shipRecord({
  phase: "verify",
  current: "verify",
  marks: { build: "done", verify: "failed", use: "later", ship: "later" },
  repairCounts: { verify: 2 },
  verify: [failedShots(T(15, 40)), ok("journeys", "A test per journey", "agent", "kooti", T(15, 30)), ok("security", "A security read of new routes", "agent", "kooti", T(15, 32)), openCk("vc", "Would we show this to a VC?")],
  steps: [
    step("s1", "Route: the last clip per post", "lead", "build", "done"),
    step("s2", "The quiet line, and its test", "lead", "build", "done"),
    step("s3", "Verify", "kooti", "verify", "done"),
    step("s6", "Repair: keep the quiet line on one line at 390 px", "lead", "repair", "done", { repairOf: "s3" }),
    step("s7", "Verify again", "kooti", "verify", "done"),
    step("s8", "Repair: shorten the quiet line", "lead", "repair", "done", { repairOf: "s7" }),
    step("s9", "Verify again", "kooti", "verify", "done"),
    step("s4", "Use", "feeni", "use", null),
    step("s5", "Retro", "lead", "retro", null),
  ],
});
export const STUCK = { ...stuckBase, work: { ...stuckBase.work, item: { ...stuckBase.work.item, stuckReason: STUCK_WHY } } };
/** The Stuck item: no name of its own (the server names plan, design and change items only), its words say the task. */
export const stuckItem = {
  id: STUCK_ITEM,
  kind: "stuck",
  agentId: "lead",
  taskId: null,
  paperclipApprovalId: null,
  title: "Stuck: Upload health per photo kiosk",
  why: `${STUCK_WHY}\n\nWeemuu stopped the plan. Approve to let it try one more repair, under the plan's cap. Drop to drop the task.`,
  status: "waiting",
  decidedBy: null,
  decidedAt: null,
  note: null,
  sourceId: `work_stuck:${W}:verify:1`,
  createdAt: AT,
  workItemId: W,
  revision: 1,
  chat: SCAN_CHAT,
  words: { stage: "Stuck", name: "PHO-21", title: "Upload health per photo kiosk", line: `Upload health per photo kiosk · ${STUCK_WHY}` },
};

// Journey 7: the short task PHO-22 (work-fixtures' WORK_SHORT) at Ship: no Use, one Ship item.
export const SHORT_SHIP_ITEM = "77777777-7777-4777-8777-777777777722";
const SHORT_W = "22222222-2222-4222-8222-222222222222";
export function shortAtShip<R extends Rec>(short: R, mergeOn = true): R {
  const at = new Date().toISOString();
  const stages = short.work.stages.map((s) => (s.stage === "ship" ? { ...s, mark: "you", checks: [openCk("yes", "Your yes", "owner", "you")] } : { ...s, mark: "done", checks: (s.checks as Ck[]).map((c) => (c.tick ? c : { ...c, mark: "ok", tick: { by: "agent", byId: "kooti", at } })) }));
  const github = { ...GH(mergeOn), verifyCommit: "9c01e7a".padEnd(40, "0") };
  return { ...short, workItemId: SHORT_W, work: { ...short.work, item: { ...short.work.item, id: SHORT_W, phase: "ship", cast: { brief: "agent:lead", build: "agent:lead", verify: "agent:kooti", ship: "agent:lead" } }, stages, current: "ship", waiting: true, github } };
}
export const shortShipItem = {
  id: SHORT_SHIP_ITEM,
  kind: "plan",
  agentId: "lead",
  taskId: null,
  paperclipApprovalId: null,
  title: "Ship PHO-22: Typo on the upload page",
  why: ["Verify: 3 of 3 checks, by Kooti, who built nothing here.", "Weemuu pushes crew-sandbox at 9c01e7a and opens the pull request after your yes, and merges it once CI passes.", "Cost: $0.40 of $2.00.", "Approve to ship it, or send it back with what to change."].join("\n\n"),
  status: "waiting",
  decidedBy: null,
  decidedAt: null,
  note: null,
  sourceId: `plan_done:${BUILD}`,
  createdAt: AT,
  name: "PHO-22",
  workItemId: SHORT_W,
  revision: 1,
  project: SCAN,
  chat: SCAN_CHAT,
};

// Journey 9: the builder of PHO-22 asks for the full path (revise.ts, needs_full_path): a Change
// to the full path, back to Design with a design cap; after the yes, PHO-22 is a full task in Design.
export const GROW_ITEM = "88888888-8888-4888-8888-888888888822";
const GROW = "99999999-9999-4999-8999-999999999922";
const GROW_PARTS = [
  { part: "Result", stage: "brief", changes: false, how: "stays" },
  { part: "Path", stage: "brief", changes: true, how: "short → full" },
  { part: "Journeys, screens, states", stage: "design", changes: true, how: "The upload route has to say “received” too, and its page shows it twice." },
  { part: "Done-when line 1", stage: "plan", changes: false, how: "stays" },
  { part: "Done-when line 2", stage: "plan", changes: false, how: "stays" },
  { part: "Step PHO-22.1, Fix the word", stage: "build", changes: true, how: "it stops; the full path plans the work again" },
  { part: "Cap", stage: "plan", changes: false, how: "$2.00" },
  { part: "Design cap", stage: "design", changes: true, how: "$3.00 for the new design" },
];
const GROW_WHY = "Duuni: PHO-22 needs more than one step, so it needs the full path. The upload route has to say “received” too, and its page shows it twice.";
/** PHO-22 in Build with the Change waiting (grown false), or a full task back in Design after the yes (true). */
export function grownRecord<R extends Rec>(short: R, grown: boolean): R {
  const at = new Date().toISOString();
  const building = short.work.stages.map((s) => ({ ...s, mark: s.stage === "brief" ? "done" : s.stage === "build" ? "now" : "later", checks: s.stage === "brief" ? s.checks : [] }));
  const full = FULL_STAGES.map((stage, i) => ({ stage, mark: i === 0 ? "done" : i === 1 ? "now" : "later", doer: stage === "design" || stage === "review" || stage === "use" ? "agent:feeni" : stage === "verify" ? "agent:kooti" : "agent:lead", checks: [] }));
  const work = grown
    ? {
        ...short.work,
        item: { ...short.work.item, id: SHORT_W, path: "full", phase: "design", revision: 2 },
        stages: full,
        current: "design",
        plans: [{ id: DESIGN, role: "design", status: "approved", costCapUsd: 3, costSoFarUsd: 0, branch: "plan/d0000000", approvedAt: at, steps: [{ id: "s1", title: "Design it", agentId: "feeni", taskId: null, stage: null }, { id: "s2", title: "Draft the plan", agentId: "lead", taskId: null, stage: null }] }],
        waiting: false,
        change: null,
        trail: [{ at, action: "work.revised", by: "owner", summary: "You said yes to the change: revision 2. It is a full task now. Back to Design: the build plan is drafted again after it, up to $3.00." }],
      }
    : { ...short.work, item: { ...short.work.item, id: SHORT_W, phase: "build", revision: 1 }, stages: building, current: "build", waiting: true, change: { id: GROW, revision: 1, reentry: "design", origin: "builder", why: GROW_WHY, parts: GROW_PARTS, path: "full", designCapUsd: 3 }, trail: [] };
  return { ...short, workItemId: SHORT_W, work };
}
export const growItem = {
  id: GROW_ITEM,
  kind: "change",
  agentId: "lead",
  taskId: null,
  paperclipApprovalId: null,
  title: "Change PHO-22: Typo on the upload page",
  why: GROW_WHY,
  status: "waiting",
  decidedBy: null,
  decidedAt: null,
  note: null,
  sourceId: `change:${GROW}`,
  createdAt: AT,
  name: "PHO-22",
  workItemId: SHORT_W,
  revision: 1,
  project: SCAN,
  chat: SCAN_CHAT,
};

// Journey 17: an old plan at rollout (plans/steps.ts: no task, so "Plan done, for you to check").
export const OLD_PLAN_ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
export const OLD_PLAN_ITEM = "12121212-1212-4212-8212-121212121212";
export const OLD_PLAN = {
  id: OLD_PLAN_ID,
  companyId: "c1",
  leadAgentId: "lead",
  goal: "Winch drum. A 3D model, a drawing sheet, and a README on how to build it.",
  summary: "Formi models the drum, draws it in mm, and writes how to build it.",
  steps: [
    { id: "s1", title: "3D model", goal: "STEP and STL in cad/winch-drum/", agentId: "formi", doneWhen: ["x"], review: true, taskId: "t1", stage: "done", commit: null },
    { id: "s2", title: "Drawing sheet", goal: "A dimensioned PDF", agentId: "formi", doneWhen: ["x"], review: false, taskId: "t2", stage: "done", commit: null },
    { id: "s3", title: "README", goal: "How to build it", agentId: "formi", doneWhen: ["x"], review: false, taskId: "t3", stage: "done", commit: null },
  ],
  ownerDecisions: [],
  doneWhen: ["STEP and STL of the drum", "A dimensioned drawing sheet", "README says how to build it"],
  costCapUsd: 15,
  status: "done",
  ownerNote: null,
  approvedBy: "owner",
  approvedAt: AT,
  branch: "plan/0f0e0d0c",
  createdAt: AT,
  stopped: null,
  costSoFarUsd: 9.4,
};
/** Its item: a name (PHO-12) and a plan_done source like a Ship card's, but no task (no workItemId). */
export const oldPlanItem = {
  id: OLD_PLAN_ITEM,
  kind: "plan",
  agentId: "lead",
  taskId: null,
  paperclipApprovalId: null,
  title: "Plan done, for you to check: Winch drum. A 3D model, a drawing sheet, and a README on how to build it.",
  why: ["All 3 steps are done and together on plan/0f0e0d0c.", "1. 3D model\n2. Drawing sheet\n3. README", "Cost: $9.40 of $15.00.", "Approve to accept it, or send it back with what to change."].join("\n\n"),
  status: "waiting",
  decidedBy: null,
  decidedAt: null,
  note: null,
  sourceId: `plan_done:${OLD_PLAN_ID}`,
  createdAt: AT,
  name: "PHO-12",
  project: SCAN,
  chat: SCAN_CHAT,
};
export const oldPlanRecord = { name: "PHO-12", kind: "plan", planId: OLD_PLAN_ID, taskId: null, of: null, project: SCAN, plan: OLD_PLAN, task: null, who: { formi: "Formi", lead: "Duuni" }, stepNames: { s1: "PHO-12.1", s2: "PHO-12.2", s3: "PHO-12.3" } };

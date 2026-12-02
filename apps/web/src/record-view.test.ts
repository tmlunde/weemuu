import { describe, expect, it } from "vitest";
import { costShort, stepWords, nameFrom, recordFrom, splitNames, titleOf, waitingAll, yesStamp } from "./record-view.ts";

const NOW = Date.parse("2026-11-26T12:00:00Z");
const PLAN = {
  id: "0f0e0d0c-0b0a-4908-8706-050403020100",
  goal: "Winch drum. A 3D model, a drawing and a README.",
  summary: "Formi models it, draws it, and writes how to build it.",
  status: "approved",
  leadAgentId: "lead",
  steps: [
    { id: "s1", title: "3D model", goal: "STEP and STL", agentId: "formi", doneWhen: ["x"], review: true, taskId: "t1", stage: "done" },
    { id: "s2", title: "Drawing sheet", goal: "PDF in mm", agentId: "formi", doneWhen: ["x"], review: false, taskId: "t2", stage: "working" },
    { id: "s3", title: "README", goal: "How to build it", agentId: "formi", doneWhen: ["x"], review: false, taskId: null, stage: null },
  ],
  ownerDecisions: [],
  doneWhen: ["STEP and STL exist", "A drawing sheet"],
  costCapUsd: 15,
  costSoFarUsd: 4.1,
  branch: "plan/0f0e0d0c",
  approvedAt: "2026-11-26T09:12:00Z",
};
const named = { name: "PHO-12", kind: "plan", planId: PLAN.id, taskId: null, of: null, project: { id: "scan", name: "Photon Scan" }, plan: PLAN, task: null, who: { formi: "Formi" }, stepNames: { s1: "PHO-12.1", s2: "PHO-12.2", s3: "PHO-12.3" } };

describe("the record", () => {
  it("reads a name from the address", () => {
    expect(nameFrom("?PHO-12")).toBe("PHO-12");
    expect(nameFrom("?pho-12.2")).toBe("PHO-12.2");
    expect(nameFrom("?name=EAR-3")).toBe("EAR-3");
    expect(nameFrom("?<script>")).toBeNull();
    expect(nameFrom("")).toBeNull();
  });

  it("finds names in running text, and only names", () => {
    const keys = new Set(["PHO", "WEE"]);
    expect(splitNames("Redo PHO-12.2 in blue, then WEE-3.", keys)).toEqual([{ text: "Redo " }, { name: "PHO-12.2" }, { text: " in blue, then " }, { name: "WEE-3" }, { text: "." }]);
    expect(splitNames("UTF-8, SHA-256 and PHO-1x", keys)).toEqual([{ text: "UTF-8, SHA-256 and PHO-1x" }]);
  });

  it("makes a title of a goal's first sentence", () => {
    expect(titleOf("Winch drum. A 3D model.")).toBe("Winch drum");
    expect(titleOf("x".repeat(120))).toHaveLength(90);
  });

  it("says a plan as one record: state, steps with names and who, done-when, cost, branch", () => {
    const r = recordFrom(named, NOW)!;
    expect(r).toMatchObject({ name: "PHO-12", project: { id: "scan" }, title: "Winch drum", about: "Formi models it, draws it, and writes how to build it.", state: { text: "Working · step 2 of 3", tone: "moving" }, branch: "plan/0f0e0d0c" });
    expect(r.yes).toMatch(/^You said yes /);
    expect(r.steps.map((s) => `${s.name} ${s.title} | ${s.line} | ${s.state} | ${s.href}`)).toEqual([
      "PHO-12.1 3D model | Formi · STEP and STL | Approved | /n.html?PHO-12.1",
      "PHO-12.2 Drawing sheet | Formi · PDF in mm | Working | /n.html?PHO-12.2",
      "PHO-12.3 README | Formi · How to build it | Next | null",
    ]);
    expect(r.cost).toEqual({ text: "$4.10 of $15" });
    expect(costShort({ costCapUsd: 15, costSoFarUsd: null })).toBe("Cap $15");
    expect(costShort({ costCapUsd: 12.5, costSoFarUsd: 0 })).toBe("$0 of $12.50");
    expect(["review", "done", "proposed", null, "stuck"].map(stepWords)).toEqual(["Waiting for you", "Approved", "Next", "Next", "Stopped"]);
    expect(recordFrom({ ...named, plan: { ...PLAN, status: "proposed", approvedAt: null } }, NOW)!.state).toEqual({ text: "Waiting for your yes", tone: "needs" });
  });

  it("says a step as its task: what it is, how far, the PR and what happened", () => {
    const task = {
      task: { id: "t2", title: "Drawing sheet", agent: "Formi", goal: "PDF in mm", stage: "review", doneWhen: [{ text: "PDF", ticked: true }], limits: [], stuck: null, note: null, sentBack: false, proof: null, updatedAt: "2026-11-26T10:00:00Z" },
      report: null,
      timeline: [{ at: "2026-11-26T09:40:00Z", who: "Weemuu", summary: "Started" }],
      timelineTotal: 1,
      handIn: { branch: "cad/drum", commit: "abcdef1", files: [], moreFiles: false, planStep: true, pushTo: null, repo: "tmlunde/crew-sandbox", pr: { url: "https://github.com/tmlunde/crew-sandbox/pull/41", number: 41, branch: "pho-12", at: "t" }, failed: null },
    };
    const r = recordFrom({ ...named, name: "PHO-12.2", kind: "task", taskId: "t2", of: "PHO-12", task }, NOW)!;
    expect(r).toMatchObject({ name: "PHO-12.2", of: "PHO-12", title: "Drawing sheet", state: { text: "Waiting for your review", tone: "needs" }, pr: { label: "crew-sandbox#41" }, branch: "pho-12" });
    expect(r.trail).toHaveLength(1);
  });

  it("says who does a lone task by its agent id, so its face and link are that Weemuu's (N1)", () => {
    const task = {
      task: { id: "t9", title: "Add a README", agent: "Test Tech Lead", agentId: "a-ttl", goal: "A README", stage: "proposed", doneWhen: [], limits: [], stuck: null, note: null, sentBack: false, proof: null, updatedAt: "2026-11-26T10:00:00Z" },
      report: null,
      timeline: [],
      timelineTotal: 0,
    };
    // A lone task: who holds only the hired names, and this agent isn't among them.
    const r = recordFrom({ name: "WEE-1", kind: "task", planId: null, taskId: "t9", of: null, project: null, plan: null, task, who: { formi: "Formi" }, stepNames: {} }, NOW)!;
    expect(r.does).toEqual({ id: "a-ttl", name: "Test Tech Lead" });
    // Without an id the record names no one rather than making an id of the name.
    const noId = recordFrom({ name: "WEE-1", kind: "task", planId: null, taskId: "t9", of: null, project: null, plan: null, task: { ...task, task: { ...task.task, agentId: null } }, who: {}, stepNames: {} }, NOW)!;
    expect(noId.does).toBeNull();
  });

  it("says when the owner said yes: the time today, the date on any other day", () => {
    const now = Date.parse("2026-11-27T12:00:00Z");
    expect(yesStamp("2026-11-27T09:12:00Z", now, "UTC")).toBe("09:12");
    expect(yesStamp("2026-11-26T09:12:00Z", now, "UTC")).toBe("26 Nov, 09:12");
    expect(yesStamp("2026-11-20T20:59:00Z", now, "UTC")).toBe("20 Nov, 20:59");
    expect(yesStamp("2025-12-31T23:00:00Z", Date.parse("2026-01-01T08:00:00Z"), "UTC")).toBe("31 Dec 2025, 23:00");
  });

  it("refuses anything else", () => {
    expect(recordFrom(null)).toBeNull();
    expect(recordFrom({ name: "PHO-1", kind: "plan", plan: { nope: 1 } })).toBeNull();
  });
});

describe("one page per task (step 14)", () => {
  it("reads a record's address: a name, or a task, plan or ask id to turn into one", async () => {
    const { addressOf } = await import("./record-view.ts");
    expect(addressOf("?PHO-12")).toEqual({ name: "PHO-12" });
    expect(addressOf("?task=t2")).toEqual({ task: "t2" });
    expect(addressOf("?plan=0f0e0d0c-0b0a-4908-8706-050403020100")).toEqual({ plan: "0f0e0d0c-0b0a-4908-8706-050403020100" });
    expect(addressOf("?item=abc")).toEqual({ item: "abc" });
    expect(addressOf("?task=../x")).toBeNull();
    expect(addressOf("")).toBeNull();
  });
  it("lists everything on a record that waits: the plan's own ask, then its steps'", async () => {
    const { waitingAll } = await import("./record-view.ts");
    const plan = "0f0e0d0c-0b0a-4908-8706-050403020100";
    const items = [
      { id: "a", taskId: "t2", sourceId: "result:t2" },
      { id: "b", taskId: null, sourceId: `plan_stopped:${plan}:2:cost` },
      { id: "c", taskId: "zz", sourceId: null },
      { id: "d", taskId: null, sourceId: `propose_plan:${plan}` },
    ];
    expect(waitingAll({ planId: plan, taskIds: ["t1", "t2"] }, items).map((i) => i.id)).toEqual(["b", "d", "a"]);
    expect(waitingAll({ planId: null, taskIds: ["zz"] }, items).map((i) => i.id)).toEqual(["c"]);
  });

  it("says Waiting for you, in the header and on the step, when a step waits for the owner", async () => {
    const { withWaiting } = await import("./record-view.ts");
    // A step handed in for review: the plan's own state says so.
    const review = recordFrom({ ...named, plan: { ...PLAN, steps: PLAN.steps.map((s) => (s.id === "s2" ? { ...s, stage: "review" } : s)) } }, NOW)!;
    expect(review.state).toEqual({ text: "Waiting for you · step 2 of 3", tone: "needs" });
    expect(review.steps.map((s) => s.state)).toEqual(["Approved", "Waiting for you", "Next"]);
    // A working step with an ask in Needs you (a permission, a result): the ask decides.
    const r = withWaiting(recordFrom(named, NOW)!, [{ taskId: "t2", sourceId: "result:t2" }]);
    expect(r.state).toEqual({ text: "Waiting for you · step 2 of 3", tone: "needs" });
    expect(r.steps.map((s) => `${s.state}/${s.tone}`)).toEqual(["Approved/done", "Waiting for you/needs", "Next/quiet"]);
    // Nothing waits: it stays Working; a paused plan stays Paused.
    expect(withWaiting(recordFrom(named, NOW)!, []).state).toEqual({ text: "Working · step 2 of 3", tone: "moving" });
    const paused = recordFrom({ ...named, plan: { ...PLAN, stopped: "cost" } }, NOW)!;
    expect(withWaiting(paused, [{ taskId: "t2" }]).state.text).toBe("Paused");
  });
});

// A work item (one fixed process, step 3), as GET /api/names/PHO-21 sends it.
// Local times, as the record shows them in the owner's own time zone.
const T = (h: number, m: number) => new Date(2026, 10, 26, h, m).toISOString();
const ck = (text: string, by: string, mark: string, tick: { by: string; byId: string | null; at: string } | null = null) => ({ key: text.slice(0, 4), text, by, mark, tick });
const DESIGN = { id: "d0000000-0000-4000-8000-000000000001", role: "design", status: "done", costCapUsd: 3, costSoFarUsd: 2.5, branch: "plan/d0000000", approvedAt: T(9, 12), steps: [{ id: "s1", title: "Draw the site page", agentId: "feeni", taskId: "td1", stage: "done" }, { id: "s2", title: "Draft the plan", agentId: "lead", taskId: "td2", stage: "done" }] };
const BUILD = { id: "b0000000-0000-4000-8000-000000000002", role: "build", status: "approved", costCapUsd: 12, costSoFarUsd: 3.2, branch: "weemuu/duuni/pho-21", approvedAt: T(10, 40), steps: [{ id: "s1", title: "Route: the last clip per post", agentId: "lead", taskId: "tb1", stage: "done" }, { id: "s2", title: "Site page: one row per post", agentId: "lead", taskId: "tb2", stage: "working" }, { id: "s3", title: "The quiet line", agentId: "lead", taskId: null, stage: null }] };
const stage = (name: string, mark: string, doer: string | null, checks: ReturnType<typeof ck>[]) => ({ stage: name, mark, doer, checks });
const FULL = {
  name: "PHO-21",
  kind: "work",
  planId: BUILD.id,
  workItemId: "w1",
  taskId: null,
  of: null,
  project: { id: "scan", name: "Photon Scan" },
  who: { lead: "Duuni", feeni: "Feeni", kooti: "Kooti" },
  work: {
    item: { title: "Upload health per photo kiosk", result: "Each post shows when its last clip arrived.", why: "It adds a screen part and a route.", path: "full", phase: "build", leadAgentId: "lead" },
    stages: [
      stage("brief", "done", "agent:lead", [ck("The result in one sentence you can check", "agent", "ok", { by: "agent", byId: "lead", at: T(9, 4) }), ck("Your yes", "owner", "ok", { by: "owner", byId: "owner", at: T(9, 12) })]),
      stage("design", "done", "agent:feeni", [ck("Every file:line it cites exists", "machine", "ok", { by: "machine", byId: null, at: T(10, 6) })]),
      stage("review", "done", "agent:feeni", []),
      stage("plan", "done", "agent:lead", []),
      stage("build", "now", "agent:lead", [ck("Tests written first", "agent", "ok", { by: "agent", byId: "lead", at: T(11, 52) }), ck("All checks pass: pnpm check, a11y", "machine", "now"), ck("Every step on the branch", "machine", "not_yet")]),
      stage("verify", "later", "agent:kooti", [ck("Would we show this to a VC?", "agent", "not_yet")]),
      stage("use", "later", "agent:feeni", []),
      stage("ship", "later", "agent:lead", [ck("Your yes", "owner", "not_yet")]),
    ],
    current: "build",
    plans: [DESIGN, BUILD],
    yeses: [{ what: "brief", at: T(9, 12) }, { what: "design_plan", at: T(10, 40) }],
    waiting: false,
  },
};
const SHORT = {
  ...FULL,
  name: "PHO-22",
  work: {
    item: { title: "Typo on the upload page", result: "“recieved” becomes “received”.", why: "One word changes: no new screen, no new route, no safety part.", path: "short", phase: "verify", leadAgentId: "lead" },
    stages: [
      stage("brief", "done", "agent:lead", [ck("What I read: every source readable, or left out by your choice", "machine", "ok", { by: "machine", byId: null, at: T(14, 10) }), ck("Your yes", "owner", "ok", { by: "owner", byId: "owner", at: T(14, 10) })]),
      stage("build", "done", "agent:lead", [ck("Tests written first", "agent", "ok", { by: "agent", byId: "lead", at: T(14, 31) })]),
      stage("verify", "now", "agent:kooti", [ck("A test for the change", "agent", "ok", { by: "agent", byId: "kooti", at: T(14, 39) }), ck("Would we show this to a VC?", "agent", "now")]),
      stage("ship", "later", "agent:lead", [ck("Your yes", "owner", "not_yet")]),
    ],
    current: "verify",
    plans: [{ ...BUILD, role: "short", costCapUsd: 2, costSoFarUsd: 0.4, branch: "weemuu/duuni/pho-22", steps: [{ id: "s1", title: "Fix the word", agentId: "lead", taskId: "ts1", stage: "done" }] }],
    yeses: [{ what: "brief", at: T(14, 10) }],
    waiting: false,
  },
};

// Board section 5: Kooti's failed check added repair step PHO-21.6 for Duuni, then Verify again.
const FAILED = {
  ...FULL,
  work: {
    ...FULL.work,
    item: { ...FULL.work.item, phase: "build", repairCounts: { verify: 1 }, sendBacks: 0, stuckReason: null },
    stages: FULL.work.stages.map((s) =>
      s.stage === "build"
        ? { ...s, mark: "now", checks: [ck("Tests written first", "agent", "ok", { by: "agent", byId: "lead", at: T(11, 52) })] }
        : s.stage === "verify"
          ? {
              ...s,
              mark: "failed",
              checks: [
                { ...ck("Screenshots side by side with Weemuu's renders of the design", "agent", "failed", { by: "agent", byId: "kooti", at: T(14, 20) }), tick: { by: "agent", byId: "kooti", at: T(14, 20), evidence: { words: "phone, journey 1: “No clip for 34 min” wraps onto two lines", kind: "differs" } } },
                ck("A test per journey", "agent", "ok", { by: "agent", byId: "kooti", at: T(14, 12) }),
              ],
            }
          : s,
    ),
    current: "build",
    plans: [
      DESIGN,
      {
        ...BUILD,
        costSoFarUsd: 7.1,
        steps: [
          { id: "s1", title: "Route: the last clip per post", agentId: "lead", taskId: "tb1", stage: "done", kind: "build" },
          { id: "s2", title: "The quiet line, and its test", agentId: "lead", taskId: "tb2", stage: "done", kind: "build" },
          { id: "s3", title: "Verify", agentId: "kooti", taskId: "tv1", stage: "done", kind: "verify" },
          { id: "s6", title: "Repair: keep the quiet line on one line", agentId: "lead", taskId: "tr1", stage: "working", kind: "repair", repairOf: "s3" },
          { id: "s7", title: "Verify again", agentId: "kooti", taskId: null, stage: null, kind: "verify" },
          { id: "s4", title: "Use", agentId: "feeni", taskId: null, stage: null, kind: "use" },
          { id: "s5", title: "Retro", agentId: "lead", taskId: null, stage: null, kind: "retro" },
        ],
      },
    ],
  },
};

describe("a work item's record", () => {
  it("a failed check: the repair step and both counters, the miss in words, and the Verify panel shown (S3, board section 5)", () => {
    const r = recordFrom(FAILED, NOW)!;
    const w = r.work!;
    expect(w.shown).toBe("verify");
    const verify = w.stages.find((s) => s.stage === "verify")!;
    expect(verify.checks[0]).toMatchObject({ glyph: "✕", who: "Kooti · 14:20", sub: "Differs · phone, journey 1: “No clip for 34 min” wraps onto two lines" });
    expect(verify.checks[1]!.sub).toBeUndefined();
    expect(verify.line).toBe("Kooti checked it · 14:20 · one check failed");
    expect(verify.note).toBe("Repair 1 of 2 in Verify. Weemuu added step PHO-21.6 for Duuni: “Keep the quiet line on one line”. It makes the build match what you approved, so it needs no yes, and it runs under the plan's cap. Kooti checks again after it.");
    expect(verify.steps.map((s) => [s.name, s.kind, s.state])).toEqual([
      ["PHO-21.3", "verify", "Failed 1 check"],
      ["PHO-21.6", "repair, added by Weemuu", "Working"],
      ["PHO-21.7", "verify", "Next"],
    ]);
    const build = w.stages.find((s) => s.stage === "build")!;
    expect(build.steps.map((s) => s.name)).toEqual(["PHO-21.1", "PHO-21.2", "PHO-21.6"]);
    expect(build.line).toBe("Duuni builds it · step 3 of 3");
    expect(w.facts.slice(0, 4)).toEqual([
      { k: "Now", v: "Repair 1 of 2 · Duuni" },
      { k: "Next", v: "Verify again · Kooti" },
      { k: "Repairs in Verify", v: "1 of 2" },
      { k: "Your send-backs", v: "0 of 2" },
    ]);
    expect(w.facts.find((f) => f.k === "Cost")!.v).toBe("$7.10 of $12");
  });

  it("a stuck task says so, in its state and its Now", () => {
    const stuck = { ...FAILED, work: { ...FAILED.work, item: { ...FAILED.work.item, phase: "verify", repairCounts: { verify: 2 }, stuckReason: "Verify failed a third time" }, current: "verify", waiting: true } };
    const r = recordFrom(stuck, NOW)!;
    expect(r.state).toEqual({ text: "Stuck · Verify", tone: "stopped" });
    expect(r.work!.facts[0]).toEqual({ k: "Now", v: "Stuck · waits for you" });
    expect(r.work!.facts.find((f) => f.k === "Repairs in Verify")!.v).toBe("2 of 2");
  });

  it("reads the stages, the panel's line and checks, and the side facts on the full path", () => {
    const r = recordFrom(FULL, NOW)!;
    expect(r.title).toBe("Upload health per photo kiosk");
    expect(r.about).toBe("Each post shows when its last clip arrived.");
    expect(r.state).toEqual({ text: "Build · Duuni", tone: "moving" });
    const w = r.work!;
    expect(w.path).toBe("full");
    expect(w.stateLine).toBeNull();
    expect(w.shown).toBe("build");
    expect(w.stages.map((s) => s.mark)).toEqual(["done", "done", "done", "done", "now", "later", "later", "later"]);
    const build = w.stages[4]!;
    expect(build.line).toBe("Duuni builds it · step 2 of 3");
    expect(build.checks.map((c) => [c.glyph, c.who])).toEqual([
      ["✓", "Duuni · 11:52"],
      ["●", "running"],
      ["○", "not yet"],
    ]);
    expect(build.steps.map((s) => [s.name, s.kind, s.state])).toEqual([
      ["PHO-21.1", "build", "Approved"],
      ["PHO-21.2", "build", "Working"],
      ["PHO-21.3", "build", "Next"],
    ]);
    expect(w.stages[1]!.steps.map((s) => [s.name, s.kind])).toEqual([
      ["PHO-21.d1", "design"],
      ["PHO-21.d2", "draft"],
    ]);
    expect(w.stages[1]!.checks[0]!.who).toBe("machine · 10:06");
    expect(w.stages[0]!.checks[1]!.who).toBe("You · 09:12");
    expect(w.stages[5]!.line).toBe("Kooti checks it · not Duuni, who built it");
    expect(w.facts).toEqual([
      { k: "Now", v: "Build · Duuni" },
      { k: "Next", v: "Verify · Kooti" },
      { k: "Path", v: "Full · 8 stages" },
      { k: "Your yeses", v: "Brief 09:12 · Design and plan 10:40" },
      { k: "Cost", v: "$3.20 of $12" },
      { k: "Branch", v: "weemuu/duuni/pho-21", mono: true },
      { k: "Pull request", v: "opens after your Ship yes" },
    ]);
    expect(r.planIds).toEqual([DESIGN.id, BUILD.id]);
    expect(r.taskIds).toEqual(["td1", "td2", "tb1", "tb2"]);
  });

  it("a short task has no strip: a state line, the reason, and earlier checks under What happened", () => {
    const w = recordFrom(SHORT, NOW)!.work!;
    expect(w.path).toBe("short");
    expect(w.stages.map((s) => s.stage)).toEqual(["brief", "build", "verify", "ship"]);
    expect(w.stateLine).toBe("Verify · Kooti checks it");
    expect(w.reason).toBe("Short, because one word changes: no new screen, no new route, no safety part.");
    expect(w.stages[2]!.line).toBe("Kooti checks it · Duuni built it");
    expect(w.stages[2]!.checks.map((c) => c.who)).toEqual(["Kooti · 14:39", "Kooti is looking"]);
    expect(w.facts.map((f) => f.k)).toEqual(["Now", "Path", "Your yeses", "Cost", "Branch"]);
    expect(w.facts.find((f) => f.k === "Your yeses")!.v).toBe("Brief 14:10 · Ship, next");
    expect(w.facts.find((f) => f.k === "Path")!.v).toBe("Short task");
    expect(w.trail.map((t) => t.text)).toEqual(["You said yes to the brief.", "Brief: ✓ What I read: every source readable, or left out by your choice · machine", "Build: ✓ Tests written first · Duuni"]);
  });

  it("What happened shows the server's lines from the task log, with who did each, in order", () => {
    const trail = [
      { at: T(14, 1), action: "tool.propose_brief", by: "lead", summary: 'Wrote the brief "Rename the upload button" (short)' },
      { at: T(14, 5), action: "work.source_without", by: "owner", summary: "You chose to go without photon-camera" },
      { at: T(14, 10), action: "work.phase", by: "owner", summary: "You said yes to the brief, short task, cap $8.00. Moved to Build" },
      { at: T(14, 39), action: "work.phase", by: null, summary: "Moved to Verify" },
    ];
    const w = recordFrom({ ...SHORT, work: { ...SHORT.work, trail } }, NOW)!.work!;
    expect(w.trail.map((t) => t.text)).toEqual([
      'Duuni: Wrote the brief "Rename the upload button" (short)',
      "You chose to go without photon-camera",
      "You said yes to the brief, short task, cap $8.00. Moved to Build",
      "Brief: ✓ What I read: every source readable, or left out by your choice · machine",
      "Build: ✓ Tests written first · Duuni",
      "Moved to Verify",
    ]);
    expect(w.trail[0]!.at).toBe("14:01");
  });

  it("What happened ignores a trail line that isn't one", () => {
    const w = recordFrom({ ...SHORT, work: { ...SHORT.work, trail: [{ at: "x" }, null, { at: T(14, 10), action: "work.phase", by: "owner", summary: "Moved to Build" }] } }, NOW)!.work!;
    expect(w.trail.map((t) => t.text)).toContain("Moved to Build");
    expect(w.trail.map((t) => t.text)).not.toContain("You said yes to the brief.");
  });

  it("the tick that is your turn: a brief waiting for your yes", () => {
    const body = {
      ...SHORT,
      work: { ...SHORT.work, item: { ...SHORT.work.item, phase: "brief" }, current: "brief", waiting: true, yeses: [], stages: [stage("brief", "you", "agent:lead", [ck("The result in one sentence you can check", "agent", "ok", { by: "agent", byId: "lead", at: T(14, 2) }), ck("Your yes", "owner", "you")]), ...SHORT.work.stages.slice(1).map((s) => ({ ...s, mark: "later", checks: [] }))] },
    };
    const r = recordFrom(body, NOW)!;
    expect(r.state).toEqual({ text: "Waiting for you · Brief", tone: "needs" });
    expect(r.work!.stateLine).toBe("Brief · waits for your yes");
    expect(r.work!.stages[0]!.checks[1]).toMatchObject({ mark: "you", glyph: "", who: "waits for you" });
    expect(r.work!.stages[0]!.line).toBe("Duuni writes it · waits for your yes");
    expect(r.work!.facts.find((f) => f.k === "Your yeses")!.v).toBe("Brief, waits for you · Ship, next");
    // What waits for the owner on it: a revised brief (:v2) of either plan counts.
    const items = [{ sourceId: `propose_plan:${BUILD.id}:v2`, taskId: null }, { sourceId: "propose_plan:ffffffff-0000-4000-8000-000000000000", taskId: null }];
    expect(waitingAll(r, items)).toEqual([items[0]]);
  });

  it("a failed check shows ✕, and anything that isn't a work item's shape is refused", () => {
    const failed = { ...FULL, work: { ...FULL.work, stages: FULL.work.stages.map((s) => (s.stage === "build" ? { ...s, mark: "failed", checks: [ck("All checks pass", "machine", "failed", { by: "machine", byId: null, at: T(12, 0) })] } : s)) } };
    expect(recordFrom(failed, NOW)!.work!.stages[4]!.checks[0]).toMatchObject({ glyph: "✕", who: "machine · 12:00" });
    expect(recordFrom({ ...FULL, work: { item: {} } }, NOW)).toBeNull();
    expect(recordFrom({ ...FULL, work: null }, NOW)).toBeNull();
  });

  it("reads a design step's name from the address", () => {
    expect(nameFrom("?pho-21.d1")).toBe("PHO-21.d1");
    expect(nameFrom("?PHO-21.D2")).toBe("PHO-21.d2");
  });
});

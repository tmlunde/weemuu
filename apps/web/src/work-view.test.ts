import { describe, expect, it } from "vitest";
import { activeGroups, doneNote, emptyWords, finishedOf, projectFrom, rowDetail, rowHref, rowStatus, tabCount, isTaskDetail, isWorkView, limitHint, limitText, loadedText, needsOwner, statusLine, taskError, taskHref, taskIdFrom, timelineNote, track, trackText, whenText, workError, fileChange, handInAfter, handInOf, handInSummary, andList, isLanes, lanesSayAnything, lanesWithNext, monthOf, moveRefused, nowRowView, ORDER_NOTE, stuckBanner, workSummary, type Lanes, type NowRow, type WorkTask } from "./work-view.ts";

const task = (over: Partial<WorkTask> = {}): WorkTask => ({
  id: "i1",
  title: "Add a README summary",
  agent: "Test Tech Lead",
  goal: "Say what the repo is for",
  stage: "working",
  doneWhen: [
    { text: "README has a summary", ticked: true },
    { text: "Links to the plan", ticked: false },
  ],
  limits: [{ label: "Review rounds", used: 1, limit: 2 }],
  stuck: null,
  note: null,
  sentBack: false,
  proof: null,
  updatedAt: "2026-11-17T10:00:00.000Z",
  ...over,
});

describe("track", () => {
  it("marks earlier steps past and the stage current", () => {
    expect(track("review").map((s) => s.state)).toEqual(["past", "past", "current", "future"]);
    expect(track("approved").map((s) => s.state)).toEqual(["current", "future", "future", "future"]);
    expect(track("done").map((s) => s.state)).toEqual(["past", "past", "past", "current"]);
  });

  it("stops a stuck task at Working", () => {
    expect(track("stuck").map((s) => s.state)).toEqual(["past", "stuck", "future", "future"]);
  });

  it("says it in words", () => {
    expect(trackText("working")).toBe("Stage: Working, 2 of 4");
    expect(trackText("stuck")).toBe("Stage: stopped at Working, 2 of 4, needs you");
    expect(trackText("proposed")).toBe("Stage: proposed, not approved yet");
    expect(trackText("dropped")).toBe("Stage: dropped");
  });
});

describe("statusLine", () => {
  it("counts true done-when lines while working", () => {
    expect(statusLine(task())).toBe("Working · 1 of 2 done-when lines true");
  });
  it("says a sent-back task is working on the owner's note", () => {
    expect(statusLine(task({ sentBack: true }))).toBe("Sent back · working on your note");
  });
  it("says a stuck task needs the owner", () => {
    expect(statusLine(task({ stage: "stuck" }))).toBe("Stopped · needs you");
  });
});

it("writes limits and counts the two tabs: Active holds what is proposed too", () => {
  expect(limitText({ label: "Review rounds", used: 1, limit: 2 })).toBe("Review rounds: 1 of 2");
  expect(tabCount("active", { inProgress: [task()], proposed: [task(), task()], done: [], doneTotal: 0, proposals: { perWeek: 2, agents: [] } })).toBe(3);
  expect(tabCount("finished", { inProgress: [], proposed: [], done: [task()], doneTotal: 25, proposals: { perWeek: 2, agents: [] } })).toBe(25);
});

describe("Work's rows (review 2)", () => {
  const scan = { id: "scan", name: "Photon Scan" };
  const map = { id: "map", name: "Photon Map" };
  const v = {
    inProgress: [task({ id: "w", project: scan }), task({ id: "r", stage: "review", project: map }), task({ id: "n", stage: "approved", project: scan }), task({ id: "s", stage: "stuck", stuck: { reason: "The checks failed 3 times.", note: null } })],
    proposed: [task({ id: "p", stage: "proposed", project: scan })],
    done: [task({ id: "d", stage: "done", project: map }), task({ id: "x", stage: "dropped", project: scan })],
    doneTotal: 2,
    proposals: { perWeek: 2, agents: [] },
  };
  it("groups Active as Waiting for you, Working, Next and Stopped, and filters by project", () => {
    expect(activeGroups(v).map((g) => [g.title, g.tasks.map((t) => t.id)])).toEqual([
      ["Waiting for you", ["r", "p"]],
      ["Working", ["w"]],
      ["Next", ["n"]],
      ["Stopped", ["s"]],
    ]);
    expect(activeGroups(v, "scan").map((g) => g.title)).toEqual(["Waiting for you", "Working", "Next"]);
    expect(activeGroups(v, "nothing")).toEqual([]);
    expect(finishedOf(v, "map").map((t) => t.id)).toEqual(["d"]);
  });
  it("says the status in calm words, only Waiting for you in weight", () => {
    expect(rowStatus(task({ stage: "review" }))).toEqual({ text: "Waiting for you", strong: true });
    // After the Ship yes, waiting for CI is Weemuu's to finish, not the owner's (WEEM-1).
    expect(rowStatus(task({ stage: "review", shipping: true }))).toEqual({ text: "Shipping", strong: false });
    expect(rowDetail(task({ stage: "review", shipping: true }))).toMatch(/waiting for the checks$/);
    expect(rowStatus(task())).toEqual({ text: "Working", strong: false });
    expect(rowStatus(task({ sentBack: true }))).toEqual({ text: "Working on your note", strong: false });
    expect(rowStatus(task({ stage: "stuck" })).text).toBe("Stopped");
    expect(rowStatus(task({ stage: "dropped" })).text).toBe("Dropped");
    // A done part of a task that hasn't shipped (stuck-work.md §6).
    expect(rowStatus(task({ stage: "done", shipsWith: "EAR-1" })).text).toBe("Handed over · ships with EAR-1");
    expect(statusLine(task({ stage: "done", shipsWith: "EAR-1" }))).toBe("Handed over · ships with EAR-1");
    expect(rowStatus(task({ stage: "done" })).text).toBe("Done");
    // A step of a task's plan says its stage (step 13); a short task has no count.
    expect(rowStatus(task({ process: "Build · step 3 of 4" }))).toEqual({ text: "Build · step 3 of 4", strong: false });
    expect(rowStatus(task({ stage: "approved", process: "Verify · short" })).text).toBe("Verify · short");
    expect(rowStatus(task({ stage: "review", process: "Build · step 3 of 4" })).text).toBe("Waiting for you");
    expect(rowStatus(task({ stage: "stuck", process: "Build · step 3 of 4" })).text).toBe("Stopped");
  });
  it("puts the project and what waits under the title, and opens the record by name", () => {
    expect(rowDetail(task({ stage: "review", project: scan }))).toBe("Photon Scan · to review");
    expect(rowDetail(task())).toBe("No project");
    expect(rowDetail(task({ stage: "stuck", stuck: { reason: "The checks failed 3 times.", note: null } }))).toBe("No project · The checks failed 3 times.");
    expect(rowHref(task({ name: "PHO-12.2" }))).toBe("/n.html?PHO-12.2");
    expect(rowHref(task({ name: null }))).toBe("/n.html?task=i1");
  });
  it("reads ?project= and says the empty state with one action", () => {
    expect(projectFrom("?project=scan")).toBe("scan");
    expect(projectFrom("?project=../x")).toBeNull();
    expect(emptyWords(map, "Duuni")).toEqual({ title: "Nothing on the go in Photon Map.", text: "Ask Duuni for a plan; nothing starts without your yes.", action: { label: "Ask for a plan", href: "/chat.html?project=map&say=Make%20a%20plan%20for%20" } });
    expect(emptyWords(null, "Duuni").action.href).toBe("/chat.html");
    // No Tech Lead: no made-up name; the way on is hiring one.
    expect(emptyWords(map, null)).toEqual({ title: "Nothing on the go in Photon Map.", text: "Plans come from a Tech Lead, and there's none on the team yet.", action: { label: "Hire a Tech Lead", href: "/hire.html" } });
  });
});

it("warns when a task works at its limit after a retry", () => {
  expect(limitHint(task(), { used: 2, limit: 2 })).toBe("At the limit: the next send-back stops it again.");
  expect(limitHint(task(), { used: 1, limit: 2 })).toBeNull();
  expect(limitHint(task({ stage: "stuck" }), { used: 2, limit: 2 })).toBeNull();
});

it("says when the finished list is cut, and what loaded", () => {
  const v = { inProgress: [task()], proposed: [], done: [task()], doneTotal: 25, proposals: { perWeek: 2, agents: [] } };
  expect(doneNote(v)).toBe("The latest 1 of 25.");
  expect(doneNote({ ...v, doneTotal: 1 })).toBeNull();
  expect(loadedText(v)).toBe("Work loaded: 1 active, 25 finished.");
});

it("knows which tasks wait for the owner", () => {
  expect(["proposed", "review", "stuck"].every((stage) => needsOwner(task({ stage: stage as WorkTask["stage"] })))).toBe(true);
  expect(needsOwner(task())).toBe(false);
});

describe("workError", () => {
  it("asks to sign in on 401", () => {
    expect(workError(401)).toEqual({ text: "Sign in to see the work.", signIn: true });
  });
  it("says to finish setup when the screen is off", () => {
    expect(workError(503).text).toContain("until setup is finished");
  });
  it("says crew-server is down when nothing answers", () => {
    expect(workError(0).text).toContain("crew-server");
  });
});

it("checks the shape of the answer", () => {
  expect(isWorkView({ inProgress: [], proposed: [], done: [], doneTotal: 0, proposals: { perWeek: 2, agents: [] } })).toBe(true);
  expect(isWorkView({ inProgress: [], proposed: [], done: [] })).toBe(false);
  expect(isWorkView({ items: [] })).toBe(false);
  expect(isWorkView(null)).toBe(false);
});


describe("the task page", () => {
  it("links each task by its id", () => {
    expect(taskHref("abc-123")).toBe("/n.html?task=abc-123");
    expect(taskHref("a b/c")).toBe("/n.html?task=a%20b%2Fc");
  });

  it("reads the id from the address", () => {
    expect(taskIdFrom("?id=abc-123")).toBe("abc-123");
    expect(taskIdFrom("")).toBe("");
    expect(taskIdFrom("?id=../queue")).toBe("");
  });

  it("writes a time in the owner's words", () => {
    expect(whenText("2026-11-17T10:05:00.000Z", "UTC")).toBe("17 Nov, 10:05");
    expect(whenText("2026-11-17T23:30:00.000Z", "Europe/Oslo")).toBe("18 Nov, 00:30");
  });

  it("says when the timeline is cut to the latest entries", () => {
    expect(timelineNote(3, 3)).toBeNull();
    expect(timelineNote(100, 140)).toBe("The latest 100 of 140 entries.");
  });

  it("has a message for each failure", () => {
    expect(taskError(404)).toEqual({ text: "There is no such task in Work. It may belong to another company, or the link is wrong.", signIn: false });
    expect(taskError(401).signIn).toBe(true);
    expect(taskError(503).text).toContain("until setup is finished");
  });

  it("accepts the server's shape only", () => {
    expect(isTaskDetail({ task: {}, report: null, timeline: [], timelineTotal: 0 })).toBe(true);
    expect(isTaskDetail({ task: {}, timeline: [] })).toBe(false);
    expect(isTaskDetail(null)).toBe(false);
  });
});

describe("the hand-in on a result", () => {
  const commit = "3f2a9c1d".padEnd(40, "0");
  const base = {
    branch: "docs/rules",
    commit,
    files: [
      { path: "AGENTS.md", added: 12, removed: 0 },
      { path: "logo.png", added: null, removed: null },
    ],
    moreFiles: false,
    planStep: false,
    pushTo: "weemuu/feeni/docs/rules",
    repo: "octo/crew-sandbox",
    pr: null,
    failed: null,
  };

  it("reads crew-server's shape only, and links only to github.com", () => {
    expect(handInOf({ handIn: base })).toEqual({ ...base, pictures: [], pages: [] });
    // Pictures are plain paths only, a dozen at most.
    expect(handInOf({ handIn: { ...base, pictures: ["out/a.png", 3, { x: 1 }] } })?.pictures).toEqual(["out/a.png"]);
    expect(handInOf({ handIn: { ...base, pictures: Array.from({ length: 20 }, (_, i) => `p${i}.png`) } })?.pictures).toHaveLength(12);
    expect(handInOf({})).toBeNull();
    expect(handInOf({ handIn: null })).toBeNull();
    expect(handInOf({ handIn: { ...base, commit: "main" } })).toBeNull();
    expect(handInOf({ handIn: { ...base, files: [{ path: 3 }] } })).toBeNull();
    expect(handInOf({ handIn: { ...base, pr: { url: "javascript:alert(1)", number: 1, branch: "x", at: "t" } } })).toBeNull();
    expect(handInOf({ handIn: { ...base, pr: { url: "https://github.com.evil.example/x", number: 1, branch: "x", at: "t" } } })).toBeNull();
  });

  it("says the commit, the branch and how many files", () => {
    expect(handInSummary(base)).toBe("Commit 3f2a9c1 on docs/rules, 2 files");
    expect(handInSummary({ ...base, files: [base.files[0]!] })).toBe("Commit 3f2a9c1 on docs/rules, 1 file");
    expect(handInSummary({ ...base, moreFiles: true })).toBe("Commit 3f2a9c1 on docs/rules, more than 2 files");
    expect(fileChange(base.files[0]!)).toEqual({ short: "+12 −0", words: "12 lines added, 0 lines removed" });
    expect(fileChange({ path: "a", added: 1, removed: 1 }).words).toBe("1 line added, 1 line removed");
    expect(fileChange(base.files[1]!)).toEqual({ short: "binary", words: "a binary file" });
  });

  it("says what approving does, then the pull request or why not", () => {
    expect(handInAfter(base, "review")).toEqual({ tone: "plain", text: "Approving pushes it to weemuu/feeni/docs/rules on octo/crew-sandbox and opens a pull request. Weemuu never merges." });
    expect(handInAfter({ ...base, repo: null }, "review").text).toContain("weemuu/feeni/docs/rules on GitHub");
    expect(handInAfter(base, "done").text).toBe("Approved. Weemuu is pushing it to weemuu/feeni/docs/rules on octo/crew-sandbox and opening a pull request. Weemuu never merges.");
    const pr = { url: "https://github.com/octo/crew-sandbox/pull/7", number: 7, branch: "weemuu/feeni/docs/rules", at: "2026-11-23T10:00:00.000Z" };
    expect(handInAfter({ ...base, pr }, "done")).toEqual({
      tone: "ok",
      text: "Weemuu pushed it to weemuu/feeni/docs/rules on octo/crew-sandbox and opened pull request #7. Weemuu never merges: you merge it on GitHub.",
      link: { label: "Open pull request #7", href: pr.url },
    });
    const failed = { code: "branch_taken", reason: "The tech_lead role may only read octo/crew-sandbox. Give it write on the GitHub connection in Connections.", at: "t", tries: 1 };
    expect(handInAfter({ ...base, pr, ship: true }, "review").text).toMatch(/opened pull request #\d+\. Weemuu merges it after your Ship yes\.$/);
    expect(handInAfter({ ...base, pr, ship: true, mergedAt: "2026-12-01T12:43:01Z" }, "done").text).toMatch(/Weemuu merged it after your Ship yes\.$/);
    expect(handInAfter({ ...base, pr, ship: true }, "review").text).not.toContain("you merge it on GitHub");
    expect(handInAfter({ ...base, failed }, "done")).toEqual({ tone: "broken", text: `Weemuu couldn't open the pull request. ${failed.reason}` });
    expect(handInAfter({ ...base, failed: { ...failed, code: "read_only_app" } }, "done").text).toMatch(/Weemuu tries again on its own once that's fixed\.$/);
    expect(handInAfter({ ...base, planStep: true, pushTo: null }, "done").text).toContain("plan step");
    expect(handInAfter({ ...base, pushTo: null }, "review").tone).toBe("broken");
  });
});

describe("Now and Next up (step 12, the board's section 9)", () => {
  const duuni: NowRow = { agentId: "lead", name: "Duuni", role: "tech_lead", roleWord: "Tech Lead", dri: "Build", task: { name: "PHO-11", title: "Scan API: retry on 502", stage: "Build · step 3 of 4", stuck: false, workItem: true }, heldBy: null };
  const lanes: Lanes = {
    now: [duuni],
    lanes: [{ agentId: "lead", name: "Duuni", next: [{ workItemId: "w24", name: "PHO-24", title: "Export a site's clips as CSV", why: "After your answer on its design and plan", first: true, last: true }] }, { agentId: "kooti", name: "Kooti", next: [] }],
    stuck: [],
    summary: { working: 3, waiting: 1 },
  };

  it("checks the shape GET /api/next-up sends", () => {
    expect(isLanes(lanes)).toBe(true);
    expect(isLanes({ ...lanes, summary: undefined })).toBe(false);
    expect(isLanes({ ...lanes, now: [{ ...duuni, roleWord: 3 }] })).toBe(false);
    expect(isLanes({ ...lanes, stuck: [{ name: "LENS-5", agent: "Duuni", agentId: "lead", waiting: ["PHO-24"] }] })).toBe(false);
    expect(isLanes(null)).toBe(false);
  });

  it("says the meta line from the server's counts, and this month only when usage can be read", () => {
    const month = monthOf({ team: { runs: { used: 412, limit: 520, level: "ok" }, hours: { used: 1, limit: 2 }, estimatedUsd: { used: 95.6, limit: 260, level: "ok" } } });
    expect(workSummary(lanes.summary, month)).toBe("3 working · 1 waits for you · This month $96 of $260 · 412 of 520 runs");
    expect(workSummary({ working: 2, waiting: 2 }, null)).toBe("2 working · 2 wait for you");
    expect(workSummary({ working: 0, waiting: 0 }, null)).toBe("0 working · nothing waits for you");
    expect(workSummary({ working: 1, waiting: 0 }, { usd: { used: 5, limit: 0 }, runs: { used: 4, limit: 10 } })).toBe("1 working · nothing waits for you · This month 4 of 10 runs");
    expect(monthOf({ error: "usage_off" })).toBeNull();
    // No budgets: the owner and admins see what the month used; a member's Work has no month, so nothing.
    const used = monthOf({ team: { estimatedUsd: { used: 12.5, limit: 0 }, runs: { used: 3, limit: 0 } } });
    expect(workSummary({ working: 1, waiting: 0 }, used)).toBe("1 working · nothing waits for you · This month $13 · 3 runs");
    expect(workSummary({ working: 1, waiting: 0 }, monthOf(undefined))).toBe("1 working · nothing waits for you");
  });

  it("words the stuck banner as the board does, and answers it at its item", () => {
    expect(stuckBanner({ name: "LENS-5", agent: "Duuni", agentId: "lead", waiting: ["PHO-24", "PHO-23", "PHO-25"], itemId: "i 9" })).toEqual({
      lead: "LENS-5 is stuck, and its work lives in Duuni's copy.",
      rest: "Duuni starts nothing else until you answer it. PHO-24, PHO-23 and PHO-25 wait.",
      action: "Answer LENS-5",
      href: "/n.html?item=i%209",
    });
    expect(stuckBanner({ name: "LENS-5", agent: "Duuni", agentId: "lead", waiting: ["PHO-24"], itemId: null })).toMatchObject({ rest: "Duuni starts nothing else until you answer it. PHO-24 waits.", href: "/n.html?LENS-5" });
    expect(stuckBanner({ name: "LENS-5", agent: "Duuni", agentId: "lead", waiting: [], itemId: null }).rest).toBe("Duuni starts nothing else until you answer it.");
    expect(andList(["A", "B"])).toBe("A and B");
  });

  it("gives each Weemuu one row of Now: on a step and DRI for its stage, held by a stuck task, or resting", () => {
    expect(nowRowView(duuni)).toEqual({ title: "Duuni · PHO-11 Scan API: retry on 502", sub: "Tech Lead · DRI for Build", state: "Build · step 3 of 4", tone: "on", href: "/n.html?PHO-11" });
    expect(nowRowView({ ...duuni, dri: null, task: { name: "LENS-5", title: "Lens counts", stage: "Stuck · LENS-5", stuck: true, workItem: true }, heldBy: "LENS-5" })).toEqual({ title: "Duuni", sub: "Held by LENS-5, which is stuck", state: "Stuck · LENS-5", tone: "stuck", href: "/n.html?LENS-5" });
    expect(nowRowView({ ...duuni, name: "Formi", dri: null, task: null })).toEqual({ title: "Formi", sub: "Nothing on the go", state: "Resting", tone: "rest", href: null });
    // Older work, with no stage: the role alone, no DRI.
    expect(nowRowView({ ...duuni, dri: null, task: { name: null, title: "A task", stage: "Working", stuck: false, workItem: false } })).toMatchObject({ title: "Duuni · A task", sub: "Tech Lead", href: null });
  });

  it("lists Next up only for Weemuus with something next, and says a refused move in the server's words", () => {
    expect(lanesWithNext(lanes).map((l) => l.name)).toEqual(["Duuni"]);
    expect(lanesWithNext(lanes, "kooti")).toEqual([]);
    expect(lanesSayAnything(lanes)).toBe(true);
    expect(lanesSayAnything({ ...lanes, now: [{ ...duuni, task: null }], lanes: [] })).toBe(false);
    expect(moveRefused(409, { error: "waits", message: "PHO-25 waits for PHO-24, so it can't go ahead of it." })).toBe("PHO-25 waits for PHO-24, so it can't go ahead of it.");
    expect(moveRefused(500, null)).toBe("Couldn't move it (error 500). Try again in a moment.");
    expect(moveRefused(0, null)).toContain("Can't reach crew-server");
    expect(ORDER_NOTE).toBe("Moving a task up never stops a running step, and never puts it ahead of what it waits for.");
  });
});

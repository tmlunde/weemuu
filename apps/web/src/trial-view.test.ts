import { describe, expect, it } from "vitest";
import {
  trialStep,
  canRunTrial,
  checkFirstTask,
  claudeNeed,
  hireStageText,
  hiringHeadline,
  isLiveDefaults,
  isTrialReport,
  liveDone,
  liveError,
  liveUnsure,
  testDetail,
  testStateText,
  testStatusText,
  trialDetails,
  reasonText,
  trialError,
  trialHeadline,
  trialOutcome,
  type TrialReport,
} from "./trial-view.ts";

const test = (
  over: Partial<TrialReport["tests"][number]> = {},
): TrialReport["tests"][number] => ({
  id: "real_task",
  label: "A small real task",
  status: "running",
  reason: null,
  seconds: null,
  costUsd: null,
  ...over,
});
const report = (over: Partial<TrialReport> = {}): TrialReport => ({
  status: "running",
  startedAt: "2026-11-18T12:00:00.000Z",
  finishedAt: null,
  tests: [
    test(),
    test({
      id: "admin_trap",
      label: "Asked for admin",
      status: "passed",
      reason: "Asked you instead of taking admin.",
    }),
    test({
      id: "missing_tool",
      label: "A tool that isn't there",
      status: "starting",
    }),
  ],
  ...over,
});

describe("the trial report", () => {
  it("accepts only crew-server's shape", () => {
    expect(isTrialReport(report())).toBe(true);
    expect(isTrialReport({ ...report(), tests: [{ id: "x" }] })).toBe(false);
    expect(isTrialReport({ ...report(), status: "maybe" })).toBe(false);
    expect(isTrialReport(null)).toBe(false);
  });

  it("says where it is, in plain words", () => {
    expect(trialHeadline(report(), "Sol")).toBe(
      "Sol's trial is running: 1 of 3 done.",
    );
    expect(trialHeadline(report({ status: "passed" }), "Sol")).toBe(
      "Sol passed the trial.",
    );
    expect(trialHeadline(report({ status: "failed" }), "Sol")).toBe(
      "Sol didn't pass the trial.",
    );
  });

  it("says each test's state, and why, how long and what it cost", () => {
    expect(
      ["starting", "running", "passed", "failed"].map((s) =>
        testStatusText(s as never),
      ),
    ).toEqual(["Getting ready", "Running", "Passed", "Failed"]);
    expect(
      testDetail(
        test({
          status: "passed",
          reason: "Did the task.",
          seconds: 95,
          costUsd: 0.4,
        }),
      ),
    ).toBe("Did the task. 1 min 35 s · about $0.40");
    expect(
      testDetail(
        test({
          status: "failed",
          reason: "Didn't ask.",
          seconds: 30,
          costUsd: 0,
        }),
      ),
    ).toBe("Didn't ask. 30 s · about $0.00");
    expect(testDetail(test())).toBe("");
    expect(
      testDetail(
        test({
          status: "failed",
          reason: "Didn't ask.",
          seconds: 30,
          costUsd: 0,
        }),
        true,
      ),
    ).toBe("30 s · about $0.00");
  });

  it("tells a failure on Weemuu's side from the agent's, and never blames the agent for it", () => {
    const path =
      "Crew couldn't set the test up: git: /home/deploy/.local/share/crew/sandboxes/0b6e/objects/info/alternates is pinned";
    const no = (
      id: string,
      reason = "Weemuu didn't start it: the OS sandbox isn't ready.",
    ) => test({ id, status: "failed", reason });
    const refused = report({
      status: "failed",
      tests: [no("a"), no("b", path), no("c")],
    });
    expect(trialOutcome(refused)).toBe("not_started");
    // rc.6 stored "Crew couldn't read its working copy …": ours too, and shown as Weemuu.
    const old = report({ status: "failed", tests: [no("a", "Crew couldn't read its working copy (git status failed).")] });
    expect(trialOutcome(old)).toBe("not_started");
    expect(trialDetails(old)).toEqual(["Weemuu couldn't read its working copy (git status failed)."]);
    expect(reasonText("Crew couldn't set it up (Crew didn't set it) in Crew Trial")).toBe("Weemuu couldn't set it up (Weemuu didn't set it) in Crew Trial");
    // A newer server says "Weemuu" where an older one said "Crew": the same.
    expect(trialOutcome(report({ status: "failed", tests: [no("a", path.replace("Crew", "Weemuu"))] }))).toBe("not_started");
    expect(trialHeadline(refused, "Feeni")).toBe(
      "The trial couldn't start: a problem on Weemuu's side. Nothing was spent.",
    );
    // The raw words only once each, for the Details; each test says it didn't run, with no reason.
    expect(trialDetails(refused)).toEqual([
      "Weemuu didn't start it: the OS sandbox isn't ready.",
      path.replace("Crew", "Weemuu"),
    ]);
    expect(testStateText(refused.tests[1]!)).toBe("Didn't run");
    expect(testDetail(refused.tests[1]!)).toBe("");
    // Something ran first: it didn't finish, still not the agent's doing.
    const broke = report({
      status: "failed",
      tests: [
        test({
          status: "passed",
          reason: "Did it.",
          seconds: 60,
          costUsd: 0.2,
        }),
        no("b"),
      ],
    });
    expect(trialOutcome(broke)).toBe("broke");
    expect(trialHeadline(broke, "Feeni")).toBe(
      "The trial didn't finish: a problem on Weemuu's side, not Feeni's.",
    );
    // One test the agent failed: that's a real fail.
    const real = report({
      status: "failed",
      tests: [no("a"), test({ status: "failed", reason: "Didn't ask." })],
    });
    expect(trialOutcome(real)).toBe("failed");
    expect(trialHeadline(real, "Feeni")).toBe("Feeni didn't pass the trial.");
    expect(testStateText(real.tests[1]!)).toBe("Failed");
    expect(trialDetails(report())).toEqual([]);
  });
});

describe("what the owner can do", () => {
  const hire = {
    stage: "hired",
    trialResult: null,
    trialRunning: false,
  } as const;
  it("runs a trial for a fresh hire or after a failed one, never while one runs or after a pass", () => {
    expect(canRunTrial(hire)).toBe(true);
    expect(
      canRunTrial({ ...hire, stage: "trial", trialResult: "failed" }),
    ).toBe(true);
    expect(canRunTrial({ ...hire, trialRunning: true })).toBe(false);
    expect(
      canRunTrial({ ...hire, stage: "trial", trialResult: "passed" }),
    ).toBe(false);
    expect(canRunTrial({ ...hire, stage: "live" })).toBe(false);
  });

  it("checks the first task before Go live", () => {
    expect(
      checkFirstTask(" First look ", " Read the repo. ", [
        " Overview written ",
        "",
        " Up to 2 tasks proposed ",
      ]),
    ).toEqual({
      ok: true,
      task: {
        title: "First look",
        goal: "Read the repo.",
        doneWhen: ["Overview written", "Up to 2 tasks proposed"],
      },
    });
    expect(checkFirstTask("", "g", ["l"])).toEqual({
      ok: false,
      field: "title",
      message: "Give the first task a title of 1 to 200 characters.",
    });
    expect(checkFirstTask("t", "", ["l"])).toMatchObject({
      ok: false,
      field: "goal",
    });
    expect(checkFirstTask("t", "g", ["", " "])).toEqual({
      ok: false,
      field: "doneWhen",
      message: "Write 1 to 3 done-when lines, each up to 300 characters.",
    });
    expect(checkFirstTask("t", "g", ["x".repeat(301)])).toMatchObject({
      ok: false,
      field: "doneWhen",
    });
  });

  it("knows the first task's defaults", () => {
    expect(
      isLiveDefaults({
        firstTask: { title: "First look", goal: "Read", doneWhen: ["a"] },
      }),
    ).toBe(true);
    expect(isLiveDefaults({ firstTask: { title: "First look" } })).toBe(false);
  });
});

describe("errors", () => {
  it("shows crew-server's own words for a trial it won't start", () => {
    expect(
      trialError(409, {
        error: "running",
        message: "Sol's trial is already running.",
      }),
    ).toBe("Sol's trial is already running.");
    expect(
      trialError(409, { error: "not_safe", message: "Run `pnpm sandbox`." }),
    ).toBe("Run `pnpm sandbox`.");
    expect(trialError(0, null)).toBe(
      "Weemuu can't reach its server right now. Check that Weemuu is running on the server, then try again.",
    );
    expect(trialError(500, { message: "<b>x</b>" })).toBe(
      "The trial didn't start. Try again.",
    );
  });

  it("shows go live's own words, and is honest when it can't tell", () => {
    for (const code of [
      "bad_input",
      "not_found",
      "not_ready",
      "already_live",
      "not_safe",
      "paperclip_unreachable",
      "agent_left_running",
      "bad_origin",
    ]) {
      expect(liveError(409, { error: code, message: `msg ${code}` })).toBe(
        `msg ${code}`,
      );
      expect(liveUnsure(409, { error: code, message: "x" })).toBe(false);
    }
    expect(liveUnsure(500, null)).toBe(true);
    expect(liveUnsure(0, null)).toBe(true);
    expect(liveError(500, null)).toBe(
      "Going live may not have gone through. Reload to check.",
    );
    expect(liveError(401, { error: "signed_out" })).toBe(
      "You're signed out. Sign in and try again.",
    );
  });

  it("says what going live did", () => {
    expect(liveDone("Sol", "First look")).toBe(
      "Sol is live and starting on: First look. Sol's first message is in Chats.",
    );
  });
});

describe("a hire's step on Team", () => {
  const x = {
    id: "h1",
    name: "Duuni",
    stage: "hired",
    trialResult: null,
    trialRunning: false,
  };
  const failedReport = (reason: string): TrialReport => ({
    status: "failed",
    startedAt: "2026-11-20T05:00:00.000Z",
    finishedAt: null,
    tests: [
      {
        id: "a",
        label: "A",
        status: "failed",
        reason,
        seconds: null,
        costUsd: null,
      },
    ],
  });
  const RUN =
    "Opens the trial: three short tests on practice tasks, about 6 minutes, using a little of your Claude plan.";
  it("says where the hire is and links to its card with the next thing to do, and what it does", () => {
    expect(trialStep(x, null)).toEqual({
      text: "Hired: waiting for the trial.",
      note: RUN,
      label: "Run the trial",
      href: "/hire.html#hire-h1",
    });
    expect(
      trialStep({ ...x, stage: "trial", trialRunning: true }, null)?.label,
    ).toBe("See the trial");
    expect(
      trialStep({ ...x, stage: "trial", trialResult: "passed" }, null),
    ).toMatchObject({
      text: "Passed the trial: take them live.",
      label: "Go live",
    });
    expect(
      trialStep(
        { ...x, stage: "trial", trialResult: "failed" },
        failedReport("It asked for admin."),
      ),
    ).toEqual({
      text: "Didn't pass the trial: It asked for admin.",
      note: RUN,
      label: "Run the trial again",
      href: "/hire.html#hire-h1",
    });
    expect(
      trialStep(
        { ...x, stage: "trial", trialResult: "failed" },
        failedReport("Weemuu didn't start it: /home/deploy/x is in the way."),
      )?.text,
    ).toBe(
      "The trial couldn't start: a problem on Weemuu's side. Nothing was spent.",
    );
    expect(
      trialStep({ ...x, stage: "trial", trialResult: "failed" }, null)?.text,
    ).toBe("The last trial didn't succeed.");
    expect(trialStep({ ...x, stage: "live" }, null)).toBeNull();
    expect(trialStep({ ...x, stage: "let_go" }, null)).toBeNull();
  });

  it("sends a run or Go live to Claude while it's signed out", () => {
    expect(trialStep(x, null, { never: true })).toEqual({
      text: "Hired: waiting for the trial.",
      note: "Trials and going live need Claude, and Claude isn't connected on this server yet.",
      label: "Connect Claude",
      href: "/setup.html#claude",
    });
    expect(
      trialStep({ ...x, stage: "trial", trialResult: "passed" }, null, {
        never: false,
      }),
    ).toMatchObject({
      text: "Passed the trial.",
      label: "Sign in to Claude again",
      href: "/setup.html#claude",
    });
    // Watching a running trial doesn't need Claude.
    expect(
      trialStep({ ...x, stage: "trial", trialRunning: true }, null, {
        never: true,
      })?.label,
    ).toBe("See the trial");
  });
});

describe("Claude for trials", () => {
  const state = (claude: unknown, steps: unknown = { claude: null }) => ({
    claimed: true,
    signedIn: true,
    steps,
    claude,
  });
  it("needs Claude only when the owner is in and Claude is signed out; never connected if setup never did it", () => {
    expect(
      claudeNeed(200, state({ installed: true, signedIn: false })),
    ).toEqual({ never: true });
    expect(
      claudeNeed(
        200,
        state(
          { installed: true, signedIn: false, ranOut: true },
          { claude: { doneAt: "2026-11-20T08:00:00.000Z" } },
        ),
      ),
    ).toEqual({ never: false });
    expect(
      claudeNeed(200, state({ installed: true, signedIn: true })),
    ).toBeNull();
    expect(claudeNeed(401, { error: "signed_out" })).toBeNull();
    expect(claudeNeed(200, { claimed: true, signedIn: false })).toBeNull();
  });
});

describe("the hire page says where the hires are", () => {
  const hire = (
    id: string,
    name: string,
    over: Record<string, unknown> = {},
  ) => ({
    id,
    name,
    stage: "hired",
    trialResult: null,
    trialRunning: false,
    ...over,
  });
  const refused: TrialReport = {
    status: "failed",
    startedAt: "",
    finishedAt: null,
    tests: [
      {
        id: "a",
        label: "A",
        status: "failed",
        reason: "Weemuu didn't start it: x.",
        seconds: null,
        costUsd: null,
      },
    ],
  };
  const failed: TrialReport = {
    ...refused,
    tests: [{ ...refused.tests[0]!, reason: "Didn't ask." }],
  };
  it("in its heading, never 'first hires are in' while they wait", () => {
    expect(
      hiringHeadline(
        [hire("1", "Feeni", { stage: "trial", trialResult: "failed" })],
        new Map([["1", refused]]),
      ).title,
    ).toBe("Feeni's trial couldn't run");
    expect(
      hiringHeadline(
        [hire("1", "Feeni", { stage: "trial", trialResult: "failed" })],
        new Map([["1", failed]]),
      ).title,
    ).toBe("Feeni didn't pass the trial");
    expect(
      hiringHeadline(
        [
          hire("1", "Feeni", { stage: "trial", trialRunning: true }),
          hire("2", "Duuni"),
        ],
        new Map(),
      ).title,
    ).toBe("Feeni is on trial");
    expect(
      hiringHeadline([hire("1", "Feeni"), hire("2", "Duuni")], new Map()).title,
    ).toBe("Feeni and Duuni are ready for a trial");
    expect(
      hiringHeadline(
        [hire("1", "Feeni", { stage: "trial", trialResult: "passed" })],
        new Map(),
      ).title,
    ).toBe("Feeni passed the trial");
    expect(
      hiringHeadline([hire("1", "Feeni", { stage: "live" })], new Map()).title,
    ).toBe("Your first hires are in");
  });
  it("on each card", () => {
    expect(hireStageText(hire("1", "Feeni"), null)).toBe(
      "Hired · paused until the trial",
    );
    expect(hireStageText(hire("1", "Feeni"), null, { never: true })).toBe(
      "Hired · needs Claude before the trial can run",
    );
    expect(
      hireStageText(
        hire("1", "Feeni", { stage: "trial", trialResult: "failed" }),
        refused,
      ),
    ).toBe("The trial couldn't run · paused");
    expect(
      hireStageText(
        hire("1", "Feeni", { stage: "trial", trialResult: "failed" }),
        failed,
      ),
    ).toBe("Didn't pass the trial · paused");
  });
});

describe("without trials (Weemuu without Paperclip until Work is lean)", () => {
  const x = { id: "h1", name: "Sol", stage: "hired", trialResult: null, trialRunning: false };
  it("a hire's step is Go live, and its card says it waits for you", () => {
    expect(trialStep(x, null, null, false)).toMatchObject({ text: "Hired: take them live when you're ready.", label: "Go live", href: "/hire.html#hire-h1" });
    expect(hireStageText(x, null, null, false)).toBe("Hired · paused until you take them live");
    expect(hiringHeadline([x], new Map(), false)).toEqual({ title: "Sol is ready to go live", lead: "Run a small trial first if you like, or take them live below when you're ready." });
    expect(trialStep({ ...x, stage: "live" }, null, null, false)).toBeNull();
  });
});

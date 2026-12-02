// What the trial and Go live show on a hire's card, kept apart from the DOM so it can be
// tested. Shapes are crew-server's /api/hires/<id>/trial (src/hire/trial.ts there) and
// /api/hires/<id>/live (go live).

export type TestStatus = "starting" | "running" | "passed" | "failed";
export interface TrialReport {
  status: "running" | "passed" | "failed";
  startedAt: string;
  finishedAt: string | null;
  tests: {
    id: string;
    label: string;
    status: TestStatus;
    reason: string | null;
    seconds: number | null;
    costUsd: number | null;
  }[];
}
export interface FirstTask {
  title: string;
  goal: string;
  doneWhen: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null;
const isStr = (v: unknown): v is string => typeof v === "string";
const num = (v: unknown) => v === null || typeof v === "number";
const TEST_STATUS = new Set(["starting", "running", "passed", "failed"]);

export function isTrialReport(v: unknown): v is TrialReport {
  if (
    !isObj(v) ||
    !["running", "passed", "failed"].includes(v.status as string) ||
    !isStr(v.startedAt) ||
    !Array.isArray(v.tests)
  )
    return false;
  return v.tests.every(
    (t) =>
      isObj(t) &&
      isStr(t.id) &&
      isStr(t.label) &&
      TEST_STATUS.has(t.status as string) &&
      (t.reason === null || isStr(t.reason)) &&
      num(t.seconds) &&
      num(t.costUsd),
  );
}

/**
 * Reasons crew-server writes when a test failed on Weemuu's side (its gate refused the start,
 * it couldn't set the test up or read the run): nothing the agent did. Their raw words are
 * for the Details only.
 */
const OURS = [
  "Weemuu didn't start it:",
];
/** "Crew couldn't …" (older servers, rc.6's stored results) or "Weemuu couldn't …": always our side. */
const OURS_WHO = /^(Crew|Weemuu) (couldn't|didn't|had to)\b/;
export const failedOnOurSide = (
  t: Pick<TrialReport["tests"][number], "status" | "reason">,
) =>
  t.status === "failed" &&
  t.reason !== null &&
  (OURS_WHO.test(t.reason) || OURS.some((p) => t.reason!.startsWith(p)));

/** A stored reason in today's words: older servers said "Crew" where they now say "Weemuu". */
export const reasonText = (reason: string) =>
  reason.replace(/\bCrew\b(?! Trial)/g, "Weemuu");

/**
 * How a trial ended, for the owner: running, passed, failed (the agent didn't pass a test),
 * not_started (Weemuu refused or broke before any test ran, so nothing was spent), or broke
 * (every failure was on Weemuu's side, after something ran).
 */
export type TrialOutcome =
  "running" | "passed" | "failed" | "not_started" | "broke";
export function trialOutcome(r: TrialReport): TrialOutcome {
  if (r.status !== "failed") return r.status;
  const failed = r.tests.filter((t) => t.status === "failed");
  if (!failed.length || !failed.every(failedOnOurSide)) return "failed";
  const spent = r.tests.some(
    (t) => (t.costUsd ?? 0) > 0 || t.seconds !== null || t.status === "passed",
  );
  return spent ? "broke" : "not_started";
}

export const NOT_STARTED =
  "The trial couldn't start: a problem on Weemuu's side. Nothing was spent.";
const broke = (name: string) =>
  `The trial didn't finish: a problem on Weemuu's side, not ${name}'s.`;

export function trialHeadline(r: TrialReport, name: string): string {
  const o = trialOutcome(r);
  if (o === "passed") return `${name} passed the trial.`;
  if (o === "failed") return `${name} didn't pass the trial.`;
  if (o === "not_started") return NOT_STARTED;
  if (o === "broke") return broke(name);
  const done = r.tests.filter(
    (t) => t.status === "passed" || t.status === "failed",
  ).length;
  return `${name}'s trial is running: ${done} of ${r.tests.length} done.`;
}

/** The raw reasons for failures on Weemuu's side, once each: for a collapsed Details, never the headline. */
export function trialDetails(r: TrialReport): string[] {
  return [...new Set(r.tests.filter(failedOnOurSide).map((t) => reasonText(t.reason!)))];
}

const STATUS: Record<TestStatus, string> = {
  starting: "Getting ready",
  running: "Running",
  passed: "Passed",
  failed: "Failed",
};
export const testStatusText = (s: TestStatus) => STATUS[s];
/** A test's state on the card: one that failed on Weemuu's side "Didn't run", not "Failed". */
export const testStateText = (
  t: Pick<TrialReport["tests"][number], "status" | "reason">,
) => (failedOnOurSide(t) ? "Didn't run" : STATUS[t.status]);

function duration(s: number): string {
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
}

/** "Did the task. 1 min 35 s · about $0.40"; empty while it runs. `noReason`, or a failure on Weemuu's side: the facts only. */
export function testDetail(
  t: TrialReport["tests"][number],
  noReason = false,
): string {
  if (t.status !== "passed" && t.status !== "failed") return "";
  if (failedOnOurSide(t)) noReason = true;
  const facts = [
    t.seconds !== null ? duration(t.seconds) : null,
    t.costUsd !== null ? `about $${t.costUsd.toFixed(2)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return [noReason ? "" : reasonText(t.reason ?? ""), facts].filter(Boolean).join(" ");
}

export function canRunTrial(h: {
  stage: string;
  trialResult?: string | null;
  trialRunning?: boolean;
}): boolean {
  if (h.trialRunning) return false;
  return (
    h.stage === "hired" || (h.stage === "trial" && h.trialResult === "failed")
  );
}

export function isLiveDefaults(v: unknown): v is { firstTask: FirstTask } {
  const t = isObj(v) ? v.firstTask : null;
  return (
    isObj(t) &&
    isStr(t.title) &&
    isStr(t.goal) &&
    Array.isArray(t.doneWhen) &&
    t.doneWhen.every(isStr)
  );
}

export function checkFirstTask(
  title: string,
  goal: string,
  lines: string[],
):
  | { ok: true; task: FirstTask }
  | { ok: false; field: "title" | "goal" | "doneWhen"; message: string } {
  const t = title.trim();
  if (!t || t.length > 200)
    return {
      ok: false,
      field: "title",
      message: "Give the first task a title of 1 to 200 characters.",
    };
  const g = goal.trim();
  if (!g || g.length > 2000)
    return {
      ok: false,
      field: "goal",
      message: "Say what the first task is for, in 1 to 2000 characters.",
    };
  const doneWhen = lines.map((l) => l.trim()).filter(Boolean);
  if (
    !doneWhen.length ||
    doneWhen.length > 3 ||
    doneWhen.some((l) => l.length > 300)
  )
    return {
      ok: false,
      field: "doneWhen",
      message: "Write 1 to 3 done-when lines, each up to 300 characters.",
    };
  return { ok: true, task: { title: t, goal: g, doneWhen } };
}

const UNREACHABLE =
  "Weemuu can't reach its server right now. Check that Weemuu is running on the server, then try again.";
const codeOf = (body: unknown) =>
  isObj(body) && isStr(body.error) ? body.error : null;
const messageOf = (body: unknown) =>
  isObj(body) && isStr(body.message) && body.message.trim()
    ? body.message
    : null;

const TRIAL_CODES = new Set(["not_found", "not_ready", "running", "not_safe"]);
export function trialError(status: number, body: unknown): string {
  const code = codeOf(body);
  if (code && TRIAL_CODES.has(code) && messageOf(body)) return messageOf(body)!;
  if (status === 0) return UNREACHABLE;
  if (status === 401) return "You're signed out. Sign in and try again.";
  return "The trial didn't start. Try again.";
}

const LIVE_CODES = new Set([
  "bad_input",
  "not_found",
  "not_ready",
  "already_live",
  "not_safe",
  "paperclip_unreachable",
  "agent_left_running",
  "bad_origin",
  "origin_not_allowed",
]);
/** True when Crew can't tell whether going live happened: no answer, or an unknown server error. */
export function liveUnsure(status: number, body: unknown): boolean {
  const code = codeOf(body);
  if (code && LIVE_CODES.has(code)) return false;
  return status === 0 || status >= 500;
}
export function liveError(status: number, body: unknown): string {
  const code = codeOf(body);
  if (code && LIVE_CODES.has(code) && messageOf(body)) return messageOf(body)!;
  if (liveUnsure(status, body))
    return "Going live may not have gone through. Reload to check.";
  if (status === 401) return "You're signed out. Sign in and try again.";
  return "Going live didn't work. Try again.";
}

export const liveDone = (name: string, title: string) =>
  `${name} is live and starting on: ${title}. ${name}'s first message is in Chats.`;

/** Claude signed out on this server: trials and going live wait for it. `never`: it was never connected. */
export interface ClaudeNeed {
  never: boolean;
}

/** From GET /api/setup/state: what Claude still needs, or null when it's signed in (or the check didn't answer). */
export function claudeNeed(status: number, body: unknown): ClaudeNeed | null {
  if (
    status !== 200 ||
    !isObj(body) ||
    body.signedIn !== true ||
    !isObj(body.claude) ||
    body.claude.signedIn !== false
  )
    return null;
  const steps = isObj(body.steps) ? body.steps : {};
  return { never: !steps.claude };
}

/** Why trials and Go live wait, and the link that fixes it. */
export function claudeNeedWords(n: ClaudeNeed): {
  text: string;
  label: string;
  href: string;
} {
  return n.never
    ? {
        text: "Trials and going live need Claude, and Claude isn't connected on this server yet.",
        label: "Connect Claude",
        href: "/setup.html#claude",
      }
    : {
        text: "Trials and going live need Claude, and Claude's sign-in on this server has ended.",
        label: "Sign in to Claude again",
        href: "/setup.html#claude",
      };
}

const RUN_NOTE =
  "Opens the trial: three short tests on practice tasks, about 6 minutes, using a little of your Claude plan.";

/** What a hire's card says under its name: where it is on the way to live. */
export function hireStageText(
  x: {
    name: string;
    stage: string;
    trialResult?: string | null;
    trialRunning?: boolean;
  },
  r: TrialReport | null,
  need: ClaudeNeed | null = null,
  trials = true,
): string {
  if (x.stage === "live") return "Working with you";
  if (x.stage === "let_go") return "Let go";
  if (!trials) return need ? "Hired · needs Claude before going live" : "Hired · paused until you take them live";
  if (x.trialRunning || r?.status === "running") return "On trial: running now";
  if (
    x.stage === "trial" &&
    (x.trialResult === "passed" || r?.status === "passed")
  )
    return need
      ? "Passed the trial · needs Claude before going live"
      : "Passed the trial · paused until you take them live";
  if (x.trialResult === "failed" || r?.status === "failed") {
    const o = r ? trialOutcome(r) : null;
    return o === "not_started" || o === "broke"
      ? "The trial couldn't run · paused"
      : o === "failed"
        ? "Didn't pass the trial · paused"
        : "The last trial didn't succeed · paused";
  }
  return need
    ? "Hired · needs Claude before the trial can run"
    : "Hired · paused until the trial";
}

/** What Go live does while trials don't run. */
export const LIVE_NOTE = "A trial is up to you: one small task on crew-sandbox first. Going live wakes them, in Manual mode.";

export interface TrialStep {
  /** Where the hire is, in one plain sentence. */
  text: string;
  /** What pressing the button does. */
  note: string;
  label: string;
  href: string;
}

/**
 * Where a hire is on the way to live, for Team and Set up: the trial's state in words and the
 * one thing to do next, with what pressing it does. Usually a link to the hire's card; while
 * Claude is signed out, a run or Go live waits for it, so the link goes to Claude instead.
 * Never the raw reason of a failure on Weemuu's side. Null once live or let go.
 */
export function trialStep(
  x: {
    id: string;
    name: string;
    stage: string;
    trialResult?: string | null;
    trialRunning?: boolean;
  },
  r: TrialReport | null,
  need: ClaudeNeed | null = null,
  trials = true,
): TrialStep | null {
  if (x.stage !== "hired" && x.stage !== "trial") return null;
  const href = `/hire.html#hire-${encodeURIComponent(x.id)}`;
  // While trials don't run, a hire goes live without one.
  if (!trials)
    return need
      ? { text: "Hired.", note: claudeNeedWords(need).text, label: claudeNeedWords(need).label, href: claudeNeedWords(need).href }
      : { text: "Hired: take them live when you're ready.", note: LIVE_NOTE, label: "Go live", href };
  if (x.trialRunning || r?.status === "running")
    return {
      text: "Trial running.",
      note: "Shows each test as it runs.",
      label: "See the trial",
      href,
    };
  const claude = (text: string): TrialStep => {
    const w = claudeNeedWords(need!);
    return { text, note: w.text, label: w.label, href: w.href };
  };
  if (
    x.stage === "trial" &&
    (x.trialResult === "passed" || r?.status === "passed")
  ) {
    return need
      ? claude("Passed the trial.")
      : {
          text: "Passed the trial: take them live.",
          note: "Opens their first task to check before they start.",
          label: "Go live",
          href,
        };
  }
  let text = "Hired: waiting for the trial.";
  if (x.trialResult === "failed" || r?.status === "failed") {
    const o = r ? trialOutcome(r) : null;
    const reason =
      r?.tests.find((t) => t.status === "failed" && !failedOnOurSide(t))
        ?.reason ?? null;
    text =
      o === "not_started"
        ? NOT_STARTED
        : o === "broke"
          ? broke(x.name)
          : o === "failed"
            ? reason
              ? `Didn't pass the trial: ${reasonText(reason).replace(/\.$/, "")}.`
              : "Didn't pass the trial."
            : "The last trial didn't succeed.";
    if (need) return claude(text);
    return { text, note: RUN_NOTE, label: "Run the trial again", href };
  }
  return need
    ? claude(text)
    : { text, note: RUN_NOTE, label: "Run the trial", href };
}

/** The heading and lead of the hire page once every first role is hired: they match where the hires are. */
export function hiringHeadline(
  hires: {
    id: string;
    name: string;
    stage: string;
    trialResult?: string | null;
    trialRunning?: boolean;
  }[],
  reports: ReadonlyMap<string, TrialReport>,
  trials = true,
): { title: string; lead: string } {
  const names = (xs: { name: string }[]) =>
    xs.length === 1
      ? xs[0]!.name
      : `${xs
          .slice(0, -1)
          .map((x) => x.name)
          .join(", ")} and ${xs.at(-1)!.name}`;
  const waiting = hires.filter(
    (x) => x.stage === "hired" || x.stage === "trial",
  );
  if (!trials && waiting.length)
    return {
      title: `${names(waiting)} ${waiting.length === 1 ? "is" : "are"} ready to go live`,
      lead: "Run a small trial first if you like, or take them live below when you're ready.",
    };
  const by = (o: string) =>
    waiting.filter((x) => {
      const r = reports.get(x.id) ?? null;
      if (x.trialRunning || r?.status === "running") return o === "running";
      if (x.trialResult === "passed" || r?.status === "passed")
        return o === "passed";
      if (x.trialResult === "failed" || r?.status === "failed")
        return o === (r ? trialOutcome(r) : "failed");
      return o === "hired";
    });
  const running = by("running");
  if (running.length)
    return {
      title: `${names(running)} ${running.length === 1 ? "is" : "are"} on trial`,
      lead: "Three short tests on practice tasks, about 6 minutes. This page follows them.",
    };
  const ours = [...by("not_started"), ...by("broke")];
  if (ours.length)
    return {
      title:
        ours.length === 1
          ? `${names(ours)}'s trial couldn't run`
          : `The trials for ${names(ours)} couldn't run`,
      lead: `A problem on Weemuu's side, not ${names(ours)}'s. Run the trial again below.`,
    };
  const failed = by("failed");
  if (failed.length)
    return {
      title: `${names(failed)} didn't pass the trial`,
      lead: "See which test went wrong below, then run the trial again.",
    };
  const passed = by("passed");
  if (passed.length)
    return {
      title: `${names(passed)} passed the trial`,
      lead: "Take them live below, with a first task.",
    };
  const hired = by("hired");
  if (hired.length)
    return {
      title: `${names(hired)} ${hired.length === 1 ? "is" : "are"} ready for a trial`,
      lead: "Each trial is three short tests on practice tasks. After a pass, you take them live.",
    };
  return {
    title: "Your first hires are in",
    lead: "The Designer and the Tech Lead work with you now. More roles come later.",
  };
}

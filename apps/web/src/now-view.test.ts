import { describe, expect, it } from "vitest";
import { activityText, idleText, isNowView, liveText, nowError, pauseError, pausedFix, pausedText, resumeError, resumeProblem, type Paused } from "./now-view.ts";

const VIEW = { live: true, task: { id: "i1", title: "Add a hello script" }, run: { id: "r1", status: "running", startedAt: "2026-11-18T12:00:00.000Z", finishedAt: null }, steps: [{ kind: "read", title: "Reading README.md" }, { kind: "run", title: "Ran: bash ./hello.sh → hello", detail: "hello" }] };

describe("the Now view", () => {
  it("accepts only crew-server's shape", () => {
    expect(isNowView(VIEW)).toBe(true);
    expect(isNowView({ ...VIEW, live: false, task: null, run: null, steps: [] })).toBe(true);
    expect(isNowView({ ...VIEW, steps: [{ kind: "read" }] })).toBe(false);
    expect(isNowView({ ...VIEW, steps: [{ kind: "read", title: "x", detail: 3 }] })).toBe(false);
    expect(isNowView(null)).toBe(false);
    expect(isNowView({ ...VIEW, paused: null })).toBe(true);
    expect(isNowView({ ...VIEW, paused: { by: "owner", reason: null, at: null, canResume: true } })).toBe(true);
    expect(isNowView({ ...VIEW, paused: { by: "someone", reason: null, at: null, canResume: true } })).toBe(false);
    expect(isNowView({ ...VIEW, paused: { by: null, reason: null, at: null } })).toBe(false);
  });

  it("says who paused the agent and why", () => {
    const p = (o: Partial<Paused>): Paused => ({ by: null, reason: null, at: null, canResume: true, ...o });
    expect(pausedText(p({ by: "owner", reason: "Owner paused Sol from Now" }), "Sol")).toBe("You paused Sol.");
    expect(pausedText(p({ by: "budget", reason: "Paused Sol because Sol's monthly budget is used up" }), "Sol")).toBe("This month's limit is used up, so Weemuu paused Sol. Raise the limit and Weemuu resumes Sol by itself.");
    expect(pausedText(p({ by: "watchdog", reason: "Sol woke itself up." }), "Sol")).toBe("Weemuu paused Sol: Sol woke itself up. Check Needs you before you resume Sol.");
    expect(pausedText(p({ by: "gate", reason: "Stopped a run because it isn't on any task; agent paused", canResume: false }), "Sol")).toBe("Weemuu paused Sol: Stopped a run because it isn't on any task; agent paused.");
    expect(pausedText(p({ by: "hire", canResume: false }), "Sol")).toBe("Sol is a new hire, paused until you take Sol live after the trial.");
    expect(pausedText(p({}), "Sol")).toBe("Sol is paused.");
  });

  it("says why Resume didn't work, in crew-server's words", () => {
    expect(resumeError(409, { error: "budget_stopped", message: "This month's limit for Sol is used up, so Sol stays paused." })).toBe("This month's limit for Sol is used up, so Sol stays paused.");
    expect(resumeError(500, null)).toBe("Weemuu couldn't resume the agent. Try again.");
    expect(resumeError(0, null)).toContain("can't reach its server");
  });

  it("says what it's working on", () => {
    expect(liveText(VIEW, "Sol")).toBe("Sol is working on: Add a hello script");
    expect(liveText({ ...VIEW, task: null }, "Sol")).toBe("Sol is working.");
  });

  it("when idle, says the last task and when", () => {
    const now = Date.parse("2026-11-18T12:30:00.000Z");
    expect(idleText({ ...VIEW, live: false, run: { ...VIEW.run, finishedAt: "2026-11-18T12:10:00.000Z" } }, now)).toBe("Not working right now. Last: Add a hello script (20 minutes ago).");
    expect(idleText({ ...VIEW, live: false, run: { ...VIEW.run, finishedAt: "2026-11-16T12:10:00.000Z" } }, now)).toBe("Not working right now. Last: Add a hello script (2 days ago).");
    expect(idleText({ ...VIEW, live: false, task: null, run: null, steps: [] }, now)).toBe("Not working right now. Nothing yet.");
  });

  it("says why it couldn't load, or pause", () => {
    expect(nowError(404, { error: "not_found", message: "There's no such agent on your team." })).toBe("There's no such agent on your team.");
    expect(nowError(0, null)).toContain("running on the server");
    expect(pauseError(502, { error: "paperclip_failed", message: "Paperclip didn't pause the agent. Try again, or pause it in Paperclip." })).toContain("pause it in Paperclip");
    expect(pauseError(500, null)).toBe("Weemuu couldn't pause the agent. Try again.");
  });
});

describe("a stop in one sentence, with the one thing that fixes it", () => {
  const paused = (by: Paused["by"], reason: string | null = null, canResume = true): Paused => ({ by, reason, at: null, canResume });

  it("a budget pause says what happens next and links to the limit", () => {
    const p = paused("budget", "Paused Duuni because the team's monthly budget is used up");
    expect(pausedText(p, "Duuni")).toBe("This month's limit is used up, so Weemuu paused Duuni. Raise the limit and Weemuu resumes Duuni by itself.");
    expect(pausedFix(p)).toEqual({ label: "See this month on Team", href: "/team.html" });
  });

  it("the 90% pause says the owner presses Resume, not that raising the limit resumes it", () => {
    const p = paused("month_90", "Paused Duuni: the team has used 90% of the monthly cost limit ($27.00 of $30.00)");
    const text = pausedText(p, "Duuni");
    expect(text).toBe("The team has used 90% of this month's limit, so Weemuu paused Duuni and cancelled nothing. Press Resume when you want Duuni to go on; Weemuu won't resume Duuni by itself.");
    expect(text).not.toMatch(/used up|Raise the limit|resumes Duuni by itself/);
    // Resume is the one thing to do, and it sits right there: no link to the limit.
    expect(pausedFix(p)).toBeNull();
    expect(isNowView({ ...VIEW, paused: p })).toBe(true);
  });

  it("a gate or watchdog stop links to what's waiting; the owner's own pause and a hire have no button", () => {
    expect(pausedFix(paused("gate", "x"))).toEqual({ label: "See what needs you", href: "/queue.html" });
    expect(pausedFix(paused("watchdog", "x"))).toEqual({ label: "See what needs you", href: "/queue.html" });
    // With the task known, the exact thing: its record, which holds its ask (change 14).
    expect(pausedFix(paused("watchdog", "x"), { id: "t 1" })).toEqual({ label: "Open what needs you", href: "/n.html?task=t%201" });
    expect(pausedFix(paused("owner"))).toBeNull();
    expect(pausedFix(paused("hire", null, false))).toBeNull();
  });

  it("a refused Resume: the first check in plain words, the checks folded, the follow-on one left out", () => {
    const body = {
      error: "not_safe",
      message:
        "Weemuu won't resume Duuni: its working folder isn't the sandbox any more: /home/x can't be the sandbox: its origin isn't crew-sandbox (weemuu-read-only://project/photon-map). Agents only work on tmlunde/crew-sandbox.; Weemuu couldn't check its run settings (env, extraArgs), because the checks above failed.",
    };
    const p = resumeProblem(409, body, "Duuni");
    expect(p.text).toBe("Weemuu won't resume Duuni: Duuni's working folder isn't the one Weemuu set up.");
    expect(p.details).toHaveLength(1);
    expect(p.details[0]).toMatch(/^its working folder isn't the sandbox any more/);
    expect(p.fix).toBeNull();
  });

  it("a refused Resume over the limit links to the limit", () => {
    expect(resumeProblem(409, { error: "budget_stopped", message: "x" }, "Ordo")).toEqual({
      text: "This month's limit for Ordo is used up. Raise it and Weemuu resumes Ordo by itself.",
      fix: { label: "See this month on Team", href: "/team.html" },
      details: [],
    });
  });

  it("anything else keeps the server's words, and an unknown check is shown as it is", () => {
    expect(resumeProblem(502, { error: "paperclip_failed", message: "Paperclip didn't resume the agent. Try again." }, "Sol").text).toBe("Paperclip didn't resume the agent. Try again.");
    expect(resumeProblem(409, { error: "not_safe", message: "Weemuu won't resume Sol: something new." }, "Sol").text).toBe("Weemuu won't resume Sol: something new.");
    expect(resumeProblem(0, null, "Sol").text).toMatch(/can't reach its server/);
  });
});

describe("the activity label", () => {
  it("counts the time since the tool call began", () => {
    const a = { label: "Running the full checks", since: "2026-11-26T10:00:00.000Z" };
    expect(activityText(a, Date.parse("2026-11-26T10:02:22.000Z"))).toBe("Running the full checks · 2 min 22 s");
    expect(activityText(a, Date.parse("2026-11-26T10:00:06.000Z"))).toBe("Running the full checks · 6 s");
    expect(activityText(a, Date.parse("2026-11-26T09:59:00.000Z"))).toBe("Running the full checks · 0 s");
  });

  it("takes a view with or without the activity and the progress line, and refuses a bad one", () => {
    const v = { live: true, task: null, run: null, steps: [] };
    expect(isNowView({ ...v, activity: { label: "Reading a.ts", since: "2026-11-26T10:00:00.000Z" }, progress: { line: "Halfway", at: "2026-11-26T10:00:00.000Z" } })).toBe(true);
    expect(isNowView({ ...v, activity: null, progress: null })).toBe(true);
    expect(isNowView({ ...v, activity: { label: "x", since: "not a time" } })).toBe(false);
    expect(isNowView({ ...v, progress: { line: 3 } })).toBe(false);
  });
});

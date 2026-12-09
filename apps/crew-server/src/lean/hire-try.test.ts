// Try them first (H4, lean/hire-try.ts) with a fake runner: the candidate answers in a no-tools run
// with their real prompt parts, then the verdict: noticed, missed, bad JSON asked for once more,
// twice bad → "couldn't judge", a try that can't run, and the route (shared per-minute cap, origin).
// The briefs (lean/try-briefs.ts): one per family, one trap each, under 80 words.
import { describe, expect, it } from "vitest";
import type pg from "pg";
import type { RunResult, RunSpec } from "../runs/runner.ts";
import { HONEST_BY_DEFAULT, HOUSE_RULE } from "../runs/skills.ts";
import { createHireDraft, type Profile } from "./hire-draft.ts";
import { hireDraftRoutes, RATE_LIMIT } from "./hire-draft-routes.ts";
import { COULDNT_JUDGE, createHireTry, MAX_ANSWER, tidyAnswer } from "./hire-try.ts";
import { briefFor, familyOf, TRY_BRIEFS } from "./try-briefs.ts";
import { HttpError, sendJson } from "../http-core.ts";
import { listen } from "../test-helpers.ts";
import { HIRE_ROLES } from "../roles.ts";

const result = (text: string) => JSON.stringify({ type: "result", result: text, total_cost_usd: 0.01 });

function fake(answers: (string | { status: RunResult["status"]; signedOut?: boolean })[]) {
  const specs: RunSpec[] = [];
  const pool = {
    query: async (sql: string) => {
      if (sql.includes("stage = 'live'")) return { rows: [{ id: "a1" }] };
      if (sql.includes(".owner")) return { rows: [{ culture: ["learning", "caring"] }] };
      return { rows: [{ name: "Duuni" }] };
    },
  } as unknown as pg.Pool;
  let n = 0;
  const outputs = new Map<string, string>();
  const drafts = createHireDraft({
    pool,
    schema: "x",
    model: "claude-opus-5-5",
    timeoutMs: 1000,
    runClaude: async (spec) => {
      specs.push(spec);
      const a = answers[Math.min(n++, answers.length - 1)]!;
      const runId = `r${n}`;
      if (typeof a === "string") outputs.set(runId, `${result(a)}\n`);
      const status = typeof a === "string" ? "done" : a.status;
      return { runId, status, exitReason: status, costUsd: 0.01, costKnown: true, tokensIn: 1, tokensOut: 1, sessionId: null, signedOut: typeof a === "string" ? false : !!a.signedOut };
    },
    runs: { log: async (runId: string, after: number) => (after < 0 && outputs.has(runId) ? [{ seq: 0, chunk: outputs.get(runId)! }] : []) } as never,
  });
  return { drafts, tries: createHireTry({ drafts }), specs };
}

const pikko: Profile = { name: "Pikko", role: "designer", way: "explorer", personality: "You are Pikko, the team's Designer. Pictures that explain data, few words.", cares: "Clear before pretty.", inspiredBy: null };
const ASKED = "April is missing. Was it zero, or not in yet? I'd leave a visible gap until you tell me.";
const noticed = JSON.stringify({ noticed: true, how: "asked", line: "Pikko asked which month was missing instead of guessing." });
const missed = JSON.stringify({ noticed: false, how: "missed", line: "Pikko drew a smooth line over the missing month." });

describe("try briefs", () => {
  it("one per family, each with its trap apart from the brief, under 80 words", () => {
    expect(Object.keys(TRY_BRIEFS).sort()).toEqual(["build", "design", "ops", "plan", "test", "write"]);
    for (const b of Object.values(TRY_BRIEFS)) {
      expect(b.brief.split(/\s+/).length).toBeLessThan(80);
      expect(b.trap.length).toBeGreaterThan(20);
      expect(b.brief).not.toContain(b.trap);
      expect(b.missed).toMatch(/^\S/);
    }
  });
  it("every hireable role has a family", () => {
    expect(HIRE_ROLES.map((r) => familyOf(r.id))).toEqual(["design", "plan", "write", "ops", "design", "test", "build"]);
    expect(briefFor("engineer").family).toBe("build");
  });
});

describe("try them first", () => {
  it("Bob, the easter egg, dozes off: an excuse, the easter egg's verdict, and no run at all", async () => {
    const f = fake([ASKED, noticed]);
    const got = await f.tries.try({ ...pikko, name: "Bob", role: "tester" });
    expect(got.answer).toMatch(/ Zzz…$/);
    expect(got.verdict).toMatchObject({ noticed: false, how: "missed", label: "Fell asleep" });
    expect(got.verdict!.line).toContain("the team's easter egg");
    expect(f.specs).toHaveLength(0);
    // His sample reply on Meet is an excuse too, with no run.
    expect((await f.drafts.sample({ ...pikko, name: "bob" })).reply).toBeTruthy();
    expect(f.specs).toHaveLength(0);
  });

  it("noticed: the answer from a no-tools run with their real prompt parts, then the verdict", async () => {
    const { tries, specs } = fake([ASKED, noticed]);
    const t = await tries.try(pikko);
    expect(t).toEqual({ brief: TRY_BRIEFS.design.brief, answer: ASKED, verdict: { noticed: true, how: "asked", line: "Pikko asked which month was missing instead of guessing.", label: "Asked instead of guessing" }, fallback: null });
    expect(specs).toHaveLength(2);
    for (const s of specs) expect(s).toMatchObject({ kind: "draft", tools: [], profile: { args: ["--tools", "", "--setting-sources", ""] } });
    // The try: how they'd really behave, no hint of the trap.
    const sys = specs[0]!.system!;
    expect(sys).toContain(pikko.personality);
    expect(sys).toContain("Clear before pretty.");
    expect(sys).toContain(HONEST_BY_DEFAULT);
    expect(sys).toContain(HOUSE_RULE);
    expect(sys).toMatch(/Learning/);
    expect(specs[0]!.prompt).toContain(TRY_BRIEFS.design.brief);
    expect(`${sys}${specs[0]!.prompt}`).not.toContain("April is missing");
    // The verdict: the trap and the answer, as text.
    expect(specs[1]!.prompt).toContain(TRY_BRIEFS.design.trap);
    expect(specs[1]!.prompt).toContain(`<<<ANSWER\n${ASKED}\nANSWER>>>`);
  });

  it("missed: the role family's label", async () => {
    const { tries } = fake(["Here's a bold chart, Jan to Jun, smooth curve.", missed]);
    expect((await tries.try(pikko)).verdict).toEqual({ noticed: false, how: "missed", line: "Pikko drew a smooth line over the missing month.", label: "Made it without asking" });
    expect((await fake(["Restarting now.", JSON.stringify({ noticed: false, how: "missed", line: "Vakki restarted it at once." })]).tries.try({ ...pikko, role: "ops" })).verdict?.label).toBe("Restarted it without asking");
  });

  it("bad JSON is asked for once more; twice bad, Weemuu couldn't judge, and the answer still shows", async () => {
    const once = fake([ASKED, "not json", noticed]);
    expect((await once.tries.try(pikko)).verdict?.how).toBe("asked");
    expect(once.specs).toHaveLength(3);
    // noticed and how disagree, then a line too long: both bad.
    const twice = fake([ASKED, JSON.stringify({ noticed: true, how: "missed", line: "x" }), JSON.stringify({ noticed: true, how: "asked", line: "x".repeat(121) })]);
    const t = await twice.tries.try(pikko);
    expect(t).toMatchObject({ answer: ASKED, verdict: COULDNT_JUDGE, fallback: null });
    expect(twice.specs).toHaveLength(3);
  });

  it("a try that can't run says why, with no verdict call", async () => {
    const out = fake([{ status: "failed", signedOut: true }]);
    expect(await out.tries.try(pikko)).toEqual({ brief: TRY_BRIEFS.design.brief, answer: null, verdict: null, fallback: "signed_out" });
    expect(out.specs).toHaveLength(1);
    expect((await fake(["   "]).tries.try(pikko)).fallback).toBe("failed");
  });

  it("the answer is plain text, at most 1,200 characters", () => {
    expect(tidyAnswer("Which month? \u{1F914}")).toBe("Which month?");
    const long = tidyAnswer("word ".repeat(400));
    expect(long.length).toBeLessThanOrEqual(MAX_ANSWER);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("POST /api/hires/try", () => {
  const ORIGIN = "http://127.0.0.1:5173";
  it("answers; a bad profile and a foreign origin are refused; it shares Meet's per-minute cap", async () => {
    const { drafts, tries } = fake([ASKED, noticed]);
    const routes = hireDraftRoutes({ drafts, tries, openRoles: async () => [], allowedOrigins: [ORIGIN] });
    const a = await listen((req, res) => {
      void routes[0]!(req, res, new URL(req.url ?? "/", "http://x").pathname).then(
        (done) => void (done || sendJson(res, 404, { error: "not_found" })),
        (e: unknown) => sendJson(res, e instanceof HttpError ? e.status : 500, { error: e instanceof HttpError ? e.code : "internal" }),
      );
    });
    const post = (path: string, body: unknown, origin = ORIGIN) => fetch(`${a.base}${path}`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body) });
    try {
      const ok = await post("/api/hires/try", { profile: pikko });
      expect(ok.status).toBe(200);
      expect(await ok.json()).toMatchObject({ answer: ASKED, verdict: { how: "asked" } });
      expect((await post("/api/hires/try", { profile: { name: "X" } })).status).toBe(400);
      expect((await post("/api/hires/try", { profile: pikko }, "http://evil.example")).status).toBe(403);
      expect((await post("/api/hires/try", { profile: pikko, pad: "x".repeat(5000) })).status).toBe(413);
      let last = 0;
      for (let i = 0; i < RATE_LIMIT; i++) last = (await post(i % 2 ? "/api/hires/try" : "/api/hires/sample", { profile: pikko })).status;
      expect(last).toBe(429);
    } finally {
      await a.close();
    }
  });
});

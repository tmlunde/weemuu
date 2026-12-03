// The watchdog over lean runs (lean/watchdog.ts): fixed rules, a stuck or looping run stopped
// through the runner (SIGINT → SIGTERM → SIGKILL), written to the task log once, and the run's
// thread told in one stop line (lean/chat-reply.ts stopOf).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { StepParser, type Step } from "../now/steps.ts";
import { leanSchema } from "../runs/schema.ts";
import { runStore, type RunStore } from "../runs/store.ts";
import { STUCK_AFTER_MS } from "../watchdog/stuck-rule.ts";
import { createLeanWatchdog, LOOP_REPEATS, verdict } from "./watchdog.ts";

const T0 = Date.parse("2026-12-01T10:00:00.000Z");
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
const step = (kind: Step["kind"], title: string, min: number, about?: string): Step => ({ kind, title, at: at(min), ...(about ? { about } : {}) });

describe("verdict: the watchdog's fixed rules", () => {
  it("lets a run that keeps doing new things go on", () => {
    expect(verdict(T0 + 10 * 60_000, at(0), [step("read", "Reading a.ts", 1), step("edit", "Edited a.ts", 2)])).toBeNull();
  });

  it("calls the same call six times in a row a loop, whatever was said between", () => {
    const same = Array.from({ length: LOOP_REPEATS }, (_, i) => step("run", "Ran ls", i, "List files"));
    expect(verdict(T0 + 7 * 60_000, at(0), same)).toMatchObject({ rule: "looping", why: "watchdog: looping, the same step 6 times in a row (Ran ls)" });
    expect(verdict(T0 + 7 * 60_000, at(0), [...same.slice(0, 3), step("say", "…", 3), ...same.slice(3)])).toMatchObject({ rule: "looping" });
    expect(verdict(T0 + 7 * 60_000, at(0), [...same.slice(0, 5), step("run", "Ran pwd", 6, "Where am I")])).toBeNull();
  });

  it("tells calls apart by what they did, not their tool's name or their description", () => {
    const parse = (calls: { name: string; input: Record<string, unknown> }[]) => {
      const p = new StepParser();
      p.feed(calls.map((c, i) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: `t${i}`, name: c.name, input: c.input }] } })).join("\n") + "\n");
      p.flush();
      return p.steps.map((s, i) => ({ ...s, at: at(i) }));
    };
    const different = parse(Array.from({ length: LOOP_REPEATS }, (_, i) => ({ name: "mcp__crew__ssh", input: { server: "eu-a-earnest02", command: `journalctl -u lumen-api -n ${i + 10}` } })));
    expect(verdict(T0 + 7 * 60_000, at(0), different)).toBeNull();
    const same = parse(Array.from({ length: LOOP_REPEATS }, () => ({ name: "mcp__crew__ssh", input: { server: "eu-a-earnest02", command: "uptime" } })));
    expect(verdict(T0 + 7 * 60_000, at(0), same)).toMatchObject({ rule: "looping" });
    // Two commands with the same description are two steps.
    const described = parse(Array.from({ length: LOOP_REPEATS }, (_, i) => ({ name: "Bash", input: { command: `cat part-${i}.md`, description: "Read the doc" } })));
    expect(verdict(T0 + 7 * 60_000, at(0), described)).toBeNull();
  });

  it("calls a run stuck after 45 minutes without progress; repeating a call isn't progress", () => {
    expect(verdict(T0 + STUCK_AFTER_MS - 1, at(0), [])).toBeNull();
    expect(verdict(T0 + STUCK_AFTER_MS, at(0), [])).toMatchObject({ rule: "stuck", why: "watchdog: stuck, no progress for 45 minutes" });
    const s = [step("read", "Reading a.ts", 1), step("read", "Reading a.ts", 40)];
    expect(verdict(T0 + 46 * 60_000, at(0), s)).toMatchObject({ rule: "stuck" });
    expect(verdict(T0 + 46 * 60_000, at(0), [...s, step("commit", "Committed: x", 40)])).toBeNull();
  });
});

describe.skipIf(!testDatabaseUrl)("the lean watchdog", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let store: RunStore;
  let agent: string;
  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    store = await runStore(db.pool, s);
    agent = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage, mode) VALUES ('tech_lead', 'Duuni', 'live', 'manual') RETURNING id`)).rows[0]!.id;
  });
  afterEach(async () => db.drop());

  const toolUse = (id: string) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id, name: "Bash", input: { command: "ls", description: "List files" } }] } }) + "\n";

  it("stops a looping run once, through the runner, and writes it to the task log once", async () => {
    const looping = await store.open({ agentId: agent, kind: "chat", cwd: "/x", model: "m", sessionId: "s1", tokenHash: "a".repeat(64) });
    const fine = await store.open({ agentId: agent, kind: "ask_agent", cwd: "/x", model: "m", sessionId: "s2", tokenHash: "b".repeat(64) });
    for (let i = 0; i < LOOP_REPEATS; i++) await store.append(looping, i, "stdout", toolUse(`t${i}`));
    await store.append(fine, 0, "stdout", toolUse("t0"));
    const stops: [string, string][] = [];
    const w = createLeanWatchdog({ pool: db.pool, schema: s, runs: store, runner: { live: () => [looping, fine], stop: (id, why) => (stops.push([id, why]), true) } });
    expect(await w.check()).toEqual([looping]);
    expect(await w.check()).toEqual([]);
    expect(stops).toEqual([[looping, "watchdog: looping, the same step 6 times in a row (Ran: ls)"]]);
    const log = (await db.pool.query(`SELECT action, summary, decision FROM audit_event WHERE target_type = 'run'`)).rows;
    expect(log).toEqual([{ action: "watchdog.looping", summary: "Weemuu's watchdog stopped Duuni's run: looping, the same step 6 times in a row (Ran: ls)", decision: "stop" }]);
  });

  it("stops a run with no progress past the stuck rule, and leaves runs it doesn't hold", async () => {
    const quiet = await store.open({ agentId: agent, kind: "chat", cwd: "/x", model: "m", sessionId: "s1", tokenHash: "a".repeat(64) });
    const elsewhere = await store.open({ agentId: agent, kind: "ask_agent", cwd: "/x", model: "m", sessionId: "s2", tokenHash: "b".repeat(64) });
    const stops: string[] = [];
    const w = createLeanWatchdog({ pool: db.pool, schema: s, runs: store, stuckAfterMs: 60_000, now: () => Date.now() + 61_000, runner: { live: () => [quiet], stop: (id) => (stops.push(id), true) } });
    expect(await w.check()).toEqual([quiet]);
    expect(stops).toEqual([quiet]);
    expect(stops).not.toContain(elsewhere);
  });

  it("a thread can hold the watchdog's stop lines (099)", async () => {
    const chat = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.chat (title) VALUES ('t') RETURNING id`)).rows[0]!.id;
    for (const body of ["stuck", "looping"]) await db.pool.query(`INSERT INTO ${s}.message (chat_id, author, kind, body) VALUES ($1, 'weemuu', 'stop', $2)`, [chat, body]);
    await expect(db.pool.query(`INSERT INTO ${s}.message (chat_id, author, kind, body) VALUES ($1, 'weemuu', 'stop', 'budget')`, [chat])).rejects.toThrow();
  });
});

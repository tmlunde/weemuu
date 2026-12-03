// The coffee machine over the lean tables (C1): yesterday's facts in the owner's zone become one or
// two lines from one short no-tools run (the runner faked), the plain fact lines when the run fails
// or answers badly twice, nothing on a quiet day, once a day; Home shows them, a member only those
// from their projects. Made-up team: Nuvi (designer), Duuni (Tech Lead), Kooti (tester), Bob.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import type { RunResult, RunSpec } from "../runs/runner.ts";
import { leanSchema } from "../runs/schema.ts";
import { appendInTransaction } from "../tasklog/store.ts";
import { createCoffee, MAX_LINE, readCoffee } from "./coffee.ts";
import { homeFor } from "./routes.ts";
import { createShell } from "./shell.ts";

// 08:00 in Oslo on Thursday 3 December 2026: yesterday is Wednesday 2 December, Oslo time.
const NOW = Date.parse("2026-12-03T07:00:00Z");
const YESTERDAY = "2026-12-02T14:00:00Z";
const stream = (text: string) => `${JSON.stringify({ type: "result", result: text })}\n`;

describe.skipIf(!testDatabaseUrl)("the coffee machine (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let ids: Record<"nuvi" | "duuni" | "kooti" | "bob", string>;
  let project: string;
  let runs: RunSpec[];
  let answers: { status?: RunResult["status"]; text: string }[];
  let now: number;

  const coffee = () =>
    createCoffee({
      pool: db.pool,
      schema: s,
      model: "claude-haiku-5-5",
      timeoutMs: 1000,
      now: () => now,
      runClaude: async (spec) => {
        runs.push(spec);
        const a = answers[Math.min(runs.length - 1, answers.length - 1)]!;
        const runId = `00000000-0000-4000-8000-00000000000${runs.length}`;
        logs.set(runId, a.text);
        return { runId, status: a.status ?? "done", exitReason: "", costUsd: 0, costKnown: true, tokensIn: 1, tokensOut: 1, sessionId: null, signedOut: a.status === "failed" };
      },
      runs: { log: async (id, after = -1) => (after < 0 && logs.has(id) ? [{ seq: 0, chunk: stream(logs.get(id)!), at: new Date() } as never] : []) },
    });
  const logs = new Map<string, string>();

  async function agent(name: string, role: string, way: string | null) {
    return (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage, way, personality) VALUES ($1, $2, 'live', $3, $4) RETURNING id`, [role, name, way, `You are ${name}.`])).rows[0]!.id;
  }
  async function task(n: number, agentId: string, endedAt: string, title = `Task ${n}`) {
    await db.pool.query(`INSERT INTO ${s}.task (ref, project_id, n, title, agent_id, state, ended_at) VALUES ($1, $2, $3, $4, $5, 'done', $6)`, [`PHO-${n}`, project, n, title, agentId, endedAt]);
  }

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    runs = [];
    now = NOW;
    answers = [];
    logs.clear();
    // The starter has its own test below; here only the lines.
    await db.pool.query(`INSERT INTO ${s}.owner (id, name, time_zone, coffee) VALUES (true, 'T', 'Europe/Oslo', '{"topics": {"starter": false}}')`);
    project = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key) VALUES ('Photon', 'PHO') RETURNING id`)).rows[0]!.id;
    ids = { nuvi: await agent("Nuvi", "designer", "explorer"), duuni: await agent("Duuni", "tech_lead", "finisher"), kooti: await agent("Kooti", "tester", "skeptic"), bob: await agent("Bob", "engineer", "maker") };
  });
  afterEach(async () => {
    await db.drop();
  });

  /** Yesterday: Nuvi finished a task and made a board, Duuni admitted a mistake and read a server, Bob "finished" one. */
  async function busyYesterday() {
    await task(1, ids.nuvi, YESTERDAY, "Design library for Oldbox");
    await task(2, ids.bob, YESTERDAY);
    // Today's work isn't yesterday's.
    await task(3, ids.kooti, "2026-12-03T06:30:00Z");
    // 22:30 UTC on 1 December is 23:30 on 1 December in Oslo: the day before yesterday.
    await task(4, ids.kooti, "2026-12-01T22:30:00Z");
    await db.pool.query(`INSERT INTO ${s}.board (ref, project_id, n, kind, title, agent_id, created_at) VALUES ('PHO-5', $1, 5, 'library', 'Oldbox library', $2, $3)`, [project, ids.nuvi, YESTERDAY]);
    await db.pool.query(`INSERT INTO ${s}.board_version (board_id, v, created_at) SELECT id, 1, $1 FROM ${s}.board WHERE ref = 'PHO-5'`, [YESTERDAY]);
    const chat = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.chat (title, project_id) VALUES ('Forest API', $1) RETURNING id`, [project])).rows[0]!.id;
    await db.pool.query(`INSERT INTO ${s}.message (chat_id, author, agent_id, body, created_at) VALUES ($1, 'agent', $2, $3, $4)`, [chat, ids.duuni, "Looked again. I was wrong yesterday: the forest API is in earnest.io API. Sorry for the detour.", YESTERDAY]);
    const server = "11111111-1111-4111-8111-111111111111";
    await db.pool.query(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES ($1, 'server', 'ssh', 'quillo', 'v1.000000000000.x')`, [server]);
    const c = await db.pool.connect();
    try {
      await c.query("BEGIN");
      await appendInTransaction(c, [
        { at: YESTERDAY, actorType: "agent", actorId: ids.duuni, agentId: ids.duuni, runId: null, taskId: null, action: "server.command_done", targetType: "server", targetId: server, summary: "Ran on quillo: exit 0", details: { command: "uptime", level: "read", exitCode: 0 }, decision: null, source: "crew", sourceId: null },
      ]);
      await c.query("COMMIT");
    } finally {
      c.release();
    }
  }

  const good = () => JSON.stringify({ lines: [{ weemuu: "Nuvi", text: "I finished Oldbox's design library. The menu's reds are brighter on purpose." }, { weemuu: "Duuni", text: "Quiet look at quillo. And I was wrong about the forest API: it's in the first repo." }] });

  it("a quiet day: no run, no row, nothing on Home", async () => {
    expect(await coffee().morning()).toBe("quiet");
    expect(runs).toEqual([]);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.coffee_day`)).rows[0].n).toBe(0);
    expect(await readCoffee({ pool: db.pool, schema: s, now: () => now })).toBeNull();
  });

  it("not before an hour ahead of the owner's hours (08:00 by default)", async () => {
    await busyYesterday();
    now = Date.parse("2026-12-03T05:30:00Z"); // 06:30 in Oslo; hours start at 08:00
    expect(await coffee().morning()).toBe("not_due");
    expect(runs).toEqual([]);
  });

  it("reads yesterday's facts in the owner's zone, Bob and other days left out", async () => {
    await busyYesterday();
    const facts = await coffee().facts("2026-12-02", "Europe/Oslo");
    expect(facts.map((f) => [f.kind, f.agentId === ids.nuvi ? "Nuvi" : f.agentId === ids.duuni ? "Duuni" : "other"]).sort()).toEqual([
      ["admitted", "Duuni"],
      ["board", "Nuvi"],
      ["done", "Nuvi"],
      ["server_read", "Duuni"],
    ]);
    expect(facts.find((f) => f.kind === "admitted")?.text).toContain("I was wrong yesterday");
  });

  it("one short no-tools Haiku run writes a line for each Weemuu at the machine, once a day", async () => {
    await busyYesterday();
    answers = [{ text: good() }];
    const c = coffee();
    expect(await c.morning()).toBe("made");
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ kind: "coffee", tools: [], mode: "plan", agent: { model: "claude-haiku-5-5" } });
    expect(runs[0]!.prompt).toContain("<<<FACTS");
    const today = await readCoffee({ pool: db.pool, schema: s, now: () => now });
    expect(today?.day).toBe("2026-12-03");
    expect(today?.lines.map((l) => [l.name, l.role, l.plain, l.text.length <= MAX_LINE])).toEqual([
      ["Nuvi", "Designer", false, true],
      ["Duuni", "Tech Lead", false, true],
    ]);
    expect(today?.lines[0]?.ref).toBe("PHO-1");
    expect((await db.pool.query(`SELECT run_id FROM ${s}.coffee_day`)).rows[0].run_id).toBe("00000000-0000-4000-8000-000000000001");
    // Again the same morning: nothing new.
    expect(await c.morning()).toBe("made");
    expect(runs).toHaveLength(1);
  });

  it("a bad answer is asked once more, then the plain fact lines", async () => {
    await busyYesterday();
    answers = [{ text: "Sure! Here you go: lines" }];
    expect(await coffee().morning()).toBe("made");
    expect(runs).toHaveLength(2);
    const today = await readCoffee({ pool: db.pool, schema: s, now: () => now });
    expect(today?.lines.map((l) => [l.name, l.plain, l.text])).toEqual([
      ["Nuvi", true, "I finished PHO-1: Design library for Oldbox."],
      ["Duuni", true, 'I got something wrong, and said so: "I was wrong yesterday: the forest API is in earnest.io API."'],
    ]);
    expect((await db.pool.query(`SELECT run_id FROM ${s}.coffee_day`)).rows[0].run_id).toBeNull();
  });

  it("a failed run (Claude signed out) gives the plain lines at once", async () => {
    await busyYesterday();
    answers = [{ status: "failed", text: "" }];
    expect(await coffee().morning()).toBe("made");
    expect(runs).toHaveLength(1);
    expect((await readCoffee({ pool: db.pool, schema: s, now: () => now }))?.lines.every((l) => l.plain)).toBe(true);
  });

  it("whoever was at the machine lately steps back the next day", async () => {
    await busyYesterday();
    await db.pool.query(`INSERT INTO ${s}.coffee_day (day, lines) VALUES ('2026-12-02', $1)`, [JSON.stringify([{ agentId: ids.nuvi, text: "x", at: YESTERDAY, ref: null, projectId: null, plain: true }])]);
    await task(6, ids.kooti, YESTERDAY, "Broke the login on purpose");
    answers = [{ text: JSON.stringify({ lines: [{ weemuu: "Duuni", text: "I was wrong about the forest API." }, { weemuu: "Kooti", text: "I broke the login on purpose. It held." }] }) }];
    await coffee().morning();
    expect((await readCoffee({ pool: db.pool, schema: s, now: () => now }))?.lines.map((l) => l.name)).toEqual(["Duuni", "Kooti"]);
  });

  it("Home has the lines; a member sees only those from their projects", async () => {
    await busyYesterday();
    answers = [{ text: good() }];
    await coffee().morning();
    const shell = createShell({ pool: db.pool, schema: s, coffee: () => readCoffee({ pool: db.pool, schema: s, now: () => now }) });
    const home = await shell.home();
    expect(home.coffee?.lines.map((l) => l.name)).toEqual(["Nuvi", "Duuni"]);
    // Nuvi's facts are all Photon's; Duuni's include a server, so only the owner sees that line.
    const member = homeFor({ role: "member", memberId: "m1" }, home, new Set([project]));
    expect(member.coffee?.lines.map((l) => l.name)).toEqual(["Nuvi"]);
    expect(homeFor({ role: "member", memberId: "m1" }, home, new Set()).coffee).toBeNull();
    expect(homeFor({ role: "owner", memberId: null }, home).coffee?.lines).toHaveLength(2);
  });

  it("Monday's morning reads Friday to Sunday; Saturday the machine is closed", async () => {
    await task(7, ids.nuvi, "2026-12-04T15:00:00Z", "Friday work");
    await task(8, ids.duuni, "2026-12-06T10:00:00Z", "Sunday fix");
    now = Date.parse("2026-12-05T09:00:00Z"); // Saturday 10:00
    expect(await coffee().morning()).toBe("not_due");
    now = Date.parse("2026-12-07T07:00:00Z"); // Monday 08:00
    answers = [{ status: "failed", text: "" }];
    expect(await coffee().morning()).toBe("made");
    expect((await readCoffee({ pool: db.pool, schema: s, now: () => now }))?.lines.map((l) => l.text).sort()).toEqual(["I finished PHO-7: Friday work.", "I finished PHO-8: Sunday fix."]);
    now = Date.parse("2026-12-07T17:30:00Z"); // 18:30, after the owner's hours
    expect(await readCoffee({ pool: db.pool, schema: s, now: () => now })).toBeNull();
  });

  it("a few times a day: after lunch, one line from what landed today, by someone not at the machine this morning", async () => {
    await busyYesterday();
    await db.pool.query(`UPDATE ${s}.owner SET coffee = '{"chattiness": "few", "topics": {"starter": false}}'`);
    answers = [{ text: good() }];
    expect(await coffee().morning()).toBe("made");
    await task(9, ids.kooti, "2026-12-03T10:00:00Z", "Tried to break the tiles");
    await task(10, ids.nuvi, "2026-12-03T10:30:00Z", "Palette");
    now = Date.parse("2026-12-03T12:30:00Z"); // 13:30
    answers = [{ text: JSON.stringify({ lines: [{ weemuu: "Kooti", text: "I tried to break the tiles. They held." }] }) }];
    expect(await coffee().morning()).toBe("made");
    expect(runs).toHaveLength(2);
    expect(runs[1]!.prompt).toContain("Tried to break the tiles");
    expect(runs[1]!.prompt).not.toContain("Palette");
    const today = await readCoffee({ pool: db.pool, schema: s, now: () => now });
    expect(today?.lines.map((l) => l.name)).toEqual(["Kooti", "Nuvi", "Duuni"]);
    // Once: the next tick makes nothing.
    expect(await coffee().morning()).toBe("made");
    expect(runs).toHaveLength(2);
  });

  it("the conversation starter: from the Weemuu the owner wrote to least, one question and a few answers, once a day", async () => {
    await db.pool.query(`UPDATE ${s}.owner SET coffee = '{}'`);
    // The owner wrote in a thread with Duuni; never with Kooti.
    const chat = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.chat (title) VALUES ('x') RETURNING id`)).rows[0]!.id;
    await db.pool.query(`INSERT INTO ${s}.chat_member (chat_id, agent_id, position) VALUES ($1, $2, 0)`, [chat, ids.duuni]);
    await db.pool.query(`INSERT INTO ${s}.message (chat_id, author, body) VALUES ($1, 'owner', 'hi')`, [chat]);
    await db.pool.query(`UPDATE ${s}.agent SET created_at = now() - interval '1 day' WHERE id = $1`, [ids.duuni]);
    answers = [{ text: JSON.stringify({ question: "If earnest.io could keep only one map layer, which one?", chips: ["Clouds", "Atlas", "Waves", "Something else"] }) }];
    await coffee().morning();
    expect(runs.map((r) => r.system).filter((x) => /conversation starter/.test(x ?? ""))).toHaveLength(1);
    const today = await readCoffee({ pool: db.pool, schema: s, now: () => now });
    expect(today?.starter).toMatchObject({ question: "If earnest.io could keep only one map layer, which one?", chips: ["Clouds", "Atlas", "Waves", "Something else"], quietDays: null });
    expect([ids.nuvi, ids.kooti]).toContain(today!.starter!.agentId);
    const before = runs.length;
    await coffee().morning();
    expect(runs.length).toBe(before);
  });
});

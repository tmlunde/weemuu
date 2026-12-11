// A turn a restart took comes back (work.ts turnsBack, after runs/store.ts markLost): the live
// check after Ship, merged and built on Amplify, whose tester's run was lost, is owed again and the
// gate's tick gives it; a run lost while an ask waits for the owner isn't (no second ask), nor
// one whose step moved on since. And the stood-still rule looks at Ship's live check too.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { runStore } from "../runs/store.ts";
import { createGate, nudgeWords, STALL_MS } from "./gate.ts";
import { createItems } from "./items.ts";
import { createWork } from "./work.ts";

describe.skipIf(!testDatabaseUrl)("a turn lost to a restart", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let duuni: string;
  let kooti: string;
  let pemi: string;
  let project: string;
  let turns: { chatId: string; agent: string; text: string }[];
  let at: number;
  const one = async <T = Record<string, string>>(sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as T;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    const add = async (role: string, name: string) => (await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ($1, $2, 'live') RETURNING id`, [role, name])).id!;
    duuni = await add("tech_lead", "Duuni");
    kooti = await add("tester", "Kooti");
    pemi = await add("engineer", "Pemi");
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io web', 'PHO', 'ship') RETURNING id`)).id!;
    turns = [];
    at = Date.now();
  });
  afterEach(async () => db.drop());

  const setUp = async () => {
    const items = createItems({ pool: db.pool, schema: s });
    const work = createWork({ pool: db.pool, schema: s, items });
    const names: Record<string, string> = { [duuni]: "Duuni", [kooti]: "Kooti", [pemi]: "Pemi" };
    const gate = createGate({
      pool: db.pool,
      schema: s,
      work,
      chats: { turn: async (chatId, agent, text) => void turns.push({ chatId, agent: names[agent] ?? agent, text }) },
      workspace: async () => ({ cwd: "/tmp", profile: { args: [] }, repo: "example-org/earnestio-app" }),
      siteUp: async () => ({ ok: true }),
      raise: (o) => items.raise(o),
      now: () => at,
    });
    return { items, work, gate, store: await runStore(db.pool, s) };
  };
  /** A whole task merged at Ship, built on Amplify, its site set (as PHO-9 was after its Ship yes). */
  const mergedOnAmplify = async (work: ReturnType<typeof createWork>, merged = true) => {
    const t = await work.create({ projectId: project, title: "Real cloud layers", agentId: duuni });
    await db.pool.query(`UPDATE ${s}.task SET state = 'review', step = 'ship', setup = $2, amplify = $3 WHERE id = $1`, [
      t.id,
      JSON.stringify({ brief: "b", project: null, repo: null, reads: [], site: { url: "https://app.earnest.io/", host: "AWS Amplify" }, servers: [] }),
      JSON.stringify({ repo: "example-org/earnestio-app", appId: "d1a2b3c4", appName: "earnestio-app", branch: "main", jobId: "3", status: "succeed" }),
    ]);
    await db.pool.query(
      `INSERT INTO ${s}.hand_in (task_id, agent_id, branch, commit, repo, report, merged_at, merge_commit) VALUES ($1, $2, 'b', $5, 'example-org/earnestio-app', '{"changed":"x","howToCheck":"y"}', $3, $4)`,
      [t.id, pemi, merged ? new Date() : null, merged ? "d".repeat(40) : null, "a".repeat(40)],
    );
    return work.get(t.ref);
  };
  const openRun = async (agentId: string, taskId: string) => (await one(`INSERT INTO ${s}.run (agent_id, kind, task_id, status) VALUES ($1, 'task', $2, 'running') RETURNING id`, [agentId, taskId])).id!;

  it("the live check's run lost to a restart: its turn is owed again, logged once, and the tick gives it", async () => {
    const { work, gate, store } = await setUp();
    const t = await mergedOnAmplify(work);
    expect(await gate.liveCheck(t)).toBe(true);
    await gate.tick();
    expect(turns).toEqual([{ chatId: t.chatId, agent: "Kooti", text: expect.stringContaining("went_live") }]);
    expect(await work.get(t.ref)).toMatchObject({ step: "ship", agent: { id: kooti }, turnDue: false });

    // Kooti's run starts, and Weemuu restarts under it.
    const run = await openRun(kooti, t.id);
    const lost = await store.markLost();
    expect(lost.map((r) => r.id)).toEqual([run]);
    expect(await work.turnsBack(lost.map((r) => r.id))).toEqual([t.ref]);
    expect(await work.get(t.ref)).toMatchObject({ state: "doing", step: "ship", agent: { id: kooti }, turnDue: true });
    const logged = (await db.pool.query(`SELECT summary FROM audit_event WHERE action = 'task.turn_back'`)).rows;
    expect(logged).toEqual([{ summary: `${t.ref}: its turn came back: Weemuu restarted while it ran` }]);

    // The tick gives the live check again; asked again, nothing more is owed or logged.
    await gate.tick();
    expect(turns).toHaveLength(2);
    expect(turns[1]).toEqual({ chatId: t.chatId, agent: "Kooti", text: expect.stringContaining("went_live") });
    expect(await work.turnsBack([run])).toEqual([]);
    expect((await db.pool.query(`SELECT 1 FROM audit_event WHERE action = 'task.turn_back'`)).rowCount).toBe(1);
  });

  it("not when an ask of it waits for the owner (no second ask), nor when its step moved on since the run started", async () => {
    const { items, work, store } = await setUp();
    const asked = await work.create({ projectId: project, title: "Wind direction", agentId: pemi });
    await db.pool.query(`UPDATE ${s}.task SET state = 'doing', step = 'build', step_at = now() - interval '1 hour' WHERE id = $1`, [asked.id]);
    const moved = await work.create({ projectId: project, title: "Cloud layers endpoint", agentId: duuni });
    await db.pool.query(`UPDATE ${s}.task SET state = 'doing', step = 'plan', step_at = now() - interval '1 hour' WHERE id = $1`, [moved.id]);
    const plain = await work.create({ projectId: project, title: "Living sky", agentId: kooti });
    await db.pool.query(`UPDATE ${s}.task SET state = 'doing', step = 'verify', step_at = now() - interval '1 hour' WHERE id = $1`, [plain.id]);

    const runs = [await openRun(pemi, asked.id), await openRun(duuni, moved.id), await openRun(kooti, plain.id)];
    // Pemi asked the owner in that run; Duuni handed over (the step moved after the run started).
    await items.raise({ kind: "question", title: "Which wind unit?", agentId: pemi, runId: runs[0]!, chatId: asked.chatId, projectId: project, taskRef: asked.ref });
    await db.pool.query(`UPDATE ${s}.task SET step = 'build', step_at = now() + interval '1 second' WHERE id = $1`, [moved.id]);

    const lost = await store.markLost();
    expect(lost).toHaveLength(3);
    expect(await work.turnsBack(lost.map((r) => r.id))).toEqual([plain.ref]);
    expect(await work.get(asked.ref)).toMatchObject({ turnDue: false });
    expect(await work.get(moved.ref)).toMatchObject({ turnDue: false });
    expect(await work.get(plain.ref)).toMatchObject({ turnDue: true });
  });

  it("the stood-still rule looks at Ship's live check, with went_live in its words; not at Ship before the merge", async () => {
    const { work, gate } = await setUp();
    const t = await mergedOnAmplify(work);
    await gate.liveCheck(t);
    await gate.tick();
    const waiting = await mergedOnAmplify(work, false);
    await db.pool.query(`UPDATE ${s}.task SET state = 'doing', agent_id = $2 WHERE id = $1`, [waiting.id, duuni]);
    turns = [];
    at += STALL_MS + 60_000;
    expect(await gate.stalls()).toEqual([t.ref]);
    expect(turns).toEqual([{ chatId: t.chatId, agent: "Kooti", text: expect.stringContaining(nudgeWords(t.ref, "ship")) }]);
    expect(nudgeWords(t.ref, "ship")).toContain("went_live");
    expect(nudgeWords(t.ref)).toContain("hand_over");
  });
});

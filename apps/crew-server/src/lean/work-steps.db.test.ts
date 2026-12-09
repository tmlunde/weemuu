// The development process (docs/plans/process.md W1, migration 131): one task evolves through six
// steps and keeps its number, thread and copy; a handoff is a step and a holder, logged and said in the
// thread; a small task skips design and plan; parts (EAR-1.1) have their own threads, one level
// only; links: part of, waits for, came from.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { workTask } from "./work-routes.ts";
import { createWork, MAX_PARTS, nextStep, stepsOf, TASK_REF, WorkError } from "./work.ts";

describe("steps, pure", () => {
  it("a full path takes six steps, a small one four", () => {
    expect(stepsOf("full")).toEqual(["brief", "design", "plan", "build", "verify", "ship"]);
    expect(stepsOf("small")).toEqual(["brief", "build", "verify", "ship"]);
    expect(nextStep("brief", "full")).toBe("design");
    expect(nextStep("brief", "small")).toBe("build");
    expect(nextStep("verify", "small")).toBe("ship");
    expect(nextStep("ship", "full")).toBeNull();
    // A task made small mid-way, in design: on to build.
    expect(nextStep("design", "small")).toBe("build");
  });
  it("a part's ref is its whole task's and its own number", () => {
    expect(["EAR-1", "EAR-1.1", "EAR-12.6"].every((r) => TASK_REF.test(r))).toBe(true);
    expect(["EAR-1.", "EAR-1.1.1", "EAR-1.100", "ear-1"].some((r) => TASK_REF.test(r))).toBe(false);
  });
});

describe.skipIf(!testDatabaseUrl)("task steps (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let duuni: string;
  let nuvi: string;
  let feeni: string;
  let project: string;
  const one = async <T = Record<string, string>>(sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as T;
  const code = (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => (e instanceof WorkError ? e.code : String(e)));
  const work = () => createWork({ pool: db.pool, schema: s });

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    const add = async (role: string, name: string) => (await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ($1, $2, 'live') RETURNING id`, [role, name])).id!;
    duuni = await add("tech_lead", "Duuni");
    nuvi = await add("designer", "Nuvi");
    feeni = await add("engineer", "Feeni");
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io app', 'EAR', 'work') RETURNING id`)).id!;
  });
  afterEach(async () => db.drop());

  it("a new task starts at brief on the full path, says where it came from, and can wait for another", async () => {
    const w = work();
    const a = await w.create({ projectId: project, title: "Fresh look", agentId: duuni, cameFrom: { kind: "coffee", chatId: "00000000-0000-4000-8000-000000000001" } });
    expect(a).toMatchObject({ ref: "EAR-1", step: "brief", path: "full", parent: null, parts: [], waitsFor: null, cameFrom: { kind: "coffee", chatId: "00000000-0000-4000-8000-000000000001" } });
    const b = await w.create({ projectId: project, title: "Legend", agentId: feeni, path: "small", waitsFor: "EAR-1" });
    expect(b).toMatchObject({ ref: "EAR-2", path: "small", waitsFor: { ref: "EAR-1", title: "Fresh look", state: "todo" } });
    expect(await code(w.create({ projectId: project, title: "x", waitsFor: "EAR-99" }))).toBe("bad_input");
  });

  it("a handoff: the step and its holder change, the holder joins the thread, the thread and the log say so", async () => {
    const w = work();
    const a = await w.create({ projectId: project, title: "Fresh look", agentId: duuni });
    const t = await w.setStep(a.ref, "design", { actorType: "agent", agentId: duuni }, { agentId: nuvi, note: "Keep the map the hero." });
    expect(t).toMatchObject({ step: "design", agent: { id: nuvi, name: "Nuvi" } });
    expect(Date.parse(t.stepAt)).toBeGreaterThanOrEqual(Date.parse(a.stepAt));
    expect((await db.pool.query(`SELECT agent_id FROM ${s}.chat_member WHERE chat_id = $1 ORDER BY position`, [a.chatId])).rows.map((r) => r.agent_id)).toEqual([duuni, nuvi]);
    expect((await one(`SELECT author, kind, body FROM ${s}.message WHERE chat_id = $1 ORDER BY created_at DESC LIMIT 1`, [a.chatId]))).toEqual({ author: "weemuu", kind: "note", body: 'EAR-1: Brief → Design, Nuvi has it. "Keep the map the hero."' });
    expect((await one(`SELECT action, details FROM audit_event WHERE action = 'task.step'`)) as unknown).toMatchObject({ details: { from: "brief", to: "design", agentId: nuvi } });
    // The brief may make it small.
    const b = await w.create({ projectId: project, title: "Typo", agentId: duuni });
    expect(await w.setStep(b.ref, "build", { actorType: "agent", agentId: duuni }, { agentId: feeni, path: "small" })).toMatchObject({ step: "build", path: "small", agent: { name: "Feeni" } });
    expect(await code(w.setStep(b.ref, "nowhere" as never, { actorType: "owner" }))).toBe("bad_input");
  });

  it("parts: EAR-1.1 and EAR-1.2 under EAR-1, each in its own thread, one level only, at most six", async () => {
    const w = work();
    const a = await w.create({ projectId: project, title: "Fresh look", agentId: duuni });
    const p1 = await w.createPart(a.ref, { title: "The new look in the app", agentId: feeni }, { actorType: "agent", agentId: duuni });
    const p2 = await w.createPart(a.ref, { title: "Grey tile style", agentId: nuvi, goal: "Serve the greys." }, { actorType: "agent", agentId: duuni });
    expect([p1.ref, p2.ref]).toEqual(["EAR-1.1", "EAR-1.2"]);
    expect(p1).toMatchObject({ step: "build", parent: { ref: "EAR-1", title: "Fresh look" }, project: { id: project }, cameFrom: { kind: "part", chatId: a.chatId } });
    // A done part of a whole task that hasn't shipped is handed over, and ships with it (stuck-work.md §6).
    const set = (ref: string, state: string) => db.pool.query(`UPDATE ${s}.task SET state = $2, ended_at = CASE WHEN $2 IN ('done', 'dropped') THEN now() END WHERE ref = $1`, [ref, state]);
    await set(p2.ref, "done");
    const doneP2 = await w.get(p2.ref);
    expect(doneP2.parent).toEqual({ ref: "EAR-1", title: "Fresh look", state: "todo" });
    expect(workTask(doneP2).shipsWith).toBe("EAR-1");
    expect(workTask(p1).shipsWith).toBeNull();
    await set(a.ref, "done");
    expect(workTask(await w.get(p2.ref)).shipsWith).toBeNull();
    await set(a.ref, "todo");
    await set(p2.ref, "todo");
    // Its own thread, with its builder; the whole task's thread says so.
    expect(p1.chatId).not.toBe(a.chatId);
    expect(await one(`SELECT task_ref FROM ${s}.chat WHERE id = $1`, [p1.chatId])).toEqual({ task_ref: "EAR-1.1" });
    expect((await one(`SELECT body FROM ${s}.message WHERE chat_id = $1 ORDER BY created_at LIMIT 1`, [a.chatId])).body).toBe("EAR-1.1: The new look in the app, Feeni has it");
    expect((await w.get("EAR-1")).parts).toEqual([
      { ref: "EAR-1.1", title: "The new look in the app", step: "build", state: "todo", agent: "Feeni", agentId: p1.agent!.id, running: false, forOwner: false },
      { ref: "EAR-1.2", title: "Grey tile style", step: "build", state: "todo", agent: "Nuvi", agentId: p2.agent!.id, running: false, forOwner: false },
    ]);
    expect(await code(w.createPart("EAR-1.1", { title: "deeper" }, { actorType: "owner" }))).toBe("bad_state");
    for (let i = 3; i <= MAX_PARTS; i++) await w.createPart(a.ref, { title: `Part ${i}` }, { actorType: "owner" });
    expect(await code(w.createPart(a.ref, { title: "one too many" }, { actorType: "owner" }))).toBe("bad_state");
    // The next whole task keeps its own number; the parts didn't take any.
    expect((await w.create({ projectId: project, title: "Next" })).ref).toBe("EAR-2");
    // A part's ref is welcome where task refs live.
    await db.pool.query(`INSERT INTO ${s}.item (kind, title, why, task_ref) VALUES ('question', 'q', 'w', 'EAR-1.1')`);
  });
});

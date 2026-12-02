// Lessons over lean.lesson (097): the owner's own lesson is in use at once; a Weemuu's proposal
// is a lesson item that counts only after the owner's yes (through the one answer route), and
// its Undo proposes it again; retired lessons leave every run's prompt; propose_lesson answers
// only a run whose Weemuu the owner granted it on Tools.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { mintToken, runIdentity } from "../runs/identify.ts";
import { leanSchema } from "../runs/schema.ts";
import { runStore } from "../runs/store.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, type Running } from "../test-helpers.ts";
import { createItems } from "./items.ts";
import { createLessons, MAX_LESSONS } from "./lessons.ts";
import { taskToolRoutes } from "./task-tools.ts";
import { createLeanTools } from "./tools.ts";
import { createWork } from "./work.ts";

describe.skipIf(!testDatabaseUrl)("lean lessons", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let duuni: string;
  let project: string;
  let other: string;
  const one = async <T = Record<string, string>>(sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as T;
  const items = () => createItems({ pool: db.pool, schema: s });
  const lessons = () => createLessons({ pool: db.pool, schema: s, items: items() });
  const caller = async () => ({ runId: (await one(`INSERT INTO ${s}.run (agent_id, kind, cwd, model) VALUES ($1, 'chat', '/x', 'm') RETURNING id`, [duuni])).id!, agentId: duuni });
  const ctx = { chatId: null, taskRef: "PHS-4", projectId: null as string | null, agentName: "Duuni" };

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    duuni = (await one(`INSERT INTO ${s}.agent (role, name, stage, mode) VALUES ('tech_lead', 'Duuni', 'live', 'manual') RETURNING id`)).id!;
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('Photon Scan', 'PHS', 'read') RETURNING id`)).id!;
    other = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('Earth', 'EGL', 'read') RETURNING id`)).id!;
  });
  afterEach(async () => db.drop());

  it("the owner's lesson is in use at once, for its project and for every project", async () => {
    await lessons().write({ text: "Restart the service after an env change.", why: "photon02 kept the old pool." });
    await lessons().write({ text: "Check the phone width first.", projectId: project });
    expect(await lessons().forRun(project)).toEqual(["Check the phone width first.", "Restart the service after an env change."]);
    expect(await lessons().forRun(other)).toEqual(["Restart the service after an env change."]);
    expect(await lessons().forRun(null)).toEqual(["Restart the service after an env change."]);
    const page = await lessons().page();
    expect(page.active.map((l) => [l.text, l.project?.name ?? null, l.by])).toEqual([["Check the phone width first.", "Photon Scan", null], ["Restart the service after an env change.", null, null]]);
    expect(page.projects.map((p) => p.name)).toEqual(["Earth", "Photon Scan"]);
    await expect(lessons().write({ text: "" })).rejects.toMatchObject({ code: "bad_input" });
    await expect(lessons().write({ text: "x", projectId: "nope" })).rejects.toMatchObject({ code: "bad_input" });
  });

  it("a Weemuu's proposal waits for the owner's yes as a lesson item; yes puts it in use, Undo proposes it again, no declines it", async () => {
    const got = await lessons().propose(await caller(), { text: "Run the tests before hand_in.", why: "PHS-4 broke main.", caughtBy: "the owner's review" }, { ...ctx, projectId: project });
    expect(got.lesson).toMatchObject({ state: "proposed", by: { agentId: duuni, name: "Duuni" }, taskRef: "PHS-4", why: "PHS-4 broke main. Caught by: the owner's review" });
    const item = await items().get(got.itemId);
    expect(item).toMatchObject({ kind: "lesson", state: "open", taskRef: "PHS-4", title: "Duuni proposes a lesson: Run the tests before hand_in.", payload: { lessonId: got.lesson.id } });
    expect(await lessons().forRun(project)).toEqual([]);
    expect((await lessons().page()).proposed.map((l) => l.itemId)).toEqual([got.itemId]);

    await items().answer(got.itemId, { choice: "yes" }, "web");
    expect(await lessons().forRun(project)).toEqual(["Run the tests before hand_in."]);
    await items().undo(got.itemId, "web");
    expect(await lessons().forRun(project)).toEqual([]);
    await items().answer(got.itemId, { choice: "no", note: "Say which tests." }, "web");
    expect((await lessons().page()).proposed).toEqual([]);
    expect(await one(`SELECT state FROM ${s}.lesson WHERE id = $1`, [got.lesson.id])).toEqual({ state: "declined" });
  });

  it("retires a lesson: out of every run's prompt, kept as history; at most 25 in use", async () => {
    const l = await lessons().write({ text: "One." });
    await lessons().retire(l.id);
    expect(await lessons().forRun(null)).toEqual([]);
    await expect(lessons().retire(l.id)).rejects.toMatchObject({ code: "bad_state" });
    for (let i = 0; i < MAX_LESSONS; i++) await lessons().write({ text: `Lesson ${i}` });
    await expect(lessons().write({ text: "One too many" })).rejects.toMatchObject({ code: "full" });
    const p = await lessons().propose(await caller(), { text: "Waits" }, ctx);
    await expect(items().answer(p.itemId, { choice: "yes" }, "web")).rejects.toMatchObject({ code: "stale" });
    const actions = (await db.pool.query(`SELECT action FROM audit_event WHERE target_type = 'lesson' ORDER BY seq LIMIT 2`)).rows.map((r) => r.action);
    expect(actions).toEqual(["lesson.written", "lesson.retired"]);
  });

  describe("propose_lesson from a run", () => {
    let app: Running;
    let token: string;
    beforeEach(async () => {
      const store = await runStore(db.pool, s);
      const t = mintToken();
      token = t.token;
      await store.open({ agentId: duuni, kind: "chat", cwd: "/x", model: "m", sessionId: "s1", tokenHash: t.hash });
      const tools = createLeanTools({ pool: db.pool, schema: s });
      app = await listen(
        createApp({
          ownerPasswordHash: null,
          claim: null,
          sessions: createSessionStore(),
          cookieSecure: false,
          allowedOrigins: [],
          lean: {
            routes: [],
            agentRoutes: taskToolRoutes({
              identify: runIdentity(store),
              work: createWork({ pool: db.pool, schema: s }),
              ship: { handIn: async () => Promise.reject(new Error("no")), close: async () => Promise.reject(new Error("no")) },
              items: items(),
              runContext: async () => ({ chatId: null, taskRef: null, projectId: project }),
              agentName: async () => "Duuni",
              lessons: lessons(),
              granted: (id) => tools.granted(id),
            }),
            ownerPasswordHash: async () => "claimed",
          },
        }),
      );
    });
    afterEach(async () => app.close());
    const propose = async () => {
      const r = await fetch(`${app.base}/api/agent/tools/propose_lesson`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ text: "Restart after an env change." }) });
      return { status: r.status, body: (await r.json()) as Record<string, unknown> };
    };

    it("is refused until the owner grants it on Tools, then raises the lesson item", async () => {
      expect(await propose()).toMatchObject({ status: 403, body: { error: "not_granted" } });
      expect((await lessons().page()).proposed).toEqual([]);
      const tools = createLeanTools({ pool: db.pool, schema: s });
      await tools.setGrants((await tools.page()).tools[0]!.id, [duuni]);
      const ok = await propose();
      expect(ok).toMatchObject({ status: 200, body: { shown: "Lesson sent to you" } });
      expect((await lessons().page()).proposed.map((l) => [l.text, l.project?.name])).toEqual([["Restart after an env change.", "Photon Scan"]]);
    });
  });
});

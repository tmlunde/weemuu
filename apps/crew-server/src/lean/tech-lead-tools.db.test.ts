// add_part, move_task and finish_task: the Tech Lead's only, refused to anyone else before the gate
// is asked; move_task and finish_task stay in the thread's project, and work from a chat too (12 Dec, EAR-28).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { mintToken, runIdentity } from "../runs/identify.ts";
import { leanSchema } from "../runs/schema.ts";
import { runStore } from "../runs/store.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, type Running } from "../test-helpers.ts";
import { createItems } from "./items.ts";
import { taskToolRoutes } from "./task-tools.ts";
import { createWork } from "./work.ts";

describe.skipIf(!testDatabaseUrl)("the Tech Lead's tools", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let app: Running;
  const tokens: Record<string, string> = {};
  const calls: unknown[][] = [];
  let ctx: { chatId: string | null; taskRef: string | null; projectId: string | null };

  beforeEach(async () => {
    db = await freshSchema();
    const s = await leanSchema(db.pool);
    calls.length = 0;
    const work = createWork({ pool: db.pool, schema: s });
    const store = await runStore(db.pool, s);
    const ear = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io app', 'EAR', 'ship') RETURNING id`)).rows[0]!.id;
    const other = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('Photon', 'PHO', 'ship') RETURNING id`)).rows[0]!.id;
    for (const [name, role] of [["Duuni", "tech_lead"], ["Nuvi", "designer"]] as const) {
      const agent = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ($1, $2, 'live') RETURNING id`, [role, name])).rows[0]!.id;
      const t = await work.create({ projectId: ear, title: `${name}'s task`, agentId: agent });
      await work.setState(t.ref, "doing", { actorType: "system" });
      const m = mintToken();
      tokens[name] = m.token;
      await store.open({ agentId: agent, kind: "task", taskId: t.id, cwd: "/x", model: "m", sessionId: `s-${name}`, tokenHash: m.hash });
    }
    await work.create({ projectId: other, title: "Elsewhere", agentId: null });
    ctx = { chatId: null, taskRef: null, projectId: ear };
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
            work,
            ship: {
              handIn: async () => Promise.reject(new Error("no")),
              close: async () => Promise.reject(new Error("no")),
              finishByLead: async (ref, by) => (calls.push(["finish", ref, by.name, by.why, by.chatId]), { done: true, message: `${ref} is done.` }),
            },
            items: createItems({ pool: db.pool, schema: s }),
            runContext: async () => ctx,
            agentName: async () => "Duuni",
            roleOf: async (id) => (await db.pool.query<{ role: string }>(`SELECT role FROM ${s}.agent WHERE id = $1`, [id])).rows[0]?.role ?? null,
            steps: {
              handOver: async () => ({ message: "" }),
              split: async () => ({ message: "", parts: [] }),
              handedIn: async () => undefined,
              addPart: async (t, body, by) => (calls.push(["addPart", t.ref, body.title, by.name]), { part: `${t.ref}.9`, message: "added" }),
              move: async (ref, to, by) => (calls.push(["move", ref, to, by.why]), { moved: [ref], left: [] }),
            },
          }),
          ownerPasswordHash: async () => "claimed",
        },
      }),
    );
  });
  afterEach(async () => {
    await app.close();
    await db.drop();
  });
  const call = async (who: string, tool: string, body: unknown) => {
    const r = await fetch(`${app.base}/api/agent/tools/${tool}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${tokens[who]}` }, body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json()) as Record<string, unknown> };
  };

  it("only the Tech Lead adds a part or moves a task; anyone else is refused before anything moves", async () => {
    expect(await call("Nuvi", "add_part", { title: "x", story: "y", tests: ["z"], why: "w" })).toMatchObject({ status: 403, body: { message: "add_part is the Tech Lead's." } });
    expect(await call("Nuvi", "move_task", { task: "EAR-1", step: "design", why: "w" })).toMatchObject({ status: 403, body: { message: "move_task is the Tech Lead's." } });
    expect(calls).toEqual([]);
    expect(await call("Duuni", "add_part", { title: "Sketches without rarity", story: "As a …", tests: ["No 1 in N"], why: "Rarity was dropped." })).toMatchObject({ status: 200, body: { part: "EAR-1.9" } });
    expect(await call("Duuni", "move_task", { task: "ear-2", step: "design", why: "Nuvi first." })).toMatchObject({ status: 200, body: { moved: ["EAR-2"] } });
    expect(calls).toEqual([["addPart", "EAR-1", "Sketches without rarity", "Duuni"], ["move", "EAR-2", "design", "Nuvi first."]]);
  });

  it("move_task stays in the caller's project and says why it moved", async () => {
    expect(await call("Duuni", "move_task", { task: "PHO-1", step: "design", why: "x" })).toMatchObject({ status: 403, body: { message: "PHO-1 isn't in this project." } });
    expect(await call("Duuni", "move_task", { task: "EAR-2", step: "design", why: "" })).toMatchObject({ status: 400 });
    expect(calls).toEqual([]);
  });

  it("finish_task: the Tech Lead's only, in the thread's project, from a chat too; a thread with no project reaches any task", async () => {
    expect(await call("Nuvi", "finish_task", { task: "EAR-1", why: "w" })).toMatchObject({ status: 403, body: { message: "finish_task is the Tech Lead's." } });
    expect(await call("Duuni", "finish_task", { task: "PHO-1", why: "w" })).toMatchObject({ status: 403, body: { message: "PHO-1 isn't in this project." } });
    expect(await call("Duuni", "finish_task", { task: "EAR-2", why: "" })).toMatchObject({ status: 400 });
    expect(calls).toEqual([]);
    // A project's chat (no task of its own).
    ctx = { chatId: "11111111-1111-4111-8111-111111111111", taskRef: null, projectId: ctx.projectId };
    expect(await call("Duuni", "finish_task", { task: "ear-2", why: "The owner said it is live." })).toMatchObject({ status: 200, body: { shown: "Marked EAR-2 done", message: "EAR-2 is done." } });
    expect(await call("Duuni", "move_task", { task: "EAR-2", step: "verify", why: "Check it again." })).toMatchObject({ status: 200 });
    // The owner's chat with the lead, no project: any task.
    ctx = { chatId: ctx.chatId, taskRef: null, projectId: null };
    expect(await call("Duuni", "finish_task", { task: "PHO-1", why: "Done, the owner says." })).toMatchObject({ status: 200 });
    expect(calls).toEqual([
      ["finish", "EAR-2", "Duuni", "The owner said it is live.", "11111111-1111-4111-8111-111111111111"],
      ["move", "EAR-2", "verify", "Check it again."],
      ["finish", "PHO-1", "Duuni", "Done, the owner says.", "11111111-1111-4111-8111-111111111111"],
    ]);
  });
});

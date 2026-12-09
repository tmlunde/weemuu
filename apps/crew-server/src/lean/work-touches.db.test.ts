// The times the owner stepped in on a task (EAR-1, 8 Dec: success is four): the owner's answers on
// the task's and its parts' cards and the owner's messages in their threads, after the brief. Not
// the brief, not the lead's answers, not a plan OK'd for them inside the brief they OK'd.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createItems } from "./items.ts";
import { createWork } from "./work.ts";

describe.skipIf(!testDatabaseUrl)("touches", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let duuni: string;
  let project: string;
  const one = async <T = Record<string, string>>(sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as T;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    duuni = (await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tech_lead', 'Duuni', 'live') RETURNING id`)).id!;
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io web', 'EAR', 'ship') RETURNING id`)).id!;
  });
  afterEach(async () => db.drop());

  it("counts the owner's answers and messages on a task and its parts after the brief, and nothing else", async () => {
    const w = createWork({ pool: db.pool, schema: s, items: createItems({ pool: db.pool, schema: s }) });
    const t = await w.create({ projectId: project, title: "Fresh look", agentId: duuni });
    const part = (await one(`INSERT INTO ${s}.task (ref, project_id, n, title, agent_id, state, created_by, parent_id, part_n) VALUES ('EAR-1.1', $1, 1, 'Setup', $2, 'todo', 'agent', $3, 1) RETURNING id`, [project, duuni, t.id])).id!;
    const partChat = (await one(`INSERT INTO ${s}.chat (task_ref, project_id, title) VALUES ('EAR-1.1', $1, 'EAR-1.1') RETURNING id`, [project])).id!;
    await db.pool.query(`UPDATE ${s}.task SET chat_id = $2 WHERE id = $1`, [part, partChat]);
    const said = (chat: string, author: string, minutes: number) =>
      db.pool.query(`INSERT INTO ${s}.message (chat_id, author, kind, body, created_at, agent_id) VALUES ($1, $2, 'text', 'x', now() + make_interval(mins => $3), $4)`, [chat, author, minutes, author === "agent" ? duuni : null]);
    const card = (ref: string, kind: string, by: string | null, answer: object, minutes: number) =>
      db.pool.query(`INSERT INTO ${s}.item (kind, agent_id, task_ref, title, payload, state, answer, answered_at, answered_by) VALUES ($1, $2, $3, 't', '{}', $4, $5, now() + make_interval(mins => $6), $7)`, [kind, duuni, ref, by ? "yes" : "open", JSON.stringify(answer), minutes, by]);

    await said(t.chatId!, "owner", 1); // the brief
    expect(await w.touches("EAR-1")).toEqual({ answers: 0, messages: 0, total: 0 });
    await card("EAR-1", "plan", "owner", { choice: "yes" }, 2); // 1: OK the brief
    await card("EAR-1", "design_pick", "owner", { choice: "A" }, 3); // 2: the pick
    await card("EAR-1.1", "for_you", "owner", { choice: "yes" }, 4); // 3: the setup part
    await card("EAR-1", "plan", "owner", { choice: "yes", covered: "x" }, 5); // inside the brief: not a touch
    await card("EAR-1", "question", "lead", { choice: "yes", lead: "Duuni" }, 5); // the lead's: not a touch
    await card("EAR-1", "question", null, {}, 5); // still open: not a touch
    await said(t.chatId!, "agent", 6);
    expect(await w.touches("EAR-1")).toEqual({ answers: 3, messages: 0, total: 3 });
    await said(partChat, "owner", 7); // a word in a part's thread
    await card("EAR-1", "ship", "owner", { choice: "yes" }, 8); // 4: Ship
    expect(await w.touches("EAR-1")).toEqual({ answers: 4, messages: 1, total: 5 });
  });
});

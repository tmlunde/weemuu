// The owner's words in a shipped task's thread (work.ts reopenForFix): the whole task opens again
// at build with one new part holding the owner's words, its thread opens, and the Allows that ended
// with the task stay ended. Only a done task, never a trial.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createItems } from "./items.ts";
import { createWork, WorkError } from "./work.ts";

describe.skipIf(!testDatabaseUrl)("a fix after Ship", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let pemi: string;
  let project: string;
  const one = async <T = Record<string, string>>(sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as T;
  const code = (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => (e instanceof WorkError ? e.code : String(e)));

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    pemi = (await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('engineer', 'Pemi', 'live') RETURNING id`)).id!;
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io web', 'EAR', 'ship') RETURNING id`)).id!;
  });
  afterEach(async () => db.drop());

  it("opens the shipped task again at build with one part from the owner's words, from its own thread or a part's", async () => {
    const w = createWork({ pool: db.pool, schema: s, items: createItems({ pool: db.pool, schema: s }) });
    const t = await w.create({ projectId: project, title: "Fresh look", agentId: pemi });
    const done = await w.createPart(t.ref, { title: "Painted map", agentId: pemi }, { actorType: "agent", agentId: pemi });
    await db.pool.query(`UPDATE ${s}.task SET state = 'done', ended_at = now() WHERE id = ANY($1::uuid[])`, [[t.id, done.id]]);
    await db.pool.query(`UPDATE ${s}.chat SET closed_at = now() WHERE task_ref LIKE 'EAR-1%'`);
    const grant = await one(`INSERT INTO ${s}."grant" (connection_id, agent_id, scope, ended_at) VALUES (gen_random_uuid(), $1, 'EAR-1', now()) RETURNING id`, [pemi]).catch(() => null);

    const { task, part } = await w.reopenForFix("EAR-1.1", "The strip is too thin on my phone.", pemi);
    expect(task).toMatchObject({ ref: "EAR-1", state: "doing", step: "build", agent: null });
    expect(part).toMatchObject({ ref: "EAR-1.2", title: "What you said: The strip is too thin on my phone.", goal: "The strip is too thin on my phone.", step: "build", state: "todo", turnDue: true, agent: { id: pemi } });
    expect((await one(`SELECT closed_at FROM ${s}.chat WHERE id = $1`, [task.chatId])).closed_at).toBeNull();
    expect((await one(`SELECT actor_type, summary FROM audit_event WHERE action = 'task.reopened'`))).toEqual({ actor_type: "owner", summary: "EAR-1 done → doing: the owner asked for a fix after it shipped" });
    if (grant) expect((await one(`SELECT ended_at FROM ${s}."grant" WHERE id = $1`, [grant.id])).ended_at).not.toBeNull();

    // Only a shipped task: one that is going, or dropped, says so.
    expect(await code(w.reopenForFix("EAR-1", "again", pemi))).toBe("bad_state");
    const dropped = await w.create({ projectId: project, title: "Old", agentId: pemi });
    await w.setState(dropped.ref, "dropped", { actorType: "owner" });
    expect(await code(w.reopenForFix(dropped.ref, "x", pemi))).toBe("bad_state");
  });
});

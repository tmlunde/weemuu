// A Weemuu can see the board (docs/plans/stuck-work.md §5): task_status shows a task and every part
// as it is now (state, step, holder, the owner's open asks, the last words in its thread), its own
// task when none is named; a turn whose words name a task is told its state; an Off project's tasks
// stay hidden from other projects' runs.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createItems } from "./items.ts";
import { createTaskStatus } from "./task-status.ts";
import { createWork } from "./work.ts";

describe.skipIf(!testDatabaseUrl)("task status", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let project: string;
  let kiko: string;
  let duuni: string;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    const add = async (role: string, name: string) => (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ($1, $2, 'live') RETURNING id`, [role, name])).rows[0]!.id;
    duuni = await add("tech_lead", "Duuni");
    kiko = await add("tester", "Kiko");
    project = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io app', 'EAR', 'read') RETURNING id`)).rows[0]!.id;
  });
  afterEach(() => db.drop());

  const setup = async () => {
    const items = createItems({ pool: db.pool, schema: s });
    const work = createWork({ pool: db.pool, schema: s, items });
    const status = createTaskStatus({ pool: db.pool, schema: s, work, now: () => Date.now() });
    const ear1 = await work.create({ projectId: project, title: "Fresh look for the earnest.io main app", agentId: duuni });
    await work.createPart(ear1.ref, { title: "Today screen", agentId: kiko }, { actorType: "agent", agentId: duuni });
    await work.createPart(ear1.ref, { title: "Forecast legend", agentId: kiko }, { actorType: "agent", agentId: duuni });
    const chat = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.chat (title, project_id, task_ref) VALUES ('EAR-1.2', $1, 'EAR-1.2') RETURNING id`, [project])).rows[0]!.id;
    await db.pool.query(`INSERT INTO ${s}.message (chat_id, author, agent_id, body) VALUES ($1, 'agent', $2, 'I can''t run npm ci here: it needs the owner''s yes.')`, [chat, kiko]);
    await items.raise({ kind: "question", title: "Kiko wants to run: npm ci", agentId: kiko, taskRef: "EAR-1.2", projectId: project, chatId: chat, payload: { options: ["Allow for EAR-1.2", "No"] } });
    return { status, ear1 };
  };

  it("task_status shows the task and each part, with what waits for the owner and the last words", async () => {
    const { status } = await setup();
    const got = await status.tool({ ref: "ear-1" }, { taskRef: null, projectId: project });
    expect(got.shown).toBe("Looked at EAR-1");
    expect(got.message).toContain('Project: earnest.io app.');
    expect(got.message).toContain('EAR-1 "Fresh look for the earnest.io main app": ');
    expect(got.message).toContain("with Duuni");
    expect(got.message).toContain("Its parts:");
    expect(got.message).toContain('EAR-1.1 "Today screen"');
    expect(got.message).toMatch(/EAR-1\.2 "Forecast legend": \w+, at \w+ since \d+ min ago, with Kiko\n {2}waits for the owner: Kiko wants to run: npm ci\n {2}Kiko's last words \(0 min ago\): "I can't run npm ci here: it needs the owner's yes\."/);
    // Its own task when none is named; a part says whose part it is.
    const own = await status.tool({}, { taskRef: "EAR-1.2", projectId: project });
    expect(own.message).toContain('(EAR-1.2 is a part of EAR-1 "Fresh look for the earnest.io main app".)');
    // None it can see.
    expect((await status.tool({ ref: "EAR-9" }, { taskRef: null, projectId: project })).message).toContain("There is no task EAR-9");
  });

  it("a turn that names tasks is told their state; an Off project's tasks stay with that project", async () => {
    const { status } = await setup();
    const notes = await status.notesFor("How is @EAR-1.2 going? And EAR-1.2 again, and EAR-77?", { projectId: null, taskRef: null });
    expect(notes).toMatch(/^\(Weemuu: the tasks named below, as they are now\. For more, use task_status\.\n/);
    expect(notes).toContain('- EAR-1.2 "Forecast legend": todo, at build since 0 min ago, with Kiko\n  waits for the owner: Kiko wants to run: npm ci');
    expect(notes!.match(/EAR-1\.2 "/g)).toHaveLength(1);
    expect(await status.notesFor("Nothing named here, like ear or 3.3", { projectId: null, taskRef: null })).toBeNull();
    // Its own task isn't repeated.
    expect(await status.notesFor("EAR-1.2 is mine", { projectId: project, taskRef: "EAR-1.2" })).toBeNull();
    await db.pool.query(`UPDATE ${s}.project SET access = 'off' WHERE id = $1`, [project]);
    expect(await status.notesFor("How is EAR-1?", { projectId: null, taskRef: null })).toBeNull();
    expect((await status.tool({ ref: "EAR-1" }, { taskRef: null, projectId: project })).shown).toBe("Looked at EAR-1");
  });
});

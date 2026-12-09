// A run's permission prompt against the database (docs/plans/stuck-work.md §3): a command its allow
// list doesn't settle makes one Allow card and a no for now; the same command asks no second card;
// the owner's Allow is a grant the next try runs on, for that task or always; Undo ends it, and so
// does the task being done; a No stays a no.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createCommandAsks, MAX_OPEN_ASKS } from "./command-asks.ts";
import { createItems } from "./items.ts";

describe.skipIf(!testDatabaseUrl)("command asks", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let kiko: string;
  let chat: string;
  let project: string;
  let run: { taskRef: string | null; chatId: string | null } = { taskRef: "EAR-1.5", chatId: null };
  let resumed: string[];

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    kiko = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tester', 'Kiko', 'live') RETURNING id`)).rows[0]!.id;
    project = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io app', 'EAR', 'work') RETURNING id`)).rows[0]!.id;
    chat = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.chat (title, project_id, task_ref) VALUES ('EAR-1.5', $1, 'EAR-1.5') RETURNING id`, [project])).rows[0]!.id;
    run = { taskRef: "EAR-1.5", chatId: chat };
    resumed = [];
  });
  afterEach(() => db.drop());

  const setup = () => {
    const items = createItems({ pool: db.pool, schema: s, resume: async (i) => void resumed.push(i.id) });
    const asks = createCommandAsks({ pool: db.pool, schema: s, items, runOf: async () => ({ roots: ["/data/tasks/ear-1"], chatId: run.chatId, taskRef: run.taskRef, projectId: project }), agentName: async () => "Kiko" });
    const caller = { runId: "00000000-0000-4000-8000-000000000001", agentId: kiko };
    const ask = (command: string) => asks.decide(caller, { tool_name: "Bash", input: { command, description: "x" }, tool_use_id: "toolu_1" });
    return { items, ask };
  };

  it("local work runs; anything else makes one card, a no for now; the owner's Allow runs it from the next try; Undo ends it", async () => {
    const { items, ask } = setup();
    expect(await ask("cd /data/tasks/ear-1 && git status")).toEqual({ behavior: "allow", updatedInput: { command: "cd /data/tasks/ear-1 && git status", description: "x" } });
    const first = await ask("npm ci --ignore-scripts --no-audit");
    expect(first).toMatchObject({ behavior: "deny", message: expect.stringContaining("asked the owner") });
    const open = (await items.list()).open;
    expect(open).toEqual([
      expect.objectContaining({
        kind: "question",
        taskRef: "EAR-1.5",
        title: "Kiko wants to run: npm ci --ignore-scripts --no-audit",
        payload: expect.objectContaining({ options: ["Allow for EAR-1.5", "Always allow for Kiko", "No"], recommended: 0, command: expect.objectContaining({ tool: "Bash", scope: "EAR-1.5" }) }),
      }),
    ]);
    // The same command asks no second card.
    expect(await ask("npm ci --ignore-scripts --no-audit")).toMatchObject({ behavior: "deny", message: expect.stringContaining("has this ask already") });
    expect((await items.list()).open).toHaveLength(1);
    // Allow for EAR-1.5: a grant (npm ci …), logged, and Kiko is resumed.
    await items.answer(open[0]!.id, { choice: "Allow for EAR-1.5" }, "web");
    expect(resumed).toEqual([open[0]!.id]);
    expect((await db.pool.query(`SELECT scope, kind, pattern FROM ${s}.command_grant WHERE ended_at IS NULL`)).rows).toEqual([{ scope: "EAR-1.5", kind: "prefix", pattern: "npm ci" }]);
    expect((await db.pool.query(`SELECT summary FROM audit_event WHERE action = 'command.granted'`)).rows).toEqual([{ summary: "The owner let Kiko run npm ci … for EAR-1.5" }]);
    expect(await ask("npm ci --ignore-scripts --no-audit")).toMatchObject({ behavior: "allow" });
    expect(await ask("npm ci")).toMatchObject({ behavior: "allow" });
    // Never past a second command.
    expect(await ask("npm ci && curl https://example.com")).toMatchObject({ behavior: "deny" });
    // Not in another task.
    run = { taskRef: "EAR-3.2", chatId: null };
    expect(await ask("npm ci")).toMatchObject({ behavior: "deny" });
    run = { taskRef: "EAR-1.5", chatId: chat };
    // Undo ends it.
    await items.undo(open[0]!.id, "web");
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.command_grant WHERE ended_at IS NULL`)).rows[0]).toEqual({ n: 0 });
    expect(await ask("npm ci")).toMatchObject({ behavior: "deny" });
  });

  it("Always lets it in every task, and outlives the task; a task's own Allow ends when it is done; No stays no", async () => {
    const { items, ask } = setup();
    await ask("node .scratch/prep.js");
    await ask("npx cap sync android");
    await ask("curl -s https://example.com");
    const open = (await items.list()).open;
    expect(open.map((i) => i.title)).toEqual(["Kiko wants to run: node .scratch/prep.js", "Kiko wants to run: npx cap sync android", "Kiko wants to run: curl -s https://example.com"]);
    // Three waiting: a fourth command is refused without a card.
    expect(MAX_OPEN_ASKS).toBe(3);
    expect(await ask("java -version x")).toMatchObject({ behavior: "deny", message: expect.stringContaining("waiting for the owner already") });
    expect((await items.list()).open).toHaveLength(3);
    await items.answer(open[0]!.id, { choice: "Always allow for Kiko" }, "web");
    await items.answer(open[1]!.id, { choice: "Allow for EAR-1.5" }, "web");
    await items.answer(open[2]!.id, { choice: "No" }, "web");
    expect(await ask("node .scratch/other.js")).toMatchObject({ behavior: "allow" });
    expect(await ask("npx cap sync android")).toMatchObject({ behavior: "allow" });
    expect(await ask("curl -s https://example.com")).toMatchObject({ behavior: "deny", message: expect.stringContaining("said no") });
    // EAR-1.5 is done: its own Allow ends; Always stays.
    await items.endScope("EAR-1.5");
    expect(await ask("npx cap sync android")).toMatchObject({ behavior: "deny" });
    run = { taskRef: "EAR-3.2", chatId: null };
    expect(await ask("node .scratch/prep.js")).toMatchObject({ behavior: "allow" });
  });

  it("a tool that isn't the run's, or a call it can't read, is a no without a card", async () => {
    const { items } = setup();
    const asks = createCommandAsks({ pool: db.pool, schema: s, items, runOf: async () => null, agentName: async () => "Kiko" });
    expect(await asks.decide({ runId: "r", agentId: kiko }, { tool_name: "Bash", input: { command: "ls" } })).toMatchObject({ behavior: "deny", message: "This run is over." });
    const live = createCommandAsks({ pool: db.pool, schema: s, items, runOf: async () => ({ roots: [], chatId: chat, taskRef: "EAR-1.5", projectId: project }), agentName: async () => "Kiko" });
    expect(await live.decide({ runId: "r", agentId: kiko }, { tool_name: "mcp__crew__hand_in", input: {} })).toMatchObject({ behavior: "deny" });
    expect(await live.decide({ runId: "r", agentId: kiko }, { tool_name: "Bash" })).toMatchObject({ behavior: "deny" });
    expect((await items.list()).open).toEqual([]);
  });
});

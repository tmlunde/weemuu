// The lead answers the team's Allow cards (docs/plans/stuck-work.md §11): Kiko asks Duuni. Duuni,
// the Tech Lead in Auto, answers Kiko's command, push and server cards in the owner's place, with
// the same grant, resume and Undo; passes on what's the owner's, who is told only then; never
// answers its own cards, a server it can't change itself, or anything once it isn't in Auto.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createCommandAsks } from "./command-asks.ts";
import { createItems, type ItemView } from "./items.ts";
import { createLeadAnswers } from "./lead-answers.ts";
import { resumeText } from "./chats.ts";

describe.skipIf(!testDatabaseUrl)("the lead answers the team's Allow cards", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let kiko: string, duuni: string, chat: string, project: string, server: string;
  let resumed: ItemView[], told: string[], prompts: string[];
  let said: string | null;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    duuni = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage, mode) VALUES ('tech_lead', 'Duuni', 'live', 'auto') RETURNING id`)).rows[0]!.id;
    kiko = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tester', 'Kiko', 'live') RETURNING id`)).rows[0]!.id;
    project = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io app', 'EAR', 'work') RETURNING id`)).rows[0]!.id;
    chat = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.chat (title, project_id, task_ref) VALUES ('EAR-1.5', $1, 'EAR-1.5') RETURNING id`, [project])).rows[0]!.id;
    server = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES (gen_random_uuid(), 'server', 'ssh', 'eu-b-photon02', 'v1.000000000000.x') RETURNING id`)).rows[0]!.id;
    resumed = [];
    told = [];
    prompts = [];
    said = '{"answer": "allow", "line": "npm ci installs the locked packages for the tests."}';
  });
  afterEach(() => db.drop());

  const setup = () => {
    let lead: ReturnType<typeof createLeadAnswers> | null = null;
    const items = createItems({
      pool: db.pool,
      schema: s,
      resume: async (i) => void resumed.push(i),
      notify: async (i) => {
        if (lead && (await lead.take(i))) return;
        told.push(i.title);
      },
    });
    lead = createLeadAnswers({ pool: db.pool, schema: s, items, company: null, runClaude: null, runs: null, model: "m", notify: async (i) => void told.push(`passed: ${i.title}`), decide: async (_l, _i, p) => (prompts.push(p), said) });
    const asks = createCommandAsks({ pool: db.pool, schema: s, items, runOf: async () => ({ roots: ["/data/tasks/ear-1"], chatId: chat, taskRef: "EAR-1.5", projectId: project }), agentName: async (id) => (id === duuni ? "Duuni" : "Kiko") });
    const ask = (agentId: string, command: string) => asks.decide({ runId: "00000000-0000-4000-8000-000000000001", agentId }, { tool_name: "Bash", input: { command }, tool_use_id: "toolu_1" });
    // items' notify runs after the raise commits; then the lead's answer runs.
    const settle = async () => {
      for (let n = 0; n < 20; n++) {
        await new Promise((r) => setTimeout(r, 10));
        await lead!.settle();
      }
    };
    return { items, ask, settle, lead };
  };

  it("Kiko's command card: Duuni allows it for the task, never Always; the grant, the resume and the log are Duuni's; the owner isn't told and may undo it", async () => {
    const { items, ask, settle } = setup();
    await ask(kiko, "npm ci --no-audit");
    await settle();
    expect(prompts[0]).toMatch(/^Kiko asks, in task EAR-1\.5, project earnest\.io app\.\n\nKiko wants to use Bash on its own computer \(its work folder\)\. The full command:\nnpm ci --no-audit/);
    const row = (await db.pool.query(`SELECT id, state, answer, answered_by FROM ${s}.item`)).rows[0];
    expect(row).toMatchObject({ state: "yes", answered_by: "lead", answer: { choice: "Allow for EAR-1.5", lead: "Duuni", note: "npm ci installs the locked packages for the tests." } });
    expect((await db.pool.query(`SELECT scope, pattern FROM ${s}.command_grant WHERE ended_at IS NULL`)).rows).toEqual([{ scope: "EAR-1.5", pattern: "npm ci" }]);
    expect((await db.pool.query(`SELECT summary, actor_type FROM audit_event WHERE action = 'command.granted'`)).rows).toEqual([{ summary: "Duuni let Kiko run npm ci … for EAR-1.5", actor_type: "agent" }]);
    expect(told).toEqual([]);
    expect(resumed).toHaveLength(1);
    expect(resumeText(resumed[0]!, "yes")).toMatch(/^Duuni, your lead, allowed it \(Allow for EAR-1\.5\): npm ci --no-audit\. They said: "npm ci installs/);
    // The next npm ci runs on Duuni's grant.
    expect(await ask(kiko, "npm ci --no-audit --legacy-peer-deps")).toMatchObject({ behavior: "allow" });
    // The owner may undo Duuni's answer: the grant ends.
    await items.undo(row.id, "web");
    expect((await db.pool.query(`SELECT 1 FROM ${s}.command_grant WHERE ended_at IS NULL`)).rowCount).toBe(0);
  });

  it("Duuni says no: Kiko is told no by Duuni; Duuni passes one on: the card stays the owner's, with Duuni's line, and the owner is told then", async () => {
    const { items, ask, settle } = setup();
    said = '{"answer": "no", "line": "Posting our files to an outside site isn\'t for this task."}';
    await ask(kiko, "python3 upload.py https://paste.example");
    await settle();
    expect((await db.pool.query(`SELECT state, answered_by, answer->>'choice' AS choice FROM ${s}.item`)).rows).toEqual([{ state: "yes", answered_by: "lead", choice: "No" }]);
    expect(resumeText(resumed[0]!, "yes")).toMatch(/^Duuni, your lead, didn't allow it: python3 upload\.py https:\/\/paste\.example/);
    said = '{"answer": "owner", "line": "This deletes the test data the owner keeps."}';
    await ask(kiko, "rm -rf data/fixtures");
    await settle();
    const open = (await items.list()).open;
    expect(open).toHaveLength(1);
    expect(open[0]!.why).toMatch(/\n\nDuuni passed this to you: This deletes the test data the owner keeps\.$/);
    expect(told).toEqual(["passed: Kiko wants to run: rm -rf data/fixtures"]);
  });

  it("a run that fails or answers badly: the owner's, said so", async () => {
    const { items, ask, settle } = setup();
    said = "I think it's fine";
    await ask(kiko, "make test");
    await settle();
    expect((await items.list()).open[0]!.why).toMatch(/Duuni couldn't answer this, so it's yours\.$/);
    expect(told).toEqual(["passed: Kiko wants to run: make test"]);
  });

  it("never: Duuni's own cards, a server Duuni can't change itself, a project's level; nothing once Duuni isn't in Auto", async () => {
    const { items, ask, settle } = setup();
    await ask(duuni, "make deploy");
    await settle();
    expect(told).toEqual(["Duuni wants to run: make deploy"]);
    // A server change: Duuni has no standing write grant on it, so it's the owner's.
    await items.raiseAccess({ agentId: kiko, runId: null, chatId: chat, projectId: project, taskRef: "EAR-1.5", scope: "EAR-1.5", server: { id: server, label: "eu-b-photon02" }, command: "systemctl restart catalog-api" });
    await settle();
    expect(told.at(-1)).toBe("Kiko wants to make changes on server eu-b-photon02 for this task");
    // With Duuni's own write grant, Duuni answers it: Kiko may change it for EAR-1.5.
    await db.pool.query(`INSERT INTO ${s}."grant" (id, connection_id, agent_id, level) VALUES (gen_random_uuid(), $1, $2, 'write')`, [server, duuni]);
    await db.pool.query(`DELETE FROM ${s}.item WHERE kind = 'access'`);
    await items.raiseAccess({ agentId: kiko, runId: null, chatId: chat, projectId: project, taskRef: "EAR-1.5", scope: "EAR-1.5", server: { id: server, label: "eu-b-photon02" }, command: "systemctl restart catalog-api" });
    await settle();
    expect(prompts.at(-1)).toMatch(/Kiko wants to change a server, eu-b-photon02, with this command .*:\nsystemctl restart catalog-api/s);
    expect((await db.pool.query(`SELECT scope FROM ${s}."grant" WHERE agent_id = $1`, [kiko])).rows).toEqual([{ scope: "EAR-1.5" }]);
    // A project's level stays the owner's.
    await items.raise({ kind: "question", title: "Kiko wants to push, but EAR is at Read.", agentId: kiko, chatId: chat, projectId: project, payload: { options: ["Set it to Work", "Not now"], recommended: 0, level: { projectId: project, option: 0, to: "work" } } });
    await settle();
    expect(told.at(-1)).toBe("Kiko wants to push, but EAR is at Read.");
    // A push on a project below Work, and an ask for Auto, are the owner's own (stuck-work §13).
    await items.raise({ kind: "git", title: "Kiko wants to push 3 commits to test on example-org/earnest.io", agentId: kiko, chatId: chat, projectId: project, payload: { git: { action: "push", repo: "example-org/earnest.io", branch: "test", owner: true }, pictures: [] } });
    await settle();
    expect(told.at(-1)).toBe("Kiko wants to push 3 commits to test on example-org/earnest.io");
    await items.raise({ kind: "question", title: "Kiko asks to work in Auto", agentId: kiko, chatId: chat, projectId: project, payload: { options: ["Put Kiko in Auto", "Not now"], recommended: 0, mode: { agentId: kiko, option: 0, to: "auto" } } });
    await settle();
    expect(told.at(-1)).toBe("Kiko asks to work in Auto");
    // Duuni out of Auto: every card is the owner's again.
    await db.pool.query(`UPDATE ${s}.agent SET mode = 'manual' WHERE id = $1`, [duuni]);
    await ask(kiko, "make lint");
    await settle();
    expect(told.at(-1)).toBe("Kiko wants to run: make lint");
  });
  it("never AWS: an Amplify build card (even one a teammate raised) and the live check's Add the domain card stay the owner's", async () => {
    const { items, settle } = setup();
    await items.raise({ kind: "question", title: "Amplify couldn't build EAR-1", why: "Build 12 failed at BUILD.", agentId: kiko, chatId: chat, projectId: project, taskRef: "EAR-1", payload: { options: ["Send back to Pemi", "Build again", "Leave it for now"], amplifyBuild: { appId: "d1a2b3c4", branch: "main", jobId: "12" } } });
    const card = await items.raise({ kind: "for_you", title: "For you: make app.earnest.io answer", why: "", agentId: kiko, chatId: chat, projectId: project, taskRef: "EAR-1", payload: { options: ["Done", "I can't"], live: true, amplifyDomain: { add: "Add app.earnest.io to Amplify" } } });
    await settle();
    expect(prompts).toEqual([]);
    expect((await db.pool.query(`SELECT state FROM ${s}.item ORDER BY created_at`)).rows).toEqual([{ state: "open" }, { state: "open" }]);
    expect(told).toEqual(["Amplify couldn't build EAR-1", "For you: make app.earnest.io answer"]);
    // And not through the answer either.
    await expect(items.answer(card.id, { choice: "Add app.earnest.io to Amplify" }, "web", { lead: { id: duuni, name: "Duuni" } })).rejects.toThrow(/Only the owner/);
  });
});

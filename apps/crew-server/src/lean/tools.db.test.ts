// Tools over lean.tool and lean.tool_grant (097): a grant is per Weemuu and counts from its next
// run; only Weemuu's grantable agent tools and the owner's MCP servers can be granted; a gone
// Weemuu gets nothing; every change is in the task log.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createLeanTools, splitCommand, ToolError } from "./tools.ts";

describe.skipIf(!testDatabaseUrl)("lean tools (Tools)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let duuni: string;
  let olli: string;
  const one = async <T = Record<string, string>>(sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as T;
  const tools = () => createLeanTools({ pool: db.pool, schema: s });
  const lessonTool = async () => (await tools().page()).tools.find((t) => t.name === "propose_lesson")!;
  const logged = async () => (await db.pool.query<{ action: string; summary: string }>(`SELECT action, summary FROM audit_event WHERE target_type = 'tool' ORDER BY seq`)).rows;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    duuni = (await one(`INSERT INTO ${s}.agent (role, name, stage, mode) VALUES ('tech_lead', 'Duuni', 'live', 'manual') RETURNING id`)).id!;
    olli = (await one(`INSERT INTO ${s}.agent (role, name, stage, mode) VALUES ('ops', 'Olli', 'live', 'manual') RETURNING id`)).id!;
  });
  afterEach(async () => db.drop());

  it("lists the team and Weemuu's own grantable tool, given to nobody yet", async () => {
    const p = await tools().page();
    expect(p.agents.map((a) => [a.name, a.roleLabel])).toEqual([["Duuni", "Tech Lead"], ["Olli", "Ops"]]);
    expect(p.tools).toEqual([{ id: expect.any(String), kind: "agent", name: "propose_lesson", label: "Propose a lesson", about: expect.any(String), command: null, agents: [] }]);
    expect(await tools().granted(duuni)).toEqual({ tools: [], servers: [] });
  });

  it("gives one Weemuu a tool from its next run, takes it back, and logs both", async () => {
    const t = await lessonTool();
    expect((await tools().setGrants(t.id, [duuni])).agents).toEqual([duuni]);
    expect(await tools().granted(duuni)).toEqual({ tools: ["propose_lesson"], servers: [] });
    expect(await tools().granted(olli)).toEqual({ tools: [], servers: [] });
    // The same list again changes nothing and logs nothing.
    await tools().setGrants(t.id, [duuni]);
    expect((await tools().setGrants(t.id, [])).agents).toEqual([]);
    expect(await tools().granted(duuni)).toEqual({ tools: [], servers: [] });
    expect(await logged()).toEqual([
      { action: "tool.granted", summary: "The owner gave Duuni Propose a lesson, from the next run" },
      { action: "tool.grant_removed", summary: "The owner took Propose a lesson from Duuni" },
    ]);
  });

  it("refuses a grant to someone not on the team, or a list that isn't ids, and changes nothing", async () => {
    const t = await lessonTool();
    const gone = (await one(`INSERT INTO ${s}.agent (role, name, stage, mode, left_at) VALUES ('builder', 'Gone', 'gone', 'manual', now()) RETURNING id`)).id!;
    await expect(tools().setGrants(t.id, [duuni, gone])).rejects.toMatchObject({ code: "bad_input" });
    await expect(tools().setGrants(t.id, "everyone")).rejects.toBeInstanceOf(ToolError);
    await expect(tools().setGrants("not-an-id", [duuni])).rejects.toMatchObject({ code: "not_found" });
    expect((await lessonTool()).agents).toEqual([]);
  });

  it("a Weemuu that left gets no tools, even with a grant row left", async () => {
    await tools().setGrants((await lessonTool()).id, [duuni]);
    await db.pool.query(`UPDATE ${s}.agent SET stage = 'gone', left_at = now() WHERE id = $1`, [duuni]);
    expect(await tools().granted(duuni)).toEqual({ tools: [], servers: [] });
  });

  it("an agent tool row whose name isn't grantable is never offered, even granted", async () => {
    const id = (await one(`INSERT INTO ${s}.tool (kind, name, label) VALUES ('agent', 'change_setup', 'Change setup') RETURNING id`)).id!;
    await db.pool.query(`INSERT INTO ${s}.tool_grant (tool_id, agent_id) VALUES ($1, $2)`, [id, duuni]);
    expect(await tools().granted(duuni)).toEqual({ tools: [], servers: [] });
    expect((await tools().page()).tools.map((t) => t.name)).toEqual(["propose_lesson"]);
  });

  it("adds an MCP server for a Weemuu, gives its command and args to that Weemuu's runs, and removes it", async () => {
    const t = await tools().addServer({ name: "Notes", command: "notes-mcp  --read-only /srv/notes", agents: [olli] });
    expect(t).toMatchObject({ kind: "mcp", name: "notes", command: "notes-mcp --read-only /srv/notes", agents: [olli] });
    expect(await tools().granted(olli)).toEqual({ tools: [], servers: [{ name: "notes", command: "notes-mcp", args: ["--read-only", "/srv/notes"] }] });
    await expect(tools().addServer({ name: "notes", command: "x" })).rejects.toMatchObject({ code: "taken" });
    await expect(tools().addServer({ name: "crew", command: "x" })).rejects.toMatchObject({ code: "bad_input" });
    await expect(tools().addServer({ name: "propose_lesson", command: "x" })).rejects.toMatchObject({ code: "built_in" });
    await expect(tools().addServer({ name: "ok", command: "  " })).rejects.toMatchObject({ code: "bad_input" });
    await expect(tools().remove((await lessonTool()).id)).rejects.toMatchObject({ code: "built_in" });
    await tools().remove(t.id);
    expect(await tools().granted(olli)).toEqual({ tools: [], servers: [] });
    expect((await logged()).map((l) => l.action)).toEqual(["tool.added", "tool.granted", "tool.removed"]);
  });

  it("splits a command line on spaces, no shell", () => {
    expect(splitCommand(" npx  -y @scope/server ")).toEqual({ command: "npx", args: ["-y", "@scope/server"] });
    expect(() => splitCommand("")).toThrow(ToolError);
  });
});

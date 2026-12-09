// Part 4, Team over lean.agent against a real database: hiring, Go live, one PATCH for every
// setting (checked, logged, owner only), Let go freeing the role for a rehire (bug 1 on main),
// pause and resume, the Now view from lean runs, and memory notes.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { SANDBOX_RULES } from "../roles.ts";
import { createLeanTeam, MAX_TEAM, TeamError, type LeanTeam } from "./team.ts";

const code = async (p: Promise<unknown>) => p.then(() => "none", (e: unknown) => (e instanceof TeamError ? `${e.code}${e.field ? `:${e.field}` : ""}` : String(e)));

describe.skipIf(!testDatabaseUrl)("team (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let team: LeanTeam;
  let stopRuns: ReturnType<typeof vi.fn<(agentId: string) => void>>;
  const owner = { by: "owner" } as const;
  const hireOps = (name = "Olli") => team.hire({ role: "ops", name, personality: "You are {name}, Ops." }, owner);
  const logs = async (action: string) => (await db.pool.query(`SELECT summary, details FROM audit_event WHERE action = $1 ORDER BY seq`, [action])).rows;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    stopRuns = vi.fn<(agentId: string) => void>();
    team = createLeanTeam({ pool: db.pool, schema: s, defaultModel: "claude-opus-5-5", stopRuns });
    // The first Tech Lead came in through setup (live, no trial).
    await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage) VALUES ('tech_lead', 'Duuni', 'live')`);
  });
  afterEach(() => db.drop());

  it("hires into lean.agent: live at once in Manual (H3), the role's skills, the name filled in, logged; the role stays open (H1)", async () => {
    expect((await team.hiring()).choices.map((c) => c.id)).toContain("ops");
    const h = await hireOps();
    expect(h).toMatchObject({ role: "ops", name: "Olli", stage: "live", agentId: h.id, model: "claude-opus-5-5" });
    // The worker model's lines join a personality that lacks them (H2).
    expect(h.personality).toBe(["You are Olli, Ops.", ...SANDBOX_RULES].join("\n"));
    const row = (await db.pool.query(`SELECT skills, mode, paused_by FROM ${s}.agent WHERE id = $1`, [h.id])).rows[0];
    expect(row).toEqual({ skills: ["servers", "deploy"], mode: "manual", paused_by: null });
    expect((await team.now(h.id)).paused).toBeNull();
    const v = await team.hiring();
    expect(v.choices.find((c) => c.id === "ops")?.name).toBe("Vakki");
    expect(v.trials).toBe(false);
    expect(await code(hireOps("Olli"))).toBe("name_taken:name");
    expect(await code(team.hire({ role: "writer", name: "duuni", personality: "x" }, owner))).toBe("name_taken:name");
    expect(await code(team.hire({ role: "ceo", name: "X", personality: "x" }, owner))).toBe("bad_input:role");
    expect(await code(team.hire({ role: "writer", name: "W", personality: "x" }, { by: "agent" }))).toBe("owner_only");
    expect(await logs("agent.hired")).toHaveLength(1);
  });

  it("a hire from Meet brings its way and what it cares about (H2); a bad way is refused", async () => {
    const h = await team.hire({ role: "designer", name: "Isa", personality: "You are Isa. Inspired by Otto Neurath; you are your own Weemuu, never pretend to be Otto Neurath.", way: "maker", values: "Clear before pretty." }, owner);
    expect((await db.pool.query(`SELECT way, "values", personality FROM ${s}.agent WHERE id = $1`, [h.id])).rows[0]).toMatchObject({ way: "maker", values: "Clear before pretty.", personality: expect.stringContaining("never pretend to be Otto Neurath") });
    expect(await code(team.hire({ role: "designer", name: "Ada", personality: "x", way: "boss" }, owner))).toBe("bad_input:way");
  });

  it("a hire may bring its face (a colour and ears from the UI kit's lists); a bad one is refused", async () => {
    const h = await team.hire({ role: "designer", name: "Lumo", personality: "x", face: { colour: "#3b6e80", ears: "tuft" } }, owner);
    expect((await db.pool.query(`SELECT face FROM ${s}.agent WHERE id = $1`, [h.id])).rows[0].face).toEqual({ colour: "#3B6E80", ears: "tuft" });
    expect(await code(team.hire({ role: "designer", name: "Tikko", personality: "x", face: { colour: "red", ears: "tuft" } }, owner))).toBe("bad_input:face");
  });

  it("any number of Weemuus share a role, each with its own name, up to the team's cap (H1)", async () => {
    const a = await team.hire({ role: "designer", name: "Feeni", personality: "x" }, owner);
    const b = await team.hire({ role: "designer", name: (await team.hiring()).choices.find((c) => c.id === "designer")!.name, personality: "x" }, owner);
    expect([a.role, b.role, b.name]).toEqual(["designer", "designer", "Lumo"]);
    expect((await team.team()).members.filter((m) => m.roleId === "designer").map((m) => m.way)).toEqual(["explorer", "explorer"]);
    for (let i = 3; i < MAX_TEAM; i++) await team.hire({ role: "designer", name: `D${i}`, personality: "x" }, owner);
    expect((await team.team()).members).toHaveLength(MAX_TEAM);
    expect(await code(team.hire({ role: "tester", name: "Kooti", personality: "x" }, owner))).toBe("full:role");
    expect(await team.hiring()).toMatchObject({ choices: [], next: null, suggestion: null });
  });

  it("Who's next? on the hire page: day one the Tech Lead; then the emptiest way, counting the owner", async () => {
    await db.pool.query(`UPDATE ${s}.agent SET stage = 'gone', left_at = now()`);
    expect((await team.hiring()).suggestion).toEqual({ role: "tech_lead", way: "finisher", name: "Duuni", why: "Plans the work in small steps and ships it." });
    await db.pool.query(`INSERT INTO ${s}.agent (role, name, stage, way) VALUES ('tech_lead', 'Duuni', 'live', 'finisher'), ('designer', 'Feeni', 'live', 'explorer')`);
    const v = await team.hiring();
    expect(v.suggestion).toEqual({ role: "tester", way: "skeptic", name: "Kooti", why: "Feeni dreams it up and Duuni plans it. Nobody tries to break it before you see it." });
    expect(v.next?.id).toBe("tester");
    await db.pool.query(`INSERT INTO ${s}.owner (id, way) VALUES (true, 'skeptic') ON CONFLICT (id) DO UPDATE SET way = 'skeptic'`);
    expect(await team.hiring()).toMatchObject({ you: "skeptic", youName: null, suggestion: { role: "engineer", way: "maker", name: "Rakki" } });
    expect((await team.hiring()).choices.find((c) => c.id === "writer")?.way).toBe("finisher");
  });

  it("the team says what each Weemuu is on now: its task in Doing, else in Review", async () => {
    const lead = (await team.team()).members[0]!;
    expect(lead.doing).toBeNull();
    const p = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, key) VALUES ('P', 'PHS') RETURNING id`)).rows[0]!.id;
    await db.pool.query(`INSERT INTO ${s}.task (ref, project_id, n, title, agent_id, state, created_by) VALUES ('PHS-1', $2, 1, 'Sign-up page', $1, 'review', 'owner')`, [lead.id, p]);
    expect((await team.team()).members[0]!.doing).toBe("PHS-1 Sign-up page");
  });

  it("a hire's voice: the one picked on the hire page, kept in range; changed or given back on its page; a bad one refused", async () => {
    const voice = { f0: 260, throat: 1.2, tilt: 0.7, breath: 0.9, rattle: 0, chirp: 0.2 };
    const h = await team.hire({ role: "ops", name: "Vera", personality: "You are {name}.", voice }, owner);
    expect((await team.agent(h.id)).voice).toEqual({ ...voice, breath: 0.35 });
    expect((await team.agent((await hireOps()).id)).voice).toBeNull();
    expect((await team.patch(h.id, { voice: { ...voice, f0: 300 } }, owner)).voice).toMatchObject({ f0: 300 });
    expect((await team.patch(h.id, { voice: null }, owner)).voice).toBeNull();
    expect(await code(team.patch(h.id, { voice: { f0: "high" } }, owner))).toBe("bad_input:voice");
    expect(await code(team.hire({ role: "writer", name: "Wil", personality: "x", voice: "loud" }, owner))).toBe("bad_input:voice");
  });

  it("a hire thinks the role's way (lean/culture.ts); the owner changes it in the one PATCH, logged; a bad way is refused", async () => {
    const h = await hireOps();
    expect((await team.agent(h.id)).member.way).toBe("finisher");
    expect((await team.agent(h.id)).ways.map((w) => w.name)).toEqual(["Explorer", "Maker", "Finisher", "Skeptic"]);
    expect((await team.patch(h.id, { way: "explorer" }, owner)).member.way).toBe("explorer");
    expect((await team.team()).members.find((m) => m.id === h.id)?.way).toBe("explorer");
    expect((await team.patch(h.id, { way: null }, owner)).member.way).toBeNull();
    expect(await code(team.patch(h.id, { way: "wizard" }, owner))).toBe("bad_input:way");
    expect(await code(team.patch(h.id, { way: "maker" }, { by: "agent" }))).toBe("owner_only");
    expect((await logs("agent.settings")).map((l) => l.details)).toEqual([{ before: { way: "finisher" }, after: { way: "explorer" } }, { before: { way: "explorer" }, after: { way: null } }]);
    const kooti = await team.hire({ role: "tester", name: "Kooti", personality: "You are {name}." }, owner);
    expect((await team.agent(kooti.id)).member.way).toBe("skeptic");
  });

  it("Let go sets stage gone and stops its runs; the role can be hired again (bug 1)", async () => {
    const h = await hireOps();
    expect(await team.letGo(h.id, owner)).toEqual({ id: h.id, name: "Olli", stage: "gone", cleared: [] });
    expect(stopRuns).toHaveBeenCalledWith(h.id);
    expect((await db.pool.query(`SELECT stage, left_at IS NOT NULL AS left FROM ${s}.agent WHERE id = $1`, [h.id])).rows[0]).toEqual({ stage: "gone", left: true });
    expect((await team.team()).members.map((m) => m.name)).toEqual(["Duuni"]);
    expect(await code(team.agent(h.id))).toBe("gone");
    expect(await code(team.patch(h.id, { mode: "auto" }, owner))).toBe("gone");
    // The role and the name are free again.
    const again = await hireOps();
    expect(again.id).not.toBe(h.id);
    expect((await team.hiring()).hires.map((x) => x.name)).toEqual(["Duuni", "Olli"]);
    expect(await logs("agent.let_go")).toHaveLength(1);
  });

  it("an older hire left at stage hired: Go live clears its pause; resume can't skip it", async () => {
    const h = await hireOps();
    await db.pool.query(`UPDATE ${s}.agent SET stage = 'hired', paused_by = 'hire', paused_at = now() WHERE id = $1`, [h.id]);
    expect(await code(team.resume(h.id, owner))).toBe("not_yet:stage");
    expect((await team.now(h.id)).paused).toMatchObject({ by: "hire", canResume: false });
    expect(await team.live(h.id, owner)).toMatchObject({ stage: "live" });
    expect((await team.now(h.id)).paused).toBeNull();
    expect(await code(team.live(h.id, owner))).toBe("conflict:stage");
  });

  it("one PATCH for every setting: checked, saved together, logged with before and after", async () => {
    const id = (await hireOps()).id;
    const page = await team.patch(id, { name: "Olav", face: { colour: "#2e4fa3", ears: "flop" }, hand: { informal: 40, bounce: 10 }, mode: "auto", skills: ["deploy", "servers", "review"], values: "Small steps.", model: "claude-sonnet-5-5", personality: "Calm." }, owner);
    expect(page).toMatchObject({ face: { colour: "#2E4FA3", ears: "flop" }, hand: { informal: 40, bounce: 10 }, values: "Small steps.", skills: ["review", "servers", "deploy"], personality: "Calm." });
    expect(page.member).toMatchObject({ name: "Olav", mode: "auto", model: { id: "claude-sonnet-5-5", name: "Sonnet" }, month: { usd: 0, runs: 0 } });
    const [entry] = await logs("agent.settings");
    expect(entry.details.before).toMatchObject({ name: "Olli", mode: "manual", skills: ["servers", "deploy"] });
    expect(entry.details.after).toMatchObject({ name: "Olav", mode: "auto" });
    // Clearing: the cast's face.
    expect(await team.patch(id, { face: null }, owner)).toMatchObject({ face: null });
    expect((await team.agent(id)).member.month).not.toHaveProperty("cap");
  });

  it("the sandbox switch: off by default, on and off through the one PATCH, logged, only a boolean", async () => {
    const id = (await hireOps()).id;
    expect((await team.agent(id)).member.sandbox).toBe(false);
    expect((await team.patch(id, { sandbox: true }, owner)).member.sandbox).toBe(true);
    const [entry] = await logs("agent.settings");
    expect(entry.details).toMatchObject({ before: { sandbox: false }, after: { sandbox: true } });
    expect((await team.patch(id, { sandbox: false }, owner)).member.sandbox).toBe(false);
    for (const bad of ["on", 1, null]) expect(await code(team.patch(id, { sandbox: bad }, owner))).toBe("bad_input:sandbox");
    expect(await code(team.patch(id, { sandbox: true }, { by: "agent" }))).toBe("owner_only");
  });

  it("refuses a bad setting whole, an unknown field, and anyone but the owner", async () => {
    const id = (await hireOps()).id;
    for (const [body, want] of [
      [{ face: { colour: "teal", ears: "round" } }, "bad_input:face"],
      [{ face: { colour: "#2E4FA3" } }, "bad_input:face"],
      [{ hand: { informal: 101, bounce: 0 } }, "bad_input:hand"],
      [{ mode: "yolo" }, "bad_input:mode"],
      [{ skills: ["hacking"] }, "bad_input:skills"],
      [{ model: "gpt" }, "bad_input:model"],
      // No cap any more: the field is unknown.
      [{ monthlyCapUsd: 25 }, "bad_input:monthlyCapUsd"],
      [{ name: "" }, "bad_input:name"],
      [{ values: "x".repeat(2001) }, "bad_input:values"],
      [{ stage: "live" }, "bad_input:stage"],
      [{ mode: "auto", trial: {} }, "bad_input:trial"],
      [{}, "bad_input"],
    ] as const) expect(await code(team.patch(id, body, owner)), JSON.stringify(body)).toBe(want);
    expect(await code(team.patch(id, { mode: "auto" }, { by: "agent" }))).toBe("owner_only");
    expect((await team.agent(id)).member.mode).toBe("manual");
    expect(await code(team.patch("nope", { mode: "auto" }, owner))).toBe("not_found");
  });

  it("personality keeps the owner's edit from overwriting a newer one", async () => {
    const id = (await hireOps()).id;
    expect(await code(team.patch(id, { personality: "New.", before: "Something else" }, owner))).toBe("conflict:personality");
    expect((await team.patch(id, { personality: "New.", before: ["You are Olli, Ops.", ...SANDBOX_RULES].join("\n") }, owner)).personality).toBe("New.");
  });

  it("Team: members with status, mode and this month's runs; faces by id", async () => {
    const id = (await hireOps()).id;
    await db.pool.query(`INSERT INTO ${s}.run (agent_id, kind, status, ended_at, cost_usd, cost_known, duration_ms) VALUES ($1, 'task', 'done', now(), 1.25, true, 1800000)`, [id]);
    const run = (await db.pool.query(`INSERT INTO ${s}.run (agent_id, kind, cwd) VALUES ($1, 'chat', '/w') RETURNING id`, [id])).rows[0].id;
    await db.pool.query(`INSERT INTO ${s}.run_log (run_id, seq, stream, chunk) VALUES ($1, 0, 'stdout', $2)`, [run, `${JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "/w/README.md" } }] } })}\n`]);
    const v = await team.team();
    const olli = v.members.find((m) => m.id === id)!;
    expect(olli).toMatchObject({ role: "Ops", roleId: "ops", status: "working", mode: "manual", stage: "live", month: { usd: 1.25, runs: 2, hours: 0.5 } });
    expect(v.working).toBe(1);
    const n = await team.now(id);
    expect(n).toMatchObject({ live: true, run: { id: run, status: "running" } });
    expect(n.steps.length).toBeGreaterThan(0);
    await team.patch(id, { face: { colour: "#8E3A86", ears: "nub" } }, owner);
    expect(await team.faces()).toEqual({ [id]: { colour: "#8E3A86", ears: "nub" } });
  });

  it("memory notes: owner adds and removes, logged; never on a gone Weemuu", async () => {
    const id = (await hireOps()).id;
    const n = await team.addNote({ scope: "agent", scopeId: id, text: "  Uses   pnpm " }, owner);
    expect(n).toMatchObject({ text: "Uses pnpm", by: "owner" });
    expect((await team.agent(id)).notes.map((x) => x.text)).toEqual(["Uses pnpm"]);
    await team.removeNote(n.id, owner);
    expect(await team.notes(id)).toEqual([]);
    expect(await code(team.removeNote(n.id, owner))).toBe("not_found");
    expect(await code(team.addNote({ scope: "agent", scopeId: id, text: "" }, owner))).toBe("bad_input:text");
    await team.letGo(id, owner);
    expect(await code(team.addNote({ scope: "agent", scopeId: id, text: "x" }, owner))).toBe("gone");
  });
});

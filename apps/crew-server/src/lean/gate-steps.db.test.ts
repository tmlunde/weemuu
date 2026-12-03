// The process moves tasks (docs/plans/process.md W2): a given task waits in its step owner's line and
// starts when they're free; each step's holder hands over to the next step's owner, who gets its turn
// in the thread; at plan the lead may split the work into parts, which start with their owners, and the
// last part in sends the whole task to verify; verify sends back to build or hands in. A proposal's yes
// gives the task at once.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { createGate, ownerFor, stepPrompt, stepWords } from "./gate.ts";
import type { ItemView } from "./items.ts";
import { createWork, WorkError } from "./work.ts";

describe("step owners and words, pure", () => {
  const team = [
    { id: "duuni", role: "tech_lead" },
    { id: "nuvi", role: "designer" },
    { id: "feeni", role: "engineer" },
    { id: "kooti", role: "tester" },
  ];
  it("by role, keeping who has it when it fits, else who has it, else the lead", () => {
    expect(ownerFor("brief", team, "nuvi")).toBe("duuni");
    expect(ownerFor("design", team, "duuni")).toBe("nuvi");
    expect(ownerFor("build", team, "duuni")).toBe("feeni");
    expect(ownerFor("verify", team, "feeni")).toBe("kooti");
    // One Weemuu does every step.
    expect(ownerFor("design", [{ id: "solo", role: "tech_lead" }], "solo")).toBe("solo");
    expect(ownerFor("verify", [{ id: "duuni", role: "tech_lead" }, { id: "nuvi", role: "designer" }], "nuvi")).toBe("nuvi");
    expect(ownerFor("build", [{ id: "duuni", role: "tech_lead" }, { id: "nuvi", role: "designer" }], null)).toBe("duuni");
    expect(ownerFor("build", [], null)).toBeNull();
  });
  it("each step says how it ends; a part never hands in", () => {
    expect(stepWords({ ref: "EAR-1", step: "brief", parent: null })).toContain("hand_over with path small");
    // Plan splits from the picked design, with stories and test criteria, for one OK.
    expect(stepWords({ ref: "EAR-1", step: "plan", parent: null })).toContain("submit_plan and its parts");
    expect(stepWords({ ref: "EAR-1", step: "design", parent: null })).toContain("Don't propose tasks for the build here");
    expect(stepWords({ ref: "EAR-1", step: "verify", parent: null })).toContain("hand_in");
    const part = stepWords({ ref: "EAR-1.1", step: "verify", parent: { ref: "EAR-1", title: "Fresh look" } });
    expect(part).not.toContain("hand_in");
    expect(part).toContain("EAR-1 ships once");
    expect(stepPrompt({ ref: "EAR-1", title: "Fresh look", goal: "Calmer", note: null, step: "design", parent: null }, "Keep the map the hero.")).toBe(
      `EAR-1 is yours at Design: Fresh look\n\nGoal: Calmer\n\nPassed on to you: Keep the map the hero.\n\n${stepWords({ ref: "EAR-1", step: "design", parent: null })}`,
    );
  });
});

describe.skipIf(!testDatabaseUrl)("the gate moves tasks through the process", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let duuni: string;
  let nuvi: string;
  let feeni: string;
  let kooti: string;
  let project: string;
  let turns: { chatId: string; agent: string; text: string }[];
  const one = async <T = Record<string, string>>(sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0] as T;
  const code = (p: Promise<unknown>) => p.then(() => "ok", (e: unknown) => (e instanceof WorkError ? e.code : String(e)));
  const names = () => ({ [duuni]: "Duuni", [nuvi]: "Nuvi", [feeni]: "Feeni", [kooti]: "Kooti" }) as Record<string, string>;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    const add = async (role: string, name: string) => (await one(`INSERT INTO ${s}.agent (role, name, stage) VALUES ($1, $2, 'live') RETURNING id`, [role, name])).id!;
    duuni = await add("tech_lead", "Duuni");
    nuvi = await add("designer", "Nuvi");
    feeni = await add("engineer", "Feeni");
    kooti = await add("tester", "Kooti");
    project = (await one(`INSERT INTO ${s}.project (name, key, access) VALUES ('earnest.io app', 'EAR', 'work') RETURNING id`)).id!;
    turns = [];
  });
  afterEach(async () => db.drop());

  const setup = () => {
    const work = createWork({ pool: db.pool, schema: s });
    const gate = createGate({
      pool: db.pool,
      schema: s,
      work,
      chats: { turn: async (chatId, agent, text) => void turns.push({ chatId, agent: names()[agent] ?? agent, text }) },
      workspace: async () => ({ cwd: "/tmp", profile: { args: [] }, repo: "earnest.io" }),
    });
    return { work, gate };
  };

  it("a given task waits in its step owner's line, starts when they're free, and each step hands over in the thread", async () => {
    const { work, gate } = setup();
    // Nuvi's proposal, given: the brief is the lead's.
    const a = await work.create({ projectId: project, title: "Fresh look", goal: "Calmer", agentId: nuvi, queued: true, cameFrom: { kind: "coffee" } });
    const b = await work.create({ projectId: project, title: "Legend", agentId: nuvi, queued: true });
    await gate.tick();
    expect(await work.get(a.ref)).toMatchObject({ state: "doing", step: "brief", turnDue: false, agent: { name: "Duuni" } });
    // One task at a time: EAR-2's brief waits for Duuni.
    expect(await work.get(b.ref)).toMatchObject({ state: "todo", turnDue: true });
    expect(turns).toEqual([{ chatId: a.chatId, agent: "Duuni", text: expect.stringContaining("EAR-1 is yours at Brief: Fresh look") }]);

    // Duuni hands the brief to design: Nuvi has it, and gets its turn on the next tick; Duuni's line moves.
    const got = await gate.handOver(await work.get(a.ref), { note: "Keep the map the hero." });
    expect(got.message).toBe("EAR-1 is Nuvi's now, at Design. End your turn now.");
    expect(await work.get(a.ref)).toMatchObject({ step: "design", turnDue: true, agent: { name: "Nuvi" } });
    await gate.tick();
    expect(turns.slice(1)).toEqual([
      { chatId: a.chatId, agent: "Nuvi", text: expect.stringContaining('Passed on to you: EAR-1: Brief → Design, Nuvi has it. "Keep the map the hero."') },
      { chatId: b.chatId, agent: "Duuni", text: expect.stringContaining("EAR-2 is yours at Brief") },
    ]);
    expect(await work.get(a.ref)).toMatchObject({ turnDue: false });

    // Design → plan (Duuni, who holds EAR-2 now: it waits for him) → build (Feeni) → verify (Kooti).
    await gate.handOver(await work.get(a.ref), { note: "v2, greys from the sky." });
    expect(await work.get(a.ref)).toMatchObject({ step: "plan", agent: { name: "Duuni" }, turnDue: true });
    await gate.handOver(await work.get(a.ref), { note: "Plan in the thread." });
    expect(await work.get(a.ref)).toMatchObject({ step: "build", agent: { name: "Feeni" } });
    await gate.handOver(await work.get(a.ref), { note: "Try it on a phone." });
    expect(await work.get(a.ref)).toMatchObject({ step: "verify", agent: { name: "Kooti" } });
    // Verify sends back, or hands in; hand_over doesn't ship a whole task.
    expect(await code(gate.handOver(await work.get(a.ref), { note: "Fine." }))).toBe("bad_state");
    await gate.handOver(await work.get(a.ref), { note: "The legend overlaps on small phones.", back: true });
    expect(await work.get(a.ref)).toMatchObject({ step: "build", agent: { name: "Feeni" } });
    await gate.handOver(await work.get(a.ref), { note: "Fixed." });
    await gate.handedIn(a.ref);
    expect(await work.get(a.ref)).toMatchObject({ step: "ship", turnDue: false });
    // The log has each handoff.
    expect((await db.pool.query(`SELECT details->>'to' AS to FROM audit_event WHERE action = 'task.step' AND details->>'taskId' = $1 ORDER BY seq`, [a.id])).rows.map((r) => r.to)).toEqual(["brief", "design", "plan", "build", "verify", "build", "verify", "ship"]);
  });

  it("the brief may make it small: on to build; a path only at the brief; a note is needed", async () => {
    const { work, gate } = setup();
    const a = await work.create({ projectId: project, title: "Typo", agentId: duuni, queued: true });
    await gate.tick();
    expect(await code(gate.handOver(await work.get(a.ref), { note: "" }))).toBe("bad_input");
    await gate.handOver(await work.get(a.ref), { note: "One line in the README.", path: "small" });
    expect(await work.get(a.ref)).toMatchObject({ step: "build", path: "small", agent: { name: "Feeni" } });
    expect(await code(gate.handOver(await work.get(a.ref), { note: "x", path: "full" }))).toBe("bad_input");
  });

  it("at plan the lead splits it: parts in their own threads start with their owners; the last part in sends the whole to verify", async () => {
    const { work, gate } = setup();
    const a = await work.create({ projectId: project, title: "Fresh look", agentId: duuni, queued: true });
    await gate.tick();
    await gate.handOver(await work.get(a.ref), { note: "Design it." });
    await gate.handOver(await work.get(a.ref), { note: "v2." });
    expect(await code(gate.split(await work.get(a.ref), { parts: [{ title: "One" }] }))).toBe("bad_input");
    expect(await code(gate.split(await work.get(a.ref), { parts: [{ title: "One" }, { title: "Two", who: "Nobody" }] }))).toBe("bad_input");
    // A part without its test criteria is refused, in words the lead can act on.
    expect(await code(gate.split(await work.get(a.ref), { parts: [{ title: "One", story: "As a …" }, { title: "Two", story: "As a …" }] }))).toBe("bad_input");
    const got = await gate.split(await work.get(a.ref), { parts: [{ title: "The new look in the app", who: "Feeni", story: "As a sailor, I want the calm look, so that I read it fast.", tests: ["The map is the first thing on a phone"] }, { title: "Grey tile style", who: "Nuvi", goal: "Serve the greys.", tests: ["Tiles are grey at zoom 8"] }] });
    expect(got.parts).toEqual(["EAR-1.1", "EAR-1.2"]);
    const parent = await work.get(a.ref);
    expect(parent).toMatchObject({ state: "doing", step: "build", agent: null, turnDue: false });
    const p1 = await work.get("EAR-1.1");
    expect(p1.chatId).not.toBe(a.chatId);
    expect(p1).toMatchObject({ state: "todo", step: "build", turnDue: true, agent: { name: "Feeni" }, parent: { ref: "EAR-1" } });
    turns = [];
    await gate.tick();
    expect(turns.map((t) => `${t.agent} ${t.text.split("\n")[0]}`)).toEqual(["Feeni EAR-1.1 is yours at Build: The new look in the app", "Nuvi EAR-1.2 is yours at Build: Grey tile style"]);
    // A part's builder hands to verify; verify's hand_over ends the part.
    await gate.handOver(await work.get("EAR-1.1"), { note: "Try it." });
    expect(await work.get("EAR-1.1")).toMatchObject({ step: "verify", agent: { name: "Kooti" } });
    const done1 = await gate.handOver(await work.get("EAR-1.1"), { note: "Holds." });
    expect(done1.message).toContain("EAR-1 ships once");
    expect(await work.get("EAR-1.1")).toMatchObject({ state: "done", step: "ship" });
    expect(await work.get(a.ref)).toMatchObject({ step: "build", agent: null });
    await gate.handOver(await work.get("EAR-1.2"), { note: "Try it." });
    await gate.handOver(await work.get("EAR-1.2"), { note: "Holds." });
    expect(await work.get(a.ref)).toMatchObject({ step: "verify", agent: { name: "Kooti" }, turnDue: true, parts: [{ state: "done" }, { state: "done" }] });
    expect((await one(`SELECT body FROM ${s}.message WHERE chat_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`, [a.chatId])).body).toBe('EAR-1: Build → Verify, Kooti has it. "All 2 parts are in. Try the whole of it."');
  });

  it("a plan with parts from the picked design: the owner's OK makes them, each with its spec in its builder's turn", async () => {
    const { work, gate } = setup();
    const a = await work.create({ projectId: project, title: "Fresh look", agentId: duuni, queued: true });
    await gate.tick();
    await gate.handOver(await work.get(a.ref), { note: "Design it." });
    await gate.handOver(await work.get(a.ref), { note: "Painted world, v3." });
    expect(await work.get(a.ref)).toMatchObject({ step: "plan" });
    const parts = [
      { title: "Today screen", who: "Feeni", story: "As a hiker, I want today's light at a glance, so that I pick when to go.", design: "EAR-1-B1 screens 1–2", api: "GET /light/today exists; sunrise colour is missing", tests: ["Shows today's golden hour for my spot", "Reads in 2 seconds on a phone"] },
      { title: "360° world", story: "As a photographer, I want to look around the painted ridges, so that I frame the shot.", design: "EAR-1-B1 screen 3", tests: ["Swipe turns the view", "Ridges fade with distance"] },
    ];
    // A no makes nothing.
    await gate.onAnswer({ kind: "plan", taskRef: a.ref, payload: { steps: ["Split"], parts } } as never, "no");
    expect((await work.get(a.ref)).parts).toEqual([]);
    await gate.onAnswer({ kind: "plan", taskRef: a.ref, payload: { steps: ["Split"], parts } } as never, "yes");
    const whole = await work.get(a.ref);
    expect(whole).toMatchObject({ step: "build", agent: null, parts: [{ ref: "EAR-1.1", title: "Today screen" }, { ref: "EAR-1.2", title: "360° world" }] });
    expect(await work.get("EAR-1.1")).toMatchObject({ goal: parts[0]!.story, spec: { story: parts[0]!.story, design: "EAR-1-B1 screens 1–2", api: "GET /light/today exists; sunrise colour is missing", tests: parts[0]!.tests } });
    turns = [];
    await gate.tick();
    const first = turns.find((x) => x.text.startsWith("EAR-1.1 is yours"))!.text;
    expect(first).toContain("User story: As a hiker, I want today's light at a glance");
    expect(first).toContain("Test criteria:\n- Shows today's golden hour for my spot\n- Reads in 2 seconds on a phone");
    // At verify the tester is told to check them one by one.
    await gate.handOver(await work.get("EAR-1.1"), { note: "Try it." });
    expect(stepWords(await work.get("EAR-1.1"))).toMatch(/^Verify: check each of its test criteria/);
    // Asked again (an undo, a second OK): no second set.
    await gate.onAnswer({ kind: "plan", taskRef: a.ref, payload: { steps: ["Split"], parts } } as never, "yes");
    expect((await work.get(a.ref)).parts).toHaveLength(2);
  });

  it("the owner moves a task on the Pipeline: any step but Ship, its holder by role; a task with parts moves its open parts", async () => {
    const { work, gate } = setup();
    const a = await work.create({ projectId: project, title: "Legend", agentId: duuni, queued: true });
    expect(await code(gate.move(a.ref, "ship"))).toBe("bad_input");
    expect(await code(gate.move(a.ref, "later"))).toBe("bad_input");
    const got = await gate.move(a.ref, "design");
    expect(got).toEqual({ moved: [a.ref], left: [] });
    expect(await work.get(a.ref)).toMatchObject({ step: "design", agent: { name: "Nuvi" }, turnDue: true });
    expect((await one(`SELECT body FROM ${s}.message WHERE chat_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`, [a.chatId])).body).toBe('EAR-1: Brief → Design, Nuvi has it. "Moved by the owner."');
    // A task with parts: its open parts move together, between design, build and verify.
    const b = await work.create({ projectId: project, title: "Fresh look", agentId: duuni });
    await work.setState(b.ref, "doing", { actorType: "system" });
    await work.setStep(b.ref, "plan", { actorType: "system" }, { due: false });
    await gate.split(await work.get(b.ref), { parts: [{ title: "Today", story: "As a hiker …", tests: ["Golden hour shows"] }, { title: "World", story: "As a photographer …", tests: ["Swipe turns"] }] });
    expect(await code(gate.move(b.ref, "plan"))).toBe("bad_input");
    const parts = await gate.move(b.ref, "verify");
    expect(parts.moved).toEqual([`${b.ref}.1`, `${b.ref}.2`]);
    expect(await work.get(`${b.ref}.1`)).toMatchObject({ step: "verify", agent: { name: "Kooti" } });
    // A part on its own: design, build or verify; a run going now is never moved under its Weemuu.
    expect(await code(gate.move(`${b.ref}.2`, "brief"))).toBe("bad_input");
    await db.pool.query(`UPDATE ${s}.task SET state = 'doing' WHERE ref = $1`, [`${b.ref}.2`]);
    await db.pool.query(`INSERT INTO ${s}.run (agent_id, kind, status, task_id) SELECT agent_id, 'task', 'running', id FROM ${s}.task WHERE ref = $1`, [`${b.ref}.2`]);
    expect(await gate.move(b.ref, "build").catch((e: Error) => e.message)).toEqual({ moved: [`${b.ref}.1`], left: [{ ref: `${b.ref}.2`, why: `Kooti is working on ${b.ref}.2 now: move it when this turn ends.` }] });
  });

  it("add_part: a design follow-up while the parts are built, for the designer, with why in the thread; move by a Weemuu says who and why", async () => {
    const { work, gate } = setup();
    const b = await work.create({ projectId: project, title: "Fresh look", agentId: duuni });
    const lead = { agentId: duuni, name: "Duuni" };
    const follow = { title: "Sketches without the rarity line", story: "As a hiker, I see the light's name and time, so that I'm not promised a number we dropped.", design: "EAR-1-B1 r2-call, s1-stand", tests: ["No screen shows \"1 in N\""], why: "The owner dropped rarity." };
    expect(await code(gate.addPart(await work.get(b.ref), follow, lead))).toBe("bad_state");
    await work.setState(b.ref, "doing", { actorType: "system" });
    await work.setStep(b.ref, "plan", { actorType: "system" }, { due: false });
    await gate.split(await work.get(b.ref), { parts: [{ title: "Today", story: "As a hiker …", tests: ["Golden hour shows"] }, { title: "World", story: "As a photographer …", tests: ["Swipe turns"] }] });
    expect(await code(gate.addPart(await work.get(`${b.ref}.1`), { ...follow, why: "" }, lead))).toBe("bad_input");
    const got = await gate.addPart(await work.get(`${b.ref}.1`), follow, lead);
    expect(got).toEqual({ part: `${b.ref}.3`, message: `${b.ref}.3 is added at Design, Nuvi has it; it starts by itself.` });
    expect(await work.get(`${b.ref}.3`)).toMatchObject({ step: "design", state: "todo", turnDue: true, agent: { name: "Nuvi" }, spec: { tests: ['No screen shows "1 in N"'] } });
    expect((await one(`SELECT body FROM ${s}.message WHERE chat_id = $1 AND body LIKE $2`, [b.chatId, `${b.ref}.3:%`])).body).toBe(`${b.ref}.3: Sketches without the rarity line, Nuvi has it. Added by Duuni: The owner dropped rarity.`);
    const moved = await gate.move(`${b.ref}.1`, "verify", { ...lead, why: "Built with .2's endpoint." });
    expect(moved.moved).toEqual([`${b.ref}.1`]);
    const p1 = await work.get(`${b.ref}.1`);
    expect((await one(`SELECT body FROM ${s}.message WHERE chat_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`, [p1.chatId])).body).toContain('"Moved by Duuni: Built with .2\'s endpoint."');
  });

  it("a task waits for the one it waits for to be handed in", async () => {
    const { work, gate } = setup();
    const a = await work.create({ projectId: project, title: "Tiles", agentId: feeni });
    const b = await work.create({ projectId: project, title: "Legend", agentId: nuvi, queued: true, waitsFor: a.ref });
    await gate.tick();
    expect(await work.get(b.ref)).toMatchObject({ state: "todo", turnDue: true });
    await db.pool.query(`UPDATE ${s}.task SET state = 'review' WHERE id = $1`, [a.id]);
    await gate.tick();
    expect(await work.get(b.ref)).toMatchObject({ state: "doing", agent: { name: "Duuni" } });
  });

  it("a proposal's yes gives the task at once, saying where it came from", async () => {
    const { work, gate } = setup();
    const chat = (await one(`INSERT INTO ${s}.chat (title, kind) VALUES ('Coffee', 'coffee') RETURNING id`)).id!;
    await gate.onAnswer({ id: "00000000-0000-4000-8000-0000000000aa", kind: "proposal", chatId: chat, taskRef: null, payload: { title: "Fresh look", goal: "Calmer", projectId: project, agentId: nuvi } } as unknown as ItemView, "yes");
    expect(await work.get("EAR-1")).toMatchObject({ turnDue: true, cameFrom: { kind: "proposal", chatId: chat, itemId: "00000000-0000-4000-8000-0000000000aa" } });
    await gate.tick();
    expect(await work.get("EAR-1")).toMatchObject({ state: "doing", step: "brief", agent: { name: "Duuni" } });
  });
});

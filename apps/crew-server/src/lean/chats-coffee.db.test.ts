// The coffee chat as a kind of chat (docs/plans/coffee.md C3), over the one thread service with a
// faked runner: a coffee run is kind coffee on the coffee model with only propose_task and no
// built-ins; the one named answers, else the one who spoke least; a listener's face is a turn with
// no run; a second voice once a chat, which may pass; four exchanges, then it rests and the note
// step runs; Keep it?; @project joins as in any thread; it fades for the owner a day after its last
// word, a member never sees it, and the sweep takes the unkept after a week. A work thread's run
// never reads a coffee chat.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLive } from "../chat/live.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import type { RunResult, RunSpec } from "../runs/runner.ts";
import { leanSchema } from "../runs/schema.ts";
import { COFFEE_EXCHANGES, coffeeAddressee, createLeanChats, reactionTo, type LeanChats } from "./chats.ts";

const stream = (text: string) => `${JSON.stringify({ type: "result", subtype: "success", is_error: false, result: text, total_cost_usd: 0.0001 })}\n`;

async function until<T>(f: () => Promise<T | null | undefined | false>, ms = 4000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe("coffee turns, pure", () => {
  const ms = [
    { id: "d", name: "Duuni" },
    { id: "n", name: "Nuvi" },
    { id: "k", name: "Kooti" },
  ];
  it("the one named answers, else the one who spoke least, else the first", () => {
    expect(coffeeAddressee("Nuvi, what do you think?", ms, new Map())?.id).toBe("n");
    expect(coffeeAddressee("what about @kooti", ms, new Map())?.id).toBe("k");
    expect(coffeeAddressee("anyone?", ms, new Map([["d", 3], ["n", 1], ["k", 2]]))?.id).toBe("n");
    expect(coffeeAddressee("anyone?", ms, new Map())?.id).toBe("d");
    // A name inside a word isn't the name.
    expect(coffeeAddressee("Nuvinia was there", ms, new Map([["d", 0]]))?.id).toBe("d");
  });
  it("a listener's face: surprised at a !, a nod at a question, else happy", () => {
    expect(reactionTo("Clouds!")).toBe("surprised");
    expect(reactionTo("Which one?")).toBe("nod");
    expect(reactionTo("Clouds.")).toBe("happy");
  });
});

describe.skipIf(!testDatabaseUrl)("coffee chats (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let chats: LeanChats;
  let specs: RunSpec[];
  let answers: string[];
  let rested: string[];
  let dice: number;
  let duuni: string;
  let nuvi: string;
  let project: string;
  const logs = new Map<string, string>();

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    specs = [];
    answers = [];
    rested = [];
    dice = 0.99;
    logs.clear();
    const add = async (role: string, name: string) => (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage) VALUES ($1, $2, 'live') RETURNING id`, [role, name])).rows[0]!.id;
    duuni = await add("tech_lead", "Duuni");
    nuvi = await add("designer", "Nuvi");
    project = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name) VALUES ('earnest.io Weather') RETURNING id`)).rows[0]!.id;
    const runner = {
      start: async (spec: RunSpec) => {
        specs.push(spec);
        const runId = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.run (agent_id, kind, cwd, status, ended_at) VALUES ($1, $2, '/tmp', 'done', now()) RETURNING id`, [spec.agent.id, spec.kind])).rows[0]!.id;
        logs.set(runId, stream(answers.length ? answers.shift()! : `Reply ${specs.length}.`));
        const done: RunResult = { runId, status: "done", exitReason: "", costUsd: 0, costKnown: true, tokensIn: 1, tokensOut: 1, sessionId: null, signedOut: false };
        return { runId, done: Promise.resolve(done) };
      },
    };
    chats = createLeanChats({
      pool: db.pool,
      schema: s,
      runner,
      runs: { log: async (id, after = -1) => (after < 0 && logs.has(id) ? [{ seq: 0, chunk: logs.get(id)!, at: new Date() } as never] : []) },
      live: createLive(),
      timeoutMs: 10_000,
      tools: ["ask_agent", "ssh", "propose_task"],
      coffee: { model: "claude-haiku-5-5", tools: ["propose_task"], rested: (id) => void rested.push(id), random: () => dice },
    });
  });
  afterEach(() => db.drop());

  const settled = (id: string, n: number) => until(async () => {
    const t = await chats.thread(id);
    return !t.replying && t.messages.length >= n && t.messages;
  });

  it("a reply to a coffee line: a coffee thread with that line, run as kind coffee on the coffee model with only propose_task", async () => {
    const { thread } = await chats.startCoffee({ members: [nuvi], seed: { agentId: nuvi, text: "I finished Oldbox's library." } });
    expect(thread).toMatchObject({ kind: "coffee", title: "Coffee with Nuvi", kept: false, rested: false, task: null });
    answers = ["Thanks! The reds were the fun part. They read well on a phone in a dark room. ".repeat(6)];
    await chats.post(thread.id, { text: "Nice work, I like the reds." });
    const ms = await settled(thread.id, 3);
    expect(ms.map((m) => [m.author, m.agent?.name ?? null])).toEqual([
      ["agent", "Nuvi"],
      ["owner", null],
      ["agent", "Nuvi"],
    ]);
    expect(ms[2]!.text.length).toBeLessThanOrEqual(280);
    expect(specs).toHaveLength(1);
    const spec = specs[0]!;
    expect(spec).toMatchObject({ kind: "coffee", tools: ["propose_task"], agent: { model: "claude-haiku-5-5" }, chatId: thread.id });
    // Not plan mode: Claude Code's plan mode refuses every tool call, propose_task too (photon, 3 Dec).
    // Manual is safe here: no built-ins, and the allow list names propose_task only.
    expect(spec.mode).toBe("manual");
    expect(spec.agent.mode).toBe("manual");
    expect(spec.profile.args.slice(0, 3)).toEqual(["--restricted", "--tools", ""]);
    expect(spec.system).toMatch(/coffee break, not work/);
    expect(spec.system).not.toMatch(/ssh tool|ask_agent/);
    // The line replied to is in the first turn's context.
    expect(spec.prompt).toContain("I finished Oldbox's library.");
  });

  it("two at the machine: the one named answers; a listener's face is a turn with no run; a second voice once, which may pass", async () => {
    const { thread } = await chats.startCoffee({ members: [duuni, nuvi], seed: null });
    dice = 0; // the second voice comes
    answers = ["Clouds, every time.", "PASS"];
    await chats.post(thread.id, { text: "Nuvi, which layer would you keep?" });
    const ms = await settled(thread.id, 4);
    expect(ms.map((m) => [m.kind, m.agent?.name ?? null, m.kind === "reaction" || m.kind === "pass" ? m.text : null])).toEqual([
      ["text", null, null],
      ["reaction", "Duuni", "nod"],
      ["text", "Nuvi", null],
      ["pass", "Duuni", "passes, and sips"],
    ]);
    // The face cost no run; the reply and the second voice did.
    expect(specs.map((x) => x.agent.id)).toEqual([nuvi, duuni]);
    expect(specs[1]!.prompt).toMatch(/answer exactly PASS/);
    // Once a chat: the next line gets no second voice.
    await chats.post(thread.id, { text: "And you, Duuni?" });
    await settled(thread.id, 6);
    expect(specs).toHaveLength(3);
  });

  it("four exchanges, then it rests: a quiet note, the note step, no more faces; the owner may still write", async () => {
    const { thread } = await chats.startCoffee({ members: [duuni, nuvi], seed: null });
    for (let i = 0; i < COFFEE_EXCHANGES; i++) {
      await chats.post(thread.id, { text: `Line ${i}.` });
      await until(async () => !(await chats.thread(thread.id)).replying && specs.length > i);
    }
    const t = await until(async () => {
      const x = await chats.thread(thread.id);
      return x.thread.rested && x;
    });
    expect(t.messages.at(-1)).toMatchObject({ kind: "note", text: "That's the coffee for now. This chat fades tomorrow unless you keep it." });
    expect(rested).toEqual([thread.id]);
    const faces = t.messages.filter((m) => m.kind === "reaction").length;
    await chats.post(thread.id, { text: "One more thing." });
    const after = await settled(thread.id, t.messages.length + 2);
    expect(after.filter((m) => m.kind === "reaction")).toHaveLength(faces);
  });

  it("make it a task in @project: the thread joins the project, and its run is in it, with propose_task", async () => {
    const { thread } = await chats.startCoffee({ members: [duuni], seed: null });
    await chats.post(thread.id, { text: "Make this a task in @earnest.io Weather: a calm grey palette." });
    const ms = await settled(thread.id, 3);
    expect(ms.some((m) => m.kind === "note" && /now in earnest\.io Weather/.test(m.text))).toBe(true);
    expect(specs[0]).toMatchObject({ projectId: project, tools: ["propose_task"] });
  });

  it("Keep it?: a note keeps the chat and runs the note step; just chatting says so", async () => {
    const { thread } = await chats.startCoffee({ members: [duuni], seed: { agentId: duuni, text: "Quiet night." } });
    expect((await chats.keep(thread.id, "note")).thread.kept).toBe(true);
    expect(rested).toEqual([thread.id]);
    const other = (await chats.startCoffee({ members: [duuni], seed: null })).thread;
    await chats.keep(other.id, "chat");
    expect((await chats.thread(other.id)).messages.at(-1)).toMatchObject({ kind: "note", text: "Just chatting. It fades tomorrow." });
    await expect(chats.keep(other.id, "task")).rejects.toThrow(/bad_input/);
  });

  it("fades for the owner a day after its last word unless kept; a member never sees it; the sweep takes the unkept after a week", async () => {
    const a = (await chats.startCoffee({ members: [duuni], seed: { agentId: duuni, text: "Morning." } })).thread;
    const b = (await chats.startCoffee({ members: [duuni], seed: { agentId: duuni, text: "Morning." } })).thread;
    await chats.keep(b.id, "note");
    expect((await chats.list()).threads.filter((t) => t.kind === "coffee")).toHaveLength(2);
    // A member on the project, were the chat in one: never.
    await db.pool.query(`UPDATE ${s}.chat SET project_id = $1`, [project]);
    const member = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.member (role, name, email) VALUES ('member', 'Mia', 'mia@example.invalid') RETURNING id`)).rows[0]!.id;
    await db.pool.query(`INSERT INTO ${s}.project_person (project_id, member_id) VALUES ($1, $2)`, [project, member]).catch(() => undefined);
    expect((await chats.list({ role: "member", memberId: member })).threads.filter((t) => t.kind === "coffee")).toEqual([]);
    await db.pool.query(`UPDATE ${s}.chat SET last_activity_at = now() - interval '2 days'`);
    expect((await chats.list()).threads.filter((t) => t.kind === "coffee").map((t) => t.id)).toEqual([b.id]);
    await expect(chats.thread(a.id)).rejects.toThrow(/not_found/);
    await db.pool.query(`UPDATE ${s}.chat SET last_activity_at = now() - interval '8 days'`);
    expect(await chats.sweepCoffee()).toBe(1);
    expect((await db.pool.query(`SELECT id FROM ${s}.chat`)).rows.map((r) => r.id)).toEqual([b.id]);
  });

  it("a work thread's run never reads a coffee chat", async () => {
    const coffee = (await chats.startCoffee({ members: [duuni], seed: { agentId: duuni, text: "The owner loves clouds more than anything." } })).thread;
    await db.pool.query(`UPDATE ${s}.chat SET project_id = $1 WHERE id = $2`, [project, coffee.id]);
    const { thread } = await chats.create({ members: [duuni], projectId: project });
    await chats.post(thread.id, { text: "What's next for the weather app?" });
    await settled(thread.id, 2);
    const work = specs.find((x) => x.chatId === thread.id)!;
    expect(work.kind).toBe("chat");
    expect(`${work.prompt}\n${work.system ?? ""}`).not.toContain("loves clouds");
  });
});

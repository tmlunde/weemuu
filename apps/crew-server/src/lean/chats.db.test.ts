// Part 5, the one thread service against a real database and the real runner with a fake claude:
// a thread with context, the reply streamed and stored with its tool calls folded, the session
// resumed, the thread's mode, one stop line for signed out and the usage limit, read-only
// threads, the pane's sections, and ask_agent's child thread with its depth and loop limits.
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createLive, type LiveState } from "../chat/live.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { runner } from "../runs/runner.ts";
import { leanSchema } from "../runs/schema.ts";
import { RunError, runStore } from "../runs/store.ts";
import { ChatError, createLeanChats, resumeText, type LeanChats } from "./chats.ts";
import { createItems } from "./items.ts";
import { createWork } from "./work.ts";

const FAKE = String.raw`
const argv = process.argv.slice(2);
const out = (m) => process.stdout.write(JSON.stringify(m) + "\n");
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", () => {
  const sid = argv[argv.indexOf("--session-id") >= 0 ? argv.indexOf("--session-id") + 1 : argv.indexOf("--resume") + 1];
  out({ type: "system", subtype: "init", session_id: sid, model: "fake" });
  const said = input.trim().split("\n").pop();
  if (/LIMIT/.test(input)) return out({ type: "result", subtype: "success", is_error: true, result: "Claude AI usage limit reached|1764590400", session_id: sid });
  // Claude Code 2.1.333's order: "type" in the middle of the result (runs/stream-lines.testkit.ts).
  if (/REORDER/.test(input)) {
    out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "I'm not on" } } });
    out({ message: { content: [{ text: "I'm not on any of your servers.", type: "text" }] }, session_id: sid, type: "assistant" });
    process.stdout.write('{"duration_api_ms":3287,"stop_reason":"end_turn","session_id":"' + sid + '","total_cost_usd":0.027116,"permission_denials":[],"terminal_reason":"completed","is_error":false,"num_turns":1,"subtype":"success","result":"I\'m not on any of your servers.","type":"result","duration_ms":3375}\n');
    return;
  }
  if (/CRASH/.test(input)) { process.exitCode = 3; return; }
  if (/LONG/.test(input)) { setTimeout(() => undefined, 60000); return; }
  if (/SIGNOUT/.test(input)) { out({ type: "result", subtype: "success", is_error: true, result: "Invalid API key · Please run /login", session_id: sid }); process.exitCode = 1; return; }
  out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "Look" } } });
  out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "mcp__crew__ssh", input: { server: "photon02", command: "uptime" } }] } });
  const mode = argv[argv.indexOf("--permission-mode") + 1];
  const resumed = argv.includes("--resume") ? "resumed" : "fresh";
  setTimeout(() => out({ type: "result", subtype: "success", is_error: false, result: "Echo [" + mode + " " + resumed + "] " + said + (/the project Photon Scan/.test(input) ? " +project" : "") + (/Said earlier/.test(input) ? " +earlier" : ""), total_cost_usd: 0.001, session_id: sid }), /SLOW/.test(input) ? 400 : 10);
});
`;

let dir: string;
let bin: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "chats-test-"));
  bin = join(dir, "claude");
  await writeFile(`${bin}.js`, FAKE);
  await writeFile(bin, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} "$0.js" "$@"\n`);
  await chmod(bin, 0o755);
});
afterAll(() => rm(dir, { recursive: true, force: true }));

async function until<T>(f: () => Promise<T | null | undefined | false>, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 30));
  }
}
const code = async (p: Promise<unknown>) => p.then(() => "none", (e: unknown) => (e instanceof ChatError ? e.code : String(e)));

describe.skipIf(!testDatabaseUrl)("chats (lean)", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let chats: LeanChats;
  let olli: string;
  let duuni: string;
  let kooti: string;
  let project: string;
  let signedOut = 0;
  const live = createLive();

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    const store = await runStore(db.pool, s);
    signedOut = 0;
    const r = runner({ store, paused: async () => false, onSignedOut: () => void signedOut++, authRefused: /Invalid API key|Please run \/login/, bin, defaultModel: "fake", crewUrl: "http://127.0.0.1:1", mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: dir });
    const add = async (role: string, name: string, mode = "manual") => (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.agent (role, name, stage, mode) VALUES ($1, $2, 'live', $3) RETURNING id`, [role, name, mode])).rows[0]!.id;
    duuni = await add("tech_lead", "Duuni", "plan");
    olli = await add("ops", "Olli", "accept_edits");
    kooti = await add("tester", "Kooti");
    project = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.project (name, about) VALUES ('Photon Scan', 'scans') RETURNING id`)).rows[0]!.id;
    chats = createLeanChats({ pool: db.pool, schema: s, runner: r, runs: store, live, timeoutMs: 10_000, askTimeoutMs: 5_000, tools: ["ask_agent"] });
  });
  afterEach(() => db.drop());

  const replyIn = async (id: string, n: number) => until(async () => {
    const t = await chats.thread(id);
    return !t.replying && t.messages.length >= n && t.messages;
  });

  it("starts a thread with context, names it from the first message, and answers in the agent's mode with the context once", async () => {
    const states: LiveState[] = [];
    const { thread } = await chats.create({ members: [olli, duuni], projectId: project, task: "PHO-41" });
    expect(thread).toMatchObject({ title: "New conversation", project: { id: project, name: "Photon Scan" }, task: "PHO-41", members: [{ name: "Olli", role: "Ops" }, { name: "Duuni", role: "Tech Lead" }] });
    const off = live.subscribe(chats.liveKey(thread.id), (x) => states.push(x));
    await chats.post(thread.id, { text: "map.photon.example gives 502" });
    expect(await code(chats.post(thread.id, { text: "again" }))).toBe("replying");
    const ms = await replyIn(thread.id, 2);
    off?.();
    expect(ms.map((m) => [m.author, m.agent?.name ?? null, m.text])).toEqual([
      ["owner", null, "map.photon.example gives 502"],
      ["agent", "Olli", "Echo [auto fresh] You: map.photon.example gives 502 +project"],
    ]);
    expect(ms[1]!.tools).toMatchObject({ calls: 1, what: "Looked at photon02", items: [{ t: "step", tool: "ssh", arg: "photon02, uptime" }] });
    // It streamed: thinking, the text, what it was doing, then the end.
    expect(states.some((x) => x.text === "Look")).toBe(true);
    expect(states.some((x) => x.doing === "looking at photon02")).toBe(true);
    // The steps stream too, the same ones the stored reply keeps.
    expect(states.some((x) => (x.trail as { tool?: string }[] | undefined)?.some((i) => i.tool === "ssh"))).toBe(true);
    const t = await chats.thread(thread.id);
    expect(t.thread).toMatchObject({ title: "map.photon.example gives 502", mode: null, agentMode: "accept_edits", readOnly: false });
    // The second turn resumes the session, without the context again; Duuni is named, in the thread's mode.
    await chats.patch(thread.id, { mode: "auto", title: "502 on map" });
    await chats.post(thread.id, { text: "Duuni, what changed?" });
    const more = await replyIn(thread.id, 4);
    expect(more[3]).toMatchObject({ agent: { name: "Duuni" }, text: "Echo [auto fresh] You: Duuni, what changed? +project +earlier" });
    await chats.post(thread.id, { text: "And Olli?" });
    expect((await replyIn(thread.id, 6))[5]!.text).toBe("Echo [auto resumed] You: And Olli?");
    expect((await chats.thread(thread.id)).thread.title).toBe("502 on map");
  });

  it("a thread with no project joins the first project @-mentioned in it, says so, and its Weemuu reads it from then", async () => {
    await db.pool.query(`INSERT INTO ${s}.project (name) VALUES ('Photon Scan 2')`);
    const { thread } = await chats.create({ members: [duuni] });
    await chats.post(thread.id, { text: "can you check if the api is in @Photon Scan, not @Photon Scan 2" });
    const ms = await replyIn(thread.id, 3);
    expect(ms.map((m) => [m.author, m.kind, m.text.slice(0, 40)])).toContainEqual(["weemuu", "note", "This conversation is now in Photon Scan,"]);
    // The turn read the project, as a project thread's does.
    expect(ms.find((m) => m.author === "agent")!.text).toContain("+project");
    expect((await chats.thread(thread.id)).thread.project).toMatchObject({ id: project, name: "Photon Scan" });
    // Once it has a project, a mention changes nothing.
    await chats.post(thread.id, { text: "and @Photon Scan 2?" });
    await replyIn(thread.id, 5);
    expect((await chats.thread(thread.id)).thread.project).toMatchObject({ id: project });
  });

  it("a project's thread reads every repo it has: the first as its folder, the rest added; each turn says which and where", async () => {
    const store = await runStore(db.pool, s);
    const r = runner({ store, paused: async () => false, onSignedOut: () => undefined, authRefused: /x^/, bin, defaultModel: "fake", crewUrl: "http://127.0.0.1:1", mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: dir });
    const specs: { prompt: string; cwd: string; args: readonly string[] }[] = [];
    const a = await mkdtemp(join(dir, "forest-")), b = await mkdtemp(join(dir, "light-"));
    const reading = createLeanChats({
      pool: db.pool, schema: s, live, timeoutMs: 10_000, tools: [], runs: store,
      runner: { start: (spec) => (specs.push({ prompt: spec.prompt, cwd: spec.cwd, args: spec.profile.args }), r.start(spec)) },
      cwdFor: async () => ({ repos: [{ repo: "example-org/forest-api", dir: a }, { repo: "example-org/lumen-api", dir: b }, { repo: "example-org/solar-api", dir: null }], why: "Weemuu couldn't copy example-org/solar-api." }),
    });
    const { thread } = await reading.create({ members: [duuni], projectId: project });
    await reading.post(thread.id, { text: "is the forest API in here?" });
    await until(async () => specs.length === 1 && !(await reading.thread(thread.id)).replying);
    expect(specs[0]!.cwd).toBe(a);
    expect(specs[0]!.args.join(" ")).toContain(`--tools Read,Glob,Grep --add-dir ${b}`);
    expect(specs[0]!.prompt).toContain(`- example-org/forest-api: ${a}\n- example-org/lumen-api: ${b}\n- example-org/solar-api: not readable here\nWeemuu couldn't copy example-org/solar-api.`);
    expect(specs[0]!.prompt).toMatch(/is the forest API in here\?$/);
  });

  it("a thread with its own work folder: the run works there with its profile and the shell rule; the read copies are beside it; a failed folder falls back to reading (acts.md 1)", async () => {
    const store = await runStore(db.pool, s);
    const r = runner({ store, paused: async () => false, onSignedOut: () => undefined, authRefused: /x^/, bin, defaultModel: "fake", crewUrl: "http://127.0.0.1:1", mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: dir });
    const specs: { prompt: string; cwd: string; args: readonly string[]; system: string }[] = [];
    const own = await mkdtemp(join(dir, "chat-")), a = await mkdtemp(join(dir, "forest-"));
    let fail = false;
    const asked: { id: string; projectId: string | null; agentId: string }[] = [];
    const working = createLeanChats({
      pool: db.pool, schema: s, live, timeoutMs: 10_000, tools: [], runs: store,
      runner: { start: (spec) => (specs.push({ prompt: spec.prompt, cwd: spec.cwd, args: spec.profile.args, system: spec.system ?? "" }), r.start(spec)) },
      cwdFor: async () => ({ repos: [{ repo: "example-org/forest-api", dir: a }], why: null }),
      chatWork: async (c, agentId) => {
        asked.push({ ...c, agentId });
        if (fail) throw new Error("no folder");
        return { cwd: own, files: { repos: [{ repo: "example-org/forest-api", dir: a }], why: null }, profile: { args: ["--restricted", "--tools", "Bash,Read,Edit,Write,Glob,Grep"] } };
      },
    });
    const { thread } = await working.create({ members: [duuni], projectId: project });
    await working.post(thread.id, { text: "make the test branch" });
    await until(async () => specs.length === 1 && !(await working.thread(thread.id)).replying);
    expect(asked).toEqual([{ id: thread.id, projectId: project, agentId: duuni }]);
    expect(specs[0]!.cwd).toBe(own);
    expect(specs[0]!.args).toEqual(["--restricted", "--tools", "Bash,Read,Edit,Write,Glob,Grep"]);
    expect(specs[0]!.system).toMatch(/You have a shell/);
    expect(specs[0]!.prompt).toContain(`read only, beside your folder:\n- example-org/forest-api: ${a}`);
    fail = true;
    await working.post(thread.id, { text: "and now?" });
    await until(async () => specs.length === 2 && !(await working.thread(thread.id)).replying);
    expect(specs[1]!.cwd).toBe(a);
    expect(specs[1]!.args.join(" ")).toContain("--tools Read,Glob,Grep");
    expect(specs[1]!.system).not.toMatch(/You have a shell/);
  });

  it("an e-mail address or a longer name is never a project mention", async () => {
    const { thread } = await chats.create({ members: [duuni] });
    await chats.post(thread.id, { text: "mail me at t@Photon Scan or @Photon Scans" });
    await replyIn(thread.id, 2);
    expect((await chats.thread(thread.id)).thread.project).toBeNull();
  });

  it("@Duuni at the start makes Duuni answer; to host lets the thread's first Weemuu answer instead", async () => {
    const { thread } = await chats.create({ members: [olli, duuni] });
    await chats.post(thread.id, { text: "@Duuni what changed?" });
    expect((await replyIn(thread.id, 2))[1]).toMatchObject({ agent: { name: "Duuni" } });
    await chats.post(thread.id, { text: "@Duuni and now?", to: "host" });
    expect((await replyIn(thread.id, 4))[3]).toMatchObject({ agent: { name: "Olli" } });
  });

  it("everyone named answers, and a Weemuu that names another hands the word on: at most twice each, then it's the owner's turn", async () => {
    const { thread } = await chats.create({ members: [olli, duuni] });
    // The fake echoes the last line it hears, so each answer names the other: they go back and forth.
    await chats.post(thread.id, { text: "@Duuni @Olli plan this" });
    const all = await until(async () => {
      const t = await chats.thread(thread.id);
      return !t.replying && t.messages.some((m) => m.kind === "note") && t.messages;
    });
    expect(all.map((m) => m.agent?.name ?? m.kind)).toEqual(["text", "Duuni", "Olli", "Duuni", "Olli", "note"]);
    expect(all.at(-1)!.text).toBe("Duuni and Olli stopped here: your turn.");
    // Olli first hears the owner and Duuni, as lines since Olli last spoke.
    expect(all[2]!.text).toContain("Duuni: Echo");
    // A message naming no one: one answer, no discussion.
    await chats.post(thread.id, { text: "thanks" });
    const after = await replyIn(thread.id, 8);
    expect(after.slice(6).map((m) => m.agent?.name ?? m.kind)).toEqual(["text", "Olli"]);
  });

  it("writing while they discuss ends the discussion after the answer being written", async () => {
    const { thread } = await chats.create({ members: [olli, duuni] });
    await chats.post(thread.id, { text: "@Duuni @Olli SLOW plan this" });
    await expect(chats.post(thread.id, { text: "wait" })).rejects.toMatchObject({ code: "replying" });
    await new Promise((r) => setTimeout(r, 1500));
    const t = await replyIn(thread.id, 2);
    expect(t.map((m) => m.agent?.name ?? m.kind)).toEqual(["text", "Duuni"]);
    await chats.post(thread.id, { text: "now Olli" });
    expect((await replyIn(thread.id, 4)).map((m) => m.agent?.name ?? m.kind)).toEqual(["text", "Duuni", "text", "Olli"]);
  });

  it("starts Olli fresh, with the whole context, when the sandbox switched since its session, and says so quietly once", async () => {
    let boxed = true;
    const store = await runStore(db.pool, s);
    const r = runner({ store, paused: async () => false, onSignedOut: () => undefined, authRefused: /x^/, bin, defaultModel: "fake", crewUrl: "http://127.0.0.1:1", mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: dir, sandboxed: async () => boxed });
    const switched = createLeanChats({ pool: db.pool, schema: s, runner: r, runs: store, live, timeoutMs: 10_000, tools: [] });
    const { thread } = await switched.create({ members: [olli], text: "check the disk" });
    const once = async (n: number) => until(async () => {
      const t = await switched.thread(thread.id);
      return !t.replying && t.messages.length >= n && t.messages;
    });
    await once(2);
    boxed = false;
    await switched.post(thread.id, { text: "and the logs" });
    const ms = await once(5);
    expect(ms.slice(2).map((m) => [m.author, m.kind, m.text])).toEqual([
      ["owner", "text", "and the logs"],
      ["weemuu", "note", "Olli started fresh (sandbox switched)"],
      ["agent", "text", "Echo [auto fresh] You: and the logs +earlier"],
    ]);
    // Its new session is the thread's now: the next turn resumes it, with no second note.
    await switched.post(thread.id, { text: "thanks" });
    const after = await once(7);
    expect(after.slice(5).map((m) => [m.kind, m.text])).toEqual([["text", "thanks"], ["text", "Echo [auto resumed] You: thanks"]]);
  });

  it("stores the reply of a run whose result has \"type\" mid-line, and the live view gives way to it: each thing once", async () => {
    const { thread } = await chats.create({ members: [olli], text: "REORDER are you on my servers?" });
    const ms = await replyIn(thread.id, 2);
    expect(ms.map((m) => [m.author, m.kind, m.text])).toEqual([
      ["owner", "text", "REORDER are you on my servers?"],
      ["agent", "text", "I'm not on any of your servers."],
    ]);
    const run = (await db.pool.query<{ status: string; cost_usd: string | null }>(`SELECT status, cost_usd FROM ${s}.run WHERE chat_id = $1`, [thread.id])).rows[0];
    expect(run).toMatchObject({ status: "done" });
    // Nothing live is left beside the stored reply: no pencil or ink copy of it.
    expect(live.get(chats.liveKey(thread.id))).toBeNull();
  });

  it("stores a reply without its voice tags, and keeps how it is said beside it for sound in chat", async () => {
    const { thread } = await chats.create({ members: [olli], text: "It ⟪^works⟫. ⟪ask⟫Ship it?" });
    const ms = await replyIn(thread.id, 2);
    const reply = ms.find((m) => m.author === "agent")!;
    expect(reply.text).not.toContain("⟪");
    expect(reply.text).toMatch(/It works\. Ship it\?$/);
    expect(reply.voice?.at(-1)).toEqual({ text: "Ship it?", mood: "ask", stress: [] });
    expect(reply.voice?.some((v) => v.stress.includes("works"))).toBe(true);
    // The owner's own line is never said, so it keeps no voice.
    expect(ms[0]!.voice).toBeUndefined();
  });

  it("a task turn Weemuu can't give is never a chat turn without the task's tools: a line in the thread and one card", async () => {
    const store = await runStore(db.pool, s);
    const r = runner({ store, paused: async () => false, onSignedOut: () => undefined, authRefused: /x^/, bin, defaultModel: "fake", crewUrl: "http://127.0.0.1:1", mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: dir });
    const items = createItems({ pool: db.pool, schema: s });
    const refusing = createLeanChats({ pool: db.pool, schema: s, runner: r, runs: store, live, timeoutMs: 10_000, tools: [], items, runFor: async () => { throw new Error("Weemuu couldn't get EAR-1.2's folder ready: Weemuu couldn't read the shared clone: fatal: Needed a single revision"); } });
    const { thread } = await refusing.create({ members: [kooti], task: "EAR-1.2", projectId: project });
    const before = (await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.run`)).rows[0].n;
    const notes = async () => (await refusing.thread(thread.id)).messages.filter((m) => m.kind === "note").length;
    await refusing.turn(thread.id, kooti, "Your turn at verify.");
    await until(async () => (await notes()) === 1 && !(await refusing.thread(thread.id)).replying);
    await refusing.turn(thread.id, kooti, "Your turn again.");
    await until(async () => (await notes()) === 2 && !(await refusing.thread(thread.id)).replying);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.run`)).rows[0].n).toBe(before);
    expect((await refusing.thread(thread.id)).messages.filter((m) => m.kind === "note").map((m) => m.text)).toEqual(Array(2).fill("Kooti can't work on EAR-1.2 yet: its repo has no commits yet, so there is nothing to copy into its folder. Add a first commit (such as a README) on GitHub."));
    const cards = await items.ofChat(thread.id);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ kind: "question", taskRef: "EAR-1.2", title: "Kooti can't work on EAR-1.2: its repo has no commits yet, so there is nothing to copy into its folder. Add a first commit (such as a README) on GitHub.", payload: { options: ["Try again", "Leave it for now"], refused: true } });
  });

  it("a task turn refused on an empty repo that Weemuu puts right says nothing and asks no one: the turn comes again", async () => {
    const store = await runStore(db.pool, s);
    const r = runner({ store, paused: async () => false, onSignedOut: () => undefined, authRefused: /x^/, bin, defaultModel: "fake", crewUrl: "http://127.0.0.1:1", mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: dir });
    const items = createItems({ pool: db.pool, schema: s });
    const healed: string[] = [];
    const healing = createLeanChats({ pool: db.pool, schema: s, runner: r, runs: store, live, timeoutMs: 10_000, tools: [], items, heal: async (ref) => (healed.push(ref), true), runFor: async () => { throw new Error("Weemuu couldn't read the shared clone: fatal: Needed a single revision"); } });
    const { thread } = await healing.create({ members: [kooti], task: "EAR-1.3", projectId: project });
    await healing.turn(thread.id, kooti, "Your turn.");
    await until(async () => healed.length === 1 && !(await healing.thread(thread.id)).replying);
    expect(healed).toEqual(["EAR-1.3"]);
    expect((await healing.thread(thread.id)).messages.filter((m) => m.kind === "note")).toEqual([]);
    expect(await items.ofChat(thread.id)).toEqual([]);
  });

  it("a Weemuu whose run failed waits for the owner in Needs you: one question, whose answer resumes it", async () => {
    const store = await runStore(db.pool, s);
    const r = runner({ store, paused: async () => false, onSignedOut: () => undefined, authRefused: /x^/, bin, defaultModel: "fake", crewUrl: "http://127.0.0.1:1", mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: dir });
    const items = createItems({ pool: db.pool, schema: s });
    const told = createLeanChats({ pool: db.pool, schema: s, runner: r, runs: store, live, timeoutMs: 10_000, tools: [], items });
    const { thread } = await told.create({ members: [duuni], projectId: project, text: "CRASH please" });
    await until(async () => (await told.thread(thread.id)).messages.some((m) => m.kind === "stop"));
    await until(async () => (await items.ofChat(thread.id)).length === 1);
    const [q] = await items.ofChat(thread.id);
    expect(q).toMatchObject({ kind: "question", state: "open", title: 'Duuni stopped on "CRASH please": its run failed. What should Duuni try?', payload: { options: ["Go on as you were", "Stop and tell me where you are"], recommended: 0, stopped: "failed" } });
    // A second stop while it waits adds no second question.
    await told.post(thread.id, { text: "CRASH again" });
    await until(async () => (await told.thread(thread.id)).messages.filter((m) => m.kind === "stop").length === 2);
    expect(await items.ofChat(thread.id)).toHaveLength(1);
  });

  it("a task run cut off by its time limit goes on by itself twice in a row, then asks the owner (15 Dec)", async () => {
    const store = await runStore(db.pool, s);
    const r = runner({ store, paused: async () => false, onSignedOut: () => undefined, authRefused: /x^/, bin, defaultModel: "fake", crewUrl: "http://127.0.0.1:1", mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: dir });
    const items = createItems({ pool: db.pool, schema: s });
    const short = createLeanChats({ pool: db.pool, schema: s, runner: r, runs: store, live, timeoutMs: 400, tools: [], items });
    const { thread } = await short.create({ members: [duuni], task: "PHO-50", projectId: project });
    await db.pool.query(`INSERT INTO ${s}.task (ref, project_id, n, title, state, agent_id, chat_id) VALUES ('PHO-50', $1, 50, 'A long one', 'doing', $2, $3)`, [project, duuni, thread.id]);
    const due = async () => (await db.pool.query<{ turn_due: boolean }>(`SELECT turn_due FROM ${s}.task WHERE ref = 'PHO-50'`)).rows[0]!.turn_due;
    const notes = async () => (await short.thread(thread.id)).messages.filter((m) => m.kind === "note").map((m) => m.text);
    for (const n of [1, 2]) {
      await short.turn(thread.id, duuni, "LONG work");
      await until(async () => (await notes()).length === n && !(await short.thread(thread.id)).replying);
      expect((await notes()).at(-1)).toBe(`Duuni ran past its time limit, so Weemuu sent it on by itself (${n} of 2).`);
      expect(await due()).toBe(true);
      expect(await items.ofChat(thread.id)).toEqual([]);
      await db.pool.query(`UPDATE ${s}.task SET turn_due = false WHERE ref = 'PHO-50'`);
    }
    // The third in a row: the stop line and the card, as before; nothing owed.
    await short.turn(thread.id, duuni, "LONG work");
    await until(async () => (await items.ofChat(thread.id)).length === 1);
    expect((await short.thread(thread.id)).messages.filter((m) => m.kind === "stop")).toHaveLength(1);
    expect(await due()).toBe(false);
    // A crash isn't a cut-off: it asks at once, whatever came before.
    const other = await short.create({ members: [duuni], task: "PHO-51", projectId: project });
    await db.pool.query(`INSERT INTO ${s}.task (ref, project_id, n, title, state, agent_id, chat_id) VALUES ('PHO-51', $1, 51, 'Crashes', 'doing', $2, $3)`, [project, duuni, other.thread.id]);
    await short.turn(other.thread.id, duuni, "CRASH now");
    await until(async () => (await items.ofChat(other.thread.id)).length === 1);
  });

  it("a stop line is the thread's only word on the stop: nothing stays live beside it", async () => {
    const { thread } = await chats.create({ members: [duuni], projectId: project, text: "LIMIT now" });
    const ms = await replyIn(thread.id, 2);
    expect(ms.filter((m) => m.kind === "stop")).toHaveLength(1);
    expect(live.get(chats.liveKey(thread.id))).toBeNull();
  });

  it("shows a stop's code as its sentence, never the code: the team's sign-in", async () => {
    const { thread } = await chats.create({ members: [olli] });
    await db.pool.query(`INSERT INTO ${s}.message (chat_id, author, kind, body) VALUES ($1, 'weemuu', 'stop', 'team_signed_out')`, [thread.id]);
    const t = await chats.thread(thread.id);
    expect(t.messages.at(-1)).toMatchObject({ kind: "stop", stop: "team_signed_out", text: "The team's own Claude sign-in has run out, so no Weemuu can answer. Sign in for the team, then send your message again." });
    expect((await chats.list()).threads.find((x) => x.id === thread.id)!.last!.text).toBe("The team's own Claude sign-in has run out, so no Weemuu can answer. Sign in for the team, then send your message again.");
    // The code is only the stop's kind: no field the page shows holds it.
    expect(JSON.stringify(t.messages.at(-1))).not.toMatch(/"text":"team_signed_out"/);
  });

  it("shows a missing Claude Code as its sentence, naming the user: the team's", async () => {
    const named = createLeanChats({ pool: db.pool, schema: s, runner: null, runs: null, live, timeoutMs: 10_000, tools: [], claudeUsers: { server: "deploy", team: "weemuu-agent" } });
    const { thread } = await chats.create({ members: [olli] });
    await db.pool.query(`INSERT INTO ${s}.message (chat_id, author, kind, body) VALUES ($1, 'weemuu', 'stop', 'team_not_installed')`, [thread.id]);
    const words = "Claude Code isn't installed for weemuu-agent. Set it up in Setup → Claude.";
    expect((await named.thread(thread.id)).messages.at(-1)).toMatchObject({ kind: "stop", stop: "team_not_installed", text: words });
    expect((await named.list()).threads.find((x) => x.id === thread.id)!.last!.text).toBe(words);
  });

  it("says a signed-out Claude and the usage limit as one stop line, the same words in every thread", async () => {
    const a = (await chats.create({ members: [olli], text: "SIGNOUT please" })).thread;
    const b = (await chats.create({ members: [duuni], projectId: project, text: "LIMIT now" })).thread;
    const ma = await replyIn(a.id, 2);
    const mb = await replyIn(b.id, 2);
    expect(ma[1]).toMatchObject({ author: "weemuu", kind: "stop", stop: "signed_out" });
    expect(mb[1]).toMatchObject({ author: "weemuu", kind: "stop", stop: "usage_limit" });
    expect(ma[1]!.text).toMatch(/signed out/);
    expect(signedOut).toBe(1);
    // The pane shows the stop's words as the last line.
    expect((await chats.list()).threads.find((t) => t.id === b.id)!.last).toMatchObject({ who: "Weemuu", text: expect.stringMatching(/usage limit/) });
  });

  it("a shipped task's closed thread stays open to the owner, and their words there become a fix, with no reply", async () => {
    await db.pool.query(`INSERT INTO ${s}.task (ref, project_id, n, title, state, created_by, ended_at) VALUES ('PHO-42', $1, 42, 'Shipped', 'done', 'owner', now()), ('PHO-43', $1, 43, 'Dropped', 'dropped', 'owner', now())`, [project]);
    const asked: [string, string][] = [];
    const store = await runStore(db.pool, s);
    const r = runner({ store, paused: async () => false, onSignedOut: () => undefined, authRefused: /x^/, bin, defaultModel: "fake", crewUrl: "http://127.0.0.1:1", mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: dir });
    const fixing = createLeanChats({ pool: db.pool, schema: s, runner: r, runs: store, live, timeoutMs: 10_000, tools: [], fix: async (ref, words) => (asked.push([ref, words]), { part: `${ref}.1` }) });
    const shipped = (await fixing.create({ members: [olli], task: "PHO-42", projectId: project })).thread;
    const dropped = (await fixing.create({ members: [olli], task: "PHO-43", projectId: project })).thread;
    await fixing.closeTask("PHO-42");
    await fixing.closeTask("PHO-43");
    expect((await fixing.thread(shipped.id)).thread).toMatchObject({ closed: true, readOnly: false });
    expect((await fixing.thread(dropped.id)).thread).toMatchObject({ closed: true, readOnly: true });
    const runsBefore = (await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.run`)).rows[0].n;
    const sent = await fixing.post(shipped.id, { text: "The strip is too thin on my phone." });
    expect(sent.message).toMatchObject({ author: "owner", text: "The strip is too thin on my phone." });
    expect(asked).toEqual([["PHO-42", "The strip is too thin on my phone."]]);
    const said = (await fixing.thread(shipped.id)).messages.map((m) => [m.author, m.text]);
    expect(said.slice(-2)).toEqual([["owner", "The strip is too thin on my phone."], ["weemuu", expect.stringMatching(/^PHO-42\.1 is a fix from what you said/)]]);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.run`)).rows[0].n).toBe(runsBefore);
    // Without the fix (or when it says no), a closed thread is read-only, as before.
    expect(await code(chats.post(shipped.id, { text: "hi" }))).toBe("read_only");
    const refusing = createLeanChats({ pool: db.pool, schema: s, runner: r, runs: store, live, timeoutMs: 10_000, tools: [], fix: async () => null });
    expect(await code(refusing.post(dropped.id, { text: "hi" }))).toBe("read_only");
  });

  it("lists threads for the pane: needs you from a waiting item, unread replies, closed task threads read-only", async () => {
    const a = (await chats.create({ members: [olli], task: "PHO-41", projectId: project })).thread;
    const b = (await chats.create({ members: [kooti], task: "PHO-41" })).thread;
    const c = (await chats.create({ members: [duuni] })).thread;
    await chats.patch(c.id, { pinned: true });
    await db.pool.query(`INSERT INTO ${s}.item (kind, chat_id, title) VALUES ('access', $1, 'Wants to change photon02 · Allow?')`, [a.id]);
    const l = await chats.list();
    expect(l.threads.find((t) => t.id === a.id)!.needsYou).toBe("Wants to change photon02 · Allow?");
    expect(l.threads.find((t) => t.id === b.id)!.project).toEqual({ id: project, name: "Photon Scan" });
    expect(l.threads.find((t) => t.id === c.id)!.pinned).toBe(true);
    expect(l.tasks).toEqual([{ ref: "PHO-41", projectId: project, threads: 2, done: false }]);
    expect(l.leadId).toBe(duuni);
    expect((await chats.thread(a.id)).siblings.map((x) => x.id)).toEqual([b.id]);
    expect(await chats.closeTask("PHO-41")).toBe(2);
    expect((await chats.thread(a.id)).thread).toMatchObject({ closed: true, readOnly: true });
    expect(await code(chats.post(a.id, { text: "hi" }))).toBe("read_only");
    expect((await chats.list()).tasks[0]!.done).toBe(true);
    expect(await code(chats.create({ members: [] }))).toBe("bad_input");
    expect(await code(chats.create({ members: [olli], task: "pho-1" }))).toBe("bad_input");
    expect(await code(chats.thread("nope"))).toBe("not_found");
  });

  it("ask_agent: a child thread, the answer as the result, an ask card above; two levels deep, no loops", async () => {
    const top = (await chats.create({ members: [olli], projectId: project, task: "PHO-41" })).thread;
    const run = async (agentId: string, chatId: string) => (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.run (agent_id, kind, chat_id) VALUES ($1, 'chat', $2) RETURNING id`, [agentId, chatId])).rows[0]!.id;
    const got = await chats.ask({ runId: await run(olli, top.id), agentId: olli }, { name: "duuni", question: "Was PG_POOL_SIZE renamed?" });
    expect(got.answer).toBe("Echo [plan fresh] Olli: Was PG_POOL_SIZE renamed? +project");
    const card = (await chats.thread(top.id)).messages.find((m) => m.kind === "ask")!;
    expect(card.ask).toMatchObject({ chatId: got.chatId, from: { name: "Olli" }, to: { name: "Duuni" }, status: "answered", messages: 2 });
    const child = await chats.thread(got.chatId);
    expect(child.thread).toMatchObject({ readOnly: true, peer: { from: { name: "Olli" }, to: { name: "Duuni" } }, parent: { id: top.id }, task: "PHO-41" });
    expect(await code(chats.post(got.chatId, { text: "me too" }))).toBe("read_only");
    // From the child (level 1) Duuni may ask Kooti (level 2), but never back to Olli.
    const r1 = await run(duuni, got.chatId);
    expect(await code(chats.ask({ runId: r1, agentId: duuni }, { name: "Olli", question: "?" }))).toBe("loop");
    expect(await code(chats.ask({ runId: r1, agentId: duuni }, { name: "Duuni", question: "?" }))).toBe("loop");
    const deeper = await chats.ask({ runId: r1, agentId: duuni }, { name: "Kooti", question: "Does it boot?" });
    // Level 2 is the floor: from there no one is asked.
    expect(await code(chats.ask({ runId: await run(kooti, deeper.chatId), agentId: kooti }, { name: "Duuni", question: "?" }))).toBe("too_deep");
    expect(await code(chats.ask({ runId: await run(olli, top.id), agentId: olli }, { name: "Nobody", question: "?" }))).toBe("not_found");
    const noChat = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.run (agent_id, kind) VALUES ($1, 'task') RETURNING id`, [olli])).rows[0]!.id;
    expect(await code(chats.ask({ runId: noChat, agentId: olli }, { name: "Duuni", question: "?" }))).toBe("no_thread");
    // The pane lists Weemuu↔Weemuu threads with who asked whom.
    expect((await chats.list()).threads.filter((t) => t.peer).map((t) => `${t.peer!.from.name}→${t.peer!.to.name}`).sort()).toEqual(["Duuni→Kooti", "Olli→Duuni"]);
  });

  it("who sees which thread: a member or admin theirs, their projects' and their tasks', and the asks under them; the owner every one; a hidden one is not_found", async () => {
    const person = async (role: string, name: string) => (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.member (role, name) VALUES ($1, $2) RETURNING id`, [role, name])).rows[0]!.id;
    const ownerId = await person("owner", "Ada");
    const meri = { role: "member" as const, memberId: await person("member", "Meri") };
    const aino = { role: "admin" as const, memberId: await person("admin", "Aino") };
    const owner = { role: "owner" as const, memberId: ownerId };
    // Meri is on the project; Aino on none. PHO-41 is the project's task.
    await db.pool.query(`INSERT INTO ${s}.project_person (project_id, member_id) VALUES ($1, $2)`, [project, meri.memberId]);
    await db.pool.query(`INSERT INTO ${s}.task (ref, project_id, n, title) VALUES ('PHO-41', $1, 41, 'Fix the pool')`, [project]);
    // The owner's own thread with Olli, a project thread of the owner's, and a task's thread from before members (no started_by).
    const mine = (await chats.create({ members: [olli], title: "Private with Olli" }, owner)).thread;
    const ownersProject = (await chats.create({ members: [duuni], projectId: project, task: "PHO-41", title: "Pool sizing" }, owner)).thread;
    const legacy = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.chat (title, task_ref) VALUES ('PHO-41 · Fix the pool', 'PHO-41') RETURNING id`)).rows[0]!.id;
    // Meri's own thread on the same task, and Olli asks Duuni from it.
    const meris = (await chats.create({ members: [olli], projectId: project, task: "PHO-41", title: "Meri asks" }, meri)).thread;
    const runId = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.run (agent_id, kind, chat_id) VALUES ($1, 'chat', $2) RETURNING id`, [olli, meris.id])).rows[0]!.id;
    const asked = await chats.ask({ runId, agentId: olli }, { name: "Duuni", question: "Is the pool shared?" });

    const ids = async (v: typeof meri | typeof owner | typeof aino) => (await chats.list(v)).threads.map((t) => t.id).sort();
    expect(await ids(meri)).toEqual([ownersProject.id, legacy, meris.id, asked.chatId].sort());
    expect(await ids(aino)).toEqual([]);
    expect(await ids(owner)).toEqual([mine.id, ownersProject.id, legacy, meris.id, asked.chatId].sort());
    expect((await chats.list()).threads).toHaveLength(5);
    // Tasks in the pane come from the threads they see.
    expect((await chats.list(meri)).tasks).toEqual([expect.objectContaining({ ref: "PHO-41", threads: 4 })]);
    expect((await chats.list(aino)).tasks).toEqual([]);

    // By id: the owner's private thread is not there for Meri; none is there for Aino.
    for (const [v, hidden] of [[meri, [mine.id]], [aino, [mine.id, ownersProject.id, legacy, meris.id, asked.chatId]]] as const)
      for (const id of hidden) {
        expect(await code(chats.thread(id, v))).toBe("not_found");
        expect(await code(chats.post(id, { text: "hello" }, v))).toBe("not_found");
        expect(await code(chats.patch(id, { title: "mine now" }, v))).toBe("not_found");
        expect(await code(chats.liveOf(id, v))).toBe("not_found");
      }
    // Her own thread: its siblings on the task are the project's; the ask under it is hers, with its parent.
    const hers = await chats.thread(meris.id, meri);
    expect(hers.siblings.map((x) => x.id).sort()).toEqual([ownersProject.id, legacy].sort());
    expect((await chats.thread(asked.chatId, meri)).thread.parent).toEqual({ id: meris.id, title: "Meri asks" });
    expect(await chats.liveOf(meris.id, meri)).toBe(chats.liveKey(meris.id));
    // The owner reads every one.
    for (const id of [mine.id, ownersProject.id, legacy, meris.id, asked.chatId]) expect((await chats.thread(id, owner)).thread.id).toBe(id);
    expect((await db.pool.query(`SELECT started_by FROM ${s}.chat WHERE id = $1`, [mine.id])).rows[0]).toEqual({ started_by: ownerId });
  });

  it("a member's Weemuu reads only the task's other threads its member sees", async () => {
    const meri = { role: "member" as const, memberId: (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.member (role, name) VALUES ('member', 'Meri') RETURNING id`)).rows[0]!.id };
    await db.pool.query(`INSERT INTO ${s}.project_person (project_id, member_id) VALUES ($1, $2)`, [project, meri.memberId]);
    await db.pool.query(`INSERT INTO ${s}.task (ref, project_id, n, title) VALUES ('PHO-41', $1, 41, 'Fix the pool')`, [project]);
    const spy: string[] = [];
    const store = await runStore(db.pool, s);
    const r = runner({ store, paused: async () => false, onSignedOut: () => undefined, authRefused: /x^/, bin, defaultModel: "fake", crewUrl: "http://127.0.0.1:1", mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: dir });
    const seen = createLeanChats({ pool: db.pool, schema: s, runner: { start: (spec) => (spy.push(spec.prompt), r.start(spec)) }, runs: store, live, timeoutMs: 10_000, tools: [] });
    await seen.create({ members: [duuni], projectId: project, task: "PHO-41", title: "The owner's secret plan" });
    const hers = (await seen.create({ members: [olli], projectId: project, task: "PHO-41", title: "Meri asks" }, meri)).thread;
    // Taken off the project, she keeps her own thread, and its Weemuu no longer reads the project's others.
    await db.pool.query(`DELETE FROM ${s}.project_person WHERE member_id = $1`, [meri.memberId]);
    await seen.post(hers.id, { text: "What is the pool size?" }, meri);
    await until(async () => (await seen.thread(hers.id, meri)).messages.length === 2);
    expect(spy.join("\n")).not.toMatch(/secret plan/);
    // Her line is hers, under her name; the Weemuu heard it from Meri.
    expect((await seen.thread(hers.id, meri)).messages[0]).toMatchObject({ author: "member", person: { id: meri.memberId, name: "Meri", you: true } });
    expect(spy[0]).toMatch(/Meri: What is the pool size\?/);
    await seen.create({ members: [kooti], projectId: project, task: "PHO-41", text: "And yours?" });
    await until(async () => spy.length === 2);
    expect(spy[1]).toMatch(/Meri asks/);
  });

  it("each person's line under their own name, 'You' for their own; each person's own unread marker and pin", async () => {
    const add = async (role: string, name: string) => (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.member (role, name) VALUES ($1, $2) RETURNING id`, [role, name])).rows[0]!.id;
    const owner = { role: "owner" as const, memberId: await add("owner", "Ada") };
    const meri = { role: "member" as const, memberId: await add("member", "Meri") };
    await db.pool.query(`INSERT INTO ${s}.project_person (project_id, member_id) VALUES ($1, $2)`, [project, meri.memberId]);
    const t = (await chats.create({ members: [olli], projectId: project, title: "Pool" }, owner)).thread;
    // A line from before 110 stays the owner's.
    await db.pool.query(`INSERT INTO ${s}.message (chat_id, author, body, created_at) VALUES ($1, 'owner', 'old line', now() - interval '1 hour')`, [t.id]);
    await chats.post(t.id, { text: "From the owner" }, owner);
    await until(async () => (await chats.thread(t.id, owner)).messages.length === 3);
    await chats.post(t.id, { text: "From Meri" }, meri);
    await until(async () => (await chats.thread(t.id, meri)).messages.length === 5);
    const lines = (v: typeof owner | typeof meri) => chats.thread(t.id, v).then((x) => x.messages.filter((m) => m.person).map((m) => [m.author, m.person!.name, m.person!.you, m.text]));
    expect(await lines(owner)).toEqual([["owner", "Ada", true, "old line"], ["owner", "Ada", true, "From the owner"], ["member", "Meri", false, "From Meri"]]);
    expect(await lines(meri)).toEqual([["owner", "Ada", false, "old line"], ["owner", "Ada", false, "From the owner"], ["member", "Meri", true, "From Meri"]]);
    expect((await db.pool.query(`SELECT author, member_id FROM ${s}.message WHERE body = 'From Meri'`)).rows[0]).toEqual({ author: "member", member_id: meri.memberId });

    // Unread: each person's own marker. Both read it above; a new line from Meri is unread for the owner only.
    const row = async (v: typeof owner | typeof meri) => (await chats.list(v)).threads.find((x) => x.id === t.id)!;
    expect((await row(owner)).unread).toBe(false);
    expect((await row(meri)).unread).toBe(false);
    await db.pool.query(`INSERT INTO ${s}.message (chat_id, author, member_id, body) VALUES ($1, 'member', $2, 'one more')`, [t.id, meri.memberId]);
    expect(await row(owner)).toMatchObject({ unread: true, last: { who: "Meri", text: "one more" } });
    expect(await row(meri)).toMatchObject({ unread: false, last: { who: "You" } });
    await chats.thread(t.id, owner);
    expect((await row(owner)).unread).toBe(false);
    // The owner's line is unread for Meri until she reads it; her reading leaves the owner's marker alone.
    await db.pool.query(`INSERT INTO ${s}.message (chat_id, author, body) VALUES ($1, 'owner', 'and from me')`, [t.id]);
    expect(await row(meri)).toMatchObject({ unread: true, last: { who: "Ada" } });
    expect(await row(owner)).toMatchObject({ unread: false, last: { who: "You" } });
    const ownerSeen = (await db.pool.query(`SELECT seen_at FROM ${s}.chat WHERE id = $1`, [t.id])).rows[0];
    await chats.thread(t.id, meri);
    expect((await row(meri)).unread).toBe(false);
    expect((await db.pool.query(`SELECT seen_at FROM ${s}.chat WHERE id = $1`, [t.id])).rows[0]).toEqual(ownerSeen);
    // Needs you is the owner's: an open item shows for the owner only.
    await db.pool.query(`INSERT INTO ${s}.item (kind, chat_id, title) VALUES ('question', $1, 'Which pool?')`, [t.id]);
    expect((await row(owner)).needsYou).toBe("Which pool?");
    expect((await row(meri)).needsYou).toBeNull();
    // A pin is each person's own.
    await chats.patch(t.id, { pinned: true }, meri);
    expect([(await row(meri)).pinned, (await row(owner)).pinned]).toEqual([true, false]);
  });

  it("gives up on a teammate who doesn't answer in time", async () => {
    const quick = createLeanChats({ pool: db.pool, schema: s, runner: runner({ store: await runStore(db.pool, s), paused: async () => false, onSignedOut: () => undefined, authRefused: /x^/, bin, defaultModel: "fake", crewUrl: "http://127.0.0.1:1", mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: dir, graceMs: 50 }), runs: await runStore(db.pool, s), live, timeoutMs: 10_000, askTimeoutMs: 100, tools: [] });
    const top = (await quick.create({ members: [olli] })).thread;
    const runId = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.run (agent_id, kind, chat_id) VALUES ($1, 'chat', $2) RETURNING id`, [olli, top.id])).rows[0]!.id;
    expect(await code(quick.ask({ runId, agentId: olli }, { name: "Duuni", question: "SLOW one" }))).toBe("no_answer");
  });

  it("an Allow card in the thread; the owner's answer resumes the Weemuu in its own session, told the answer", async () => {
    const top = (await chats.create({ members: [kooti], projectId: project, task: "PHO-41", text: "Fix the pool" })).thread;
    await until(async () => (await chats.thread(top.id)).messages.length === 2);
    const server = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES (gen_random_uuid(), 'server', 'ssh', 'photon02', 'v1.000000000000.x') RETURNING id`)).rows[0]!.id;
    let wired: LeanChats | null = null;
    const items = createItems({ pool: db.pool, schema: s, resume: (i, o) => wired!.resume(i, o) });
    wired = createLeanChats({ pool: db.pool, schema: s, runner: runner({ store: await runStore(db.pool, s), paused: async () => false, onSignedOut: () => undefined, authRefused: /x^/, bin, defaultModel: "fake", crewUrl: "http://127.0.0.1:1", mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: dir }), runs: await runStore(db.pool, s), live, timeoutMs: 10_000, tools: [], items });
    const { item } = await items.raiseAccess({ agentId: kooti, runId: null, chatId: top.id, projectId: project, taskRef: "PHO-41", scope: "PHO-41", server: { id: server, label: "photon02" }, command: "systemctl restart x" });
    expect((await wired.thread(top.id)).items).toEqual([expect.objectContaining({ id: item.id, kind: "access", state: "open" })]);
    await items.answer(item.id, { choice: "yes" }, "web");
    const said = await until(async () => (await wired!.thread(top.id)).messages.find((m) => m.author === "agent" && /allowed your changes/.test(m.text)));
    expect(said.text).toMatch(/^Echo \[auto resumed\] Weemuu: The owner allowed your changes on photon02 for PHO-41\./);
    expect((await wired.thread(top.id)).items[0]).toMatchObject({ state: "yes" });
    // The task is done: the Allow ends with it.
    await wired.closeTask("PHO-41");
    expect(await items.taskGrant(kooti, server, "PHO-41")).toBe(false);
    expect(resumeText({ ...item, answer: { choice: "no" } }, "no")).toMatch(/said no to changes on photon02/);
  });

  it("a reply that ends on a question waits in Needs you; the owner's line, a new question or the card's answer closes it", async () => {
    let wired: LeanChats | null = null;
    const items = createItems({ pool: db.pool, schema: s, resume: (i, o) => wired!.resume(i, o) });
    wired = createLeanChats({ pool: db.pool, schema: s, runner: runner({ store: await runStore(db.pool, s), paused: async () => false, onSignedOut: () => undefined, authRefused: /x^/, bin, defaultModel: "fake", crewUrl: "http://127.0.0.1:1", mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: dir }), runs: await runStore(db.pool, s), live, timeoutMs: 10_000, tools: [], items });
    const { thread } = await wired.create({ members: [duuni], projectId: project, text: "The logo is in src/img/logo.svg. Where should it go?" });
    const open = async () => (await items.ofChat(thread.id)).filter((i) => i.state === "open");
    const [card] = await until(async () => { const o = await open(); return o.length === 1 && o; });
    expect(card).toMatchObject({ kind: "question", agent: { name: "Duuni" }, payload: { chatQuestion: true, options: [], question: "Where should it go?" } });
    expect(card!.title).toBe('Duuni asks in "The logo is in src/img/logo.svg. Where should it go?": Where should it go?');
    // The owner writes in the thread: the card is covered, and a reply with no question raises none.
    await wired.post(thread.id, { text: "On the favicon." });
    await replyIn(thread.id, 4);
    expect(await open()).toEqual([]);
    const covered = (await db.pool.query(`SELECT answer FROM ${s}.item WHERE id = $1`, [card!.id])).rows[0].answer;
    expect(covered).toEqual({ covered: "answered in the conversation" });
    // A new question; its card's answer is the owner's line in the thread, answered as one.
    await wired.post(thread.id, { text: "Or both?" });
    const [again] = await until(async () => { const o = await open(); return o.length === 1 && o; });
    await items.answer(again!.id, { text: "Both, please." }, "web");
    const ms = await until(async () => { const m = (await wired!.thread(thread.id)).messages; return m.some((x) => x.author === "agent" && /You: Both, please\./.test(x.text)) && m; });
    expect(ms.filter((m) => m.author === "owner").map((m) => m.text)).toEqual(["The logo is in src/img/logo.svg. Where should it go?", "On the favicon.", "Or both?", "Both, please."]);
    expect(await open()).toEqual([]);
  });

  it("in a task's thread, a message naming no one goes to the Weemuu that holds the task, not the thread's first member", async () => {
    await db.pool.query(`INSERT INTO ${s}.task (ref, project_id, n, title, agent_id, state) VALUES ('PHO-77', $1, 77, 'Ship it', $2, 'review')`, [project, kooti]);
    const top = (await chats.create({ members: [duuni, kooti], projectId: project, task: "PHO-77", text: "@Duuni hello" })).thread;
    await replyIn(top.id, 2);
    await chats.post(top.id, { text: "Hand in the app too." });
    const ms = await replyIn(top.id, 4);
    expect(ms.at(-1)).toMatchObject({ author: "agent", agent: { name: "Kooti" } });
  });

  it("an answer while the Weemuu is in another run stays due, and reaches it once when that run ends (stuck-work §1)", async () => {
    const top = (await chats.create({ members: [kooti], projectId: project, task: "PHO-41", text: "Fix the pool" })).thread;
    await until(async () => (await chats.thread(top.id)).messages.length === 2);
    const server = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret) VALUES (gen_random_uuid(), 'server', 'ssh', 'photon02', 'v1.000000000000.x') RETURNING id`)).rows[0]!.id;
    let wired: LeanChats | null = null;
    const items = createItems({ pool: db.pool, schema: s, resume: (i, o) => wired!.resume(i, o) });
    wired = createLeanChats({ pool: db.pool, schema: s, runner: runner({ store: await runStore(db.pool, s), paused: async () => false, onSignedOut: () => undefined, authRefused: /x^/, bin, defaultModel: "fake", crewUrl: "http://127.0.0.1:1", mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: dir }), runs: await runStore(db.pool, s), live, timeoutMs: 10_000, tools: [], items, resumeWaitMs: 50 });
    // Kooti is busy with another task's run when the owner answers.
    const other = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.run (agent_id, kind) VALUES ($1, 'chat') RETURNING id`, [kooti])).rows[0]!.id;
    const { item } = await items.raiseAccess({ agentId: kooti, runId: null, chatId: top.id, projectId: project, taskRef: "PHO-41", scope: "PHO-41", server: { id: server, label: "photon02" }, command: "systemctl restart x" });
    await items.answer(item.id, { choice: "yes" }, "web");
    const due = async () => (await db.pool.query<{ resume_due: boolean }>(`SELECT resume_due FROM ${s}.item WHERE id = $1`, [item.id])).rows[0]!.resume_due;
    await until(async () => due());
    // Past the answer's own try: it looks every 250 ms and gives up after resumeWaitMs, so it can't take the turn below.
    await new Promise((r) => setTimeout(r, 400));
    const told = async () => (await wired!.thread(top.id)).messages.filter((m) => m.author === "agent" && /allowed your changes/.test(m.text)).length;
    expect(await told()).toBe(0);
    // Not while it is still busy.
    expect(await wired.sweepResumes()).toBe(0);
    expect(await due()).toBe(true);
    // Its run ends: the next sweep gives Kooti the answer, once.
    await db.pool.query(`UPDATE ${s}.run SET status = 'done', ended_at = now() WHERE id = $1`, [other]);
    expect(await wired.sweepResumes()).toBe(1);
    await until(async () => (await told()) === 1);
    expect(await due()).toBe(false);
    expect(await wired.sweepResumes()).toBe(0);
    await new Promise((r) => setTimeout(r, 100));
    expect(await told()).toBe(1);
  });

  it("Weemuu's own turn for a Weemuu that turned out busy waits (onBusy), with no failed line; without onBusy it says failed", async () => {
    const top = (await chats.create({ members: [kooti], projectId: project, task: "PHO-41", text: "Fix the pool" })).thread;
    await until(async () => (await chats.thread(top.id)).messages.length === 2);
    const busy = { start: async () => Promise.reject(new RunError("busy", "This agent already has a task run open")) };
    const wired = createLeanChats({ pool: db.pool, schema: s, runner: busy, runs: await runStore(db.pool, s), live, timeoutMs: 10_000, tools: [] });
    let waited = 0;
    await wired.turn(top.id, kooti, "PHO-41 is yours at Verify", { onBusy: async () => void waited++ });
    await until(async () => waited === 1);
    await new Promise((r) => setTimeout(r, 100));
    expect((await wired.thread(top.id)).messages.filter((m) => m.kind === "stop")).toHaveLength(0);
    // Another failure, or no one to keep it owed: the thread says so, as before.
    await wired.turn(top.id, kooti, "PHO-41 is yours at Verify");
    await until(async () => (await wired.thread(top.id)).messages.filter((m) => m.kind === "stop").length === 1);
    expect(waited).toBe(1);
  });

  it("a kit's turn says it is on the PATH now, or that it failed", () => {
    const item = { kind: "tool", answer: { choice: "yes" }, payload: { kit: "see", label: "See your work", programs: ["look"] } } as unknown as Parameters<typeof resumeText>[0];
    expect(resumeText(item, "yes")).toBe("The owner gave you See your work, and it is installed: look is on your PATH in this turn. Go on with what you were waiting for.");
    expect(resumeText({ ...item, payload: { ...item.payload, failed: "checksum mismatch" } }, "yes")).toMatch(/^The owner gave you See your work, but installing it failed: checksum mismatch Go on without it/);
  });

  it("an answer whose turn never starts is tried again, then given up once with one line (stuck-work §1)", async () => {
    const top = (await chats.create({ members: [kooti], projectId: project, task: "PHO-41", text: "Fix the pool" })).thread;
    await until(async () => (await chats.thread(top.id)).messages.length === 2);
    let wired: LeanChats | null = null;
    const items = createItems({ pool: db.pool, schema: s, resume: (i, o) => wired!.resume(i, o) });
    const refusing = { start: async () => Promise.reject(new Error("This agent already has a task run open")) };
    wired = createLeanChats({ pool: db.pool, schema: s, runner: refusing, runs: await runStore(db.pool, s), live, timeoutMs: 10_000, tools: [], items, resumeWaitMs: 50 });
    const q = await items.raise({ kind: "question", title: "Which colour?", agentId: kooti, chatId: top.id, projectId: project, taskRef: "PHO-41", payload: { options: ["Red", "Blue"] } });
    await items.answer(q.id, { choice: "Red" }, "web");
    const row = async () => (await db.pool.query<{ resume_due: boolean; resume_tries: number }>(`SELECT resume_due, resume_tries FROM ${s}.item WHERE id = $1`, [q.id])).rows[0]!;
    await until(async () => (await row()).resume_tries === 1);
    expect((await row()).resume_due).toBe(true);
    // No "failed" line for a turn that is tried again.
    expect((await wired.thread(top.id)).messages.filter((m) => m.kind === "stop")).toHaveLength(0);
    for (let i = 0; i < 10; i++) await wired.sweepResumes();
    expect(await row()).toEqual({ resume_due: false, resume_tries: 6 });
    expect((await wired.thread(top.id)).messages.filter((m) => m.kind === "stop")).toHaveLength(1);
  });

  it("a proposal's yes: the thread names the new task, and the Weemuu is told its name (WEEM-1)", async () => {
    await db.pool.query(`UPDATE ${s}.project SET key = 'PHO' WHERE id = $1`, [project]);
    const top = (await chats.create({ members: [kooti], projectId: project, text: "The preview breaks" })).thread;
    await until(async () => (await chats.thread(top.id)).messages.length === 2);
    const live2 = createLive();
    const wired = createLeanChats({ pool: db.pool, schema: s, runner: runner({ store: await runStore(db.pool, s), paused: async () => false, onSignedOut: () => undefined, authRefused: /x^/, bin, defaultModel: "fake", crewUrl: "http://127.0.0.1:1", mcpServer: { command: process.execPath, args: ["x.js"] }, env: { PATH: process.env.PATH }, tmpRoot: dir }), runs: await runStore(db.pool, s), live: live2, timeoutMs: 10_000, tools: [] });
    // The proposal, answered (its resume is this test's own call below).
    const asked = createItems({ pool: db.pool, schema: s });
    const raised = await asked.raise({ kind: "proposal", title: "Kooti proposes: Fix the broken picture preview", agentId: kooti, chatId: top.id, projectId: project });
    await asked.answer(raised.id, { choice: "yes" }, "web");
    const itemId = raised.id;
    // What gate.ts onAnswer does first: the task, saying where it came from.
    await createWork({ pool: db.pool, schema: s }).create({ projectId: project, title: "Fix the broken picture preview", goal: "Allow blob:", agentId: kooti, queued: true, cameFrom: { kind: "proposal", itemId, chatId: top.id } }, { actorType: "owner" });
    const item = { id: itemId, kind: "proposal", state: "yes", title: "Kooti proposes: Fix the broken picture preview", why: "", agent: { id: kooti, name: "Kooti", role: "tester" }, chatId: top.id, taskRef: null, payload: {}, answer: { choice: "yes" } } as unknown as Parameters<LeanChats["resume"]>[0];
    await wired.resume(item, "yes");
    const msgs = await until(async () => {
      const m = (await wired.thread(top.id)).messages;
      return m.some((x) => x.author === "agent" && /it is task/.test(x.text)) ? m : undefined;
    });
    expect(msgs.find((m) => m.kind === "note")).toMatchObject({ author: "weemuu", text: "PHO-1 is set up: Fix the broken picture preview." });
    expect(msgs.find((m) => m.author === "agent" && /it is task/.test(m.text))!.text).toMatch(/it is task PHO-1 now\. When you speak of it, call it PHO-1/);
    // A no names nothing.
    expect(resumeText(item, "no")).not.toMatch(/PHO-1/);
  });
});

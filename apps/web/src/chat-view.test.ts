import { describe, expect, it } from "vitest";
import { askWords, initialsOf, projectGroups, contextText, foldText, isCollapseKey, isPane, isThread, joinerOf, personLine, previewOf, railFaces, sections, startOf, stopAction, switcherHits, threadControls, whoAnswersText, withText, type Message, type Pane, type ThreadRow, coffeeSub, faceState, faceWords, JUST_CHATTING, keepBox, TASK_START, type Thread, giverOf, handoffOf, handoffStatus } from "./chat-view.ts";

const olli = { id: "11111111-1111-4111-8111-111111111111", name: "Olli", role: "Ops", face: null };
const duuni = { id: "22222222-2222-4222-8222-222222222222", name: "Duuni", role: "Tech Lead", face: null };
const P = "33333333-3333-4333-8333-333333333333";
let n = 0;
const row = (o: Partial<ThreadRow> = {}): ThreadRow => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  title: "T",
  project: null,
  task: null,
  members: [olli],
  peer: null,
  pinned: false,
  closed: false,
  needsYou: null,
  unread: false,
  working: null,
  last: null,
  at: "2026-12-01T08:00:00Z",
  ...o,
});
const pane = (threads: ThreadRow[]): Pane => ({ threads, agents: [{ ...olli, mode: "manual", paused: false }, { ...duuni, mode: "plan", paused: false }], projects: [{ id: P, name: "Photon Scan", leadId: duuni.id }], tasks: [{ ref: "PHO-41", projectId: P, threads: 2, done: false }], leadId: duuni.id });

describe("the Chats pane", () => {
  it("puts Needs you first, then Pinned, then Recent; a done task's threads only in a search", () => {
    const needs = row({ needsYou: "Wants to change photon02 · Allow?", pinned: true });
    const pinned = row({ pinned: true });
    const recent = row({ title: "Analyzer into the compose stack" });
    const done = row({ closed: true, title: "Old analyzer fix" });
    const s = sections([recent, done, pinned, needs], "all");
    expect([s.needs, s.pinned, s.recent, s.done].map((x) => x.map((t) => t.id))).toEqual([[needs.id], [pinned.id], [recent.id], []]);
    expect(sections([recent, done], "all", "analyzer").done.map((t) => t.id)).toEqual([done.id]);
  });

  it("filters Weemuus, Projects, Tasks and Between Weemuus", () => {
    const own = row();
    const proj = row({ project: { id: P, name: "Photon Scan" } });
    const task = row({ project: { id: P, name: "Photon Scan" }, task: "PHO-41" });
    const peer = row({ task: "PHO-41", peer: { from: olli, to: duuni }, members: [olli, duuni] });
    const ids = (f: Parameters<typeof sections>[1]) => sections([own, proj, task, peer], f).recent.map((t) => t.id);
    expect(ids("weemuus")).toEqual([own.id]);
    expect(ids("projects")).toEqual([proj.id]);
    expect(ids("tasks")).toEqual([task.id]);
    expect(ids("between")).toEqual([peer.id]);
    expect(ids("all")).toHaveLength(4);
  });

  it("words a row: context chip, who, and the last line", () => {
    const t = row({ project: { id: P, name: "Photon Scan" }, task: "PHO-41", members: [olli, duuni], last: { who: "Duuni", text: "I can add a test", at: "x" } });
    expect(contextText(t)).toBe("Photon Scan › PHO-41");
    expect(contextText(row())).toBe("");
    expect(withText(t)).toBe("Olli, Duuni");
    expect(withText(row({ peer: { from: olli, to: duuni } }))).toBe("Olli → Duuni");
    expect(previewOf(t)).toEqual({ text: "Duuni: I can add a test", tone: "plain" });
    expect(previewOf(row({ working: { id: duuni.id, name: "Duuni", doing: "reading config.py" } }))).toEqual({ text: "Duuni is reading config.py", tone: "working" });
    expect(previewOf(row({ needsYou: "Allow?" })).tone).toBe("needs");
  });

  it("gives the rail the 4 newest open threads with their dots", () => {
    const rows = [row({ needsYou: "x" }), row({ closed: true }), row({ working: { id: olli.id, name: "Olli", doing: null } }), row(), row(), row()];
    const r = railFaces(rows);
    expect(r).toHaveLength(4);
    expect(r.map((x) => x.dot)).toEqual(["needs", "working", null, null]);
  });
});

describe("the thread", () => {
  it("folds tool calls like Claude Code and words an ask card", () => {
    expect(foldText({ calls: 5, seconds: 41, what: "Looked at photon02", items: [] })).toBe("Looked at photon02 · 5 tool calls · 41 s");
    expect(foldText({ calls: 1, seconds: 72, what: "Read 1 thing", items: [] })).toBe("Read 1 thing · 1 tool call · 1 min 12 s");
    expect(askWords({ chatId: "c", from: olli, to: duuni, status: "answered", messages: 2 })).toEqual({ title: "Olli asked Duuni", state: "Answered · 2 messages" });
    expect(askWords({ chatId: "c", from: olli, to: duuni, status: "working", messages: 1 }).state).toBe("Duuni is working");
  });

  it("checks the shapes", () => {
    expect(isPane(pane([row()]))).toBe(true);
    expect(isPane({ threads: [{ id: 1 }] })).toBe(false);
    const t = row();
    expect(isThread({ thread: { ...t, mode: null, agentMode: "manual", readOnly: false, parent: null }, messages: [{ id: "m", author: "owner", agent: null, kind: "text", text: "hi", stop: null, at: "x", tools: null, ask: null }], replying: null, waiting: [], items: [], siblings: [] })).toBe(true);
    expect(isThread({ thread: t, messages: [{ id: "m", author: "boss" }] })).toBe(false);
  });
});

describe("where the page opens", () => {
  it("opens ?thread=, else the newest thread in the asked context, else a draft there with the lead", () => {
    const own = row({ members: [olli] });
    const proj = row({ project: { id: P, name: "Photon Scan" }, members: [duuni] });
    const p = pane([own, proj]);
    expect(startOf(`?thread=${own.id}`, p)).toEqual({ thread: own.id });
    expect(startOf(`?agent=${olli.id}`, p)).toEqual({ thread: own.id });
    expect(startOf(`?agent=${duuni.id}`, p)).toEqual({ draft: { members: [duuni.id], projectId: null, task: null } });
    expect(startOf(`?project=${P}`, p)).toEqual({ thread: proj.id });
    expect(startOf(`?project=${P}&new=1`, p)).toEqual({ draft: { members: [duuni.id], projectId: P, task: null } });
    expect(startOf("?task=PHO-41", p)).toEqual({ draft: { members: [duuni.id], projectId: P, task: "PHO-41" } });
    expect(startOf("", p)).toEqual({ thread: own.id });
    expect(startOf("?agent=nobody", pane([]))).toEqual({ none: true });
  });

  it("⌘K finds threads, Weemuus, projects and tasks, each with a draft for ⌘↵", () => {
    const p = pane([row({ title: "502 on map.photon.example", task: "PHO-41" })]);
    const g = switcherHits(p, "502");
    expect(g.map((x) => x.label)).toEqual(["Conversations"]);
    const all = switcherHits(p, "");
    expect(all.map((x) => x.label)).toEqual(["Conversations", "Weemuus", "Projects", "Tasks"]);
    const task = all.find((x) => x.label === "Tasks")!.hits[0]!;
    expect(task).toMatchObject({ kind: "task", ref: "PHO-41", project: "Photon Scan", draft: { members: [duuni.id], projectId: P, task: "PHO-41" } });
  });

  it("folds the pane on [ (not while typing) and ⌘\\ (also while typing)", () => {
    const k = (key: string, o: Partial<{ metaKey: boolean; ctrlKey: boolean; typing: boolean }> = {}) => isCollapseKey({ key, metaKey: false, ctrlKey: false, altKey: false, typing: false, ...o });
    expect(k("[")).toBe(true);
    expect(k("[", { typing: true })).toBe(false);
    expect(k("\\", { metaKey: true, typing: true })).toBe(true);
    expect(k("\\", { ctrlKey: true })).toBe(true);
    expect(k("\\")).toBe(false);
  });
});

describe("a project's Conversations", () => {
  it("groups About the project, then per task, done tasks last; filters needs you and between Weemuus", () => {
    const pr = { id: P, name: "Photon Scan" };
    const about = row({ project: pr });
    const t1 = row({ project: pr, task: "PHO-41", needsYou: "Allow?" });
    const t1b = row({ project: pr, task: "PHO-41", peer: { from: olli, to: duuni } });
    const old = row({ project: pr, task: "PHO-12", closed: true });
    const t2 = row({ project: pr, task: "PHO-38" });
    const other = row({ project: { id: "x", name: "X" } });
    const g = projectGroups([about, t1, old, t1b, t2, other], P);
    expect(g.map((x) => [x.task, x.done, x.rows.length])).toEqual([[null, false, 1], ["PHO-41", false, 2], ["PHO-38", false, 1], ["PHO-12", true, 1]]);
    expect(projectGroups([about, t1, t1b], P, "needs").map((x) => x.task)).toEqual(["PHO-41"]);
    expect(projectGroups([about, t1, t1b], P, "between")[0]!.rows).toEqual([t1b]);
  });
});

describe("stopAction", () => {
  it("links a signed-out stop line to Setup: Sign in again for Weemuu's own, Sign in for the team for the team's", () => {
    expect(stopAction("signed_out")).toEqual({ label: "Sign in again", href: "/setup.html#claude" });
    expect(stopAction("team_signed_out")).toEqual({ label: "Sign in for the team", href: "/setup.html#claude" });
    expect(stopAction("team_not_installed")).toEqual({ label: "Set up Claude", href: "/setup.html#claude" });
    expect(stopAction("not_installed")).toEqual({ label: "Set up Claude", href: "/setup.html#claude" });
    expect(stopAction("failed")).toBeNull();
    expect(stopAction(null)).toBeNull();
  });
});

describe("people in a thread (project members)", () => {
  const msg = (o: Partial<Message>): Message => ({ id: "m", author: "owner", agent: null, kind: "text", text: "hi", stop: null, at: "x", tools: null, ask: null, ...o });
  it("each person's line under their own name and initials; 'You' for whoever reads", () => {
    expect(personLine(msg({ author: "owner", person: { id: null, name: "Ada Owner", you: true } }))).toEqual({ mine: true, name: "You", initials: "AO", owner: true });
    expect(personLine(msg({ author: "owner", person: { id: null, name: "Ada Owner", you: false } }))).toEqual({ mine: false, name: "Ada Owner", initials: "AO", owner: true });
    expect(personLine(msg({ author: "member", person: { id: "m1", name: "Meri", you: false } }))).toEqual({ mine: false, name: "Meri", initials: "ME", owner: false });
    expect(personLine(msg({ author: "member", person: { id: "m1", name: "Meri", you: true } }))?.name).toBe("You");
    // An older server: the owner's line is the reader's.
    expect(personLine(msg({ author: "owner" }))).toMatchObject({ mine: true, name: "You" });
    expect(personLine(msg({ author: "agent", agent: olli }))).toBeNull();
    expect(initialsOf("  ")).toBe("?");
  });
  it("checks a member's line and its person", () => {
    const t = { ...row(), mode: null, agentMode: "manual", readOnly: false, parent: null };
    const ok = (m: unknown) => isThread({ thread: t, messages: [m], replying: null, waiting: [], items: [], siblings: [] });
    expect(ok(msg({ author: "member", person: { id: "m1", name: "Meri", you: true } }))).toBe(true);
    expect(ok({ ...msg({ author: "member" }), person: { name: 3 } })).toBe(false);
  });
  it("whoever sees a thread renames, pins (their own pin) and adds a Weemuu; only the owner sets the mode or opens Now", () => {
    expect(threadControls("owner")).toEqual({ rename: true, pin: true, add: true, mode: true, now: true });
    for (const r of ["admin", "member"] as const) expect(threadControls(r)).toEqual({ rename: true, pin: true, add: true, mode: false, now: false });
  });
});

describe("a Weemuu named at the start of a send (Names in chat)", () => {
  const p = (names: { start: number; id: string }[], to?: "host") => ({ names, ...(to ? { to } : {}) });
  it("joins when they aren't in the conversation; anyone in it, a later name, a project or to host doesn't", () => {
    expect(joinerOf(p([{ start: 0, id: "weemuu:k" }]), ["d"])).toBe("k");
    expect(joinerOf(p([{ start: 0, id: "weemuu:d" }]), ["d"])).toBeNull();
    expect(joinerOf(p([{ start: 4, id: "weemuu:k" }]), ["d"])).toBeNull();
    expect(joinerOf(p([{ start: 0, id: "project:x" }]), ["d"])).toBeNull();
    expect(joinerOf(p([{ start: 0, id: "weemuu:k" }], "host"), ["d"])).toBeNull();
    expect(joinerOf(p([]), [])).toBeNull();
  });
  it("says who answers", () => {
    expect(whoAnswersText("Kooti", true)).toBe("Kooti answers this one");
    expect(whoAnswersText("Nuvi", false)).toBe("Nuvi joins and answers this one");
  });
});

describe("a coffee chat (C3)", () => {
  const who = { id: "d", name: "Duuni", role: "Tech Lead", face: null };
  const msg = (o: Partial<Message>): Message => ({ id: Math.random().toString(36), author: "agent", agent: who, kind: "text", text: "x", stop: null, at: "2026-12-03T08:00:00Z", tools: null, ask: null, ...o });
  it("a face is a turn, in words for the log", () => {
    expect(faceWords(msg({ kind: "reaction", text: "surprised" }))).toBe("Duuni looks surprised");
    expect(faceWords(msg({ kind: "reaction", text: "nod" }))).toBe("Duuni nods");
    expect(faceWords(msg({ kind: "reaction", text: "happy" }))).toBe("Duuni boings: happy");
    expect(faceWords(msg({ kind: "pass", text: "passes, and sips" }))).toBe("Duuni passes, and sips");
    expect(faceWords(msg({}))).toBeNull();
    expect(faceState(msg({ kind: "reaction", text: "surprised" }))).toBe("surprised");
  });
  it("Keep it? after the first reply to the owner, until kept or just chatting", () => {
    const thread = (o: Partial<Thread["thread"]>, messages: Message[]) => ({ thread: { id: "c", title: "Coffee with Duuni", project: null, task: null, members: [who], peer: null, pinned: false, closed: false, needsYou: null, unread: false, working: null, last: null, at: "", mode: null, agentMode: "manual" as const, readOnly: false, parent: null, kind: "coffee" as const, ...o }, messages });
    const owner = msg({ author: "owner", agent: null, text: "Clouds." });
    expect(keepBox(thread({}, [msg({}), owner]))?.show).toBe(false);
    expect(keepBox(thread({}, [owner, msg({})]))).toMatchObject({ show: true, task: "Make it a task for Duuni", note: "Keep as a note", chat: "Just chatting" });
    expect(keepBox(thread({ kept: true }, [owner, msg({})]))?.show).toBe(false);
    expect(keepBox(thread({}, [owner, msg({}), msg({ author: "weemuu", agent: null, kind: "note", text: JUST_CHATTING })]))?.show).toBe(false);
    expect(keepBox(thread({ kind: "work" }, [owner, msg({})]))).toBeNull();
    expect(coffeeSub({ kind: "coffee", kept: false })).toBe("Gone tomorrow unless you keep it");
    expect(coffeeSub({ kind: "work" })).toBeNull();
    expect(TASK_START).toBe("Make this a task in @");
  });
});

describe("a handoff in a task's thread", () => {
  const note = (id: string, text: string) => ({ id, author: "weemuu", agent: null, kind: "note", text, stop: null, at: "2026-12-03T09:10:00Z", tools: null, ask: null }) as Message;
  const said = (id: string, name: string, kind: "text" | "board" = "text") => ({ id, author: "agent", agent: { id: name.toLowerCase(), name, role: "R" }, kind, text: "x", stop: null, at: "2026-12-03T09:11:00Z", tools: null, ask: null }) as Message;
  const pass = 'EAR-1: Brief → Design, Nuvi has it. "Keep the map the hero."';
  it("reads Weemuu's handoff line back, and nothing else", () => {
    expect(handoffOf(note("n", pass))).toEqual({ ref: "EAR-1", from: "Brief", to: "Design", holder: "Nuvi", note: "Keep the map the hero." });
    expect(handoffOf(note("n", "EAR-1: Brief, Duuni has it"))).toEqual({ ref: "EAR-1", from: null, to: "Brief", holder: "Duuni", note: null });
    expect(handoffOf(note("n", "EAR-1.1: Grey tiles, Nuvi has it"))).toBeNull();
    expect(handoffOf(note("n", "Olli started fresh (sandbox switched)"))).toBeNull();
    expect(handoffOf({ author: "agent", kind: "note", text: pass })).toBeNull();
  });
  it("who gave it, and where the new holder is: working, done, about to start", () => {
    const msgs = [note("a", "EAR-1: Brief, Duuni has it"), note("b", pass), said("c", "Duuni")];
    expect(giverOf(msgs, 1)).toBe("Duuni");
    expect(giverOf(msgs, 0)).toBeNull();
    expect(handoffStatus({ messages: msgs, replying: null }, 1)).toEqual({ text: "Nuvi starts in a moment", link: null });
    expect(handoffStatus({ messages: msgs, replying: { id: "nuvi", name: "Nuvi" } }, 1)).toEqual({ text: "Nuvi is designing now", link: { label: "See Nuvi work", to: "live" } });
    const done = [...msgs, said("d", "Nuvi", "board"), said("e", "Nuvi")];
    expect(handoffStatus({ messages: done, replying: null }, 1)).toEqual({ text: "Nuvi made a board", link: { label: "See what Nuvi made", to: "d" } });
    // An earlier handoff says nothing more once the task has moved on.
    expect(handoffStatus({ messages: done, replying: null }, 0)).toBeNull();
  });
});

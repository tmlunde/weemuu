// GET /api/shell as the fakes answer it (crew-server lean/shell.ts): the nav of every page in one
// answer. A spec gives what its nav should show, in the words it already has for it (its
// projects with their brands, each project's state, its team), and gets the answer's shape.

type Named = { id: string; name: string };
type Member = { id: string; name: string; role: string; status: string; face?: { colour: string; ears: string } | null };

export interface ShellFake {
  /** Brands with their projects, and the projects in no brand (GET /api/projects' shape is fine). */
  projects?: { brands?: (Named & { projects?: Named[] })[]; projects?: Named[] };
  /** Each project's needs | moving | resting; resting when left out. */
  states?: Record<string, string>;
  /** The team, as a list or as GET /api/team's { members }. */
  team?: Member[] | { members: Member[] };
  waiting?: number;
  lessonWaits?: boolean;
  /** Faces by agent id, put on the team's members. */
  faces?: Record<string, { colour: string; ears: string }>;
  mapWaiting?: { open: number; lead: string | null } | null;
  rulesOff?: number;
  /**
   * Each project's activity, by id (what it leaves out: nobody working, nothing waiting). Left out, it follows the state: needs has one card waiting,
   * moving has the team's first member working since 10 minutes ago; each was last active an hour ago.
   */
  activity?: Record<string, { working?: { agentId: string; since: string }[]; waiting?: number; lastActiveAt?: string | null }>;
}

/** An ISO time this long ago, for activity fakes. */
export const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
export const DAY_MS = 86_400_000;

export function shellBody(f: ShellFake = {}) {
  const state = (id: string) => f.states?.[id] ?? "resting";
  const members = Array.isArray(f.team) ? f.team : (f.team?.members ?? []);
  const row = (p: Named) => {
    const given = f.activity?.[p.id];
    const a = given ?? {};
    const working = a.working ?? (!given && state(p.id) === "moving" && members[0] ? [{ agentId: members[0].id, since: ago(10 * 60_000) }] : []);
    const waiting = a.waiting ?? (!given && state(p.id) === "needs" ? 1 : 0);
    return { id: p.id, name: p.name, state: f.activity?.[p.id] ? (waiting ? "needs" : working.length ? "moving" : "resting") : state(p.id), working, waiting, lastActiveAt: a.lastActiveAt === undefined ? ago(3_600_000) : a.lastActiveAt };
  };
  const team = members.map((m) => ({ id: m.id, name: m.name, role: m.role, status: m.status, face: f.faces?.[m.id] ?? m.face ?? null }));
  const lead = team.find((m) => m.role.trim().toLowerCase().replace(/[_\s]+/g, " ") === "tech lead");
  return {
    brands: (f.projects?.brands ?? []).map((b) => ({ id: b.id, name: b.name, projects: (b.projects ?? []).map(row) })),
    projects: (f.projects?.projects ?? []).map(row),
    waiting: f.waiting ?? 0,
    lessonWaits: f.lessonWaits ?? false,
    team,
    leadId: lead?.id ?? null,
    mapWaiting: f.mapWaiting ?? null,
    rulesOff: f.rulesOff ?? 0,
  };
}

/** GET /api/agents/<id> as the fakes answer it (crew-server lean/team.ts): a Weemuu's page from a
 *  team member, with the defaults a new hire has; null when the id isn't on the team. */
export function agentPageBody(team: Member[] | { members: Member[] }, id: string, faces: Record<string, { colour: string; ears: string }> = {}) {
  const members = Array.isArray(team) ? team : team.members;
  const m = members.find((x) => x.id === id);
  if (!m) return null;
  return {
    member: { doing: null, paused: false, model: { id: "claude-opus-5-5", name: "Opus" }, ...m, mode: "manual", stage: "live", month: { usd: 0, cap: null, runs: 0, hours: 0 } },
    face: faces[id] ?? m.face ?? null,
    hand: null,
    personality: `You are ${m.name}.`,
    values: "",
    skills: [],
    notes: [],
    models: [{ id: "claude-opus-5-5", name: "Opus" }, { id: "claude-sonnet-5-5", name: "Sonnet" }],
    library: [{ id: "planning", words: "Turns a goal into a short plan of small, checkable steps before any code changes." }],
  };
}

// Chat (part 5) as the fakes answer it (crew-server lean/chats.ts): GET /api/chats, the pane in one
// answer, and GET /api/chats/<id>, one thread. A spec writes threads in short and gets the shapes.

type Who = { id: string; name: string; role: string; face?: { colour: string; ears: string } | null };
export type FakeThread = {
  id: string;
  title: string;
  members: Who[];
  project?: Named | null;
  task?: string | null;
  peer?: { from: Who; to: Who } | null;
  pinned?: boolean;
  closed?: boolean;
  needsYou?: string | null;
  unread?: boolean;
  working?: { id: string; name: string; doing: string | null } | null;
  last?: { who: string; text: string; at: string } | null;
  at?: string;
  /** A coffee chat (coffee C3). */
  kind?: "work" | "coffee";
  kept?: boolean;
  rested?: boolean;
};
export type FakeMessage = { id: string; author: "owner" | "member" | "agent" | "weemuu"; agent?: Who | null; person?: { id: string | null; name: string; you: boolean } | null; kind?: "text" | "ask" | "stop" | "board" | "note" | "reaction" | "pass"; text: string; stop?: string | null; at: string; tools?: unknown; ask?: unknown; board?: unknown };

const who = (w: Who) => ({ id: w.id, name: w.name, role: w.role, face: w.face ?? null });
export function threadRowBody(t: FakeThread) {
  return { project: null, task: null, peer: null, pinned: false, closed: false, needsYou: null, unread: false, working: null, last: null, at: new Date().toISOString(), ...t, members: t.members.map(who) };
}
export function chatPaneBody(o: { threads: FakeThread[]; agents: (Who & { mode?: string })[]; projects?: (Named & { leadId?: string | null })[]; tasks?: { ref: string; projectId: string | null; threads: number; done?: boolean }[]; leadId?: string | null }) {
  return {
    threads: o.threads.map(threadRowBody),
    agents: o.agents.map((a) => ({ ...who(a), mode: a.mode ?? "manual", paused: false })),
    projects: (o.projects ?? []).map((p) => ({ id: p.id, name: p.name, leadId: p.leadId ?? o.leadId ?? null })),
    tasks: (o.tasks ?? []).map((t) => ({ done: false, ...t })),
    leadId: o.leadId ?? o.agents[0]?.id ?? null,
  };
}
export function chatThreadBody(t: FakeThread & { mode?: string | null; agentMode?: string; parent?: { id: string; title: string } | null }, messages: FakeMessage[], o: { replying?: Named | null; running?: Named | null; waiting?: { id: string; kind: string; title: string }[]; items?: FakeItem[]; siblings?: FakeThread[] } = {}) {
  const row = threadRowBody(t);
  return {
    thread: { ...row, mode: t.mode ?? null, agentMode: t.agentMode ?? "manual", readOnly: !!row.closed || !!row.peer, parent: t.parent ?? null },
    messages: messages.map((m) => ({ kind: "text", stop: null, tools: null, ask: null, agent: null, ...m })),
    replying: o.replying ?? null,
    running: o.running ?? o.replying ?? null,
    waiting: o.waiting ?? (o.items ?? []).filter((i) => (i.state ?? "open") === "open" || i.state === "undone").map((i) => ({ id: i.id, kind: i.kind, title: i.title })),
    items: (o.items ?? []).map(itemBody),
    siblings: (o.siblings ?? []).map(threadRowBody),
  };
}

// Needs you (part 6) as the fakes answer it (crew-server lean/items.ts ItemView): GET /api/items
// ({ open, answered }), a thread's items, and POST /api/items/<id>/answer|undo ({ item }).
export type FakeItem = {
  id: string;
  kind: string;
  title: string;
  state?: "open" | "yes" | "no" | "undone";
  why?: string;
  agent?: Who | null;
  chatId?: string | null;
  chatTitle?: string | null;
  taskRef?: string | null;
  project?: Named | null;
  payload?: Record<string, unknown>;
  answer?: Record<string, string> | null;
  createdAt?: string;
  /** Its task is done or dropped (no Undo). */
  closed?: boolean;
  /** A question's board (crew-server items.ts). */
  board?: unknown;
};
export function itemBody(i: FakeItem) {
  const state = i.state ?? "open";
  const answered = state === "yes" || state === "no";
  return {
    why: "",
    chatId: null,
    chatTitle: null,
    taskRef: null,
    project: null,
    payload: {},
    answer: null,
    createdAt: "2026-12-01T08:00:00.000Z",
    ...i,
    state,
    agent: i.agent ? who(i.agent) : null,
    answeredAt: answered ? "2026-12-01T08:05:00.000Z" : null,
    answeredBy: answered ? "owner" : null,
  };
}
export function itemsBody(items: FakeItem[]) {
  const all = items.map(itemBody);
  return { open: all.filter((i) => i.state === "open" || i.state === "undone"), answered: all.filter((i) => i.state === "yes" || i.state === "no") };
}
/** The item after an answer, as POST /api/items/<id>/answer returns it. */
export function answeredBody(i: FakeItem, body: { choice?: string; text?: string }) {
  const no = body.choice === "no";
  return { item: itemBody({ ...i, state: no ? "no" : "yes", answer: body.choice ? { choice: body.choice } : { text: body.text ?? "" } }) };
}
/** An Allow card for a write on a server, as the broker raises it. */
export function allowItem(o: { id: string; agent: Who; server: string; task?: string | null; chatId?: string | null; chatTitle?: string | null; commands: string[]; state?: FakeItem["state"]; createdAt?: string }): FakeItem {
  return {
    id: o.id,
    kind: "access",
    title: `${o.agent.name} wants to make changes on server ${o.server} for this task`,
    agent: o.agent,
    chatId: o.chatId ?? null,
    chatTitle: o.chatTitle ?? null,
    taskRef: o.task ?? null,
    payload: { server: o.server, serverId: "s-1", scope: o.task ?? `chat:${o.chatId ?? "x"}`, commands: o.commands },
    ...(o.state ? { state: o.state } : {}),
    ...(o.createdAt ? { createdAt: o.createdAt } : {}),
  };
}

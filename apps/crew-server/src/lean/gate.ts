// Part 7, the gate (lean spec §4.1: "only the gate starts task runs"): a task's work starts
// here, never through Paperclip, as turns of runClaude in the task's own thread (lean/chats.ts),
// so the owner watches it with the same live step trail as any reply, and an answer to the
// task's plan, question or hand-in resumes it in its own session (--resume).
//   start(ref)   the checks (startProblems), then the task's copy, state doing, and the first
//                turn: the task, its goal, its project and access level, its mode, the owner's note.
//                A task left doing by a restart (its run lost, runs/runner.ts markLost) starts
//                again the same way, in the same copy and session.
//   runFor()     every turn of the task's Weemuu in its thread while the task is doing is task
//                work: the task's copy, its tools (LEAN_TASK_TOOLS), its profile (the sandbox,
//                hire/runconfig.ts), its mode. Talk in that thread at any other time is a chat.
//   onAnswer()   what an answer on a task's ask does to the task: a hand-in's yes is done (or,
//                at Ship, the merge), its no is a send-back to build; a proposal's yes is a new
//                task, given at once (in the line).
// The process (docs/plans/process.md W2): a task moves through its steps, brief, design, plan,
// build, verify, ship, each held by its step's owner (ownerFor: by role, else who has it). The
// holder ends its step with hand_over (the gate picks the next step and holder, who gets its turn
// in the thread) or, at plan, split_task (parts in their own threads, in the whole task's copy;
// the last part in sends the whole task to verify). tick() gives the turns owed: a new holder's,
// once free, and the line, a todo task given to a Weemuu that holds no other doing task (and
// whose waits-for is handed in).
// Hard limits (every mode): the agent is live (a trial: a hire not yet live), not paused, has no
// other task run open; the project is at Read or more; the budget is runClaude's own check.
import type pg from "pg";
import { LEAN_TASK_TOOLS } from "@workforce/agent-tools/names";
import type { RunProfile } from "../runs/args.ts";
import type { TurnRun } from "./chats.ts";
import { atLeast, levelWords } from "./access.ts";
import type { ItemView } from "./items.ts";
import { nextStep, readParts, specWords, WorkError, type LeanWork, type PlannedPart, type Step, type TaskPath, type TaskView } from "./work.ts";

export interface GateDeps {
  pool: pg.Pool;
  schema: string;
  work: Pick<LeanWork, "get" | "byId" | "setState" | "create" | "setStep" | "createPart" | "due">;
  chats: { turn(chatId: string, agentId: string, text: string): Promise<void> };
  /** The task's own copy (made once, kept across turns) and the run profile for it. */
  workspace: (t: TaskView) => Promise<{ cwd: string; profile: RunProfile; repo: string | null; repos?: string[] }>;
  /** At Ship, the owner's Ship yes merges (lean/ship.ts). */
  merge?: (t: TaskView) => Promise<void>;
  timeoutMs?: number;
  log?: (line: string) => void;
}

/** Why the task can't start now, in the owner's words; empty when it can. */
export function startProblems(t: TaskView, o: { busy: boolean }): string[] {
  const p: string[] = [];
  if (!t.agent) p.push(`${t.ref} has no Weemuu yet. Pick who does it.`);
  else {
    if (t.trial ? !["hired", "trial"].includes(t.agent.stage) : t.agent.stage !== "live") p.push(`${t.agent.name} isn't on the team.`);
    // A hire waits paused until Go live; its trial runs all the same.
    if (t.agent.paused && !t.trial) p.push(`${t.agent.name} is paused.`);
    if (o.busy) p.push(`${t.agent.name} is working on another task. It starts when that one is handed in.`);
  }
  if (!t.trial && !atLeast(t.project?.access, "read")) p.push(`${t.project?.name ?? "Its project"} is Off: nobody reads it. Set it to Read or more first.`);
  return p;
}

/** Who may hold each step, by role, first match first (docs/plans/process.md). */
export const STEP_ROLES: Record<Step, readonly string[]> = {
  brief: ["tech_lead"],
  design: ["designer", "industrial_designer"],
  plan: ["tech_lead"],
  build: ["engineer", "builder"],
  verify: ["tester", "reviewer"],
  ship: ["tech_lead"],
};

/**
 * The step's owner: whoever has it now when their role fits the step, else the first on the team
 * whose role does, else whoever has it now, else the Tech Lead, else anyone. With one Weemuu, it
 * does every step. `team`: live, unpaused Weemuus, oldest first.
 */
const STEPS_ALL: readonly Step[] = ["brief", "design", "plan", "build", "verify", "ship"];
/** Where a part may be: it has no brief or plan of its own, and ships with its whole task. */
const PART_STEPS: readonly Step[] = ["design", "build", "verify"];

export function ownerFor(step: Step, team: readonly { id: string; role: string }[], current: string | null): string | null {
  const roles = STEP_ROLES[step];
  const now = current ? team.find((a) => a.id === current) : undefined;
  if (now && roles.includes(now.role)) return now.id;
  for (const r of roles) {
    const a = team.find((x) => x.role === r);
    if (a) return a.id;
  }
  if (now) return now.id;
  return (team.find((a) => a.role === "tech_lead") ?? team[0])?.id ?? null;
}

/** Who starts a todo task: a part keeps the builder its lead named; else its step's owner. */
const holderOf = (t: Pick<TaskView, "parent" | "agent" | "step">, team: readonly { id: string; role: string }[]) =>
  t.parent && t.agent ? t.agent.id : ownerFor(t.step, team, t.agent?.id ?? null);

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What the step's holder does, and how it ends its step. */
export function stepWords(t: Pick<TaskView, "ref" | "step" | "parent"> & { spec?: TaskView["spec"] }): string {
  const part = t.parent ? ` You build ${t.ref}, a part of ${t.parent.ref} ("${t.parent.title}"); other parts may work in the same folder at the same time, so commit only your own files.` : "";
  switch (t.step) {
    case "brief":
      return "Brief: read the task and its thread, then write the brief here in a few lines: what done means, and who does which step. If it is small and clear (no design, no plan needed), say so and hand_over with path small. Then hand_over with one line for the next.";
    case "design":
      return "Design: make the design in your folder and show it with show_board (one or two options). Ask the owner to pick with ask_owner, the versions as its options. When they've picked, hand_over with what to keep. Don't propose tasks for the build here: the work is split at Plan, from the design the owner picks.";
    case "plan":
      return "Plan: start from the design the owner picked (its board, in this thread). When the work is more than one piece, split it from that design: one part per screen or flow, each with a user story (\"As a …, I want …, so that …\"), the design it builds (the board and its screens, such as EAR-1-B1 screens 1–3), the APIs and data it needs (which endpoints exist, what is missing), and its test criteria (one check per line the tester can try). Send it with submit_plan and its parts: the owner's OK makes the parts, each starts with its builder, and your step is done. One piece: submit_plan with its steps, wait for the OK, then hand_over to build with the plan in the note.";
    case "build":
      return `Build: build it in your folder and commit on its branch. Then hand_over to verify with what to try.${part}`;
    case "verify":
      return `Verify: ${t.spec ? "check each of its test criteria, one by one, and say which held; then " : ""}try to break it: run the tests, and try it the way people will, on a phone and a big screen when it has a screen. If it fails, hand_over with back: true and what failed. If it holds, ${t.parent ? `hand_over: the part is done, and ${t.parent.ref} ships once.` : "hand_in (Weemuu pushes a weemuu/ branch and opens the pull request; the owner says Ship), or close_task when there is nothing to push."}`;
    case "ship":
      return "Ship: it is with the owner now.";
  }
}

/** A step's turn: the task, where it is, and what was passed on. */
export function stepPrompt(t: Pick<TaskView, "ref" | "title" | "goal" | "note" | "step" | "parent"> & { spec?: TaskView["spec"] }, passed: string | null): string {
  return [
    `${t.ref} is yours at ${cap(t.step)}: ${t.title}`,
    // A part from the plan: its spec, the whole of it (the goal is its story).
    t.spec ? specWords(t.spec) : t.goal ? `Goal: ${t.goal}` : "",
    t.note ? `The owner's note: ${t.note}` : "",
    passed ? `Passed on to you: ${passed}` : "",
    stepWords(t),
  ].filter(Boolean).join("\n\n");
}

const MODE_WORDS: Record<string, string> = {
  plan: "Plan: read and investigate, then submit_plan and wait for the owner's OK before you change anything.",
  design: "Design: make the design, then ask the owner to pick.",
  manual: "Manual: every outward action is asked (a server change asks once for this task by itself). A small, clear task needs no plan: do it and hand it in.",
  accept_edits: "Accept edits: change files freely; outward actions are asked.",
  auto: "Auto: work it through without asking; only the hard limits stop you.",
};

/** What the task's Weemuu reads first, in its task's system prompt. */
export function taskSystem(t: TaskView, repo: string | null, repos: readonly string[] = []): string {
  const mode = t.mode ?? t.agent?.mode ?? "manual";
  return [
    `You work on task ${t.ref}${t.trial ? " (your trial, before you join the team)" : ""}. Your folder is your own copy of ${repo ?? "the repo"}: work and commit there on a branch of your own. You are in it already: run git as git <command> (git switch -c, git add, git commit), never git -C <folder>, which is asked as a stranger's command.`,
    t.project ? `Project ${t.project.name} is at ${t.project.access}: ${levelWords(t.project.access)}` : "A trial: nothing you do leaves Weemuu.",
    // All the repos it may use: its project's to work in, the others to read.
    ...(repos.length > 1 ? [`Your repos (front ends share components and APIs: look in all of them):\n${repos.join("\n")}\nTo change a repo listed read only, or one not listed, ask with request_repo: the owner sets it on its project's page.`] : []),
    `Your mode: ${MODE_WORDS[mode] ?? MODE_WORDS.manual}`,
    "The owner doesn't want to be asked all the time, and Honest by default says when to ask: settle details yourself, and ask (ask_owner, submit_plan) only when your mode or a limit requires it, or once when you're unsure, with your best guesses.",
    t.trial
      ? "Finish with hand_in (code: your branch and commit; Weemuu pushes a weemuu/ branch and opens the pull request) or close_task (nothing to push). Then end your turn."
      : `The process: brief, design, plan, build, verify, ship; one step at a time, each with its owner, handed over in this thread. You have it at ${cap(t.step)}. ${stepWords(t)} After a hand_over, end your turn.`,
    // The Tech Lead keeps the parts in line with the owner's decisions.
    ...(t.agent?.role === "Tech Lead" && !t.trial ? ["As Tech Lead: when the owner's decision changes what the designs show (a feature dropped or changed), add_part a design follow-up for the designer at once, with why; to move a task of this project to another step, move_task, with why. Say both in the thread."] : []),
  ].join("\n");
}

/** The first turn: the task itself. */
export function taskPrompt(t: TaskView, again: boolean): string {
  return [
    again ? `Go on with ${t.ref}: Weemuu stopped your last run (a restart). Look at what is in your folder, then carry on.` : `Your task ${t.ref}: ${t.title}`,
    t.goal ? `Goal: ${t.goal}` : "",
    t.note ? `The owner's note: ${t.note}` : "",
  ].filter(Boolean).join("\n\n");
}

export function createGate(d: GateDeps) {
  const s = d.schema;
  const log = d.log ?? (() => undefined);

  /** The live, unpaused team, oldest first: who may hold a step. */
  async function team(): Promise<{ id: string; role: string; name: string }[]> {
    return (await d.pool.query<{ id: string; role: string; name: string }>(`SELECT id, role, name FROM ${s}.agent WHERE stage = 'live' AND paused_at IS NULL ORDER BY created_at, id`)).rows;
  }
  /** The last line Weemuu wrote in the thread: the handoff's note. */
  async function passedOn(chatId: string | null): Promise<string | null> {
    if (!chatId) return null;
    return (await d.pool.query<{ body: string }>(`SELECT body FROM ${s}.message WHERE chat_id = $1 AND author = 'weemuu' AND kind = 'note' ORDER BY created_at DESC, id DESC LIMIT 1`, [chatId])).rows[0]?.body ?? null;
  }
  /** A Weemuu's run is open now. */
  async function running(agentId: string): Promise<boolean> {
    return ((await d.pool.query(`SELECT 1 FROM ${s}.run WHERE agent_id = $1 AND status = 'running'`, [agentId])).rowCount ?? 0) > 0;
  }
  /** The line: a Weemuu holds another task that is doing. */
  async function holdsOther(agentId: string, taskId: string): Promise<boolean> {
    return ((await d.pool.query(`SELECT 1 FROM ${s}.task WHERE agent_id = $1 AND state = 'doing' AND id <> $2`, [agentId, taskId])).rowCount ?? 0) > 0;
  }

  /** The last part in: the whole task goes to verify. */
  async function partsIn(parentRef: string): Promise<void> {
    const p = await d.work.get(parentRef);
    if (p.state !== "doing" || !p.parts.length || p.parts.some((x) => x.state !== "done" && x.state !== "dropped")) return;
    const who = ownerFor("verify", await team(), null);
    await d.work.setStep(p.ref, "verify", { actorType: "system" }, { agentId: who, note: `All ${p.parts.length} parts are in. Try the whole of it.`, due: true });
  }

  async function busy(t: TaskView): Promise<boolean> {
    if (!t.agent) return false;
    const r = await d.pool.query(`SELECT 1 FROM ${s}.run WHERE agent_id = $1 AND kind = 'task' AND status = 'running' AND task_id IS DISTINCT FROM $2`, [t.agent.id, t.id]);
    return (r.rowCount ?? 0) > 0;
  }

  /** The parts, each from its spec, in the whole task's copy; the whole task waits for them at build. */
  async function makeParts(t: TaskView, parts: PlannedPart[], by: { actorType: "owner" | "agent"; agentId?: string | null }): Promise<{ message: string; parts: string[] }> {
    const all = await team();
    const named = parts.map((p) => {
      const who = p.who ? all.find((a) => a.name.toLowerCase() === p.who!.toLowerCase()) : undefined;
      if (p.who && !who) throw new WorkError("bad_input", "parts", `No one called ${p.who.slice(0, 40)} is on the team.`);
      return { title: p.title, spec: { story: p.story, design: p.design, api: p.api, tests: p.tests }, agentId: who?.id ?? ownerFor("build", all, null) };
    });
    const made: string[] = [];
    for (const p of named) made.push((await d.work.createPart(t.ref, { ...p, step: "build", queued: true }, by)).ref);
    await d.work.setStep(t.ref, "build", by, { agentId: null, note: `Split into ${made.join(", ")}.`, due: false });
    return { parts: made, message: `${t.ref} is split into ${made.join(", ")}; each starts with its owner. ${t.ref} goes to verify when they're in. End your turn now.` };
  }

  return {
    startProblems: async (ref: string) => {
      const t = await d.work.get(ref);
      return startProblems(t, { busy: await busy(t) });
    },

    /** Starts the task's work: its first turn, or the next after a restart left it doing. */
    async start(ref: string): Promise<TaskView> {
      let t = await d.work.get(ref);
      const again = t.state === "doing";
      // The step's owner holds it (a trial stays its hire's).
      if (!t.trial && !again) {
        const holder = holderOf(t, await team());
        if (holder && holder !== t.agent?.id) t = await d.work.setStep(t.ref, t.step, { actorType: "system" }, { agentId: holder });
      }
      if (!(t.state === "todo" || (again && !t.running))) throw new WorkError("bad_state", "state", t.running ? `${t.ref} is running now.` : `${t.ref} is ${t.state}.`);
      const problems = startProblems(t, { busy: await busy(t) });
      if (problems.length) throw new WorkError(problems.some((p) => p.includes("another task")) ? "busy" : "bad_state", null, problems.join(" "));
      if (!t.chatId) throw new WorkError("bad_state", null, `${t.ref} has no thread.`);
      // The copy first: a task that can't get one doesn't move to doing.
      try {
        await d.workspace(t);
      } catch (e) {
        throw new WorkError("bad_state", null, `Weemuu couldn't get ${t.ref}'s folder ready: ${(e as Error).message.slice(0, 300)}`);
      }
      if (!again) t = await d.work.setState(t.ref, "doing", { actorType: "owner" }, { from: ["todo"] });
      if (t.turnDue) await d.work.due(t.ref, false);
      await d.chats.turn(t.chatId!, t.agent!.id, again || t.trial ? taskPrompt(t, again) : stepPrompt(t, null));
      return d.work.get(t.ref);
    },

    /** chats.ts's runFor: the task's work, or null for plain talk. */
    async runFor(chatId: string, agentId: string): Promise<TurnRun | null> {
      const r = (await d.pool.query<{ id: string }>(`SELECT id FROM ${s}.task WHERE chat_id = $1 AND agent_id = $2 AND state = 'doing'`, [chatId, agentId])).rows[0];
      if (!r) return null;
      const t = await d.work.byId(r.id);
      const problems = startProblems(t, { busy: false });
      if (problems.length) throw new Error(problems.join(" "));
      const w = await d.workspace(t);
      return { taskId: t.id, cwd: w.cwd, tools: LEAN_TASK_TOOLS, profile: w.profile, system: taskSystem(t, w.repo, w.repos ?? []), mode: t.mode, ...(d.timeoutMs ? { timeoutMs: d.timeoutMs } : {}) };
    },

    /**
     * hand_over: the holder ends its step. The gate picks the next step (back: from verify to build)
     * and its owner, who gets its turn once free (tick). A part's verify ends the part; the last
     * part in sends the whole task to verify.
     */
    async handOver(t: TaskView, body: Record<string, unknown>): Promise<{ message: string }> {
      if (t.state !== "doing") throw new WorkError("bad_state", null, `${t.ref} is ${t.state}; hand over while you work on it.`);
      const note = typeof body.note === "string" ? body.note.trim() : "";
      if (!note || note.length > 600) throw new WorkError("bad_input", "note", "Send note: one or two lines for whoever has it next (at most 600 characters).");
      const path: TaskPath | undefined = body.path === "small" || body.path === "full" ? body.path : undefined;
      if (path && t.step !== "brief") throw new WorkError("bad_input", "path", "The path is set at the brief.");
      const back = body.back === true;
      if (back && t.step !== "verify") throw new WorkError("bad_input", "back", "back goes from verify to build.");
      if (t.step === "ship") throw new WorkError("bad_state", null, `${t.ref} is with the owner.`);
      const next: Step | null = back ? "build" : nextStep(t.step, path ?? t.path);
      if (next === "ship" || next === null) {
        if (!t.parent) throw new WorkError("bad_state", null, "At verify, finish with hand_in (code), or close_task when there is nothing to push.");
        // A part is done: its whole task ships once.
        await d.work.setStep(t.ref, "ship", { actorType: "agent", agentId: t.agent?.id ?? null }, { note });
        await d.work.setState(t.ref, "review", { actorType: "agent", agentId: t.agent?.id ?? null }, { from: ["doing"] });
        await d.work.setState(t.ref, "done", { actorType: "system" }, { from: ["review"] });
        await partsIn(t.parent.ref);
        return { message: `${t.ref} is done; ${t.parent.ref} ships once, when its parts are in. End your turn now.` };
      }
      const all = await team();
      const holder = ownerFor(next, all, t.agent?.id ?? null);
      await d.work.setStep(t.ref, next, { actorType: "agent", agentId: t.agent?.id ?? null }, { agentId: holder, note, ...(path ? { path } : {}), due: true });
      const name = all.find((a) => a.id === holder)?.name ?? "the team";
      return { message: holder === t.agent?.id ? `${t.ref} is at ${cap(next)} now, still yours: end your turn, and Weemuu brings you back for it.` : `${t.ref} is ${name}'s now, at ${cap(next)}. End your turn now.` };
    },

    /**
     * The owner moves a task on Work's Pipeline: to any step but Ship (that is a hand-in and the owner's Ship yes), its holder by the
     * step's role, its turn owed. A task with parts moves its open parts, between design, build and
     * verify. A run going now is never moved under its Weemuu: that task is left, and said why.
     */
    async move(ref: string, to: unknown, by: { agentId: string; name: string; why: string } | null = null): Promise<{ moved: string[]; left: { ref: string; why: string }[] }> {
      const actor = by ? { actorType: "agent" as const, agentId: by.agentId } : { actorType: "owner" as const };
      const said = by ? `Moved by ${by.name}: ${by.why}` : "Moved by the owner.";
      if (!STEPS_ALL.includes(to as Step)) throw new WorkError("bad_input", "step", "step: brief, design, plan, build or verify.");
      const step = to as Step;
      if (step === "ship") throw new WorkError("bad_input", "step", "Ship comes from a hand-in and your Ship yes, not a move.");
      const t = await d.work.get(ref);
      const one = async (x: TaskView): Promise<string | null> => {
        if (x.state === "done" || x.state === "dropped") return `${x.ref} is ${x.state}.`;
        if (x.parent && !PART_STEPS.includes(step)) return `A part moves between design, build and verify.`;
        if (x.running) return `${x.agent?.name ?? "Its Weemuu"} is working on ${x.ref} now: move it when this turn ends.`;
        if (x.step === step) return null;
        const all = await team();
        const holder = ownerFor(step, all, x.agent?.id ?? null);
        if (x.state === "review") await d.work.setState(x.ref, "doing", actor, { from: ["review"], note: said });
        await d.work.setStep(x.ref, step, actor, { agentId: holder, note: said, due: true });
        return null;
      };
      const targets = t.parts.length ? (await Promise.all(t.parts.filter((p) => p.state !== "done" && p.state !== "dropped").map((p) => d.work.get(p.ref)))) : [t];
      if (t.parts.length && !PART_STEPS.includes(step)) throw new WorkError("bad_input", "step", `${t.ref}'s parts move between design, build and verify.`);
      if (t.parent && !PART_STEPS.includes(step)) throw new WorkError("bad_input", "step", "A part moves between design, build and verify.");
      const moved: string[] = [];
      const left: { ref: string; why: string }[] = [];
      for (const x of targets) {
        const why = await one(x);
        if (why) left.push({ ref: x.ref, why });
        else moved.push(x.ref);
      }
      if (!moved.length && left.length) throw new WorkError("bad_state", null, left.map((l) => l.why).join(" "));
      return { moved, left };
    },

    /**
     * add_part: the Tech
     * Lead adds a part to a task whose parts are being built, such as a design follow-up for the
     * designer when a decision changed what the designs show. Its holder starts it by itself.
     */
    async addPart(t: TaskView, body: Record<string, unknown>, by: { agentId: string; name: string }): Promise<{ message: string; part: string }> {
      const whole = t.parent ? await d.work.get(t.parent.ref) : t;
      if (whole.state !== "doing" || whole.step !== "build" || !whole.parts.length) throw new WorkError("bad_state", null, `${whole.ref} isn't being built in parts: add a part while its parts are built (or split it at its plan).`);
      const why = typeof body.why === "string" ? body.why.trim().slice(0, 600) : "";
      if (!why) throw new WorkError("bad_input", "why", "Send why: the decision that makes this part needed, in a line.");
      const [p] = readParts([body, { title: "x", story: "x", tests: ["x"] }]);
      const step: Step = body.step === "build" || body.step === "verify" ? body.step : "design";
      const all = await team();
      const who = p!.who ? all.find((a) => a.name.toLowerCase() === p!.who!.toLowerCase()) : undefined;
      if (p!.who && !who) throw new WorkError("bad_input", "who", `No one called ${p!.who.slice(0, 40)} is on the team.`);
      const made = await d.work.createPart(whole.ref, { title: p!.title, spec: { story: p!.story, design: p!.design, api: p!.api, tests: p!.tests }, agentId: who?.id ?? ownerFor(step, all, null), step, queued: true, said: `Added by ${by.name}: ${why}` }, { actorType: "agent", agentId: by.agentId });
      return { part: made.ref, message: `${made.ref} is added at ${cap(step)}${made.agent ? `, ${made.agent.name} has it` : ""}; it starts by itself.` };
    },

    /** A hand-in or close: the task is at Ship, with the owner. */
    async handedIn(ref: string): Promise<void> {
      const t = await d.work.get(ref);
      if (t.step !== "ship") await d.work.setStep(t.ref, "ship", { actorType: "system" }, { due: false });
    },

    /** split_task: at plan, the lead splits the work into parts (2 to 6), each in the line of its owner. */
    async split(t: TaskView, body: Record<string, unknown>): Promise<{ message: string; parts: string[] }> {
      if (t.state !== "doing" || t.step !== "plan") throw new WorkError("bad_state", null, "Split a task at its plan.");
      if (t.parent) throw new WorkError("bad_state", null, "A part has no parts.");
      if (t.parts.length) throw new WorkError("bad_state", null, `${t.ref} has parts already.`);
      return makeParts(t, readParts(body.parts), { actorType: "agent", agentId: t.agent?.id ?? null });
    },

    /**
     * The turns owed (every half minute, wire/lean.ts): a new holder's turn once its Weemuu is free,
     * and the line, oldest first: a todo task starts when its holder holds no other doing task and
     * what it waits for is handed in.
     */
    async tick(): Promise<void> {
      const due = (await d.pool.query<{ id: string }>(`SELECT id FROM ${s}.task WHERE turn_due AND state IN ('todo', 'doing') AND NOT trial ORDER BY created_at, id LIMIT 50`)).rows;
      const all = await team();
      const taken = new Set<string>();
      for (const { id } of due) {
        try {
          const t = await d.work.byId(id);
          if (t.state === "doing") {
            if (!t.agent || !t.chatId) {
              await d.work.due(t.ref, false);
              continue;
            }
            if (taken.has(t.agent.id) || t.agent.paused || (await running(t.agent.id))) continue;
            taken.add(t.agent.id);
            await d.work.due(t.ref, false);
            await d.chats.turn(t.chatId, t.agent.id, stepPrompt(t, await passedOn(t.chatId))).catch(async (e: unknown) => {
              // The thread is mid-reply: next time.
              await d.work.due(t.ref, true);
              log(`gate: ${t.ref}'s turn waits: ${(e as Error).message}`);
            });
            continue;
          }
          if (t.waitsFor && t.waitsFor.state !== "review" && t.waitsFor.state !== "done") continue;
          const holder = holderOf(t, all);
          if (!holder || taken.has(holder) || (await holdsOther(holder, t.id)) || (await running(holder))) continue;
          taken.add(holder);
          await this.start(t.ref).catch(async (e: unknown) => {
            if (e instanceof WorkError && e.code === "busy") return;
            await d.work.due(t.ref, false);
            log(`gate: ${t.ref} didn't start: ${(e as Error).message}`);
          });
        } catch (e) {
          log(`gate: tick on a task failed: ${(e as Error).message}`);
        }
      }
    },

    /** An answer on a task's ask (lean/items.ts resume, before the Weemuu is resumed). */
    async onAnswer(item: ItemView, outcome: "yes" | "no"): Promise<void> {
      try {
        // A plan with parts (the split from the picked design): the owner's OK makes them.
        if (item.kind === "plan" && outcome === "yes" && item.taskRef && Array.isArray((item.payload as { parts?: unknown }).parts)) {
          const t = await d.work.get(item.taskRef);
          if (t.state === "doing" && t.step === "plan" && !t.parent && !t.parts.length) await makeParts(t, readParts((item.payload as { parts: unknown }).parts), { actorType: "owner" });
          return;
        }
        if (item.kind === "proposal" && outcome === "yes") {
          const p = item.payload as { title?: unknown; goal?: unknown; projectId?: unknown; agentId?: unknown };
          // Given at once: in the line.
          await d.work.create({ projectId: p.projectId, title: p.title, goal: p.goal ?? "", agentId: p.agentId ?? null, queued: true, cameFrom: { kind: "proposal", itemId: item.id, chatId: item.chatId } }, { actorType: "owner" });
          return;
        }
        if (!item.taskRef || (item.kind !== "result_to_review" && item.kind !== "ship")) return;
        const t = await d.work.get(item.taskRef);
        if (t.state !== "review") return;
        if (outcome === "no") {
          await d.work.setState(t.ref, "doing", { actorType: "owner" }, { from: ["review"], note: item.answer?.note ?? "Sent back." });
          if (t.step !== "build") await d.work.setStep(t.ref, "build", { actorType: "owner" }, { note: item.answer?.note ?? "Sent back." });
          return;
        }
        if (item.kind === "ship" && d.merge) return d.merge(t);
        await d.work.setState(t.ref, "done", { actorType: "owner" }, { from: ["review"] });
      } catch (e) {
        log(`gate: the answer to ${item.kind} didn't move its task: ${(e as Error).message}`);
      }
    },
  };
}

export type Gate = ReturnType<typeof createGate>;

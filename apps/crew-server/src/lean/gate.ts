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
//                at Ship, the merge), its no is a send-back; a proposal's yes is a new task.
// Hard limits (every mode): the agent is live (a trial: a hire not yet live), not paused, has no
// other task run open; the project is at Read or more; the budget is runClaude's own check.
import type pg from "pg";
import { LEAN_TASK_TOOLS } from "@workforce/agent-tools/names";
import type { RunProfile } from "../runs/args.ts";
import type { TurnRun } from "./chats.ts";
import { atLeast, levelWords } from "./access.ts";
import type { ItemView } from "./items.ts";
import { WorkError, type LeanWork, type TaskView } from "./work.ts";

export interface GateDeps {
  pool: pg.Pool;
  schema: string;
  work: Pick<LeanWork, "get" | "byId" | "setState" | "create">;
  chats: { turn(chatId: string, agentId: string, text: string): Promise<void> };
  /** The task's own copy (made once, kept across turns) and the run profile for it. */
  workspace: (t: TaskView) => Promise<{ cwd: string; profile: RunProfile; repo: string | null }>;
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

const MODE_WORDS: Record<string, string> = {
  plan: "Plan: read and investigate, then submit_plan and wait for the owner's OK before you change anything.",
  design: "Design: make the design, then ask the owner to pick.",
  manual: "Manual: every outward action is asked (a server change asks once for this task by itself). A small, clear task needs no plan: do it and hand it in.",
  accept_edits: "Accept edits: change files freely; outward actions are asked.",
  auto: "Auto: work it through without asking; only the hard limits stop you.",
};

/** What the task's Weemuu reads first, in its task's system prompt. */
export function taskSystem(t: TaskView, repo: string | null): string {
  const mode = t.mode ?? t.agent?.mode ?? "manual";
  return [
    `You work on task ${t.ref}${t.trial ? " (your trial, before you join the team)" : ""}. Your folder is your own copy of ${repo ?? "the repo"}: work and commit there on a branch of your own.`,
    t.project ? `Project ${t.project.name} is at ${t.project.access}: ${levelWords(t.project.access)}` : "A trial: nothing you do leaves Weemuu.",
    `Your mode: ${MODE_WORDS[mode] ?? MODE_WORDS.manual}`,
    "The owner doesn't want to be asked all the time, and Honest by default says when to ask: settle details yourself, and ask (ask_owner, submit_plan) only when your mode or a limit requires it, or once when you're unsure, with your best guesses.",
    "Finish with hand_in (code: your branch and commit; Weemuu pushes a weemuu/ branch and opens the pull request) or close_task (nothing to push). Then end your turn.",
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

  async function busy(t: TaskView): Promise<boolean> {
    if (!t.agent) return false;
    const r = await d.pool.query(`SELECT 1 FROM ${s}.run WHERE agent_id = $1 AND kind = 'task' AND status = 'running' AND task_id IS DISTINCT FROM $2`, [t.agent.id, t.id]);
    return (r.rowCount ?? 0) > 0;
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
      await d.chats.turn(t.chatId!, t.agent!.id, taskPrompt(t, again));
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
      return { taskId: t.id, cwd: w.cwd, tools: LEAN_TASK_TOOLS, profile: w.profile, system: taskSystem(t, w.repo), mode: t.mode, ...(d.timeoutMs ? { timeoutMs: d.timeoutMs } : {}) };
    },

    /** An answer on a task's ask (lean/items.ts resume, before the Weemuu is resumed). */
    async onAnswer(item: ItemView, outcome: "yes" | "no"): Promise<void> {
      try {
        if (item.kind === "proposal" && outcome === "yes") {
          const p = item.payload as { title?: unknown; goal?: unknown; projectId?: unknown; agentId?: unknown };
          await d.work.create({ projectId: p.projectId, title: p.title, goal: p.goal ?? "", agentId: p.agentId ?? null }, { actorType: "owner" });
          return;
        }
        if (!item.taskRef || (item.kind !== "result_to_review" && item.kind !== "ship")) return;
        const t = await d.work.get(item.taskRef);
        if (t.state !== "review") return;
        if (outcome === "no") {
          await d.work.setState(t.ref, "doing", { actorType: "owner" }, { from: ["review"], note: item.answer?.note ?? "Sent back." });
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

// The watchdog over lean runs (part 8; plan section 3, "Catch everything else within seconds").
// Its rules are fixed here, since no page sets them (no watchdog_rule table):
//   stuck    a run that made no progress for STUCK_AFTER_MS (watchdog/stuck.ts: a new, distinct
//            tool call, a commit, a hand-in or a progress line counts; the same call again doesn't)
//   looping  a run whose last LOOP_REPEATS tool calls were one and the same call
// Either way Weemuu stops it as runClaude stops any run (runner.stop: SIGINT, SIGTERM after the
// grace, SIGKILL after twice that), never pauses its Weemuu, and writes it to the task log once.
// The run's thread then gets one stop line saying why (lean/chat-reply.ts stopOf: "stuck" or
// "looping"), so the owner sees it where the Weemuu was working and can say how to go on.
// It watches only the runs this process holds (runner.live()): one a restart left is lost already.
import type pg from "pg";
import { StepParser, type Step } from "../now/steps.ts";
import type { RunStore } from "../runs/store.ts";
import { appendInTransaction } from "../tasklog/store.ts";
import { lastProgressAt, STUCK_AFTER_MS } from "../watchdog/stuck-rule.ts";

/** The same call this many times in a row is a loop. */
export const LOOP_REPEATS = 6;
/** How often the watchdog looks. */
export const WATCH_EVERY_MS = 30_000;
/** What a watchdog stop's exit reason starts with, after runClaude's "stopped: ". */
export const WATCHDOG_STUCK = "watchdog: stuck";
export const WATCHDOG_LOOPING = "watchdog: looping";

const NOT_A_CALL = new Set<Step["kind"]>(["start", "say", "end", "other"]);
const callKey = (s: Step) => `${s.kind}\u0000${s.about ?? s.title}`;

export type Verdict = { rule: "stuck" | "looping"; why: string } | null;

/** What the rules say about a run now, from its steps (oldest first). Pure. */
export function verdict(now: number, startedAt: string, steps: readonly Step[], stuckAfterMs = STUCK_AFTER_MS): Verdict {
  const calls = steps.filter((s) => !NOT_A_CALL.has(s.kind));
  const tail = calls.slice(-LOOP_REPEATS);
  if (tail.length === LOOP_REPEATS && tail.every((s) => callKey(s) === callKey(tail[0]!))) return { rule: "looping", why: `${WATCHDOG_LOOPING}, the same step ${LOOP_REPEATS} times in a row (${tail[0]!.title.slice(0, 80)})` };
  const quiet = now - lastProgressAt(startedAt, steps, [], []);
  if (quiet >= stuckAfterMs) return { rule: "stuck", why: `${WATCHDOG_STUCK}, no progress for ${Math.max(1, Math.round(quiet / 60_000))} minutes` };
  return null;
}

export interface WatchdogDeps {
  pool: pg.Pool;
  schema: string;
  runner: { live(): string[]; stop(runId: string, why: string): boolean };
  runs: Pick<RunStore, "get" | "log">;
  /** Dev only (CREW_WATCHDOG_STUCK_MS): a shorter stuck rule for a click-through. */
  stuckAfterMs?: number;
  now?: () => number;
  log?: (line: string) => void;
}

export function createLeanWatchdog(d: WatchdogDeps) {
  const now = d.now ?? Date.now;
  const seen = new Map<string, { parser: StepParser; after: number }>();
  const stopped = new Set<string>();
  let running: Promise<string[]> | null = null;
  let timer: NodeJS.Timeout | null = null;

  async function stepsOf(runId: string, cwd: string | null): Promise<Step[]> {
    let s = seen.get(runId);
    if (!s) seen.set(runId, (s = { parser: new StepParser({ cwd }), after: -1 }));
    for (;;) {
      const chunks = await d.runs.log(runId, s.after, 2000);
      if (!chunks.length) break;
      s.parser.feedLog(chunks.map((c) => JSON.stringify(c)).join("\n"));
      s.after = chunks.at(-1)!.seq;
      if (chunks.length < 2000) break;
    }
    return s.parser.steps;
  }

  async function pass(): Promise<string[]> {
    const live = new Set(d.runner.live());
    for (const id of seen.keys()) if (!live.has(id)) seen.delete(id);
    const out: string[] = [];
    for (const runId of live) {
      if (stopped.has(runId)) continue;
      try {
        const run = await d.runs.get(runId);
        if (!run?.open) continue;
        const v = verdict(now(), run.startedAt, await stepsOf(runId, run.cwd), d.stuckAfterMs);
        if (!v) continue;
        if (!d.runner.stop(runId, v.why)) continue;
        stopped.add(runId);
        out.push(runId);
        const name = (await d.pool.query<{ name: string }>(`SELECT name FROM ${d.schema}.agent WHERE id = $1`, [run.agentId])).rows[0]?.name ?? "A Weemuu";
        const c = await d.pool.connect();
        try {
          await c.query("BEGIN");
          await appendInTransaction(c, [
            {
              at: new Date(now()).toISOString(),
              actorType: "system",
              actorId: "crew-watchdog",
              agentId: run.agentId,
              runId,
              taskId: null,
              action: `watchdog.${v.rule}`,
              targetType: "run",
              targetId: runId,
              summary: `Weemuu's watchdog stopped ${name}'s run: ${v.why.replace(/^watchdog: /, "")}`.slice(0, 300),
              details: { rule: v.rule, chatId: run.chatId, taskId: run.taskId },
              decision: "stop",
              source: "crew",
              sourceId: `watchdog:${v.rule}:${runId}`,
            },
          ]);
          await c.query("COMMIT");
        } catch (e) {
          await c.query("ROLLBACK").catch(() => undefined);
          throw e;
        } finally {
          c.release();
        }
        d.log?.(`watchdog stopped run ${runId}: ${v.rule}`);
      } catch (e) {
        d.log?.(`watchdog: run ${runId} not checked: ${(e as Error).name}`);
      }
    }
    for (const id of stopped) if (!live.has(id)) stopped.delete(id);
    return out;
  }

  return {
    /** One pass over the live runs; a pass already going is shared. Returns the runs it stopped. */
    check(): Promise<string[]> {
      running ??= pass().finally(() => {
        running = null;
      });
      return running;
    },
    start(everyMs = WATCH_EVERY_MS): void {
      if (timer) return;
      timer = setInterval(() => void this.check().catch(() => undefined), everyMs);
      timer.unref();
    },
    stop(): void {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}

export type LeanWatchdog = ReturnType<typeof createLeanWatchdog>;

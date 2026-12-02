// The keeper's review of a hand-in (docs/plans/keepers.md §4): when a hand-in
// touches a codebase or a design system that another live Weemuu keeps (lean/keeps.ts), that
// keeper looks first, in one short no-tools run, before the hand-in reaches the owner. It is NOT a
// gate: the owner's Ship yes stays the only one (lean/gate.ts, lean/ship.ts), and the review never
// blocks for long.
//   reviewers  who looks: the repo's keeper, and the project's design system's keeper when a
//              changed file is part of the design system (touchesDesign: a file its library was
//              read from, a token or theme file, or a design file, spaces/design-files.ts); never
//              the author; live and not paused only. close_task never asks.
//   begin      writes each keeper's entry (looking) on the hand-in, then runs the reviews side by
//              side in the background; hand_in answers the author at once.
//   the run    kind review, `--tools ""`, `--setting-sources ""`, an empty folder: the keeper reads
//              only what it is handed (the task, what changed, how to check it, the docs line, the
//              changed files with lines added and removed) and answers strict JSON
//              {"verdict": "pass" | "send_back", "line"}. Its own prompt parts, so it knows what it keeps.
//   finish     pass: the owner's ask is raised, its card says "<keeper> looked: <line>". send back:
//              the task goes back to doing and its author is told in its thread; after
//              MAX_SEND_BACKS on one task the next goes to the owner ("would send it back"), so it
//              never loops. A run that fails, answers badly or takes longer than REVIEW_MS: the ask
//              is raised with "<keeper> couldn't look".
//   sweep      a review left looking by a restart, older than SWEEP_AFTER_MS, finishes as couldn't look.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type pg from "pg";
import { jsonOf } from "../describe/template.ts";
import type { RunResult, RunSpec } from "../runs/runner.ts";
import { systemPrompt, type PromptCompany } from "../runs/skills.ts";
import type { RunStore } from "../runs/store.ts";
import { isDesignFile } from "../spaces/design-files.ts";
import type { ItemView } from "./items.ts";
import type { Keeper, LeanKeeps } from "./keeps.ts";
import { resultText } from "./show.ts";
import type { HandInView, LeanWork, TaskView } from "./work.ts";

export const REVIEW_MS = 5 * 60_000;
export const SWEEP_AFTER_MS = 6 * 60_000;
export const MAX_SEND_BACKS = 2;
const MAX_LINE = 300;
const MAX_FILES = 60;

export type ReviewState = "looking" | "pass" | "send_back" | "couldnt";
export interface ReviewEntry {
  keeperId: string;
  name: string;
  what: string[];
  state: ReviewState;
  line: string | null;
  /** The author's run that handed in (the owner's ask is raised as its). */
  runId: string;
  at: string;
  doneAt: string | null;
  /** A send back past MAX_SEND_BACKS: the owner sees it instead. */
  over?: boolean;
}
/** What the owner's card shows of each keeper's look. */
export interface CardKeeper {
  name: string;
  state: Exclude<ReviewState, "looking">;
  line: string | null;
}
export type Raise = (t: TaskView, caller: { runId: string; agentId: string }, keepers: CardKeeper[]) => Promise<ItemView>;

/** The keeper's own words for its look: the system part of the run. */
export const REVIEW_OWN =
  "You are reviewing a teammate's hand-in as the keeper of what it touches. You have no tools and see only what is in the message. Judge only what you keep: its structure, conventions and docs. Send it back only for something that breaks them; a matter of taste passes with a note. Answer with the JSON object only.";

/** The message the keeper reads. Pure, so its words are tested. */
export function reviewPrompt(t: Pick<TaskView, "ref" | "title">, author: string, what: readonly string[], h: Pick<HandInView, "report" | "files" | "moreFiles">): string {
  const files = h.files.slice(0, MAX_FILES).map((f) => `- ${f.path}${f.added === null ? "" : ` +${f.added}`}${f.removed === null ? "" : ` -${f.removed}`}${touchesDesign([f.path], new Set()) ? " (design system)" : ""}`);
  return [
    `${author} handed in ${t.ref}: ${t.title}`,
    `It touches what you keep: ${what.join("; ")}.`,
    `What changed: ${h.report.changed}`,
    `How to check it: ${h.report.howToCheck}`,
    `Design system and docs: ${h.report.docs ?? "not said"}`,
    `Files changed (lines added and removed):\n${files.join("\n") || "- none listed"}${h.moreFiles || h.files.length > MAX_FILES ? "\n- and more" : ""}`,
    'Answer with JSON only: {"verdict": "pass" or "send_back", "line": "one or two short lines: what you saw, or what to fix"}.',
  ].join("\n\n");
}

const TOKEN_FILE = /(^|\/)(design-)?(tokens?|theme)[^/]*\.(json|ts|js|css|scss)$/i;

/**
 * Whether a changed path is part of the design system: a file its library was read from (a design
 * item's source_key, read:<repo>:<file>#<name>), a token or theme file, or a design file.
 */
export function touchesDesign(paths: readonly string[], sources: ReadonlySet<string>): boolean {
  return paths.some((p) => sources.has(p) || TOKEN_FILE.test(p) || isDesignFile(p));
}

/** The keeper's answer, or null when it isn't one. */
export function readVerdict(text: string | null): { verdict: "pass" | "send_back"; line: string } | null {
  if (!text) return null;
  const v = jsonOf(text) as { verdict?: unknown; line?: unknown } | null;
  if (!v || typeof v !== "object" || (v.verdict !== "pass" && v.verdict !== "send_back") || typeof v.line !== "string") return null;
  const line = v.line.replace(/\s+/g, " ").trim();
  if (!line) return null;
  return { verdict: v.verdict, line: line.length > MAX_LINE ? `${line.slice(0, MAX_LINE - 1)}…` : line };
}

/** What the author is told when a keeper sends the hand-in back. */
export function sentBackText(entries: readonly ReviewEntry[]): string {
  const said = entries.filter((e) => e.state === "send_back").map((e) => `${e.name} keeps ${e.what.join(" and ")} and sent your hand-in back: "${e.line}"`);
  return `${said.join(" ")} Work on what they said, commit, and hand in again.`;
}

export interface KeeperReviewDeps {
  pool: pg.Pool;
  schema: string;
  keeps: Pick<LeanKeeps, "reviewers">;
  work: Pick<LeanWork, "get" | "setState">;
  /** The keeper's prompt parts (lean/company.ts forRun), so it knows what it keeps. */
  company: { forRun(agentId: string, projectId: string | null): Promise<PromptCompany> } | null;
  /** runs/runner.ts runClaude and the store to read its answer back; null: no runs (every look is "couldn't"). */
  runClaude: ((spec: RunSpec) => Promise<RunResult>) | null;
  runs: Pick<RunStore, "log"> | null;
  model: string;
  /** The author's next turn in the task's thread (lean/chats.ts turn). */
  turn: (chatId: string, agentId: string, text: string) => Promise<void>;
  timeoutMs?: number;
  /** How long a send back waits for the author's reply in flight before it gives up on telling it. */
  turnWaitMs?: number;
  now?: () => number;
  log?: (line: string) => void;
}

export function createKeeperReview(d: KeeperReviewDeps) {
  const { pool, schema: s } = d;
  const now = d.now ?? Date.now;
  const limit = d.timeoutMs ?? REVIEW_MS;
  const inFlight = new Set<Promise<void>>();
  const iso = () => new Date(now()).toISOString();

  /** One no-tools run as the keeper; its answer's text, or null. Never longer than the limit. */
  async function ask(keeperId: string, projectId: string | null, prompt: string): Promise<string | null> {
    if (!d.runClaude || !d.runs) return null;
    const a = (await pool.query<{ personality: string | null; values: string | null }>(`SELECT personality, "values" FROM ${s}.agent WHERE id = $1`, [keeperId])).rows[0];
    const co = d.company ? await d.company.forRun(keeperId, projectId).catch(() => ({})) : {};
    const dir = await mkdtemp(join(tmpdir(), "weemuu-review-"));
    let timer: NodeJS.Timeout | undefined;
    try {
      const run = d.runClaude({
        agent: { id: keeperId, mode: "plan", model: d.model },
        kind: "review",
        prompt,
        system: systemPrompt(REVIEW_OWN, a ?? {}, [], co),
        cwd: dir,
        tools: [],
        profile: { args: ["--tools", "", "--setting-sources", ""] },
        limits: { timeoutMs: limit },
        mode: "plan",
      });
      const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), limit + Math.min(5_000, limit))));
      const r = await Promise.race([run, late]);
      if (!r || r.status !== "done") return null;
      let out = "";
      for (let after = -1; ; ) {
        const chunks = await d.runs.log(r.runId, after, 5000);
        if (!chunks.length) break;
        out += chunks.map((c) => c.chunk).join("");
        after = chunks.at(-1)!.seq;
      }
      return resultText(out);
    } catch (e) {
      d.log?.(`keeper review: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    } finally {
      clearTimeout(timer);
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  const card = (entries: readonly ReviewEntry[]): CardKeeper[] => entries.map((e) => ({ name: e.name, state: e.state === "looking" ? "couldnt" : e.state, line: e.state === "couldnt" ? null : e.line }));

  /** The latest hand-in's entries, locked; null when there are none. */
  async function locked(c: pg.PoolClient, taskId: string): Promise<{ id: string; entries: ReviewEntry[] } | null> {
    const h = (await c.query<{ id: string; keeper_review: ReviewEntry[] | null }>(`SELECT id, keeper_review FROM ${s}.hand_in WHERE task_id = $1 ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, [taskId])).rows[0];
    return h?.keeper_review ? { id: h.id, entries: h.keeper_review } : null;
  }

  async function tx<T>(f: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const out = await f(c);
      await c.query("COMMIT");
      return out;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }

  /** Tells the author in its thread, once its reply in flight is done. */
  async function tell(chatId: string, agentId: string, text: string): Promise<void> {
    const deadline = now() + (d.turnWaitMs ?? 10 * 60_000);
    for (;;) {
      try {
        return await d.turn(chatId, agentId, text);
      } catch (e) {
        if ((e as { code?: unknown }).code !== "replying" || now() > deadline) return d.log?.(`keeper review: couldn't tell the author: ${(e as Error).message}`);
        await new Promise((r) => setTimeout(r, 500));
      }
    }
  }

  /**
   * Every look is in (or given up on): the owner's ask, or the task back to its author. Only the
   * first finish of a hand-in acts (the sweep and a late run may both get here).
   */
  async function finish(taskRef: string, results: Map<string, { state: Exclude<ReviewState, "looking">; line: string | null }>, raise: Raise, all = false): Promise<void> {
    const t = await d.work.get(taskRef);
    const got = await tx(async (c) => {
      const h = await locked(c, t.id);
      if (!h || !h.entries.some((e) => e.state === "looking")) return null;
      const earlier = (await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${s}.hand_in WHERE task_id = $1 AND id <> $2 AND keeper_review @> '[{"state": "send_back"}]'::jsonb AND NOT keeper_review @> '[{"over": true}]'::jsonb`, [t.id, h.id])).rows[0]!.n;
      const entries = h.entries.map((e) => {
        const r = results.get(e.keeperId) ?? (all ? { state: "couldnt" as const, line: null } : null);
        return r && e.state === "looking" ? { ...e, ...r, doneAt: iso() } : e;
      });
      if (entries.some((e) => e.state === "looking")) {
        await c.query(`UPDATE ${s}.hand_in SET keeper_review = $2 WHERE id = $1`, [h.id, JSON.stringify(entries)]);
        return null;
      }
      const back = entries.some((e) => e.state === "send_back");
      const final = back && earlier >= MAX_SEND_BACKS ? entries.map((e) => (e.state === "send_back" ? { ...e, over: true } : e)) : entries;
      await c.query(`UPDATE ${s}.hand_in SET keeper_review = $2 WHERE id = $1`, [h.id, JSON.stringify(final)]);
      return { entries: final, back: back && earlier < MAX_SEND_BACKS };
    });
    if (!got || t.state !== "review") return;
    const caller = { runId: got.entries[0]!.runId, agentId: t.agent?.id ?? "" };
    if (got.back) {
      const keeper = got.entries.find((e) => e.state === "send_back")!;
      const text = sentBackText(got.entries);
      await d.work.setState(t.ref, "doing", { actorType: "agent", agentId: keeper.keeperId }, { from: ["review"], note: text.slice(0, 4000) });
      if (t.chatId && t.agent) await tell(t.chatId, t.agent.id, text);
      return;
    }
    await raise(t, caller, card(got.entries));
  }

  async function look(t: TaskView, e: { keeper: Keeper; what: string[] }): Promise<{ state: Exclude<ReviewState, "looking">; line: string | null }> {
    if (!t.handIn) return { state: "couldnt", line: null };
    const got = readVerdict(await ask(e.keeper.id, t.project?.id ?? null, reviewPrompt(t, t.agent?.name ?? "A teammate", e.what, t.handIn)));
    return got ? { state: got.verdict, line: got.line } : { state: "couldnt", line: null };
  }

  return {
    /** Who looks at this hand-in before the owner: never its author. Empty: no review. */
    async reviewers(t: TaskView, authorId: string): Promise<{ keeper: Keeper; what: string[] }[]> {
      const h = t.handIn;
      if (!h?.commit || t.trial) return [];
      const sources = new Set<string>();
      if (t.project) {
        const r = await pool.query<{ k: string }>(
          `SELECT d.source_key AS k FROM ${s}.design_item d JOIN ${s}.project p ON p.id = $1 WHERE (d.brand_id = p.brand_id OR d.project_id = p.id) AND d.source_key LIKE 'read:%'`,
          [t.project.id],
        );
        for (const x of r.rows) sources.add(x.k.replace(/^read:[^:]+:/, "").replace(/#.*$/, ""));
      }
      const all = await d.keeps.reviewers({ repo: h.repo, projectId: t.project?.id ?? null, designTouched: touchesDesign(h.files.map((f) => f.path), sources) });
      return all.filter((r) => r.keeper.id !== authorId);
    },

    /** Marks the hand-in as being looked at, then looks in the background. */
    async begin(t: TaskView, caller: { runId: string; agentId: string }, who: readonly { keeper: Keeper; what: string[] }[], raise: Raise): Promise<void> {
      const entries: ReviewEntry[] = who.map((w) => ({ keeperId: w.keeper.id, name: w.keeper.name, what: w.what, state: "looking", line: null, runId: caller.runId, at: iso(), doneAt: null }));
      await pool.query(`UPDATE ${s}.hand_in SET keeper_review = $2 WHERE id = (SELECT id FROM ${s}.hand_in WHERE task_id = $1 ORDER BY created_at DESC LIMIT 1)`, [t.id, JSON.stringify(entries)]);
      const p = (async () => {
        const results = new Map<string, { state: Exclude<ReviewState, "looking">; line: string | null }>();
        await Promise.all(who.map(async (w) => results.set(w.keeper.id, await look(t, w).catch(() => ({ state: "couldnt" as const, line: null })))));
        await finish(t.ref, results, raise);
      })()
        .catch((e: unknown) => d.log?.(`keeper review of ${t.ref}: ${e instanceof Error ? e.message : String(e)}`))
        .finally(() => inFlight.delete(p));
      inFlight.add(p);
    },

    /** Reviews left looking (a restart) for longer than SWEEP_AFTER_MS: the owner gets them, "couldn't look". */
    async sweep(raise: Raise): Promise<number> {
      const r = await pool.query<{ ref: string }>(
        `SELECT DISTINCT t.ref FROM ${s}.hand_in h JOIN ${s}.task t ON t.id = h.task_id
          WHERE t.state = 'review' AND h.keeper_review @> '[{"state": "looking"}]'::jsonb
            AND EXISTS (SELECT 1 FROM jsonb_array_elements(h.keeper_review) e WHERE e->>'state' = 'looking' AND (e->>'at')::timestamptz < $1)`,
        [new Date(now() - SWEEP_AFTER_MS)],
      );
      for (const x of r.rows) await finish(x.ref, new Map(), raise, true).catch((e: unknown) => d.log?.(`keeper review sweep of ${x.ref}: ${(e as Error).message}`));
      return r.rows.length;
    },

    /** Every review in flight has finished (tests, and a click-through's last look). */
    async settled(): Promise<void> {
      while (inFlight.size) await Promise.all([...inFlight]);
    },
  };
}

export type KeeperReview = ReturnType<typeof createKeeperReview>;

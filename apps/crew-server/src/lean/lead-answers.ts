// The lead answers the team's Allow cards (docs/plans/stuck-work.md §11). The owner (6 Dec):
// "Kiko should ask Duuni". The Tech Lead the owner trusts (live, not paused, in Auto: the mode the
// owner gives a Weemuu it trusts, §10) answers the other Weemuus' Allow cards in their place:
//   which    a command card (lean/command-asks.ts), a push or pull request card (kind git), and a
//            server change card (kind access) only on a server the lead may change itself (a
//            standing write grant): the lead never allows what it couldn't do. Never its own
//            cards, never a project's level, a plan, a ship or a question in words, and never a
//            push or pull request on a project below Work (git.owner, §13): the owner's.
//   the run  kind lead_answer, `--tools ""`, `--setting-sources ""`, an empty folder: the lead
//            reads only the card (who asks, for what task, exactly what runs and why) and answers
//            strict JSON {"answer": "allow" | "no" | "owner", "line"}.
//   then     allow or no: items.answer as the lead (answered_by lead, logged as the lead's), so
//            the grant, the resume and Undo work as the owner's answer does; the owner can undo it.
//            owner, a run that fails or answers badly, or the owner answered first: the card stays
//            for the owner, with the lead's line on it, and the owner is told then (Telegram).
// The owner isn't told of a card the lead takes until the lead passes it on.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type pg from "pg";
import { jsonOf } from "../describe/template.ts";
import type { RunResult, RunSpec } from "../runs/runner.ts";
import { systemPrompt, type PromptCompany } from "../runs/skills.ts";
import type { RunStore } from "../runs/store.ts";
import { commandAskOf } from "./command-asks.ts";
import type { ItemView, LeanItems } from "./items.ts";
import { resultText } from "./show.ts";

export const LEAD_MS = 3 * 60_000;
const MAX_LINE = 300;

export type LeadAnswer = { answer: "allow" | "no" | "owner"; line: string };
export type Lead = { id: string; name: string };

/** The lead's own words for answering: the system part of the run. */
export const LEAD_OWN =
  "You are the team's lead, and the owner trusts you to answer your teammates' Allow cards in their place, so they aren't asked about every step. You have no tools and see only the card. Allow what a careful senior developer on this team would do without asking: work for the task, in the open, that can be checked or undone. Say no to what doesn't serve the task, reaches for secrets, or harms what others rely on. Pass it to the owner (\"owner\") when it is a decision about the product, money, people or something that can't be taken back that the owner would want to make. Answer with the JSON object only.";

/** What the card asks, in words the lead reads. Pure, so its words are tested. */
export function leadPrompt(i: Pick<ItemView, "kind" | "title" | "why" | "taskRef" | "payload" | "agent" | "project">): string {
  const who = i.agent?.name ?? "A teammate";
  const where = [i.taskRef ? `task ${i.taskRef}` : "a conversation", i.project ? `project ${i.project.name}` : null].filter(Boolean).join(", ");
  const cmd = commandAskOf(i.payload);
  const what =
    cmd ? `${who} wants to use ${cmd.tool} on its own computer (its work folder). The full ${cmd.tool === "Bash" ? "command" : "target"}:\n${cmd.command}`
    : i.kind === "git" ? `${who} wants Weemuu to do this on GitHub for it: ${i.title}.`
    : i.kind === "access" ? `${who} wants to change a server, ${String(i.payload.server ?? "a server")}, with this command (an Allow lets it change that server for the rest of the ${i.taskRef ? "task" : "conversation"}):\n${String(i.payload.command ?? (Array.isArray(i.payload.commands) ? i.payload.commands.join("\n") : ""))}`
    : i.title;
  return [
    `${who} asks, in ${where}.`,
    what,
    `The card: ${i.title}`,
    i.why ? `What it says: ${i.why}` : null,
    'Answer with JSON only: {"answer": "allow", "no" or "owner", "line": "one short line to the owner and your teammate: why"}.',
  ].filter(Boolean).join("\n\n");
}

/** The lead's answer, or null when it isn't one. */
export function readLeadAnswer(text: string | null): LeadAnswer | null {
  if (!text) return null;
  const v = jsonOf(text) as { answer?: unknown; line?: unknown } | null;
  if (!v || typeof v !== "object" || (v.answer !== "allow" && v.answer !== "no" && v.answer !== "owner") || typeof v.line !== "string") return null;
  const line = v.line.replace(/\s+/g, " ").trim();
  if (!line) return null;
  return { answer: v.answer, line: line.length > MAX_LINE ? `${line.slice(0, MAX_LINE - 1)}…` : line };
}

/** The choice a card's answer takes for allow or no: a command card's own options, else yes or no. */
export function choiceFor(i: Pick<ItemView, "kind" | "payload">, answer: "allow" | "no"): string | null {
  if (i.kind === "question") {
    if (!commandAskOf(i.payload)) return null;
    const options = Array.isArray(i.payload.options) ? i.payload.options.filter((o): o is string => typeof o === "string") : [];
    // Allow is for this task or thread only (option 0), never Always: that stays the owner's.
    return answer === "allow" ? (options[0] ?? null) : (options.includes("No") ? "No" : null);
  }
  if (i.kind === "git" || i.kind === "access") return answer === "allow" ? "yes" : "no";
  return null;
}

export interface LeadAnswersDeps {
  pool: pg.Pool;
  schema: string;
  items: Pick<LeanItems, "answer">;
  company: { forRun(agentId: string, projectId: string | null): Promise<PromptCompany> } | null;
  runClaude: ((spec: RunSpec) => Promise<RunResult>) | null;
  runs: Pick<RunStore, "log"> | null;
  model: string;
  /** The owner is told of a card the lead passes on (lean/telegram.ts notify). */
  notify: (item: ItemView) => Promise<void>;
  /** For tests: the lead's answer without a run. */
  decide?: (lead: Lead, item: ItemView, prompt: string) => Promise<string | null>;
  timeoutMs?: number;
  log?: (line: string) => void;
}

export function createLeadAnswers(d: LeadAnswersDeps) {
  const { pool, schema: s } = d;
  const limit = d.timeoutMs ?? LEAD_MS;
  const inFlight = new Set<Promise<void>>();

  /** The lead the owner trusts: the Tech Lead, live, not paused, in Auto; the first hired. */
  async function lead(): Promise<Lead | null> {
    return (await pool.query<Lead>(`SELECT id, name FROM ${s}.agent WHERE role = 'tech_lead' AND stage = 'live' AND paused_at IS NULL AND mode = 'auto' ORDER BY created_at LIMIT 1`)).rows[0] ?? null;
  }

  /** Whether this card is the lead's to answer. */
  async function takes(l: Lead, i: ItemView): Promise<boolean> {
    if (i.state !== "open" || !i.agent || i.agent.id === l.id) return false;
    if (i.kind === "question") return !!commandAskOf(i.payload);
    // Below Work a push is the owner's own button, with its pictures (git-actions.ts, stuck-work §13).
    if (i.kind === "git") return !!(i.payload as { git?: unknown }).git && (i.payload as { git: { owner?: unknown } }).git.owner !== true;
    if (i.kind === "access") {
      const server = String(i.payload.serverId ?? "");
      if (!/^[0-9a-f-]{36}$/.test(server)) return false;
      return !!(await pool.query(`SELECT 1 FROM ${s}."grant" WHERE connection_id = $1 AND agent_id = $2 AND level = 'write' AND scope IS NULL AND ended_at IS NULL LIMIT 1`, [server, l.id])).rowCount;
    }
    return false;
  }

  /** One no-tools run as the lead; its answer's text, or null. */
  async function run(l: Lead, i: ItemView, prompt: string): Promise<string | null> {
    if (d.decide) return d.decide(l, i, prompt);
    if (!d.runClaude || !d.runs) return null;
    const a = (await pool.query<{ personality: string | null; values: string | null }>(`SELECT personality, "values" FROM ${s}.agent WHERE id = $1`, [l.id])).rows[0];
    const co = d.company ? await d.company.forRun(l.id, i.project?.id ?? null).catch(() => ({})) : {};
    const dir = await mkdtemp(join(tmpdir(), "weemuu-lead-"));
    let timer: NodeJS.Timeout | undefined;
    try {
      const r = await Promise.race([
        d.runClaude({ agent: { id: l.id, mode: "plan", model: d.model }, kind: "lead_answer", prompt, system: systemPrompt(LEAD_OWN, a ?? {}, [], co), cwd: dir, tools: [], profile: { args: ["--tools", "", "--setting-sources", ""] }, limits: { timeoutMs: limit }, mode: "plan" }),
        new Promise<null>((res) => (timer = setTimeout(() => res(null), limit + 5_000))),
      ]);
      if (!r || r.status !== "done") return null;
      let out = "";
      for (let after = -1; ; ) {
        const chunks = await d.runs.log(r.runId, after, 5000);
        if (!chunks.length) break;
        out += chunks.map((c) => c.chunk).join("");
        after = chunks.at(-1)!.seq;
      }
      return resultText(out);
    } finally {
      clearTimeout(timer);
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /** The card stays the owner's: the lead's line on it, and the owner is told. */
  async function passOn(l: Lead, i: ItemView, line: string | null): Promise<void> {
    const words = line ? `${l.name} passed this to you: ${line}` : `${l.name} couldn't answer this, so it's yours.`;
    const r = await pool.query(`UPDATE ${s}.item SET why = left(why || E'\\n\\n' || $2, 4000), payload = payload || jsonb_build_object('lead', $3::jsonb) WHERE id = $1 AND state = 'open' RETURNING id`, [i.id, words, JSON.stringify({ name: l.name, line })]);
    if (r.rowCount) await d.notify({ ...i, why: `${i.why}\n\n${words}` }).catch(() => undefined);
  }

  async function answer(l: Lead, i: ItemView): Promise<void> {
    let said: LeadAnswer | null = null;
    try {
      said = readLeadAnswer(await run(l, i, leadPrompt(i)));
    } catch (e) {
      d.log?.(`lead answer ${i.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
    const choice = said && said.answer !== "owner" ? choiceFor(i, said.answer) : null;
    if (!said || !choice) return passOn(l, i, said?.line ?? null);
    try {
      await d.items.answer(i.id, { choice, note: said.line }, "web", { lead: l });
      d.log?.(`lead answer ${i.id}: ${l.name} said ${said.answer} for ${i.agent?.name ?? "a Weemuu"}: ${said.line}`);
    } catch (e) {
      // The owner answered first, or the card went stale: theirs stands.
      d.log?.(`lead answer ${i.id}: not answered: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return {
    /**
     * A new card (items notify): true when the lead takes it, and answers it in the background;
     * false when it's the owner's, who is told as before.
     */
    async take(i: ItemView): Promise<boolean> {
      const l = await lead().catch(() => null);
      if (!l || !(await takes(l, i).catch(() => false))) return false;
      const p = answer(l, i).catch((e: unknown) => d.log?.(`lead answer ${i.id}: ${e instanceof Error ? e.message : String(e)}`));
      inFlight.add(p);
      void p.finally(() => inFlight.delete(p));
      return true;
    },
    /** For tests and shutdown: every answer under way is done. */
    async settle(): Promise<void> {
      while (inFlight.size) await Promise.all([...inFlight]);
    },
  };
}

export type LeadAnswers = ReturnType<typeof createLeadAnswers>;

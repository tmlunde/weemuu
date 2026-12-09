// How a codebase is checked before Weemuu merges it (plan "Ship that actually ships", part 3; the
// repo's check_by and check_cmd, migration 141):
//   github   CI on GitHub must pass (process/merge-rule.ts), as before.
//   machine  Weemuu runs the repo's check command here instead, for when GitHub's CI isn't there
//            (out of minutes, or a repo without CI). It takes exactly the handed-in commit out of
//            its keep repo (hire/handover.ts) into a fresh folder under <data>/tasks/.checks and
//            runs the command there with bash -c, as the agent user when CREW_AGENT_USER is set
//            (the same user and clean env as an unsandboxed run: no keys, no .env, no ssh key),
//            else as the current user (dev on the owner's own machine). Never as Weemuu's user on
//            a server, and not at all while that user's self-check refuses unsandboxed runs.
//            One check at a time, with a time limit and an output cap; the last lines are kept on
//            the hand-in (machine_check), the start and the end are logged. A restart leaves a
//            running check "lost", and the merge sweep starts it again.
//   none     the owner says the repo has no checks; Weemuu still waits 10 minutes after the push.
// Only the owner sets it (PUT /api/repos/:id/checks; who-may.ts names no one else).
import { mkdir, rm } from "node:fs/promises";
import { dirname } from "node:path";
import type pg from "pg";
import { asAgentUser, type AgentUser } from "../runs/agent-user.ts";
import { execCommand, type Exec } from "../servermap/checks.ts";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";

export type CheckBy = "github" | "machine" | "none";
export const CHECK_BY: readonly CheckBy[] = ["github", "machine", "none"];
export type MachineCheck = { commit: string; command: string; state: "running" | "passed" | "failed" | "lost"; startedAt: string; endedAt: string | null; code: number | null; tail: string };
export type RepoChecks = { checkBy: CheckBy; checkCmd: string | null };

/** How long a check may run, and how much of its output Weemuu reads (it keeps the last lines). */
export const CHECK_TIMEOUT_MS = 20 * 60_000;
const CHECK_MAX_BYTES = 8 * 1024 * 1024;
const TAIL_CHARS = 4000;
const SHA = /^[0-9a-f]{40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ChecksError extends Error {
  readonly code: "not_found" | "bad_input";
  constructor(code: ChecksError["code"], message?: string) {
    super(message ?? code);
    this.name = "ChecksError";
    this.code = code;
  }
}

/** The owner's body for PUT /api/repos/:id/checks, checked: one short line for machine, nothing otherwise. */
export function checksOf(body: Record<string, unknown>): RepoChecks {
  const by = body.checkBy;
  if (typeof by !== "string" || !(CHECK_BY as readonly string[]).includes(by)) throw new ChecksError("bad_input", "checkBy is github, machine or none.");
  if (by !== "machine") return { checkBy: by as CheckBy, checkCmd: null };
  const cmd = typeof body.checkCmd === "string" ? body.checkCmd.trim() : "";
  if (!cmd || cmd.length > 500 || /[\r\n]/.test(cmd)) throw new ChecksError("bad_input", "Give the check command as one line of at most 500 characters.");
  return { checkBy: "machine", checkCmd: cmd };
}

/** The last lines of a check's output, for the record. */
export const tailOf = (out: string, err: string): string => {
  const all = `${out}${out && err ? "\n" : ""}${err}`.trimEnd();
  return all.length > TAIL_CHARS ? `…${all.slice(-TAIL_CHARS)}` : all;
};

export interface ChecksDeps {
  pool: pg.Pool;
  schema: string;
  /** The bare repo that holds a task's handed-in commit (hire/handover.ts handInDir). */
  keepDir: (ref: string, commit: string) => string | Promise<string>;
  /** A folder the agent user may write, for one task's check (under <data>/tasks). */
  checkDir: (ref: string) => string;
  /** Who runs a check: the agent user, null for the current user (dev); "refused" when its self-check failed. */
  runAs: () => AgentUser | null | "refused";
  /** The env a check gets (runs/agent-user.ts agentEnv): built from nothing. */
  env: (user: AgentUser | null) => Record<string, string>;
  exec?: Exec;
  timeoutMs?: number;
  now?: () => number;
  log?: (line: string) => void;
}

export function createChecks(d: ChecksDeps) {
  const s = d.schema;
  const now = d.now ?? Date.now;
  const exec = d.exec ?? execCommand;
  const iso = () => new Date(now()).toISOString();
  /** A log line on a task (check.start, check.end) or on a repo (repo.checks). */
  const entry = (action: string, target: { type: "task" | "repo"; id: string }, summary: string, details: Record<string, unknown>, actorType: "owner" | "system"): NewEntry => ({
    at: iso(),
    actorType,
    actorId: actorType === "system" ? "weemuu" : null,
    agentId: null,
    runId: null,
    taskId: null,
    action,
    targetType: target.type,
    targetId: target.id,
    summary: summary.slice(0, 300),
    details,
    decision: null,
    source: "crew",
    sourceId: null,
  });
  let line: Promise<void> = Promise.resolve();
  const inLine = new Set<string>();

  async function note(ref: string, check: MachineCheck, action: string | null, summary: string): Promise<void> {
    const c = await d.pool.connect();
    try {
      await c.query("BEGIN");
      const h = (await c.query<{ id: string; task_id: string }>(
        `SELECT h.id, h.task_id FROM ${s}.hand_in h JOIN ${s}.task t ON t.id = h.task_id WHERE t.ref = $1 ORDER BY (h.commit = $2) DESC, h.created_at DESC LIMIT 1 FOR UPDATE`,
        [ref, check.commit],
      )).rows[0];
      if (h) {
        await c.query(`UPDATE ${s}.hand_in SET machine_check = $2 WHERE id = $1`, [h.id, JSON.stringify(check)]);
        if (action) await appendInTransaction(c, [entry(action, { type: "task", id: ref }, summary, { taskId: h.task_id, commit: check.commit, command: check.command, state: check.state, code: check.code }, "system")]);
      }
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw e;
    } finally {
      c.release();
    }
  }

  async function runOne(ref: string, check: MachineCheck): Promise<void> {
    const dir = d.checkDir(ref);
    const end = async (state: MachineCheck["state"], code: number | null, tail: string) => {
      const done = { ...check, state, code, tail, endedAt: iso() };
      await note(ref, done, "check.end", `The check of ${ref} at ${check.commit.slice(0, 7)} ${state === "passed" ? "passed" : `failed${code === null ? "" : ` (exit ${code})`}`}`);
    };
    const who = d.runAs();
    if (who === "refused") return end("failed", null, "Weemuu runs checks as the agent user, and its self-check refuses runs. See the server log.");
    try {
      await rm(dir, { recursive: true, force: true });
      await mkdir(dirname(dir), { recursive: true });
      await mkdir(dir);
      // Exactly the handed-in commit, without .git: git archive out of the keep repo, as Weemuu's user.
      const take = await exec("/bin/bash", ["-c", 'set -o pipefail; git --git-dir="$1" archive --format=tar "$2" | tar -x -C "$3"', "bash", await d.keepDir(ref, check.commit), check.commit, dir], { timeoutMs: 120_000, maxBytes: 1024 * 1024, env: { PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: "C" } });
      if (take.code !== 0) return await end("failed", null, `Weemuu couldn't take commit ${check.commit.slice(0, 7)} out of the hand-in: ${take.stderr.trim().slice(0, 500)}`);
      const env = d.env(who);
      const run = who ? asAgentUser(who, "/bin/bash", ["-c", check.command], env) : { command: "/bin/bash", args: ["-c", check.command] };
      const r = await exec(run.command, run.args, { timeoutMs: d.timeoutMs ?? CHECK_TIMEOUT_MS, maxBytes: CHECK_MAX_BYTES, env, cwd: dir });
      const why = r.timedOut ? `\nStopped after ${Math.round((d.timeoutMs ?? CHECK_TIMEOUT_MS) / 60_000)} minutes.` : r.tooBig ? "\nStopped: it wrote more than Weemuu reads." : "";
      await end(r.code === 0 && !r.timedOut && !r.tooBig ? "passed" : "failed", r.code, tailOf(r.stdout, r.stderr) + why);
    } catch (e) {
      await end("failed", null, `The check didn't run: ${(e as Error).message}`).catch(() => undefined);
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  return {
    /** The owner sets how a codebase is checked. */
    async setRepo(id: string, body: Record<string, unknown>): Promise<{ id: string; fullName: string } & RepoChecks> {
      if (!UUID.test(id)) throw new ChecksError("not_found");
      const v = checksOf(body);
      const c = await d.pool.connect();
      try {
        await c.query("BEGIN");
        const r = (await c.query<{ id: string; full_name: string }>(`UPDATE ${s}.repo SET check_by = $2, check_cmd = $3 WHERE id = $1 RETURNING id, full_name`, [id, v.checkBy, v.checkCmd])).rows[0];
        if (!r) throw new ChecksError("not_found");
        const what = r.full_name.split("/").at(-1) ?? r.full_name;
        const said = v.checkBy === "machine" ? `with \`${v.checkCmd}\` on this machine` : v.checkBy === "none" ? "with no checks" : "with CI on GitHub";
        await appendInTransaction(c, [entry("repo.checks", { type: "repo", id: r.id }, `The owner set ${what} to be checked ${said}`, { repoId: r.id, fullName: r.full_name, ...v }, "owner")]);
        await c.query("COMMIT");
        return { id: r.id, fullName: r.full_name, ...v };
      } catch (e) {
        await c.query("ROLLBACK").catch(() => undefined);
        throw e;
      } finally {
        c.release();
      }
    },

    /** A repo's checks, by its full name; GitHub's CI when Weemuu doesn't know the repo. */
    async forRepo(fullName: string): Promise<RepoChecks> {
      const r = (await d.pool.query<{ check_by: CheckBy; check_cmd: string | null }>(`SELECT check_by, check_cmd FROM ${s}.repo WHERE lower(full_name) = lower($1) LIMIT 1`, [fullName])).rows[0];
      return r ? { checkBy: r.check_by, checkCmd: r.check_cmd } : { checkBy: "github", checkCmd: null };
    },

    /**
     * Starts the check of a task's latest hand-in, at its commit, with the repo's command, unless
     * that commit's check runs or passed already. In line behind any other check; answers at once.
     */
    async start(ref: string, commit: string, command: string): Promise<MachineCheck> {
      if (!SHA.test(commit)) throw new ChecksError("bad_input", "commit");
      const check: MachineCheck = { commit, command, state: "running", startedAt: iso(), endedAt: null, code: null, tail: "" };
      if (inLine.has(ref)) return check;
      inLine.add(ref);
      await note(ref, check, "check.start", `Weemuu checks ${ref} at ${commit.slice(0, 7)} on this machine: ${command}`);
      line = line.then(() => runOne(ref, check)).catch((e: unknown) => d.log?.(`check of ${ref}: ${(e as Error).message}`)).finally(() => inLine.delete(ref));
      return check;
    },

    /** Checks a restart cut short are lost: the merge sweep starts them again. */
    async recover(): Promise<number> {
      const r = await d.pool.query(`UPDATE ${s}.hand_in SET machine_check = machine_check || '{"state": "lost"}'::jsonb WHERE machine_check->>'state' = 'running'`);
      return r.rowCount ?? 0;
    },

    /** Every check in line has finished (tests). */
    settled: () => line,
  };
}

export type Checks = ReturnType<typeof createChecks>;

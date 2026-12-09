// The SSH broker. An agent
// runs a command on a server through Weemuu, never with the key itself:
//   1. Who: the bearer is the run's own token (runs/identify.ts); a finished run, a paused agent
//      or one let go is refused. The agent never names itself.
//   2. May it: this server (provider local: the machine Weemuu runs on) only when the owner turned
//      on "Let Weemuus use this server" (config.agentsMayUse, lean/connections.ts) AND the agent OS
//      user is set up (agentUser: CREW_AGENT_USER, past the start-up self-check); otherwise refused,
//      read or write, whatever the config says. Then the same rules as any server, below.
//      Every Weemuu may read every known server, in every mode: a line on servermap/checks.ts's read-only list (isAllowed),
//      exactly. A write depends on the run's own mode (run.mode):
//        plan (or no known mode)    reads only, whatever the grant
//        auto                       with a standing write grant (lean.grant) never asks;
//                                   without one it asks once per task, as manual does (owner,
//                                   1 Dec: was refused)
//        manual, accept_edits, design  asks once per task and server: with no
//                                   Allow for this task (a grant scoped to the thread's task,
//                                   else the thread: lean/items.ts) the command isn't run, an
//                                   access ask is raised (or joined) and the answer says it waits
//                                   for the owner's yes; the thread's Weemuu is resumed on the
//                                   answer (lean/chats.ts resume). With the Allow, it runs.
//      A mode never widens a grant; a standing write grant doesn't skip the ask in manual.
//      At a task's Verify step no write runs, in any mode, with any grant: Verify checks, Ship
//      puts it on a server.
//   3. How: the server's key, opened from the vault here, goes to a 0700 temp folder for this one
//      call and is removed after; ssh runs with the pinned host key only (servers.ts sshArgs,
//      StrictHostKeyChecking=yes), no pty, no forwarding, a timeout and an output cap. An unpinned
//      server is refused: the owner's Test pins it first. This server: no key and no ssh; the
//      command runs as the agent OS user, never as Weemuu's own (which holds every key):
//      `sudo -n -u <agent user> --preserve-env=<clean env> -- /bin/bash -c <command>`, the clean
//      env runs/agent-user.ts builds for claude, from /, with the same time limit and output cap.
//   4. Logged: every command, before it runs and after with its exit code, and every refusal, in
//      the task log (audit_event), with the agent and the run. The output isn't logged.
// The key and the server's address never reach the agent's answer: only the output and the code.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type pg from "pg";
import { keyFileText, parseHost, parsePort, parseUser, sshArgs } from "../connections/servers.ts";
import { withPrivateTemp } from "../connections/temp.ts";
import { execCommand, isAllowed, type Exec } from "../servermap/checks.ts";
import { AGENT_MODES } from "../runs/mode.ts";
import { asAgentUser, type AgentUser } from "../runs/agent-user.ts";
import { appendInTransaction, type NewEntry } from "../tasklog/store.ts";
import type { LeanConnections } from "../lean/connections.ts";
import { scopeOf, scopeWords, type LeanItems } from "../lean/items.ts";

export const BROKER_TIMEOUT_MS = 60_000;
export const BROKER_MAX_BYTES = 256 * 1024;
const MAX_COMMAND = 4000;
/** The shell this server's commands run in, as the agent user (scripts/agent-user.sh's sudoers line names it). */
export const LOCAL_SHELL = "/bin/bash";
const MODES: readonly string[] = AGENT_MODES;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class BrokerError extends Error {
  readonly code: "unauthorized" | "bad_input" | "no_grant" | "read_only" | "not_pinned";
  constructor(code: BrokerError["code"], message: string) {
    super(message);
    this.name = "BrokerError";
    this.code = code;
  }
}

export interface BrokerResult {
  server: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  tooBig: boolean;
  /** Not run: it waits for the owner's Allow for this task (an access item). */
  waiting?: { itemId: string; message: string };
}

export interface BrokerDeps {
  pool: pg.Pool;
  connections: Pick<LeanConnections, "serverKey" | "list">;
  /** The run behind a bearer token (runs/identify.ts runIdentity), or null. */
  identify: (bearer: string | null | undefined) => Promise<{ runId: string; agentId: string; mode: string | null } | null>;
  /** Needs you (lean/items.ts): the Allow for this task. Without it a write in manual is refused. */
  items?: Pick<LeanItems, "raiseAccess" | "taskGrant"> | null;
  /** The run's thread: its id, task and project (the ask's scope and where its card goes). */
  /** step: the step of the run's task, when it has one (a write at verify is refused). */
  runContext?: (runId: string) => Promise<{ chatId: string | null; taskRef: string | null; projectId: string | null; step?: string | null }>;
  /**
   * This server's commands: the agent OS user and the clean env they run with (runs/agent-user.ts),
   * or null when CREW_AGENT_USER is unset or the start-up self-check refused it. Null or missing:
   * this server is refused, whatever its config says.
   */
  agentUser?: (() => { user: AgentUser; env: Record<string, string> } | null) | null;
  /** The ssh program (a fake one in tests). */
  ssh?: string;
  exec?: Exec;
  timeoutMs?: number;
  maxBytes?: number;
  now?: () => number;
}

export function createSshBroker(d: BrokerDeps) {
  const now = d.now ?? Date.now;
  const exec = d.exec ?? execCommand;
  const timeoutMs = d.timeoutMs ?? BROKER_TIMEOUT_MS;
  const maxBytes = d.maxBytes ?? BROKER_MAX_BYTES;

  async function log(e: Omit<NewEntry, "at" | "actorType" | "taskId" | "decision" | "source" | "sourceId" | "targetType">): Promise<void> {
    const c = await d.pool.connect();
    try {
      await c.query("BEGIN");
      await appendInTransaction(c, [{ ...e, at: new Date(now()).toISOString(), actorType: "agent", taskId: null, targetType: "connection", decision: null, source: "crew", sourceId: null }]);
      await c.query("COMMIT");
    } catch (err) {
      await c.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      c.release();
    }
  }

  const servers = async () => (await d.connections.list()).filter((c) => c.kind === "server");

  /**
   * A server by id, or by its label (any case); then, as a Weemuu says it: the label without "This server · ",
   * "this server" for the machine Weemuu runs on, or its host.
   */
  async function serverId(raw: string): Promise<string | null> {
    if (UUID.test(raw)) return raw;
    const all = await servers();
    const want = raw.toLowerCase();
    const bare = (l: string) => l.toLowerCase().replace(/^this server · /, "");
    return (
      all.find((c) => c.label.toLowerCase() === want) ??
      all.find((c) => bare(c.label) === want) ??
      (want === "this server" ? all.find((c) => c.provider === "local") : undefined) ??
      all.find((c) => typeof c.config.host === "string" && c.config.host.toLowerCase() === want)
    )?.id ?? null;
  }

  /** Why the machine Weemuu runs on refuses, and what the owner does about it. */
  const localWords = (label: string, on: boolean) =>
    on
      ? `${label} is the machine Weemuu runs on, and its agent user isn't set up, so nothing runs there. Tell the owner in one line; they set it up with scripts/agent-user.sh.`
      : `${label} is the machine Weemuu runs on, and the owner hasn't let Weemuus use it. Tell the owner in one line: they turn on "Let Weemuus use this server" on its page in Servers. Don't try other names for it.`;

  /** The names a Weemuu may use, said when it names one Weemuu doesn't know. */
  const known = async () => (await servers()).map((c) => c.label).join(", ") || "none yet";

  /** After a command ran: logged with its exit code, and the answer (never the key or the address). */
  async function done(actor: { actorId: string; agentId: string; runId: string }, c: { id: string; label: string }, command: string, level: "read" | "write", r: Awaited<ReturnType<Exec>>): Promise<BrokerResult> {
    const exitCode = r.timedOut || r.tooBig ? null : r.code;
    await log({
      ...actor,
      action: "server.command_done",
      targetId: c.id,
      summary: `Ran on ${c.label}: ${r.timedOut ? "stopped after the time limit" : r.tooBig ? "stopped at the output cap" : `exit ${r.code ?? "?"}`}`,
      details: { command, level, exitCode, timedOut: r.timedOut, tooBig: r.tooBig, outBytes: Buffer.byteLength(r.stdout) },
    });
    return { server: c.label, exitCode, stdout: r.stdout, stderr: r.stderr.slice(0, 4096), timedOut: r.timedOut, tooBig: r.tooBig };
  }

  return {
    /** `readBody` is called only once the bearer is a running Weemuu's. */
    async run(bearer: string | null | undefined, readBody: () => Promise<Record<string, unknown>>): Promise<BrokerResult> {
      const who = await d.identify(bearer);
      if (!who) throw new BrokerError("unauthorized", "Not a running Weemuu.");
      const body = await readBody();
      const rawServer = typeof body.server === "string" ? body.server.trim() : "";
      const command = typeof body.command === "string" ? body.command : "";
      if (!rawServer || rawServer.length > 100 || !command.trim() || command.length > MAX_COMMAND || command.includes("\u0000")) throw new BrokerError("bad_input", "Send {server, command}: a server's name and one command line.");
      const actor = { actorId: who.agentId, agentId: who.agentId, runId: who.runId };
      const id = await serverId(rawServer);
      const found = id ? await d.connections.serverKey(id, who.agentId) : null;
      // This server (provider local, the machine Weemuu runs on): serverKey hands it only while the
      // owner lets Weemuus use it; it runs only as the agent user, so without one it is refused.
      const isLocal = found?.connection.provider === "local";
      const local = isLocal ? (found.connection.config.agentsMayUse === true ? (d.agentUser?.() ?? null) : null) : null;
      if (isLocal && !local) {
        await log({ ...actor, action: "server.command_refused", targetId: found.connection.id, summary: `${found.connection.label}: no agent user set up, so not run`, details: { command, why: "no_agent_user" } });
        throw new BrokerError("no_grant", localWords(found.connection.label, found.connection.config.agentsMayUse === true));
      }
      const key = found && (isLocal || found.secret) ? found : null;
      if (!key) {
        await log({ ...actor, action: "server.command_refused", targetId: id ?? rawServer.slice(0, 100), summary: `No server ${rawServer.slice(0, 80)}`, details: { command, why: "no_grant" } });
        const named = id ? (await servers()).find((c) => c.id === id) : undefined;
        if (named?.provider === "local") throw new BrokerError("no_grant", localWords(named.label, named.config.agentsMayUse === true));
        throw new BrokerError("no_grant", named ? `You may not use ${named.label}. The owner gives access in Connections.` : `Weemuu knows no server ${rawServer.slice(0, 80)}. Its servers: ${await known()}. Use one of those names.`);
      }
      const c = key.connection;
      const read = isAllowed(command);
      const planOnly = who.mode === null || who.mode === "plan" || !MODES.includes(who.mode);
      // At Verify a Weemuu checks the work, it never changes a server: not on an Allow, not in Auto
      // on a standing grant. Putting it on a server comes with Ship, after the owner's yes (8 Dec:
      // a tester asked to deploy to a live server to test). A safety rule.
      if (!read && d.runContext) {
        const at = await d.runContext(who.runId);
        if (at.step === "verify") {
          await log({ ...actor, action: "server.command_refused", targetId: c.id, summary: `${c.label}: at Verify nothing changes a server, so not run`, details: { command, mode: who.mode, why: "verify", taskRef: at.taskRef } });
          throw new BrokerError("read_only", `At Verify you check the work; you don't change ${c.label}. Test it in your own folder (run it there, with stand-ins for keys and outside calls), and say what you could only check on the server. Putting it on ${c.label} comes with Ship, after the owner's yes.`);
        }
      }
      let level: "read" | "write" = "read";
      let why: "plan_mode" | "read_only" | null = null;
      if (!read && planOnly) why = key.level === "write" ? "plan_mode" : "read_only";
      else if (!read && who.mode === "auto" && key.level === "write") level = "write";
      else if (!read) {
        // Manual, accept edits, design, and auto without a standing grant: once per task and
        // server, then remembered.
        const ctx = d.runContext ? await d.runContext(who.runId) : { chatId: null, taskRef: null, projectId: null };
        const scope = scopeOf({ ...ctx, runId: who.runId });
        if (d.items && (await d.items.taskGrant(who.agentId, c.id, scope))) level = "write";
        else if (d.items) {
          const asked = await d.items.raiseAccess({ agentId: who.agentId, runId: who.runId, chatId: ctx.chatId, projectId: ctx.projectId, taskRef: ctx.taskRef, scope, server: { id: c.id, label: c.label }, command });
          await log({ ...actor, action: "server.command_held", targetId: c.id, summary: `${c.label}: waits for the owner's Allow for ${scopeWords(scope)}`, details: { command, scope, itemId: asked.item.id, mode: who.mode } });
          const message = `Not run yet: changing ${c.label} needs the owner's yes, asked once for ${scopeWords(scope)}. Weemuu asked them${asked.created ? "" : " (this joins the ask already waiting)"}. Tell the owner in one line why you need it, then end your turn; don't run anything else on ${c.label} that changes it. Weemuu brings you back here when they answer, and on Allow every change on ${c.label} for ${scopeWords(scope)} runs without asking again. Reads never ask.`;
          return { server: c.label, exitCode: null, stdout: "", stderr: "", timedOut: false, tooBig: false, waiting: { itemId: asked.item.id, message } };
        } else why = "read_only";
      }
      if (why) {
        await log({ ...actor, action: "server.command_refused", targetId: c.id, summary: `${c.label}: read only${why === "plan_mode" ? " in plan mode" : ""}, so not run`, details: { command, level, grant: key.level, mode: who.mode, why } });
        throw new BrokerError("read_only", why === "plan_mode" ? `In plan mode only the read-only checks run on ${c.label}. Put the change in your plan.` : `You may read ${c.label}: only the read-only checks run. Ask the owner for write.`);
      }
      if (local) {
        // As the agent user, never as Weemuu's own: it can't read the vault's key, .env or ssh keys.
        const as = asAgentUser(local.user, LOCAL_SHELL, ["-c", command], local.env);
        await log({ ...actor, action: "server.command", targetId: c.id, summary: `Runs on ${c.label} as ${local.user.name}: ${command.slice(0, 200)}`, details: { command, level, mode: who.mode, local: true, as: local.user.name } });
        const r = await exec(as.command, as.args, { timeoutMs, maxBytes, env: local.env, cwd: "/" });
        return done(actor, c, command, level, r);
      }
      const host = parseHost(c.config.host);
      const user = parseUser(c.config.user);
      const port = parsePort(c.config.port);
      const knownHosts = typeof c.config.knownHosts === "string" ? c.config.knownHosts.trim() : "";
      if (!host || !user || !port || !knownHosts) {
        await log({ ...actor, action: "server.command_refused", targetId: c.id, summary: `${c.label}: no pinned host key, so not run`, details: { command, level: key.level, why: "not_pinned" } });
        throw new BrokerError("not_pinned", `${c.label} has no pinned host key yet. The owner presses Test on it first.`);
      }
      await log({ ...actor, action: "server.command", targetId: c.id, summary: `Runs on ${c.label}: ${command.slice(0, 200)}`, details: { command, level, mode: who.mode } });
      const r = await withPrivateTemp("weemuu-ssh-", async (dir) => {
        const keyPath = join(dir, "key");
        const khPath = join(dir, "known_hosts");
        await writeFile(keyPath, keyFileText(key.secret!.reveal()), { mode: 0o600 });
        await writeFile(khPath, `${knownHosts}\n`, { mode: 0o600 });
        return exec(d.ssh ?? "ssh", ["-T", ...sshArgs({ host, port, user }, keyPath, khPath, true), command], { timeoutMs, maxBytes });
      });
      return done(actor, c, command, level, r);
    },
  };
}

export type SshBroker = ReturnType<typeof createSshBroker>;

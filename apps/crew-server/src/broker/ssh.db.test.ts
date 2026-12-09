// The SSH broker (broker/ssh.ts) with a fake ssh program: who may run what on a server, that the
// key only ever sits in a private temp file for the call (never in an answer or the log), that
// ssh runs with the pinned host key only, and that every command and refusal is logged with its
// exit code. The agent's mode never widens a grant. A write in manual asks once per task and
// server (an access item), and runs after the owner's Allow for that task; auto never asks. No
// real server is reached.
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { openVault } from "../connections/vault.ts";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { createLeanConnections } from "../lean/connections.ts";
import { createItems } from "../lean/items.ts";
import { mintToken, runIdentity } from "../runs/identify.ts";
import { leanSchema } from "../runs/schema.ts";
import { runStore, type RunStore } from "../runs/store.ts";
import { createSessionStore } from "../sessions.ts";
import { listen, type Running } from "../test-helpers.ts";
import { brokerRoutes } from "./routes.ts";
import type { Exec } from "../servermap/checks.ts";
import { BROKER_MAX_BYTES, BROKER_TIMEOUT_MS, BrokerError, createSshBroker, type BrokerDeps } from "./ssh.ts";

const PEM = "-----BEGIN OPENSSH PRIVATE KEY-----\nTHE-SERVER-KEY\n-----END OPENSSH PRIVATE KEY-----";
const READ_LINE = "cat /proc/loadavg";

describe.skipIf(!testDatabaseUrl)("the SSH broker", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  let dir: string;
  let fake: string;
  let store: ReturnType<typeof createLeanConnections>;
  let runs: RunStore;
  let server: string;
  const agents: Record<"reader" | "auto" | "writer" | "none" | "planner" | "nomode", { id: string; token: string; runId: string }> = {} as never;

  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
    dir = mkdtempSync(join(tmpdir(), "broker-"));
    store = createLeanConnections({ pool: db.pool, schema: s, vault: openVault(join(dir, "vault")), roles: ["ops"] });
    runs = await runStore(db.pool, s);
    // The fake ssh: notes its arguments and the key it was handed, then acts on the command.
    fake = join(dir, "ssh");
    writeFileSync(
      fake,
      `#!/bin/sh
prev=""; key=""; last=""
for a in "$@"; do if [ "$prev" = "-i" ]; then key="$a"; fi; prev="$a"; last="$a"; done
printf '%s\\n' "$@" > '${dir}/args'
printf '%s' "$key" > '${dir}/keypath'
cat "$key" > '${dir}/key-seen'
case "$last" in
  sleep) exec sleep 5 ;;
  big) yes xxxxxxxxxxxxxxxx | head -c 400000 ;;
  "exit "*) echo "about to fail"; eval "$last" ;;
  *) echo "ran: $last" ;;
esac
`,
    );
    chmodSync(fake, 0o755);
    server = (await store.add({ kind: "server", provider: "ssh", label: "earnest03", secret: PEM, config: { host: "203.0.113.7", port: 22, user: "weemuu", knownHosts: "203.0.113.7 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExample" } })).id;
    for (const [k, mode] of [["reader", "manual"], ["auto", "auto"], ["writer", "auto"], ["none", "auto"], ["planner", "plan"], ["nomode", null]] as const) {
      const id = (await db.pool.query(`INSERT INTO ${s}.agent (role, name, mode, stage) VALUES ('ops', $1, $2, 'live') RETURNING id`, [k, mode ?? "auto"])).rows[0].id as string;
      const t = mintToken();
      const runId = await runs.open({ agentId: id, kind: "chat", cwd: dir, model: "m", sessionId: `s-${k}`, tokenHash: t.hash, mode });
      agents[k] = { id, token: t.token, runId };
    }
    await store.setGrants(server, [{ agentId: agents.reader.id, level: "read" }, { agentId: agents.auto.id, level: "read" }, { agentId: agents.writer.id, level: "write" }, { agentId: agents.planner.id, level: "write" }, { agentId: agents.nomode.id, level: "write" }], async () => true);
  });
  afterEach(async () => {
    await db.drop();
    rmSync(dir, { recursive: true, force: true });
  });

  const broker = (o: { timeoutMs?: number; maxBytes?: number } = {}) => createSshBroker({ pool: db.pool, connections: store, identify: runIdentity(runs), ssh: fake, ...o });
  const run = (who: keyof typeof agents, command: string, b = broker(), srv = server) => b.run(`Bearer ${agents[who].token}`, async () => ({ server: srv, command }));
  const refusal = (p: Promise<unknown>) => p.then(() => "ran", (e: unknown) => (e instanceof BrokerError ? e.code : String(e)));
  const audit = async () => (await db.pool.query<{ action: string; agent_id: string; run_id: string; details: Record<string, unknown> }>("SELECT action, agent_id, run_id, details FROM audit_event WHERE action LIKE 'server.%' ORDER BY seq")).rows;
  const ran = () => existsSync(join(dir, "args"));

  describe("this server (provider local): off unless the owner lets Weemuus use it", () => {
    const AGENT_USER = { name: "weemuu-agent", home: "/home/weemuu-agent" };
    const CLEAN_ENV = { HOME: "/home/weemuu-agent", USER: "weemuu-agent", LOGNAME: "weemuu-agent", PATH: "/usr/local/bin:/usr/bin:/bin" };
    let local: string;
    let calls: { cmd: string; args: string[]; env?: Record<string, string>; cwd?: string; timeoutMs: number; maxBytes: number }[];
    const exec: Exec = async (cmd, args, o) => {
      calls.push({ cmd, args, ...o });
      return { code: 0, stdout: `as agent: ${args.at(-1)}\n`, stderr: "", tooBig: false, timedOut: false };
    };
    const withAgent = (agentUser: BrokerDeps["agentUser"] = () => ({ user: AGENT_USER, env: CLEAN_ENV })) => createSshBroker({ pool: db.pool, connections: store, identify: runIdentity(runs), ssh: fake, exec, agentUser });
    const allow = (on: boolean) => db.pool.query(`UPDATE ${s}.connection SET config = jsonb_set(config, '{agentsMayUse}', $2::jsonb) WHERE id = $1`, [local, JSON.stringify(on)]);
    beforeEach(async () => {
      calls = [];
      local = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret, status) VALUES (gen_random_uuid(), 'server', 'local', 'This server', NULL, 'ok') RETURNING id`)).rows[0]!.id;
    });

    it("off (the default): refused by id and by name, reads and writes alike, nothing runs", async () => {
      for (const who of ["reader", "auto", "writer", "none"] as const) {
        for (const srv of [local, "This server", "this server"]) {
          expect(await refusal(run(who, READ_LINE, withAgent(), srv)), `${who} ${srv}`).toBe("no_grant");
          expect(await refusal(run(who, "systemctl restart nginx", withAgent(), srv)), `${who} ${srv}`).toBe("no_grant");
        }
      }
      expect(ran()).toBe(false);
      expect(calls).toEqual([]);
      const log = await audit();
      expect(log.length).toBeGreaterThan(0);
      expect(log.every((e) => e.action === "server.command_refused")).toBe(true);
      expect(await store.serverKey(local, agents.writer.id)).toBeNull();
    });

    it("on, but no agent user (unset, or the start-up self-check refused it): refused even though the config says yes, nothing runs as Weemuu", async () => {
      await allow(true);
      for (const b of [broker(), withAgent(() => null)]) {
        expect(await refusal(run("writer", READ_LINE, b, local))).toBe("no_grant");
        expect(await refusal(run("writer", "systemctl restart nginx", b, "This server"))).toBe("no_grant");
      }
      expect(ran()).toBe(false);
      expect(calls).toEqual([]);
      const log = await audit();
      expect(log.map((e) => e.action)).toEqual(Array(4).fill("server.command_refused"));
      expect(log.every((e) => e.details.why === "no_agent_user")).toBe(true);
    });

    it("on: a read runs as the agent user through sudo, with the clean env, /bin/bash -c, the broker's time limit and cap; never ssh; logged before and after", async () => {
      await allow(true);
      const r = await run("reader", READ_LINE, withAgent(), "this server");
      expect(r).toEqual({ server: "This server", exitCode: 0, stdout: `as agent: ${READ_LINE}\n`, stderr: "", timedOut: false, tooBig: false });
      expect(calls).toEqual([{ cmd: "sudo", args: ["-n", "-u", "weemuu-agent", "--preserve-env=HOME,USER,LOGNAME,PATH", "--", "/bin/bash", "-c", READ_LINE], env: CLEAN_ENV, cwd: "/", timeoutMs: BROKER_TIMEOUT_MS, maxBytes: BROKER_MAX_BYTES }]);
      expect(ran()).toBe(false);
      const log = await audit();
      expect(log.map((e) => e.action)).toEqual(["server.command", "server.command_done"]);
      expect(log[0]!.details).toMatchObject({ command: READ_LINE, level: "read", local: true, as: "weemuu-agent" });
    });

    it("on: the same rules as any server: a write is read only without a grant, plan mode reads only, auto runs on a standing write grant", async () => {
      await allow(true);
      expect(await refusal(run("auto", "systemctl restart nginx", withAgent(), local))).toBe("read_only");
      expect(await refusal(run("planner", "systemctl restart nginx", withAgent(), local))).toBe("read_only");
      expect(calls).toEqual([]);
      await store.setGrants(local, [{ agentId: agents.writer.id, level: "write" }], async () => true);
      expect(await run("writer", "systemctl restart nginx", withAgent(), local)).toMatchObject({ exitCode: 0, stdout: "as agent: systemctl restart nginx\n" });
      expect(calls.map((c) => c.args.slice(-3))).toEqual([["/bin/bash", "-c", "systemctl restart nginx"]]);
    });

    it("turned off again: its grants are gone, and every command is refused", async () => {
      await allow(true);
      await store.setGrants(local, [{ agentId: agents.writer.id, level: "write" }], async () => true);
      await store.setAgentsMayUse(local, false);
      expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}."grant" WHERE connection_id = $1`, [local])).rows[0].n).toBe(0);
      expect(await refusal(run("writer", READ_LINE, withAgent(), local))).toBe("no_grant");
      expect(await refusal(run("writer", "systemctl restart nginx", withAgent(), local))).toBe("no_grant");
      expect(calls).toEqual([]);
    });
  });

  it("read: only a line on the read-only checks list; anything else is refused before ssh, and logged", async () => {
    const r = await run("reader", READ_LINE);
    expect(r).toEqual({ server: "earnest03", exitCode: 0, stdout: `ran: ${READ_LINE}\n`, stderr: "", timedOut: false, tooBig: false });
    rmSync(join(dir, "args"));
    expect(await refusal(run("reader", "sudo systemctl restart nginx"))).toBe("read_only");
    expect(await refusal(run("reader", `${READ_LINE}; rm -rf /`))).toBe("read_only");
    expect(ran()).toBe(false);
    const log = await audit();
    expect(log.map((e) => e.action)).toEqual(["server.command", "server.command_done", "server.command_refused", "server.command_refused"]);
    expect(log[1]).toMatchObject({ agent_id: agents.reader.id, run_id: agents.reader.runId, details: { command: READ_LINE, level: "read", exitCode: 0 } });
    expect(log[2]!.details).toMatchObject({ command: "sudo systemctl restart nginx", why: "read_only" });
  });

  it("the agent's mode never widens a grant: auto with read is still read", async () => {
    expect(await refusal(run("auto", "systemctl restart nginx"))).toBe("read_only");
    expect(ran()).toBe(false);
  });

  it("a server as a Weemuu says it: its name without 'This server · ', 'this server', or its host; an unknown one names the servers there are", async () => {
    const said = (p: Promise<unknown>) => p.then(() => "ran", (e: unknown) => (e instanceof BrokerError ? e.message : String(e)));
    const quillo = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret, status) VALUES (gen_random_uuid(), 'server', 'local', 'This server · quillo', NULL, 'ok') RETURNING id`)).rows[0]!.id;
    expect(await run("none", READ_LINE, broker(), "203.0.113.7")).toMatchObject({ exitCode: 0, server: "earnest03" });
    // This server, off: each of its names says why, and where the owner turns it on; nothing runs.
    for (const name of ["This server · quillo", "quillo", "This server", "QUILLO"])
      expect(await said(run("writer", READ_LINE, broker(), name)), name).toBe(`This server · quillo is the machine Weemuu runs on, and the owner hasn't let Weemuus use it. Tell the owner in one line: they turn on "Let Weemuus use this server" on its page in Servers. Don't try other names for it.`);
    expect(await said(run("writer", READ_LINE, broker(), "nowhere-99"))).toBe("Weemuu knows no server nowhere-99. Its servers: earnest03, This server · quillo. Use one of those names.");
    expect(await store.serverKey(quillo, agents.writer.id)).toBeNull();
  });

  it("every Weemuu may scan every known server: no grant still reads; an unknown server is refused", async () => {
    expect(await run("none", READ_LINE)).toMatchObject({ exitCode: 0 });
    rmSync(join(dir, "args"));
    expect(await refusal(run("none", "systemctl restart nginx"))).toBe("read_only");
    expect(await refusal(run("none", READ_LINE, broker(), "nowhere-99"))).toBe("no_grant");
    expect(ran()).toBe(false);
  });

  it("a plan-mode run reads only, even with a write grant; so does a run with no mode on its row", async () => {
    expect(await run("planner", READ_LINE)).toMatchObject({ exitCode: 0 });
    rmSync(join(dir, "args"));
    expect(await refusal(run("planner", "systemctl restart nginx"))).toBe("read_only");
    expect(await refusal(run("nomode", "systemctl restart nginx"))).toBe("read_only");
    expect(ran()).toBe(false);
    const refused = (await audit()).filter((e) => e.action === "server.command_refused").map((e) => e.details);
    expect(refused).toEqual([expect.objectContaining({ why: "plan_mode", mode: "plan", grant: "write", level: "read" }), expect.objectContaining({ why: "plan_mode", mode: null })]);
  });

  it("write: any command, with its exit code and output; found by label too", async () => {
    expect(await run("writer", "systemctl restart nginx", broker(), "EARNEST03")).toMatchObject({ exitCode: 0, stdout: "ran: systemctl restart nginx\n" });
    expect(await run("writer", "exit 3")).toMatchObject({ exitCode: 3, stdout: "about to fail\n" });
    const done = (await audit()).filter((e) => e.action === "server.command_done").map((e) => e.details);
    expect(done).toEqual([expect.objectContaining({ command: "systemctl restart nginx", level: "write", exitCode: 0 }), expect.objectContaining({ command: "exit 3", exitCode: 3 })]);
  });

  it("the key: in a 0600 temp file for the one call, gone after, never in an answer or the log; the host key pinned", async () => {
    const r = await run("writer", "uptime");
    expect(readFileSync(join(dir, "key-seen"), "utf8").trim()).toBe(PEM);
    const keyPath = readFileSync(join(dir, "keypath"), "utf8");
    expect(keyPath).toContain("weemuu-ssh-");
    expect(existsSync(keyPath)).toBe(false);
    const args = readFileSync(join(dir, "args"), "utf8").split("\n");
    expect(args[0]).toBe("-T");
    for (const o of ["StrictHostKeyChecking=yes", "BatchMode=yes", "IdentitiesOnly=yes", "ForwardAgent=no", "ClearAllForwardings=yes", "GlobalKnownHostsFile=/dev/null"]) expect(args).toContain(o);
    expect(args.slice(-4, -1)).toEqual(["--", "203.0.113.7", "uptime"]);
    const all = JSON.stringify(r) + JSON.stringify(await db.pool.query("SELECT * FROM audit_event")) + JSON.stringify((await db.pool.query(`SELECT * FROM ${s}.connection`)).rows);
    expect(all).not.toContain("THE-SERVER-KEY");
  });

  it("a time limit and an output cap: the command is stopped and says so", async () => {
    expect(await run("writer", "sleep", broker({ timeoutMs: 300 }))).toMatchObject({ exitCode: null, timedOut: true });
    const big = await run("writer", "big", broker({ maxBytes: 1000 }));
    expect(big).toMatchObject({ exitCode: null, tooBig: true });
    expect(big.stdout.length).toBeLessThanOrEqual(1000);
    expect((await audit()).filter((e) => e.action === "server.command_done").map((e) => [e.details.timedOut, e.details.tooBig])).toEqual([[true, false], [false, true]]);
  });

  it("refused: no run token, a finished run, a paused agent, an unpinned server, a bad body", async () => {
    const b = broker();
    expect(await refusal(b.run(null, async () => ({ server, command: READ_LINE })))).toBe("unauthorized");
    expect(await refusal(b.run("Bearer nope", async () => ({ server, command: READ_LINE })))).toBe("unauthorized");
    await runs.finish(agents.writer.runId, { status: "done", exitReason: "ok", costUsd: 0, costKnown: true, tokensIn: 0, tokensOut: 0, durationMs: 1, sessionId: null, model: null });
    expect(await refusal(run("writer", "uptime"))).toBe("unauthorized");
    await db.pool.query(`UPDATE ${s}.agent SET paused_at = now(), paused_by = 'owner' WHERE id = $1`, [agents.reader.id]);
    expect(await refusal(run("reader", READ_LINE))).toBe("unauthorized");
    await store.updateConfig(server, { knownHosts: null });
    expect(await refusal(run("auto", READ_LINE))).toBe("not_pinned");
    expect(await refusal(b.run(`Bearer ${agents.auto.token}`, async () => ({ server, command: "" })))).toBe("bad_input");
    expect(ran()).toBe(false);
  });

  it("POST /api/agent/tools/ssh: the run's bearer, never the owner's session", async () => {
    let app: Running | null = null;
    try {
      app = await listen(createApp({ ownerPasswordHash: "x", claim: null, sessions: createSessionStore(), cookieSecure: false, allowedOrigins: [], lean: { routes: [], agentRoutes: brokerRoutes(broker()) } }));
      const call = (auth: Record<string, string>) => fetch(`${app!.base}/api/agent/tools/ssh`, { method: "POST", headers: { "content-type": "application/json", ...auth }, body: JSON.stringify({ server: "earnest03", command: READ_LINE }) });
      const ok = await call({ authorization: `Bearer ${agents.reader.token}` });
      expect(ok.status).toBe(200);
      expect(await ok.json()).toMatchObject({ exitCode: 0 });
      expect((await call({})).status).toBe(401);
      const noGrant = await call({ authorization: `Bearer ${agents.none.token}` });
      expect(noGrant.status).toBe(200);
    } finally {
      await app?.close();
    }
  });
  describe("a write in manual asks once per task", () => {
    let chat: string;
    let manual: { id: string; token: string; runId: string };
    const items = () => createItems({ pool: db.pool, schema: s });
    const ctx = async (runId: string) => {
      const r = (await db.pool.query(`SELECT r.chat_id, c.task_ref, c.project_id FROM ${s}.run r LEFT JOIN ${s}.chat c ON c.id = r.chat_id WHERE r.id = $1`, [runId])).rows[0];
      return { chatId: r?.chat_id ?? null, taskRef: r?.task_ref ?? null, projectId: r?.project_id ?? null };
    };
    const withItems = () => createSshBroker({ pool: db.pool, connections: store, identify: runIdentity(runs), ssh: fake, items: items(), runContext: ctx });
    const newRun = async (task: string | null, mode: "manual" | "plan" | "auto" = "manual") => {
      const c = (await db.pool.query(`INSERT INTO ${s}.chat (title, task_ref) VALUES ('Pool', $1) RETURNING id`, [task])).rows[0].id as string;
      const t = mintToken();
      const runId = await runs.open({ agentId: manual.id, kind: "chat", cwd: dir, model: "m", sessionId: `s-${Math.random()}`, tokenHash: t.hash, mode, chatId: c });
      return { chat: c, token: t.token, runId };
    };
    const as = (r: { token: string }, command: string, b = withItems()) => b.run(`Bearer ${r.token}`, async () => ({ server, command }));
    beforeEach(async () => {
      const id = (await db.pool.query(`INSERT INTO ${s}.agent (role, name, mode, stage) VALUES ('ops', 'Olli', 'manual', 'live') RETURNING id`)).rows[0].id as string;
      manual = { id, token: "", runId: "" };
      chat = "";
    });

    it("reads never ask; a write waits for the owner's yes, once per task and server, joining the waiting ask", async () => {
      const r = await newRun("PHS-41");
      chat = r.chat;
      expect(await as(r, READ_LINE)).toMatchObject({ exitCode: 0 });
      rmSync(join(dir, "args"));
      const held = await as(r, "systemctl restart catalog-api");
      expect(held).toMatchObject({ exitCode: null, stdout: "", waiting: { itemId: expect.any(String), message: expect.stringContaining("needs the owner's yes, asked once for PHS-41") } });
      expect(ran()).toBe(false);
      const again = await as(r, "echo DB_POOL_MAX=10 >> /etc/catalog-api.env");
      expect(again.waiting?.itemId).toBe(held.waiting!.itemId);
      const item = (await db.pool.query(`SELECT kind, state, chat_id, task_ref, payload FROM ${s}.item`)).rows;
      expect(item).toEqual([{ kind: "access", state: "open", chat_id: chat, task_ref: "PHS-41", payload: { server: "earnest03", serverId: server, scope: "PHS-41", commands: ["systemctl restart catalog-api", "echo DB_POOL_MAX=10 >> /etc/catalog-api.env"] } }]);
      expect((await audit()).filter((e) => e.action === "server.command_held")).toHaveLength(2);
    });

    it("after Allow for this task it runs without asking; a new task asks again; No leaves it unrun; Undo ends the Allow", async () => {
      const it = items();
      const r1 = await newRun("PHS-41");
      const held = await as(r1, "systemctl restart catalog-api");
      await it.answer(held.waiting!.itemId, { choice: "yes" }, "web");
      // A later run on the same task (the resumed one): no ask.
      const r1b = await (async () => {
        const t = mintToken();
        const runId = await runs.open({ agentId: manual.id, kind: "chat", cwd: dir, model: "m", sessionId: "s-again", tokenHash: t.hash, mode: "manual", chatId: r1.chat });
        return { token: t.token, runId };
      })();
      expect(await as(r1b, "systemctl restart catalog-api")).toMatchObject({ exitCode: 0, stdout: "ran: systemctl restart catalog-api\n" });
      expect(await as(r1b, "systemctl reload nginx")).toMatchObject({ exitCode: 0 });
      // Another task: asked again, and No runs nothing.
      const r2 = await newRun("PHS-42");
      const held2 = await as(r2, "systemctl restart nginx");
      expect(held2.waiting).toBeDefined();
      await it.answer(held2.waiting!.itemId, { choice: "no" }, "web");
      rmSync(join(dir, "args"));
      expect((await as(r2, "systemctl restart nginx")).waiting).toBeDefined();
      expect(ran()).toBe(false);
      // A thread with no task is its own scope.
      const r3 = await newRun(null);
      expect((await as(r3, "systemctl restart nginx")).waiting?.message).toContain("this conversation");
      // Undo the Allow: PHS-41 asks again.
      await it.undo(held.waiting!.itemId, "web");
      expect((await as(r1b, "systemctl restart catalog-api")).waiting).toBeDefined();
    });

    it("at a task's Verify no write runs, in any mode, with an Allow or a standing grant; reads still run (8 Dec)", async () => {
      const atVerify = createSshBroker({ pool: db.pool, connections: store, identify: runIdentity(runs), ssh: fake, items: items(), runContext: async (runId) => ({ ...(await ctx(runId)), step: "verify" }) });
      await store.setGrants(server, [{ agentId: manual.id, level: "write" }], async () => true);
      for (const mode of ["auto", "manual"] as const) {
        const r = await newRun("EAR-12", mode);
        expect(await refusal(as(r, "git checkout main && systemctl restart earnestio-api", atVerify))).toBe("read_only");
        expect(ran()).toBe(false);
        expect(await as(r, READ_LINE, atVerify)).toMatchObject({ exitCode: 0 });
        rmSync(join(dir, "args"));
      }
      // Nothing asked the owner: it isn't theirs to allow at Verify.
      expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.item WHERE kind = 'access'`)).rows[0].n).toBe(0);
      expect((await audit()).filter((e) => e.action === "server.command_refused").map((e) => (e.details as { why: string }).why)).toEqual(["verify", "verify"]);
    });

    it("auto with a standing write grant never asks; without one it asks once per task, like manual; plan mode reads only even with an Allow", async () => {
      const it = items();
      const r = await newRun("PHS-41");
      const held = await as(r, "systemctl restart catalog-api");
      await it.answer(held.waiting!.itemId, { choice: "yes" }, "web");
      const plan = await newRun("PHS-41", "plan");
      expect(await refusal(as(plan, "systemctl restart catalog-api"))).toBe("read_only");
      // Auto, no standing grant: held for the owner's Allow for this task, not refused.
      const auto = await newRun("PHS-43", "auto");
      const autoHeld = await as(auto, "systemctl restart catalog-api");
      expect(autoHeld).toMatchObject({ exitCode: null, waiting: { message: expect.stringContaining("asked once for PHS-43") } });
      expect(ran()).toBe(false);
      await it.answer(autoHeld.waiting!.itemId, { choice: "yes" }, "web");
      expect(await as(auto, "systemctl restart catalog-api")).toMatchObject({ exitCode: 0 });
      // With a standing write grant, auto never asks, on any task.
      await store.setGrants(server, [{ agentId: manual.id, level: "write" }], async () => true);
      expect(await as(await newRun("PHS-45", "auto"), "systemctl restart catalog-api")).toMatchObject({ exitCode: 0 });
      // A standing write grant doesn't skip the ask in manual.
      expect((await as(await newRun("PHS-44"), "systemctl restart catalog-api")).waiting).toBeDefined();
      expect((await db.pool.query(`SELECT count(*)::int AS n FROM ${s}.item WHERE kind = 'access'`)).rows[0].n).toBe(3);
      const held2 = (await db.pool.query(`SELECT details FROM audit_event WHERE action = 'server.command_held' ORDER BY seq`)).rows.map((x) => x.details.mode);
      expect(held2).toContain("auto");
    });

    it("this server, once the owner lets Weemuus use it: a write asks once per task like any server, then runs as the agent user", async () => {
      const local = (await db.pool.query<{ id: string }>(`INSERT INTO ${s}.connection (id, kind, provider, label, sealed_secret, status, config) VALUES (gen_random_uuid(), 'server', 'local', 'This server', NULL, 'ok', '{"agentsMayUse": true}') RETURNING id`)).rows[0]!.id;
      const seen: string[][] = [];
      const exec: Exec = async (cmd, args) => (seen.push([cmd, ...args]), { code: 0, stdout: "ok\n", stderr: "", tooBig: false, timedOut: false });
      const b = createSshBroker({ pool: db.pool, connections: store, identify: runIdentity(runs), ssh: fake, items: items(), runContext: ctx, exec, agentUser: () => ({ user: { name: "weemuu-agent", home: "/home/weemuu-agent" }, env: { PATH: "/usr/bin:/bin" } }) });
      const r = await newRun("PHS-41");
      const held = await b.run(`Bearer ${r.token}`, async () => ({ server: local, command: "systemctl restart nginx" }));
      expect(held.waiting?.message).toContain("asked once for PHS-41");
      expect(seen).toEqual([]);
      await items().answer(held.waiting!.itemId, { choice: "yes" }, "web");
      expect(await b.run(`Bearer ${r.token}`, async () => ({ server: local, command: "systemctl restart nginx" }))).toMatchObject({ exitCode: 0 });
      expect(seen).toEqual([["sudo", "-n", "-u", "weemuu-agent", "--preserve-env=PATH", "--", "/bin/bash", "-c", "systemctl restart nginx"]]);
      expect(ran()).toBe(false);
    });

    it("without Needs you wired, a write in manual is refused, never run", async () => {
      const r = await newRun("PHS-41");
      expect(await refusal(as(r, "systemctl restart nginx", broker()))).toBe("read_only");
      expect(ran()).toBe(false);
    });
  });
});

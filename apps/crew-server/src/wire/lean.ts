// Weemuu's one server, without Paperclip: builds the routes (src/lean/) over the lean schema
// (setup over lean.owner and the claim into it, connections, servers, the map, Telegram, Team,
// chat, Needs you, projects, Work, rules and members), the runner, and the SSH broker for agents.
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir, userInfo } from "node:os";
import { join, resolve } from "node:path";
import type pg from "pg";
import { PLAN_SUMMARIES } from "../setup/plan-shares.ts";
import { brokerRoutes } from "../broker/routes.ts";
import { createSshBroker } from "../broker/ssh.ts";
import { AGENT_TOOLS_MAIN, parseStream, replyEnv, spawnClaude } from "../runs/claude-cli.ts";
import type { Config } from "../config.ts";
import { createConnectionActions } from "../connections/actions.ts";
import { createGemini } from "../connections/gemini.ts";
import { createGitHub } from "../connections/github.ts";
import { createGitHubApp } from "../connections/github-app.ts";
import { repoAccess } from "../connections/actions.ts";
import { createWorkClones } from "../hire/work-clone.ts";
import { Secret } from "../secret.ts";
import { atLeast, createAccess } from "../lean/access.ts";
import { askRoutes, chatRoutes } from "../lean/chat-routes.ts";
import { createLeanChats, type LeanChats } from "../lean/chats.ts";
import { createItems } from "../lean/items.ts";
import { itemRoutes } from "../lean/item-routes.ts";
import { createLive } from "../chat/live.ts";
import { LEAN_CHAT_TOOLS, LEAN_TASK_TOOLS } from "@workforce/agent-tools/names";
import { checkSandbox, sandboxPath, type SandboxDir } from "../hire/sandbox.ts";
import { handInDir } from "../hire/handover.ts";
import { githubRepoOf } from "../connections/github.ts";
import { gitEnv, runGit } from "../hire/copygit.ts";
import { startStepCopy } from "../hire/integrate.ts";
import { runConfig, writeRunConfig } from "../hire/runconfig.ts";
import { createGate, type Gate } from "../lean/gate.ts";
import { createShip, type ShipGitHub } from "../lean/ship.ts";
import { fakeGitHub } from "../lean/fake-github.ts";
import { taskToolRoutes } from "../lean/task-tools.ts";
import { createWork, type TaskView } from "../lean/work.ts";
import { workRoutes } from "../lean/work-routes.ts";
import type { ConnectionView } from "../connections/store.ts";
import { createCompany } from "../lean/company.ts";
import { companyRoutes } from "../lean/company-routes.ts";
import { createCompanyNumbers } from "../lean/company-numbers.ts";
import { createKnows } from "../lean/knows.ts";
import { knowsRoutes } from "../lean/knows-routes.ts";
import { createLibrary } from "../lean/library.ts";
import { createMadeOf } from "../lean/made-of.ts";
import { projectRoutes } from "../lean/project-routes.ts";
import { createProjectPeople } from "../lean/people.ts";
import { createLeanProjects } from "../lean/projects.ts";
import { createKeeps } from "../lean/keeps.ts";
import { keepsRoutes } from "../lean/keeps-routes.ts";
import { createKeeperReview } from "../lean/keeper-review.ts";
import { createShow } from "../lean/show.ts";
import { createHireDraft } from "../lean/hire-draft.ts";
import { hireDraftRoutes } from "../lean/hire-draft-routes.ts";
import { createHireTry } from "../lean/hire-try.ts";
import { createLeanTeam } from "../lean/team.ts";
import { toolRoutes } from "../lean/tool-routes.ts";
import { lessonRoutes } from "../lean/lesson-routes.ts";
import { createLessons } from "../lean/lessons.ts";
import { createLeanTools } from "../lean/tools.ts";
import { teamRoutes } from "../lean/team-routes.ts";
import { HIRE_MODEL } from "../hire/sandbox.ts";
import { runner } from "../runs/runner.ts";
import { agentEnv, boxServer, checkAgentUser } from "../runs/agent-user.ts";
import { KEY_FILE } from "../connections/vault.ts";
import { hasOnPath } from "../hire/runconfig.ts";
import { killLeftovers } from "../runs/leftovers.ts";
import { createLeanWatchdog } from "../lean/watchdog.ts";
import { runCommand } from "../connections/servers.ts";
import { openVault } from "../connections/vault.ts";
import { HIRE_ROLES } from "../roles.ts";
import { leanClaim } from "../lean/claim.ts";
import { createExample } from "../lean/example.ts";
import { createMembers } from "../lean/members.ts";
import { memberRoutes } from "../lean/member-routes.ts";
import { createHandoff } from "../handoff.ts";
import { createDbSessionStore } from "../sessions.ts";
import { newKeyPair, privateKeyOf, publicKeyOf } from "@workforce/shared/signed-token";
import type { KeyObject } from "node:crypto";
import { connectionRoutes } from "../lean/connection-routes.ts";
import { createLeanConnections } from "../lean/connections.ts";
import { createLeanMap } from "../lean/map.ts";
import { leanOwnerHash } from "../lean/owner.ts";
import { leanRoutes } from "../lean/routes.ts";
import { createLeanServers } from "../lean/servers.ts";
import { createLeanSetup } from "../lean/setup.ts";
import { setupRoutes } from "../lean/setup-routes.ts";
import { createShell } from "../lean/shell.ts";
import { createLeanTelegram } from "../lean/telegram.ts";
import { jsonOf, promptInput, readProposal, SYSTEM } from "../mapping/propose.ts";
import { mintToken, runIdentity } from "../runs/identify.ts";
import { leanSchema } from "../runs/schema.ts";
import { runStore } from "../runs/store.ts";
import type { AppDeps } from "../app.ts";
import { AUTH_REFUSED, checkClaude, NO_CREDENTIALS, noteClaudeRefused } from "../setup/claude.ts";

export async function wireLean(d: { pool: pg.Pool; config: Config; dataDir: string; restart: { mode: "supervised" | "manual" }; readiness: (() => Promise<unknown>) | null }) {
  const { pool, config } = d;
  const schema = await leanSchema(pool);
  const setup = createLeanSetup({
    pool,
    schema,
    // Only .env's address counts here: the one setup saved is lean.owner's.
    config: { publicUrl: config.setInEnv.publicUrl ? config.publicUrl : null, setInEnv: config.setInEnv },
    restart: d.restart,
    checkClaude: () => checkClaude(),
    plans: PLAN_SUMMARIES,
  });
  const shell = createShell({
    pool,
    schema,
    // The lean watchdog's rules are fixed in code (lean/watchdog.ts): none can be off.
    rulesOff: null,
    setupState: () => setup.state(true),
    readiness: d.readiness,
  });
  // Project members (110): who is on which project; the nav, Work and a project's pages go by it.
  const people = createProjectPeople({ pool, schema });
  const routes = [...leanRoutes({ shell, projectsOf: people.projectsOf })];
  // Part 8: tools the owner gives one Weemuu beyond its built-ins (lean.tool_grant), read by
  // every run's runClaude (runs/runner.ts granted).
  const tools = createLeanTools({ pool, schema });
  routes.push(...toolRoutes({ tools, allowedOrigins: config.allowedOrigins }));
  // Part 4: Team, a Weemuu's page and hiring over lean.agent. Let go and Pause stop the
  // agent's open runs once the runner is built (below, with the vault).
  let stopRun: ((runId: string, why: string) => boolean) | null = null;
  const team = createLeanTeam({
    pool,
    schema,
    defaultModel: HIRE_MODEL,
    stopRuns: async (agentId) => {
      if (!stopRun) return;
      for (const r of (await pool.query<{ id: string }>(`SELECT id FROM ${schema}.run WHERE agent_id = $1 AND status = 'running'`, [agentId])).rows) stopRun(r.id, "the owner stopped this Weemuu");
    },
  });
  // Trials (part 7) need Work's gate, built below with the vault; until then they say so.
  let trials: { start(agentId: string): Promise<TaskView>; of(agentId: string): Promise<TaskView[]> } | null = null;
  routes.push(...teamRoutes({ team, allowedOrigins: config.allowedOrigins, trials: { start: (id) => (trials ? trials.start(id) : Promise.reject(new Error("off"))), of: async (id) => (trials ? trials.of(id) : []) } }));
  let agentRoutes: ReturnType<typeof brokerRoutes> = [];
  let telegram = null;

  // Connections need the vault's key file (connections/vault.ts); without it they stay off.
  let vault = null;
  try {
    vault = openVault(d.dataDir);
  } catch (e) {
    console.error(`crew-server: lean connections off: ${(e as Error).message}`);
  }
  // Part 8b: members and invites. Invites are signed with this install's own key, sealed by the
  // vault (made on first use); weemuu.com's hand-offs are checked with CREW_ACCOUNT_KEY.
  let signing: KeyObject | null = null;
  // The one-time token that carries the owner's sign-in to a new address, and weemuu.com's spent jtis.
  const handoff = createHandoff({ pool });
  const vaultRef = vault;
  const members = createMembers({
    pool,
    schema,
    origins: [config.publicUrl, ...config.allowedOrigins].filter((o): o is string => !!o),
    account: { url: config.account.url, key: config.account.key ? publicKeyOf(config.account.key) : null },
    signingKey: async () => {
      if (signing || !vaultRef) return signing;
      const bind = "invite-signing-key";
      let row = (await pool.query<{ sealed: string }>(`SELECT sealed FROM ${schema}.signing_key`)).rows[0];
      if (!row) {
        const k = newKeyPair();
        await pool.query(`INSERT INTO ${schema}.signing_key (sealed, public_key) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [vaultRef.seal(k.privatePem, bind), k.publicKey]);
        row = (await pool.query<{ sealed: string }>(`SELECT sealed FROM ${schema}.signing_key`)).rows[0]!;
      }
      signing = privateKeyOf(vaultRef.open(row.sealed, bind).reveal());
      return signing;
    },
    spendJti: (jti, exp) => handoff.spendJti(jti, exp),
    endSessions: (id) => createDbSessionStore(pool).endFor(id),
  });
  routes.push(
    ...memberRoutes({
      members,
      // weemuu.com mails the invite: it checks the invite's signature and sends it only to its email.
      mailInvite: async (link) => {
        const token = link.slice(link.lastIndexOf("/") + 1);
        const r = await fetch(`${config.account.url}/api/invite-mail`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }), signal: AbortSignal.timeout(5000) });
        return r.ok;
      },
      allowedOrigins: config.allowedOrigins,
    }),
  );

  if (vault) {
    const connections = createLeanConnections({ pool, schema, vault, roles: HIRE_ROLES.map((r) => r.id) });
    // This server's agent user (CREW_AGENT_USER): ready once the start-up self-check below passed.
    let agentUserReady = false;
    const servers = createLeanServers({ pool, schema, connections, agentUser: () => ({ name: config.agentUser?.name ?? null, ready: agentUserReady }) });
    const githubApp = createGitHubApp({ connections });
    const actions = createConnectionActions({
      pool,
      connections,
      githubApp,
      afterServerTest: (id) => servers.afterTest(id),
      github: createGitHub(),
      gemini: createGemini(),
      run: runCommand,
      reposDir: config.reposDir ?? join(d.dataDir, "repos"),
      // Projects are lean (part 3): the old project tables are never read or written from here.
      companyId: () => null,
      saveProject: () => Promise.reject(new Error("New project from GitHub is part 3")),
    });
    // Part 6, Needs you: one item table, one answer route, one undo route. A new ask is told on
    // Telegram; an answer resumes the thread's Weemuu (chats, built below).
    let chatsRef: LeanChats | null = null;
    let gateRef: Gate | null = null;
    let telegramRef: ReturnType<typeof createLeanTelegram> | null = null;
    const access0 = createAccess({ pool, schema });
    const items = createItems({
      pool,
      schema,
      access: access0,
      // Part 7: an answer on a task's ask moves the task first (a hand-in's yes is done, or the
      // merge at Ship; a no sends it back), then the Weemuu that asked goes on.
      resume: async (item, outcome) => {
        await gateRef?.onAnswer(item, outcome);
        // A lesson's yes or no needs no run; a no with a note goes back to its Weemuu (part 8).
        if (item.kind === "lesson" && !item.answer?.note) return;
        await chatsRef?.resume(item, outcome);
      },
      notify: async (item) => telegramRef?.notify(item),
      log: (l) => console.error(`crew-server: ${l}`),
    });
    routes.push(...itemRoutes({ items, allowedOrigins: config.allowedOrigins }));
    // Part 8: what the team learned, in every run's system prompt (runs/runner.ts lessons).
    const lessons = createLessons({ pool, schema, items });
    routes.push(...lessonRoutes({ lessons, allowedOrigins: config.allowedOrigins }));
    telegram = createLeanTelegram({ connections, items, publicUrl: () => config.publicUrl ?? null, log: (l) => console.log(`crew-server: ${l}`) });
    telegramRef = telegram;
    // The presses on its buttons.
    telegram.start();
    const runs = await runStore(pool, schema);
    const lead = { model: config.lead.model, timeoutMs: Math.max(config.lead.timeoutMs, 300_000) };
    // A paused Weemuu doesn't run (no budget). A hire is paused until Go live; only
    // its trial (a task run) runs before that. One that isn't on the team counts as paused.
    const paused = async (agentId: string, kind?: string): Promise<boolean> => {
      const r = (await pool.query<{ paused: boolean; hire: boolean }>(`SELECT a.paused_at IS NOT NULL AS paused, a.stage IN ('hired', 'trial') AS hire FROM ${schema}.agent a WHERE a.id = $1`, [agentId])).rows[0];
      if (!r) return true;
      return r.paused && !(r.hire && kind === "task");
    };
    const map = createLeanMap({
      pool,
      schema,
      servers,
      repos: async () => {
        const out = [];
        for (const c of (await connections.list()).filter((x) => x.kind === "github" && x.status === "ok")) {
          const list = await actions.repos(c.id).catch(() => []);
          out.push({ connectionId: c.id, repos: list.filter((r) => r.allowed).map((r) => ({ fullName: r.fullName, description: r.description, private: r.private })) });
        }
        return out;
      },
      // The Tech Lead's one no-tools call, kept as a lean run (kind map) so its cost is recorded.
      propose: async (input, l) => {
        const dir = await mkdtemp(join(tmpdir(), "crew-map-"));
        const started = Date.now();
        const runId = await runs.open({ agentId: l.id, kind: "map", cwd: dir, model: lead.model, sessionId: randomUUID(), tokenHash: mintToken().hash });
        let out: ReturnType<typeof parseStream> | null = null;
        let ok = false;
        let reason = "unreadable";
        try {
          const r = await spawnClaude(
            "claude",
            ["-p", "--output-format", "stream-json", "--verbose", "--model", lead.model, "--system-prompt", SYSTEM, "--tools", "", "--strict-mcp-config", "--permission-mode", "dontAsk", "--setting-sources", ""],
            { input: promptInput(input), cwd: dir, timeoutMs: lead.timeoutMs, env: replyEnv(process.env) },
          );
          out = parseStream(r.stdout, []);
          const proposal = !out.isError && r.code === 0 && !r.timedOut ? readProposal(jsonOf(out.text), input) : null;
          reason = r.timedOut ? "timed_out" : "unreadable";
          if (!proposal) throw new Error(reason);
          ok = true;
          return proposal;
        } finally {
          await rm(dir, { recursive: true, force: true });
          await runs
            .finish(runId, { status: ok ? "done" : "failed", exitReason: ok ? "proposed" : reason, costUsd: out?.costUsd ?? null, costKnown: out?.costUsd !== null && out?.costUsd !== undefined, tokensIn: out?.inputTokens ?? null, tokensOut: out?.outputTokens ?? null, durationMs: Date.now() - started, sessionId: null, model: lead.model })
            .catch(() => undefined);
        }
      },
    });
    // Part 3: projects, Made of, Show and the library over the lean tables.
    const access = access0;
    const repoRoot = resolve(import.meta.dirname, "../../../..");
    // Dev only: CREW_LEAN_REPO_REMOTE="/some/folder/{repo}" clones owner/name from a local folder
    // instead of GitHub (a click-through without a GitHub connection). Unset on a real install.
    const localRemote = process.env.CREW_LEAN_REPO_REMOTE;
    const clones = createWorkClones({
      dataDir: d.dataDir,
      forbidden: [repoRoot],
      // The repo's own connection, only while its project is at Read or more (lean/access.ts).
      token: async (repo) => {
        if (!(await access.repoReadable(repo))) return null;
        // Dev only: a local folder needs no GitHub token (CREW_LEAN_REPO_REMOTE, below).
        if (localRemote) return new Secret("local-folder");
        const r = (await pool.query<{ connection_id: string | null }>(`SELECT connection_id FROM ${schema}.repo WHERE lower(full_name) = lower($1)`, [repo])).rows[0];
        if (!r?.connection_id) return null;
        const c = await connections.get(r.connection_id);
        return (await repoAccess({ connections, github: createGitHub(), githubApp }, c, repo, `read ${repo}`)).token;
      },
      ...(localRemote ? { remoteUrl: (repo: string) => localRemote.replace("{repo}", repo) } : {}),
    });
    const madeOf = createMadeOf({ pool, schema, access });
    const library = createLibrary({ pool, schema, madeOf, items });
    // The Company page: culture and ways of thinking, read by every run (runner company).
    const company = createCompany({ pool, schema, library });
    // Company's numbers (docs/plans/company.md): the overview, the guards, Your week.
    const companyNumbers = createCompanyNumbers({ pool, schema });
    routes.push(...companyRoutes({ company, numbers: companyNumbers, allowedOrigins: config.allowedOrigins }));
    // Your week on Telegram, Monday from 08:00 the owner's time (owner.week_telegram, on by default).
    const tg = telegram;
    const weekly = () =>
      void companyNumbers
        .weekly((text) => tg.send(text), config.publicUrl ?? null)
        .then((r) => (r === "sent" ? console.log("crew-server: telegram: sent Your week") : undefined))
        .catch(() => undefined);
    setInterval(weekly, 10 * 60_000).unref();
    // What a Weemuu always knows (H3): its run's prompt parts, read-only, from the same functions.
    routes.push(...knowsRoutes({ knows: createKnows({ pool, schema, company, lessons }) }));
    const keeps = createKeeps({ pool, schema });
    const projects = createLeanProjects({
      pool,
      schema,
      access,
      clone: async (r) => {
        const got = await clones.ready(r.fullName.toLowerCase());
        return got.ok ? { ok: true, dir: clones.path(r.fullName) } : { ok: false, reason: got.reason };
      },
      scan: async (projectId) => {
        await madeOf.scan(projectId);
        return { designFiles: (await madeOf.readDesign(projectId)).designFiles };
      },
      isGithub: async (id) => (await connections.list()).some((c) => c.id === id && c.kind === "github"),
      log: (l) => console.error(`crew-server: ${l}`),
    });
    const crewHost = config.host === "0.0.0.0" || config.host === "::" ? "127.0.0.1" : config.host;
    // Dev only: CREW_CLAUDE_BIN points a click-through at a fake claude, so it spends no tokens.
    const claudeBin = process.env.CREW_CLAUDE_BIN || "claude";
    // The sandbox switch per Weemuu (agent.sandbox, default off). Off: its runs are
    // CREW_AGENT_USER's, which the self-check below proves can't read Weemuu's keys; unset (dev),
    // the current user's. Either way with a clean env (runs/agent-user.ts).
    const sandboxed = async (agentId: string) => {
      const r = (await pool.query<{ sandbox: boolean }>(`SELECT sandbox FROM ${schema}.agent WHERE id = $1`, [agentId])).rows[0];
      if (!r) throw new Error("no such Weemuu");
      return r.sandbox;
    };
    const agentUser = config.agentUser;
    let unsandboxedRefused: string | null = null;
    if (agentUser) {
      const check = checkAgentUser(agentUser, [join(d.dataDir, KEY_FILE), join(repoRoot, ".env")]);
      unsandboxedRefused = check.ok ? null : check.why;
      console.log(check.ok ? `crew-server: unsandboxed runs start as ${agentUser.name}, which can't read Weemuu's keys` : `crew-server: unsandboxed runs are refused: ${check.why}`);
      agentUserReady = check.ok;
    }
    const workRoots = [join(d.dataDir, "tasks"), join(d.dataDir, "work")];
    const agentRunRoot = join(d.dataDir, "runs");
    if (agentUser) await mkdir(agentRunRoot, { recursive: true, mode: 0o750 }).catch(() => undefined);
    const crewUrl = `http://${crewHost.includes(":") ? `[${crewHost}]` : crewHost}:${config.port}`;
    const claudeRuns = runner({
      store: runs,
      paused: (a, kind) => paused(a.id, kind),
      // Whose sign-in ran out: the team's own (the agent user's) or Weemuu's; setup says which.
      onSignedOut: (who) => void (who === "team" ? noteClaudeRefused(NO_CREDENTIALS, "team") : noteClaudeRefused()).catch(() => undefined),
      authRefused: AUTH_REFUSED,
      bin: claudeBin,
      defaultModel: lead.model,
      crewUrl,
      mcpServer: { command: process.execPath, args: [AGENT_TOOLS_MAIN] },
      granted: (agentId) => tools.granted(agentId),
      lessons: (projectId) => lessons.forRun(projectId),
      company: (agentId, projectId) => company.forRun(agentId, projectId),
      sandboxed,
      agentUser,
      unsandboxedRefused: () => unsandboxedRefused,
      agentRunRoot,
      workRoots,
      // Sandboxed: an added MCP server in a box of its own, with Weemuu's home, repo and data hidden.
      boxServer: (x, o) => boxServer(x, { ...o, platform: process.platform, hidden: [homedir(), repoRoot, d.dataDir], has: (c) => hasOnPath(c) }),
    });
    stopRun = (id, why) => claudeRuns.stop(id, why);
    // Runs a restart left open are lost (their tokens revoked); a task they were on stays doing,
    // and its record offers to go on (lean/gate.ts start).
    const lost = await claudeRuns.markLost().catch(() => []);
    if (lost.length) console.log(`crew-server: ${lost.length} run(s) left open by a restart marked lost`);
    // Their claude processes may still be working: stopped as runClaude stops a run, each only while
    // its recorded pid is still that run's claude (runs/leftovers.ts).
    if (lost.length) void killLeftovers(lost, { bin: claudeBin, log: (l) => console.log(`crew-server: ${l}`) }).catch(() => undefined);
    // Part 8: the watchdog stops a stuck or looping run (fixed rules), and its thread says why.
    // Dev only: CREW_WATCHDOG_STUCK_MS and CREW_WATCHDOG_EVERY_MS shorten it for a click-through.
    const stuckMs = Number(process.env.CREW_WATCHDOG_STUCK_MS) || 0;
    createLeanWatchdog({ pool, schema, runner: claudeRuns, runs, ...(stuckMs > 0 ? { stuckAfterMs: stuckMs } : {}), log: (l) => console.log(`crew-server: ${l}`) }).start(Number(process.env.CREW_WATCHDOG_EVERY_MS) || undefined);
    // Meet (H2): drafts and sample replies, no-tools runs of kind draft, owner only.
    const drafts = createHireDraft({ pool, schema, runClaude: (spec) => claudeRuns.runClaude(spec), runs, model: lead.model, timeoutMs: lead.timeoutMs, log: (l) => console.error(`crew-server: ${l}`) });
    routes.push(...hireDraftRoutes({ drafts, tries: createHireTry({ drafts }), openRoles: () => team.openRoles(), allowedOrigins: config.allowedOrigins }));
    const show = createShow({ pool, schema, access, projects, runClaude: (spec) => claudeRuns.runClaude(spec), runs, model: lead.model, timeoutMs: lead.timeoutMs, log: (l) => console.error(`crew-server: ${l}`) });
    routes.push(...projectRoutes({ projects, people, madeOf, library, show, allowedOrigins: config.allowedOrigins }));
    // Who keeps which design system and codebase (docs/plans/keepers.md).
    routes.push(...keepsRoutes({ keeps, allowedOrigins: config.allowedOrigins }));

    const agents = async () => (await pool.query<{ id: string; name: string; role: string }>(`SELECT id, name, role FROM ${schema}.agent WHERE stage <> 'gone' ORDER BY created_at`)).rows;
    routes.push(
      ...connectionRoutes({
        connections,
        actions,
        githubApp,
        servers,
        map,
        roles: HIRE_ROLES.map((r) => ({ id: r.id, label: r.label })),
        agents,
        repoProjects: async () => new Map((await pool.query<{ repo: string; id: string; name: string }>(`SELECT lower(r.full_name) AS repo, p.id, p.name FROM ${schema}.repo r JOIN ${schema}.project p ON p.id = r.project_id`)).rows.map((x) => [x.repo, { id: x.id, name: x.name }])),
        allowedOrigins: config.allowedOrigins,
      }),
    );
    // Part 5: one thread service over lean.chat; replies stream through chat/live.ts.
    const live = createLive();
    const chats = createLeanChats({
      pool,
      schema,
      runner: claudeRuns,
      runs,
      live,
      timeoutMs: lead.timeoutMs,
      tools: LEAN_CHAT_TOOLS,
      items,
      // A project at Read or more is read in its first repo's clone, when there is one.
      cwdFor: async (projectId) => {
        if (!atLeast(await access.levelOf(projectId), "read")) return null;
        const r = (await pool.query<{ full_name: string }>(`SELECT full_name FROM ${schema}.repo WHERE project_id = $1 ORDER BY position LIMIT 1`, [projectId])).rows[0];
        const dir = r ? clones.path(r.full_name) : null;
        return dir && existsSync(dir) ? dir : null;
      },
      log: (l) => console.error(`crew-server: ${l}`),
      claudeUsers: { server: userInfo().username, team: config.agentUser?.name ?? null },
    });
    chatsRef = chats;
    routes.push(...chatRoutes({ chats, live, allowedOrigins: config.allowedOrigins }));

    // Part 7, Work: tasks over lean.task; the gate starts their runs as turns in their threads.
    const work = createWork({ pool, schema, items });
    const sandboxDir = sandboxPath(process.env.CREW_SANDBOX_DIR, repoRoot, process.env, homedir());
    const taskCopy = (t: TaskView) => join(d.dataDir, "tasks", t.ref.toLowerCase());
    /** The repo a task works in: its project's first, cloned by Weemuu; crew-sandbox for a trial. */
    const repoOf = async (t: TaskView): Promise<{ repo: string; shared: string; defaultBranch: string | null; noCi: boolean } | null> => {
      if (t.trial) {
        const c = await checkSandbox(sandboxDir, { forbidden: [repoRoot] });
        if (!c.ok) return null;
        const origin = await runGit(["-C", c.dir, "remote", "get-url", "origin"], { cwd: c.dir, env: gitEnv() });
        return { repo: (origin.code === 0 ? githubRepoOf(origin.out) : null) ?? "tmlunde/crew-sandbox", shared: c.dir, defaultBranch: null, noCi: false };
      }
      if (!t.project) return null;
      const r = (await pool.query<{ full_name: string; default_branch: string | null; no_ci: boolean }>(`SELECT full_name, default_branch, no_ci_at IS NOT NULL AS no_ci FROM ${schema}.repo WHERE project_id = $1 ORDER BY position LIMIT 1`, [t.project.id])).rows[0];
      if (!r) return null;
      const got = await clones.ready(r.full_name.toLowerCase());
      if (!got.ok) throw new Error(`Weemuu couldn't clone ${r.full_name}: ${got.reason}`);
      return { repo: r.full_name, shared: clones.path(r.full_name), defaultBranch: r.default_branch, noCi: r.no_ci };
    };
    /** The task's own copy (made once; later turns keep what is in it) and its sandboxed profile. */
    const workspace = async (t: TaskView) => {
      if (!t.agent) throw new Error("no Weemuu");
      const cwd = taskCopy(t);
      const r = await repoOf(t);
      // The owner's switch: on, Claude Code's OS sandbox; off, its own OS user (runs/agent-user.ts).
      const boxed = await sandboxed(t.agent.id);
      if (!existsSync(join(cwd, ".git"))) {
        await mkdir(cwd, { recursive: true, mode: 0o700 });
        if (r && localRemote && !t.trial) {
          // Dev only (CREW_LEAN_REPO_REMOTE): the clone's origin is a local folder, which the copy
          // check refuses; a plain clone stands in.
          const c = await runGit(["clone", "--quiet", "--no-hardlinks", r.shared, cwd], { cwd: d.dataDir, env: gitEnv() });
          if (c.code !== 0) throw new Error(`Weemuu couldn't copy ${r.repo}: ${c.err.trim().slice(0, 200)}`);
          await runGit(["-C", cwd, "checkout", "--quiet", "-B", `plan/${t.id.replace(/-/g, "").slice(0, 8)}`], { cwd, env: gitEnv() });
        } else if (r) {
          const shared = t.trial ? (r.shared as SandboxDir) : await checkSandbox(r.shared, { forbidden: [repoRoot], repo: r.repo }).then((c) => (c.ok ? c.dir : Promise.reject(new Error(c.reason))));
          await startStepCopy({ shared, copyDir: cwd, branch: `plan/${t.id.replace(/-/g, "").slice(0, 8)}`, agentId: t.agent.id, workRepo: t.trial ? null : r.repo });
        }
      }
      // As the agent user, its copy is writable through the group/ACL scripts/agent-user.sh set on tasks/
      // (an ACL's mask follows the folder's group bits).
      if (!boxed && agentUser) await chmod(cwd, 0o770);
      const rc = runConfig({ agentId: t.agent.id, cwd, dataDir: d.dataDir, home: homedir(), repoRoot, paperclipHome: null, crewUrl: `http://${crewHost.includes(":") ? `[${crewHost}]` : crewHost}:${config.port}`, node: process.execPath, agentToolsMain: AGENT_TOOLS_MAIN, freedom: "free", tools: LEAN_TASK_TOOLS, sandbox: boxed });
      await writeRunConfig(rc);
      return { cwd, profile: { args: [...rc.args, "--include-partial-messages"], env: rc.env, mcp: rc.mcp }, repo: r?.repo ?? null };
    };
    // GitHub for the push and the merge: the repo's own GitHub App connection. Dev only:
    // CREW_LEAN_FAKE_GITHUB=<folder> answers from a fake (local bare repos, no network), and a
    // file named "expired" in that folder makes the install expired.
    const fakeDir = process.env.CREW_LEAN_FAKE_GITHUB;
    const shipGitHub: ShipGitHub = fakeDir
      ? fakeGitHub(fakeDir)
      : {
          connectionFor: async (repo) => {
            const r = (await pool.query<{ connection_id: string | null }>(`SELECT connection_id FROM ${schema}.repo WHERE lower(full_name) = lower($1)`, [repo])).rows[0];
            const own = r?.connection_id ? await connections.get(r.connection_id).catch(() => null) : null;
            const all = (await connections.list()) as unknown as ConnectionView[];
            const c = own && githubApp.isApp(own as unknown as ConnectionView) ? (own as unknown as ConnectionView) : (all.find((x) => githubApp.isApp(x) && (x as unknown as { repos?: string[] }).repos?.includes(repo.toLowerCase())) ?? null);
            return c;
          },
          writeToken: (c, repo) => githubApp.writeToken(c, repo),
          openPullRequest: (c, pr) => githubApp.openPullRequest(c, pr),
          pullRequest: (c, repo, n) => githubApp.pullRequest(c, repo, n),
          ci: (c, repo, sha) => githubApp.ci(c, repo, sha),
          mergePullRequest: (c, repo, n, sha, title) => githubApp.mergePullRequest(c, repo, n, sha, title),
        };
    // The keeper of what a hand-in touches looks first, in one short no-tools run (docs/plans/keepers.md §4).
    const keeperReview = createKeeperReview({ pool, schema, keeps, work, company, runClaude: (spec) => claudeRuns.runClaude(spec), runs, model: lead.model, turn: (chatId, agentId, text) => chats.turn(chatId, agentId, text), log: (l) => console.error(`crew-server: ${l}`) });
    const ship = createShip({ work, items, repoOf, copyDir: taskCopy, keepDir: (t) => handInDir(d.dataDir, t.ref), github: shipGitHub, keeperReview, ...(fakeDir ? { remoteUrl: (repo: string) => join(fakeDir, "remotes", `${repo.toLowerCase()}.git`) } : {}) });
    // A look a restart left hanging reaches the owner as "couldn't look": at start, then each minute.
    const sweepReviews = () => void ship.sweepReviews().catch((e: unknown) => console.error(`crew-server: keeper review sweep: ${(e as Error).message}`));
    sweepReviews();
    setInterval(sweepReviews, 60_000).unref();
    const gate = createGate({ pool, schema, work, chats, workspace, merge: async (t) => void (await ship.merge(t)), timeoutMs: Math.max(lead.timeoutMs, 30 * 60_000), log: (l) => console.error(`crew-server: ${l}`) });
    gateRef = gate;
    // A trial: one small first task on crew-sandbox, before Go live (team-hiring-runs.md §3).
    trials = {
      start: async (agentId) => {
        const t = await work.create({ trial: true, agentId, title: "Trial: say what crew-sandbox is for", goal: "In crew-sandbox's README, add one line under the title that says what the repo is for. Commit it on a branch of your own and hand it in with hand_in. Don't ask: it's small." });
        return gate.start(t.ref);
      },
      of: (agentId) => work.trialsOf(agentId),
    };
    chats.setRunFor((chatId, agentId) => gate.runFor(chatId, agentId));
    routes.push(
      ...workRoutes({
        work,
        gate,
        ship,
        items,
        itemsOf: (ref) => items.ofTask(ref),
        projectsOf: people.projectsOf,
        team: async () => (await pool.query<{ id: string; name: string; role: string }>(`SELECT id, name, role FROM ${schema}.agent WHERE stage = 'live' ORDER BY created_at, id`)).rows.map((a) => ({ ...a, roleWord: HIRE_ROLES.find((r) => r.id === a.role)?.label ?? a.role })),
        projects: async () => (await pool.query<{ id: string; name: string; access: string }>(`SELECT id, name, access FROM ${schema}.project WHERE NOT example ORDER BY name, id`)).rows,
        month: async () => {
          const m = (await pool.query<{ runs: number; usd: string }>(`SELECT count(*)::int AS runs, coalesce(sum(cost_usd), 0)::text AS usd FROM ${schema}.run WHERE started_at >= date_trunc('month', now())`)).rows[0]!;
          return { runs: m.runs, usd: Number(m.usd) };
        },
        allowedOrigins: config.allowedOrigins,
      }),
    );
    // Agents' commands on servers: reads free, a write once per task with the owner's Allow (Needs
    // you). The key stays here (src/broker/). Dev only: CREW_SSH_BIN points a click-through at a
    // fake ssh, so no server is reached.
    const broker = createSshBroker({
      pool,
      connections,
      identify: runIdentity(runs),
      items,
      runContext: async (runId) => {
        const r = (await pool.query<{ chat_id: string | null; task_ref: string | null; project_id: string | null }>(`SELECT r.chat_id, c.task_ref, c.project_id FROM ${schema}.run r LEFT JOIN ${schema}.chat c ON c.id = r.chat_id WHERE r.id = $1`, [runId])).rows[0];
        return { chatId: r?.chat_id ?? null, taskRef: r?.task_ref ?? null, projectId: r?.project_id ?? null };
      },
      // This server's commands, once the owner lets Weemuus use it: as the agent OS user with the
      // clean env its unsandboxed runs get, and only while the start-up self-check passed.
      agentUser: () => (agentUser && !unsandboxedRefused ? { user: agentUser, env: agentEnv({ env: process.env, crewUrl, user: agentUser }) } : null),
      ...(process.env.CREW_SSH_BIN ? { ssh: process.env.CREW_SSH_BIN } : {}),
    });
    const runContext = async (runId: string) => {
      const r = (await pool.query<{ chat_id: string | null; task_ref: string | null; project_id: string | null }>(`SELECT r.chat_id, c.task_ref, c.project_id FROM ${schema}.run r LEFT JOIN ${schema}.chat c ON c.id = r.chat_id WHERE r.id = $1`, [runId])).rows[0];
      return { chatId: r?.chat_id ?? null, taskRef: r?.task_ref ?? null, projectId: r?.project_id ?? null };
    };
    agentRoutes = [
      ...brokerRoutes(broker),
      ...askRoutes({ chats, identify: runIdentity(runs) }),
      ...taskToolRoutes({ identify: runIdentity(runs), work, ship, items, runContext, agentName: async (id) => (await pool.query<{ name: string }>(`SELECT name FROM ${schema}.agent WHERE id = $1`, [id])).rows[0]?.name ?? "A Weemuu", lessons, granted: (id) => tools.granted(id), designSystem: (projectId) => library.designSystem(projectId) }),
    ];
  }
  routes.push(...setupRoutes({ setup, telegram, allowedOrigins: config.allowedOrigins }));

  // setup/first-run.ts's shape over lean.owner, for app.ts's state route and setup/'s address routes.
  const firstRun: NonNullable<AppDeps["firstRun"]> = setup;
  // Weemuu, the example project (lean/example.ts): once per install, right after the claim, and
  // at start (main.ts) for an install claimed before. It never fails the claim or the start.
  const example = createExample({ pool, schema, claimedByEnv: !!config.ownerPasswordHash });
  const ensureExample = () =>
    example.ensure().then(
      (r) => (r.did === "made" || r.did === "adopted" ? console.log(`example: ${r.did} the Weemuu example project`) : undefined),
      (e: unknown) => console.error(`example: couldn't add the Weemuu example project: ${e instanceof Error ? e.message : String(e)}`),
    );
  const claimInto = leanClaim(pool, schema);
  const claim: typeof claimInto = async (input) => {
    const r = await claimInto(input);
    if (r === "claimed") await ensureExample();
    return r;
  };
  return { routes, agentRoutes, ownerPasswordHash: leanOwnerHash(pool, schema), claim, ensureExample, firstRun, members, accountUrl: config.account.url, handoff, claude: (fresh?: boolean) => setup.claude(fresh) };
}

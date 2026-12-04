// Weemuu's one server: builds the routes (src/lean/) over the lean schema
// (setup over lean.owner and the claim into it, connections, servers, the map, Telegram, Team,
// chat, Needs you, projects, Work, rules and members), the runner, and the SSH broker for agents.
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, rename, rm } from "node:fs/promises";
import { homedir, tmpdir, userInfo } from "node:os";
import { dirname, join, resolve } from "node:path";
import type pg from "pg";
import { PLAN_SUMMARIES } from "../setup/plan-shares.ts";
import { brokerRoutes } from "../broker/routes.ts";
import { createSshBroker } from "../broker/ssh.ts";
import { AGENT_TOOLS_MAIN, parseStream, replyEnv, spawnClaude } from "../runs/claude-cli.ts";
import type { Config } from "../config.ts";
import { createConnectionActions } from "../connections/actions.ts";
import { createEarthgl } from "../connections/earthgl.ts";
import { createGemini } from "../connections/gemini.ts";
import { createGitHub } from "../connections/github.ts";
import { createGitHubApp } from "../connections/github-app.ts";
import { repoAccess } from "../connections/actions.ts";
import { createWorkClones, openWorkFolders } from "../hire/work-clone.ts";
import { createReadFiles } from "../lean/read-files.ts";
import { Secret } from "../secret.ts";
import { atLeast, createAccess, type Level } from "../lean/access.ts";
import { askRoutes, chatRoutes } from "../lean/chat-routes.ts";
import { createLeanChats, type LeanChats, type ProjectFiles } from "../lean/chats.ts";
import { createItems } from "../lean/items.ts";
import { kitRoutes } from "../lean/kit-routes.ts";
import { createLeanKits, type LeanKits } from "../lean/kits.ts";
import { platformOf } from "../kits/kits.ts";
import { itemRoutes } from "../lean/item-routes.ts";
import { createLive } from "../chat/live.ts";
import { LEAN_CHAT_TOOLS, LEAN_COFFEE_TOOLS, LEAN_TASK_TOOLS } from "@workforce/agent-tools/names";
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
import { createRepoRequests } from "../lean/repo-requests.ts";
import { copyName, createChatRepos } from "../lean/chat-repos.ts";
import { createGitActions, type GitActions } from "../lean/git-actions.ts";
import { workRoutes } from "../lean/work-routes.ts";
import type { ConnectionView } from "../connections/store.ts";
import { createCompany } from "../lean/company.ts";
import { companyRoutes } from "../lean/company-routes.ts";
import { teamPeopleRoutes } from "../lean/team-people-routes.ts";
import { createCompanyNumbers } from "../lean/company-numbers.ts";
import { createKnows } from "../lean/knows.ts";
import { knowsRoutes } from "../lean/knows-routes.ts";
import { createLibrary } from "../lean/library.ts";
import { createMadeOf } from "../lean/made-of.ts";
import { createArchitectureNote } from "../lean/architecture-note.ts";
import { createCoffee, readCoffee, readRoom } from "../lean/coffee.ts";
import { createCoffeeWeather, type CoffeeWeather } from "../lean/coffee-weather.ts";
import { createNotes } from "../lean/notes.ts";
import { coffeeRoutes } from "../lean/coffee-routes.ts";
import { createCoffeeSettings } from "../lean/coffee-settings.ts";
import { projectRoutes } from "../lean/project-routes.ts";
import { designReadRoutes } from "../lean/design-read-routes.ts";
import { boardRoutes } from "../lean/board-routes.ts";
import { boardFileRoutes } from "../lean/board-files.ts";
import { createBoards } from "../lean/boards.ts";
import { createChatFiles } from "../lean/chat-files.ts";
import { createProjectPeople } from "../lean/people.ts";
import { createLeanProjects } from "../lean/projects.ts";
import { createKeeps } from "../lean/keeps.ts";
import { keepsRoutes } from "../lean/keeps-routes.ts";
import { checkRoutes } from "../lean/check-routes.ts";
import { createChecks, type CheckBy } from "../lean/checks.ts";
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
import { lookText } from "../servermap/issues.ts";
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
  let coffeeWeather: CoffeeWeather | null = null;
  const shell = createShell({
    pool,
    schema,
    // The lean watchdog's rules are fixed in code (lean/watchdog.ts): none can be off.
    rulesOff: null,
    setupState: () => setup.state(true),
    readiness: d.readiness,
    // The coffee machine (docs/plans/coffee.md, C1): today's lines, made by createCoffee below.
    coffee: () => readCoffee({ pool, schema }),
    // earth.gl's weather for the date line (C5), once the vault is open (coffeeWeather below).
    weather: () => coffeeWeather?.forHome() ?? Promise.resolve(null),
  });
  // Project members (110): who is on which project; the nav, Work and a project's pages go by it.
  const people = createProjectPeople({ pool, schema });
  const routes = [...leanRoutes({ shell, projectsOf: people.projectsOf })];
  // What they may bring up (coffee C2): the owner's say, GET|PUT /api/coffee/settings, owner only.
  routes.push(
    ...coffeeRoutes({
      settings: createCoffeeSettings({ pool, schema, weatherConnected: () => coffeeWeather?.connected() ?? Promise.resolve(false) }),
      // The coffee room (C4): readRoom, with the weather as Home has it.
      room: async () => ({ ...(await readRoom({ pool, schema })), weather: (await coffeeWeather?.forHome().catch(() => null)) ?? null }),
      allowedOrigins: config.allowedOrigins,
    }),
  );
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
  // Team's people: the humans beside the Weemuus, and each person's own way (the owner's through company.ts setYou).
  routes.push(...teamPeopleRoutes({ people, company: createCompany({ pool, schema }), allowedOrigins: config.allowedOrigins }));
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
    // earth.gl's light and weather (coffee C5): the key's Test and the coffee machine's reading.
    const earthgl = createEarthgl();
    coffeeWeather = createCoffeeWeather({ pool, schema, connections, earthgl, log: (l) => console.error(`crew-server: ${l}`) });
    const weather = coffeeWeather;
    // This server's agent user (CREW_AGENT_USER): ready once the start-up self-check below passed.
    let agentUserReady = false;
    const servers = createLeanServers({ pool, schema, connections, log: (l) => console.error(`crew-server: ${l}`), agentUser: () => ({ name: config.agentUser?.name ?? null, ready: agentUserReady }) });
    const githubApp = createGitHubApp({ connections });
    const actions = createConnectionActions({
      pool,
      connections,
      githubApp,
      afterServerTest: (id) => servers.afterTest(id),
      github: createGitHub(),
      gemini: createGemini(),
      earthgl,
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
    let kitsRef: LeanKits | null = null;
    let gitRef: GitActions | null = null;
    const access0 = createAccess({ pool, schema });
    const items = createItems({
      pool,
      schema,
      access: access0,
      // Part 7: an answer on a task's ask moves the task first (a hand-in's yes is done, or the
      // merge at Ship; a no sends it back), then the Weemuu that asked goes on.
      resume: async (item, outcome) => {
        // A kit's Install (request_tool): it installs now; the Weemuu didn't wait, so no run starts.
        if (item.kind === "tool") return outcome === "yes" ? kitsRef?.approved(item.payload.kit) : undefined;
        // The git tool's Allow (lean/git-actions.ts): Weemuu pushes now, then the Weemuu goes on with what happened.
        if (item.kind === "git") {
          const result = outcome === "yes" && gitRef ? await gitRef.allowed(item) : null;
          // Kept on the ask, so its answered card says what happened.
          if (result) await pool.query(`UPDATE ${schema}.item SET payload = payload || jsonb_build_object('result', $2::jsonb) WHERE id = $1`, [item.id, JSON.stringify(result)]).catch(() => undefined);
          return chatsRef?.resume(result ? { ...item, payload: { ...item.payload, result } } : item, outcome);
        }
        await gateRef?.onAnswer(item, outcome);
        // A plan with parts: its OK made them, and each part's Weemuu starts; its planner is done.
        if (item.kind === "plan" && outcome === "yes" && Array.isArray((item.payload as { parts?: unknown }).parts)) return;
        // A lesson's yes or no needs no run; a no with a note goes back to its Weemuu (part 8).
        if (item.kind === "lesson" && !item.answer?.note) return;
        await chatsRef?.resume(item, outcome);
      },
      notify: async (item) => telegramRef?.notify(item),
      log: (l) => console.error(`crew-server: ${l}`),
    });
    routes.push(...itemRoutes({ items, allowedOrigins: config.allowedOrigins }));
    // Kits: programs Weemuu installs in <data>/kits for the Weemuus that have them,
    // on Tools; request_tool asks for one in Needs you. An install a restart broke off says so.
    const kits = createLeanKits({ pool, schema, dataDir: d.dataDir, platform: platformOf(), locksDir: resolve(import.meta.dirname, "../../kits"), raise: (o) => items.raise(o), log: (l) => console.log(`crew-server: ${l}`) });
    kitsRef = kits;
    await kits.resume();
    routes.push(...kitRoutes({ kits, allowedOrigins: config.allowedOrigins }));
    // Part 8: what the team learned, in every run's system prompt (runs/runner.ts lessons).
    const lessons = createLessons({ pool, schema, items });
    routes.push(...lessonRoutes({ lessons, allowedOrigins: config.allowedOrigins }));
    telegram = createLeanTelegram({ connections, items, publicUrl: () => config.publicUrl ?? null, log: (l) => console.log(`crew-server: ${l}`) });
    telegramRef = telegram;
    // The presses on its buttons.
    telegram.start();
    const runs = await runStore(pool, schema);
    const lead = { model: config.lead.model, timeoutMs: Math.max(config.lead.timeoutMs, 300_000) };
    // A paused Weemuu doesn't run (no budget: ). A hire is paused until Go live; only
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
    const readFiles = createReadFiles({ dataDir: d.dataDir });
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
    // What a Weemuu keeps about the owner from coffee chats (C3): every run reads its share (company.forRun).
    const notes = createNotes({ pool, schema, runClaude: (spec) => claudeRuns.runClaude(spec), runs, model: config.coffeeModel, log: (l) => console.error(`crew-server: ${l}`) });
    const company = createCompany({ pool, schema, library, notes: (agentId, projectId) => notes.forRun(agentId, projectId) });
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
    routes.push(...knowsRoutes({ knows: createKnows({ pool, schema, company, lessons }), notes, allowedOrigins: config.allowedOrigins }));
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
    if (agentUser) await openWorkFolders(d.dataDir);
    const workRoots = [join(d.dataDir, "tasks"), join(d.dataDir, "work")];
    const agentRunRoot = join(d.dataDir, "runs");
    if (agentUser) await mkdir(agentRunRoot, { recursive: true, mode: 0o750 }).catch(() => undefined);
    const crewUrl = `http://${crewHost.includes(":") ? `[${crewHost}]` : crewHost}:${config.port}`;
    // A codebase checked on this machine (lean/checks.ts): as the agent user with a clean env, never
    // while its self-check refuses unsandboxed runs; a restart's cut-short checks are lost, run again.
    const checks = createChecks({
      pool,
      schema,
      keepDir: (ref) => handInDir(d.dataDir, ref),
      checkDir: (ref) => join(d.dataDir, "tasks", ".checks", ref.toLowerCase()),
      runAs: () => (agentUser ? (unsandboxedRefused ? "refused" : agentUser) : null),
      env: (user) => agentEnv({ env: process.env, crewUrl, user, nodeDir: dirname(process.execPath) }),
      log: (l) => console.error(`crew-server: ${l}`),
    });
    await checks.recover().catch((e: unknown) => console.error(`crew-server: checks: ${(e as Error).message}`));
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
    // The coffee machine on Home (C1): once a morning, yesterday's facts become one or two lines
    // in the Weemuus' own voices; one short no-tools run (Haiku by default), none on a quiet day.
    // Anniversaries (coffee C6): each project repo's root commit, from its clone when Weemuu has one (never cloned for this).
    const firstCommits = async () => {
      const repos = (await pool.query<{ full_name: string }>(`SELECT r.full_name FROM ${schema}.repo r JOIN ${schema}.project p ON p.id = r.project_id WHERE NOT p.example ORDER BY r.full_name LIMIT 30`)).rows;
      const out: { name: string; date: string }[] = [];
      for (const r of repos) {
        const dir = clones.path(r.full_name.toLowerCase());
        if (!existsSync(dir)) continue;
        const g = await runGit(["-C", dir, "log", "--max-parents=0", "--format=%aI", "HEAD"], { cwd: dir, env: gitEnv(), timeout: 10_000 }).catch(() => null);
        const first = g && g.code === 0 ? g.out.toString().trim().split("\n").filter(Boolean).sort()[0] : undefined;
        if (first) out.push({ name: r.full_name.split("/").pop() ?? r.full_name, date: first });
      }
      return out;
    };
    const coffee = createCoffee({ pool, schema, light: () => weather.refresh(), firstCommits, runClaude: (spec) => claudeRuns.runClaude(spec), runs, model: config.coffeeModel, timeoutMs: 120_000, log: (l) => console.error(`crew-server: ${l}`) });
    const morning = () => void coffee.morning().catch((e: unknown) => console.error(`crew-server: coffee: ${e instanceof Error ? e.message : String(e)}`));
    setInterval(morning, 10 * 60_000).unref();
    setTimeout(morning, 30_000).unref();
    // Tell Duuni how it runs: the owner's note, explained by the architecture keeper (one no-tools run).
    const archNote = createArchitectureNote({ pool, schema, access, runClaude: (spec) => claudeRuns.runClaude(spec), runs, model: lead.model, timeoutMs: lead.timeoutMs, log: (l) => console.error(`crew-server: ${l}`) });
    routes.push(...projectRoutes({ projects, people, madeOf, library, show, archNote, allowedOrigins: config.allowedOrigins }));
    // Read the repo again from a project's own design library.
    routes.push(...designReadRoutes({ madeOf, allowedOrigins: config.allowedOrigins }));
    // Boards (docs/plans/boards.md): what a Weemuu makes, with an ID in the project's numbers.
    const boards = createBoards({ pool, schema, dataDir: d.dataDir });
    routes.push(
      ...boardRoutes({
        boards,
        allowedOrigins: config.allowedOrigins,
        // The owner's answers, as the owner's line in the board's thread; an ask between Weemuus is
        // read only, so its answers go to the thread it was asked from.
        told: async (chatId, text) => {
          const c = (await pool.query<{ peer_agent_id: string | null; parent_chat_id: string | null }>(`SELECT peer_agent_id, parent_chat_id FROM ${schema}.chat WHERE id = $1`, [chatId])).rows[0];
          const target = c?.peer_agent_id ? c.parent_chat_id : chatId;
          if (target && chatsRef) await chatsRef.post(target, { text });
        },
      }),
      ...boardFileRoutes({ boards }),
    );
    // Who keeps which design system and codebase (docs/plans/keepers.md).
    routes.push(...keepsRoutes({ keeps, allowedOrigins: config.allowedOrigins }));
    routes.push(...checkRoutes({ checks, allowedOrigins: config.allowedOrigins }));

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
    // Attachments in every chat (docs/plans/attachments.md): files under <data>/chat-files.
    const chatFiles = createChatFiles({ pool, schema, dataDir: d.dataDir });
    // A project's repos as plain read copies (lean/read-files.ts), for threads and for tasks' read-only repos.
    const projectFiles = async (projectId: string): Promise<ProjectFiles> => {
      const repos = (await pool.query<{ full_name: string }>(`SELECT full_name FROM ${schema}.repo WHERE project_id = $1 ORDER BY position LIMIT 6`, [projectId])).rows.map((r) => r.full_name);
      if (!atLeast(await access.levelOf(projectId), "read")) return { repos: repos.map((repo) => ({ repo, dir: null })), why: "The owner hasn't given this project Read, so its code can't be read; they can on the project's page." };
      const got = await Promise.all(
        repos.map(async (repo) => {
          const ready = await clones.ready(repo.toLowerCase()).catch((e: unknown) => ({ ok: false as const, reason: (e as Error).message }));
          if (!ready.ok) return { repo, dir: null, reason: ready.reason };
          return { repo, dir: await readFiles.forChat(repo, clones.path(repo)).catch(() => null), reason: null };
        }),
      );
      const failed = got.filter((g) => !g.dir).map((g) => g.repo);
      return { repos: got.map(({ repo, dir }) => ({ repo, dir })), why: failed.length ? `Weemuu couldn't copy ${failed.join(", ")} (its GitHub connection may not reach it).` : null };
    };
    /**
     * A thread's own work folder (docs/plans/acts.md 1): <data>/tasks/_chats/<id> ("_" never starts
     * a task's ref), kept across turns, under the same ACLs and checks as a task's copy. Its run is
     * a task run's profile with the thread's tools: a shell in its folder, the sandbox switch, its
     * kits, and its project's read copies beside it.
     */
    const chatFolder = async (chatId: string) => {
      if (!/^[0-9a-f-]{36}$/.test(chatId)) throw new Error(`Not a thread id: ${chatId}`);
      const cwd = join(d.dataDir, "tasks", "_chats", chatId);
      await mkdir(cwd, { recursive: true, mode: 0o770 });
      await chmod(cwd, 0o770).catch(() => undefined);
      return cwd;
    };
    /**
     * use_repo's copy (lean/chat-repos.ts): Weemuu's clone fetched first, cloned beside the copy's
     * place (as hire/integrate.ts startStepCopy does), every GitHub branch as origin/*, origin set to
     * GitHub, then moved in. git never runs hooks or fsmonitor here.
     */
    const chatCopy = async (repo: string, to: string) => {
      const got = await clones.ready(repo.toLowerCase(), { fetch: true });
      if (!got.ok) throw new Error(got.reason);
      const tmp = await mkdtemp(join(dirname(to), ".weemuu-copy-"));
      const git = async (args: string[], cwd: string) => {
        const r = await runGit(["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", ...args], { cwd, env: gitEnv() });
        if (r.code !== 0) throw new Error(r.err.trim().slice(0, 200) || `git ${args[0]} failed`);
        return r.out.trim();
      };
      try {
        const fresh = join(tmp, "repo");
        await git(["clone", "--quiet", "--no-hardlinks", "--no-tags", got.dir, fresh], tmp);
        const origin = await git(["-C", got.dir, "remote", "get-url", "origin"], got.dir);
        await git(["-C", fresh, "fetch", "--quiet", "--no-tags", got.dir, "+refs/remotes/origin/*:refs/remotes/origin/*"], fresh);
        await git(["-C", fresh, "remote", "set-url", "origin", origin], fresh);
        await chmod(fresh, 0o770).catch(() => undefined);
        await rename(fresh, to);
      } finally {
        await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
      }
    };
    const chatRepos = createChatRepos({ pool, schema, items, chatFolder, copy: chatCopy });
    const chatWork = async (c: { id: string; projectId: string | null }, agentId: string) => {
      const cwd = await chatFolder(c.id);
      // Its repo copies (use_repo): git trusts each, unsandboxed too, including one made later in this turn.
      const names = new Set((await readdir(cwd).catch(() => [] as string[])).filter((n) => !n.startsWith(".")));
      for (const r of await chatRepos.list().catch(() => [] as string[])) names.add(copyName(r));
      const trust = [...names].map((n) => join(cwd, n));
      const boxed = await sandboxed(agentId);
      const files = c.projectId ? await projectFiles(c.projectId).catch(() => null) : null;
      const shared = (files?.repos ?? []).flatMap((r) => (r.dir ? [r.dir] : []));
      const ownKits = await kits.forRun(agentId, boxed).catch((e: unknown) => (console.error(`crew-server: a chat's kits: ${(e as Error).message}`), undefined));
      const rc = runConfig({ agentId, runKey: `c${c.id.replace(/-/g, "").slice(0, 16)}`, trust, cwd, dataDir: d.dataDir, home: homedir(), repoRoot, crewUrl: `http://${crewHost.includes(":") ? `[${crewHost}]` : crewHost}:${config.port}`, node: process.execPath, agentToolsMain: AGENT_TOOLS_MAIN, freedom: "free", tools: LEAN_CHAT_TOOLS, sandbox: boxed, shared, ...(ownKits ? { kits: ownKits } : {}) });
      await writeRunConfig(rc);
      return { cwd, files, profile: { args: [...rc.args, "--include-partial-messages"], env: rc.env, mcp: rc.mcp, bin: rc.bin?.dir ?? null } };
    };
    const chats = createLeanChats({
      chatWork,
      files: chatFiles,
      pool,
      schema,
      runner: claudeRuns,
      runs,
      live,
      timeoutMs: lead.timeoutMs,
      tools: LEAN_CHAT_TOOLS,
      // Coffee threads (C3): the coffee model, only propose_task, and the note step when one rests.
      coffee: { model: config.coffeeModel, tools: LEAN_COFFEE_TOOLS, rested: (chatId) => void notes.extract(chatId) },
      items,
      // A project at Read or more is read in its repos (up to six), cloned here when they aren't
      // yet (Map my servers' projects never were), each as a plain copy of the
      // default branch: the clone has no checkout, and git won't open it for the agent user
      // (lean/read-files.ts).
      cwdFor: (projectId) => projectFiles(projectId),
      log: (l) => console.error(`crew-server: ${l}`),
      claudeUsers: { server: userInfo().username, team: config.agentUser?.name ?? null },
    });
    chatsRef = chats;
    routes.push(...chatRoutes({ chats, live, allowedOrigins: config.allowedOrigins }));
    // Coffee chats (C3): unkept ones a week after their last word go, and notes unused for a month fade.
    const tidyCoffee = () => void Promise.all([chats.sweepCoffee(), notes.fade()]).catch((e: unknown) => console.error(`crew-server: coffee sweep: ${e instanceof Error ? e.message : String(e)}`));
    setInterval(tidyCoffee, 6 * 3_600_000).unref();
    setTimeout(tidyCoffee, 60_000).unref();

    // Part 7, Work: tasks over lean.task; the gate starts their runs as turns in their threads.
    const work = createWork({ pool, schema, items });
    const sandboxDir = sandboxPath(process.env.CREW_SANDBOX_DIR, repoRoot, process.env, homedir());
    // A part (EAR-1.1) works in its whole task's copy, so the whole task ships one branch (docs/plans/process.md).
    const taskCopy = (t: TaskView) => join(d.dataDir, "tasks", t.ref.split(".")[0]!.toLowerCase());
    /** The repo a task works in: its project's first, cloned by Weemuu; crew-sandbox for a trial. */
    const repoOf = async (t: TaskView, named?: string | null): Promise<{ repo: string; shared: string; defaultBranch: string | null; noCi: boolean; access?: Level; checkBy?: CheckBy; checkCmd?: string | null } | null> => {
      if (t.trial) {
        const c = await checkSandbox(sandboxDir, { forbidden: [repoRoot] });
        if (!c.ok) return null;
        const origin = await runGit(["-C", c.dir, "remote", "get-url", "origin"], { cwd: c.dir, env: gitEnv() });
        return { repo: (origin.code === 0 ? githubRepoOf(origin.out) : null) ?? "tmlunde/crew-sandbox", shared: c.dir, defaultBranch: null, noCi: false };
      }
      if (!t.project) return null;
      // A named repo must be one of its project's (its copy is beside its own); else its project's first.
      const r = (await pool.query<{ full_name: string; default_branch: string | null; no_ci: boolean; access: Level; check_by: CheckBy; check_cmd: string | null }>(
        named
          ? `SELECT r.full_name, r.default_branch, r.no_ci_at IS NOT NULL AS no_ci, r.check_by, r.check_cmd, p.access FROM ${schema}.repo r JOIN ${schema}.project p ON p.id = r.project_id WHERE (r.project_id = $1 OR lower(r.full_name) = ANY($3::text[])) AND lower(r.full_name) = lower($2) LIMIT 1`
          : `SELECT r.full_name, r.default_branch, r.no_ci_at IS NOT NULL AS no_ci, r.check_by, r.check_cmd, p.access FROM ${schema}.repo r JOIN ${schema}.project p ON p.id = r.project_id WHERE r.project_id = $1 ORDER BY r.position LIMIT 1`,
        named ? [t.project.id, named, (await grantedRepos(t)).map((g) => g.toLowerCase())] : [t.project.id],
      )).rows[0];
      if (!r && named) throw new Error(`${named} isn't one of ${t.project.name}'s repos. Ask for it with request_repo.`);
      if (!r) return null;
      const got = await clones.ready(r.full_name.toLowerCase());
      if (!got.ok) throw new Error(`Weemuu couldn't clone ${r.full_name}: ${got.reason}`);
      return { repo: r.full_name, shared: clones.path(r.full_name), defaultBranch: r.default_branch, noCi: r.no_ci, access: r.access, checkBy: r.check_by, checkCmd: r.check_cmd };
    };
    /** Where a task's copy of one more repo of its project lives: beside its own, in <data>/tasks. */
    const repoCopy = (t: TaskView, repo: string) => `${taskCopy(t)}-repos/${repo.toLowerCase().replace(/[^a-z0-9._-]+/g, "__")}`;
    /**
     * A task's other repos: a working copy of each of its project's other repos (made once, kept),
     * and the read copies of every other project at Read or more. A repo Weemuu can't copy is left
     * out, and said in its lines.
     */
    const taskRepos = async (t: TaskView, cwd: string): Promise<{ works: string[]; reads: string[]; lines: string[] }> => {
      const own = (await pool.query<{ full_name: string }>(`SELECT full_name FROM ${schema}.repo WHERE project_id = $1 ORDER BY position`, [t.project!.id])).rows.map((x) => x.full_name);
      // Another project's repo the owner said yes to (request_repo), while that project is at Read or more.
      for (const g of await grantedRepos(t)) {
        const p = (await pool.query<{ access: string }>(`SELECT p.access FROM ${schema}.repo r JOIN ${schema}.project p ON p.id = r.project_id WHERE lower(r.full_name) = lower($1)`, [g])).rows[0];
        if (p && p.access !== "off" && !own.some((o) => o.toLowerCase() === g.toLowerCase())) own.push(g);
      }
      const lines: string[] = own[0] ? [`- ${own[0]}: your folder (${cwd}), read and write`] : [];
      const works: string[] = [];
      for (const repo of own.slice(1)) {
        const dir = repoCopy(t, repo);
        try {
          if (!existsSync(join(dir, ".git"))) {
            const got = await clones.ready(repo.toLowerCase());
            if (!got.ok) throw new Error(got.reason);
            const c = await checkSandbox(clones.path(repo), { forbidden: [repoRoot], repo });
            if (!c.ok) throw new Error(c.reason);
            await mkdir(dir, { recursive: true, mode: 0o770 });
            await startStepCopy({ shared: c.dir, copyDir: dir, branch: `plan/${t.id.replace(/-/g, "").slice(0, 8)}`, agentId: t.agent!.id, workRepo: repo });
          }
          await chmod(dir, 0o770).catch(() => undefined);
          works.push(dir);
          lines.push(`- ${repo}: ${dir}, read and write (hand it in with hand_in repo "${repo}")`);
        } catch (e) {
          lines.push(`- ${repo}: not here (${(e as Error).message.slice(0, 120)})`);
        }
      }
      const reads: string[] = [];
      const others = (await pool.query<{ id: string; name: string }>(`SELECT id, name FROM ${schema}.project WHERE id <> $1 AND NOT example AND access <> 'off' ORDER BY name`, [t.project!.id])).rows;
      for (const p of others) {
        const f = await projectFiles(p.id).catch(() => null);
        for (const x of f?.repos ?? []) {
          if (x.dir) {
            reads.push(x.dir);
            lines.push(`- ${x.repo} (${p.name}): ${x.dir}, read only`);
          }
        }
      }
      return { works, reads, lines };
    };
    // request_repo and the repos the owner said yes to (lean/repo-requests.ts).
    const repoRequests = createRepoRequests({ pool, schema, items });
    const grantedRepos = (t: TaskView) => repoRequests.granted(t);
    const requestRepo = (t: TaskView, caller: { runId: string; agentId: string }, body: Record<string, unknown>) => repoRequests.request(t, caller, body);
    /** The task's own copy (made once; later turns keep what is in it) and its sandboxed profile. */
    const workspace = async (t: TaskView) => {
      if (!t.agent) throw new Error("no Weemuu");
      const cwd = taskCopy(t);
      const r = await repoOf(t);
      // The owner's switch: on, Claude Code's OS sandbox; off, its own OS user (runs/agent-user.ts).
      const boxed = await sandboxed(t.agent.id);
      if (!existsSync(join(cwd, ".git"))) {
        // 0770: under agent-user.sh's default ACL the group bits are the ACL mask; 0700 would make
        // it --- and shut the agent user out of the task copy it works in.
        await mkdir(cwd, { recursive: true, mode: 0o770 });
        await chmod(cwd, 0o770).catch(() => undefined);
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
      // Every repo it may use: a copy of each of its
      // project's other repos to work in, beside its own; every other project at Read or more, read only.
      const { works, reads: shared, lines: repoLines } = t.trial || !t.project ? { works: [], reads: [], lines: [] } : await taskRepos(t, cwd);
      // Its kits' programs, first on its PATH (lean/kits.ts forRun): the installed kits it has, now.
      const ownKits = await kits.forRun(t.agent.id, boxed).catch((e: unknown) => (console.error(`crew-server: a run's kits: ${(e as Error).message}`), undefined));
      const rc = runConfig({ agentId: t.agent.id, cwd, dataDir: d.dataDir, home: homedir(), repoRoot, crewUrl: `http://${crewHost.includes(":") ? `[${crewHost}]` : crewHost}:${config.port}`, node: process.execPath, agentToolsMain: AGENT_TOOLS_MAIN, freedom: "free", tools: LEAN_TASK_TOOLS, sandbox: boxed, works, shared, ...(ownKits ? { kits: ownKits } : {}) });
      await writeRunConfig(rc);
      return { cwd, profile: { args: [...rc.args, "--include-partial-messages"], env: rc.env, mcp: rc.mcp, bin: rc.bin?.dir ?? null }, repo: r?.repo ?? null, repos: repoLines };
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
    const ship = createShip({ work, items, repoOf, copyDir: (t, repo) => (repo && existsSync(join(repoCopy(t, repo), ".git")) ? repoCopy(t, repo) : taskCopy(t)), keepDir: (t) => handInDir(d.dataDir, t.ref), github: shipGitHub, keeperReview, checks, ...(fakeDir ? { remoteUrl: (repo: string) => join(fakeDir, "remotes", `${repo.toLowerCase()}.git`) } : {}) });
    // The git tool (docs/plans/acts.md 3): a chat's push or pull request, after the owner's Allow.
    const gitActions = createGitActions({
      pool,
      schema,
      items,
      chatFolder,
      shared: async (repo) => {
        const got = await clones.ready(repo.toLowerCase(), { fetch: true });
        if (!got.ok) throw new Error(`Weemuu couldn't reach its clone of ${repo}: ${got.reason}`);
        return got.dir;
      },
      keepRoot: join(d.dataDir, "handover"),
      github: shipGitHub,
      afterPush: (repo) => clones.fetchAfterMerge(repo.toLowerCase()),
      ...(fakeDir ? { remoteUrl: (repo: string) => join(fakeDir, "remotes", `${repo.toLowerCase()}.git`) } : {}),
    });
    gitRef = gitActions;
    // A look a restart left hanging reaches the owner as "couldn't look": at start, then each minute.
    const sweepReviews = () => void ship.sweepReviews().catch((e: unknown) => console.error(`crew-server: keeper review sweep: ${(e as Error).message}`));
    sweepReviews();
    setInterval(sweepReviews, 60_000).unref();
    // A merge the Ship yes waits for (CI still running, GitHub down) is tried again each minute (WEEM-1).
    const sweepMerges = () =>
      void ship
        .sweepMerges()
        .then((r) => r.errors.forEach((e) => console.error(`crew-server: merge sweep: ${e}`)))
        .catch((e: unknown) => console.error(`crew-server: merge sweep: ${(e as Error).message}`));
    sweepMerges();
    setInterval(sweepMerges, 60_000).unref();
    const gate = createGate({ pool, schema, work, chats, workspace, merge: async (t) => void (await ship.merge(t)), timeoutMs: Math.max(lead.timeoutMs, 30 * 60_000), log: (l) => console.error(`crew-server: ${l}`) });
    gateRef = gate;
    // The turns the process owes (a new step holder's, the line): every half minute.
    const tick = setInterval(() => void gate.tick().catch((e: unknown) => console.error(`crew-server: gate tick: ${(e as Error).message}`)), 30_000);
    tick.unref();
    // A trial: one small first task on crew-sandbox, before Go live (team-hiring-runs.md §3).
    trials = {
      start: async (agentId) => {
        const t = await work.create({ trial: true, agentId, title: "Trial: say what crew-sandbox is for", goal: "In crew-sandbox's README, add one line under the title that says what the repo is for. Commit it on a branch of your own and hand it in with hand_in. Don't ask: it's small." });
        return gate.start(t.ref);
      },
      of: (agentId) => work.trialsOf(agentId),
    };
    chats.setRunFor((chatId, agentId) => gate.runFor(chatId, agentId));
    // A check that found something new: the lead (Tech Lead, else Ops) reads it in its own thread,
    // in manual mode, so any change waits for the owner's Allow (docs/plans/servers.md §3).
    servers.setLook(async (c, issues) => {
      const lead = (await pool.query<{ id: string }>(`SELECT id FROM ${schema}.agent WHERE role IN ('tech_lead', 'ops') AND stage = 'live' ORDER BY (role = 'tech_lead') DESC, created_at LIMIT 1`)).rows[0];
      if (!lead) return null;
      const projects = (await pool.query<{ project_id: string; name: string }>(`SELECT DISTINCT ps.project_id, p.name FROM ${schema}.project_server ps JOIN ${schema}.project p ON p.id = ps.project_id WHERE ps.server_id = $1 ORDER BY p.name`, [c.id])).rows;
      const host = typeof c.config.host === "string" ? c.config.host : null;
      return chats.startForWeemuu({
        agentId: lead.id,
        projectId: projects.length === 1 ? projects[0]!.project_id : null,
        title: `${c.label}: what the check found`,
        note: `The check of ${c.label} found ${issues.length === 1 ? "one thing" : `${issues.length} things`} to look at.`,
        text: lookText({ label: c.label, host }, issues, projects.map((p) => p.name)),
      });
    });
    routes.push(
      ...workRoutes({
        work,
        gate,
        ship,
        items,
        itemsOf: (ref) => items.ofTask(ref),
        openAsks: async () => new Map((await pool.query<{ ref: string; n: number }>(`SELECT task_ref AS ref, count(*)::int AS n FROM ${schema}.item WHERE state IN ('open', 'undone') AND task_ref IS NOT NULL GROUP BY task_ref`)).rows.map((r) => [r.ref, r.n])),
        boardsIn: (ids) => boards.cardsIn(ids),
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
    // server_fine: a server by the name the Servers page shows, and the owner's same say.
    const serverFine = async (label: string, keys: string[], fine: boolean) => {
      const want = label.trim().toLowerCase();
      const all = await servers.list();
      const one = all.find((x) => x.connection.label.toLowerCase() === want) ?? all.find((x) => x.connection.label.toLowerCase().endsWith(want) || (typeof x.connection.config.host === "string" && x.connection.config.host === want));
      if (!one) return null;
      for (const k of keys) await servers.settle(one.connection.id, k, fine);
      return { label: one.connection.label, keys };
    };
    // A task run's own folder (its task copy), for show_board's files; a thread's run has none.
    const runFolder = async (runId: string) => (await pool.query<{ cwd: string | null }>(`SELECT cwd FROM ${schema}.run WHERE id = $1 AND kind = 'task' AND task_id IS NOT NULL`, [runId])).rows[0]?.cwd ?? null;
    const runContext = async (runId: string) => {
      const r = (await pool.query<{ chat_id: string | null; task_ref: string | null; project_id: string | null }>(`SELECT r.chat_id, c.task_ref, c.project_id FROM ${schema}.run r LEFT JOIN ${schema}.chat c ON c.id = r.chat_id WHERE r.id = $1`, [runId])).rows[0];
      return { chatId: r?.chat_id ?? null, taskRef: r?.task_ref ?? null, projectId: r?.project_id ?? null };
    };
    agentRoutes = [
      ...brokerRoutes(broker),
      ...askRoutes({ chats, identify: runIdentity(runs) }),
      ...taskToolRoutes({ identify: runIdentity(runs), work, ship, items, runContext, agentName: async (id) => (await pool.query<{ name: string }>(`SELECT name FROM ${schema}.agent WHERE id = $1`, [id])).rows[0]?.name ?? "A Weemuu", lessons, granted: (id) => tools.granted(id), requestTool: (caller, body, ctx) => kits.request(caller, body, ctx), designSystem: (projectId) => library.designSystem(projectId), boards, runFolder, serverFine, steps: gateRef ? { handOver: (t, b) => gateRef!.handOver(t, b), split: (t, b) => gateRef!.split(t, b), handedIn: (ref) => gateRef!.handedIn(ref), addPart: (t, b, by) => gateRef!.addPart(t, b, by), move: (ref, to, by) => gateRef!.move(ref, to, by) } : null, roleOf: async (id) => (await pool.query<{ role: string }>(`SELECT role FROM ${schema}.agent WHERE id = $1`, [id])).rows[0]?.role ?? null, requestRepo, useRepo: (caller, ctx, body) => chatRepos.use(caller, ctx, body), gitTool: (caller, ctx, body) => gitActions.git(caller, ctx, body) }),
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

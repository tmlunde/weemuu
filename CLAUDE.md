# weemuu

weemuu is a responsive web app that gives each AI agent (a weemuu) a face, a role and a place in a team. One server, crew-server, runs them through Claude Code. The owner chats with them and approves their work from desktop or phone. weemuu was code-named Crew, and the code still says crew: package names (`@workforce/*`), `CREW_*` settings and crew-server stay as they are.

## How we work
- Tests first. `pnpm check` (or at least `pnpm check:fast`) before you ask for review. Also run `pnpm a11y` if you changed `apps/web`, and `pnpm smoke` and `pnpm safety` if you changed the server or scripts.
- New features: a plan first, then build, then click through it yourself in the running app (with screenshots) before anyone else tests it.
- Keep the safety rules (approval gate, watchdog, who may reach what, command allowlist) in small, separately reviewable diffs.
- Must work on any machine: no absolute paths or Mac-only steps; config goes in `.env`, with a committed `.env.example`.
- Pin versions (Node packages, Claude Code's sandbox runtime). Upgrade on purpose.
- Crew has its own Postgres database (and its `_test` database for `pnpm vt`). Never touch other databases on the machine.

## Repo layout and checks
- pnpm monorepo: `apps/crew-server`, `apps/web`, `apps/account` (weemuu.com's central sign-in, part 8b), `apps/docs` (docs.weemuu.com: Markdown pages built by `scripts/docs.ts`; a change users can see updates its pages in the same PR, see the Docs recipe in `docs/map/CHANGES.md`), `apps/site` (weemuu.com: static pages in `public/`; the footer's links live in `scripts/lib/site.ts`, `pnpm site:footer` writes them; `tests/site.test.ts` checks every link), `packages/*`. Package scope is `@workforce/*`, because "Crew" is only a code name and stays out of package names.
- Local stack (see README): `pnpm bootstrap` once, then `pnpm dev`, and `pnpm setup-link` for the one-time link that claims it. `pnpm smoke` checks all of it end to end, and CI runs it on a clean Ubuntu machine.
- `pnpm check` runs everything CI runs: `typecheck`, `lint`, `test`, `audit` (fails on moderate or worse), `secrets` (gitleaks over git history; `brew install gitleaks`), `a11y`.
- Versions are exact everywhere (`savePrefix: ""`); GitHub Actions are pinned to commit SHAs. `tests/repo.test.ts` enforces both.
- TypeScript is 6.0.x, not 7.x, because typescript-eslint doesn't support 7 yet.

## Code map
What to change for a design, front-end, backend, API, data, agent-tool or safety change, in order: `docs/map/CHANGES.md` (guards in `tests/recipes.test.ts` name a missed step).
Read the map before you grep. Each app has its own: `apps/crew-server/CLAUDE.md`, `apps/web/CLAUDE.md`.
Per-file map by area (25 words, coupling 1–5, split verdict; read on demand): `docs/map/README.md`. `pnpm map` refreshes its facts after moving files.
- Routes: `apps/crew-server/src/lean/<part>-routes.ts`, tried in the order `apps/crew-server/src/wire/lean.ts` lists them; `apps/crew-server/src/app.ts` checks the session and `lean/who-may.ts` first (`AppDeps`).
- Wiring: `apps/crew-server/src/main.ts` calls `src/wire/sandbox.ts`, `src/wire/lean.ts` and `src/wire/setup.ts`, which build each service (`createX({ pool, ... })`), and hands them to `createApp`.
- Schema: `apps/crew-server/migrations/NNN_name.sql`, run in name order by `apps/crew-server/src/db/migrate.ts`.
- Web pages: `apps/web/<page>.html` loads `apps/web/src/<page>.ts`; build entries in `apps/web/vite.config.ts`.
- Agent tools (MCP stdio server in agent runs, with the run's `WEEMUU_RUN_TOKEN`): names and who gets each in `packages/agent-tools/src/names.ts`, defs in `packages/agent-tools/src/mcp.ts` → `POST /api/agent/tools/<name>` → `apps/crew-server/src/lean/task-tools.ts` (ask_agent in `lean/chat-routes.ts`, ssh in `broker/routes.ts`).
- UI kit (tokens, button, pill, faces): `packages/ui/src/`; shared types: `packages/shared/src/`.
- `pnpm <x>` runs `scripts/<x>.ts`, helpers in `scripts/lib/`; safety rule → its tests: `scripts/lib/safety.ts`; repo rules: `tests/repo.test.ts`.

Feature → server folder (`apps/crew-server/src/`) → web entry (`apps/web/src/`):
runs, run tokens `runs/` · approval gate `lean/gate.ts` · Needs you `lean/items.ts`, `lean/item-routes.ts`, the lead answering the team's Allow cards `lean/lead-answers.ts` → `queue.ts`, one card `item-card.ts` ·
hiring, trials, sandbox `lean/team.ts`, Who's next `lean/next-hire.ts`, `hire/` → `hire.ts` · chats `lean/chats.ts` (one thread service), `chat/live.ts` → `chat.ts` (one page), `conversations.ts` ·
connections, GitHub `lean/connections.ts`, `connections/` → `connections.ts` · AWS Amplify hosting (follow a merge's build, the failed-build and domain cards; Weemuu's own key) `lean/amplify.ts`, `connections/amplify.ts` → `connections-amplify.ts`, `hosting-picker.ts` · new project, organise `lean/projects.ts` → `new-project.ts`, `organise.ts` · first run `lean/setup.ts`, `setup/` → `setup.ts` ·
projects, Made of, library, Show `lean/made-of.ts`, `lean/library.ts`, `lean/show.ts`, `spaces/`, `describe/` → `project.ts`, `library.ts`, `show.ts`; a site from git and Tell Duuni how it runs `spaces/static-site.ts`, `lean/architecture-note.ts` → `arch-note-view.ts` · access levels `lean/access.ts` ·
Work, a record, hand-in and ship `lean/work.ts`, `lean/ship.ts`, the keeper's look `lean/keeper-review.ts` → `work.ts`, `record.ts` · keepers of design systems and codebases `lean/keeps.ts` → `keeps-picker.ts`, `keeps-view.ts` (docs/plans/keepers.md) · servers `lean/servers.ts`, `lean/map.ts`, `servermap/`, `mapping/`, SSH `broker/` → `servers.ts`, `map-servers.ts` ·
tools `lean/tools.ts`; programs (kits: install in `<data>/kits`, who has which, request_tool's ask) `lean/kits.ts`, `lean/kit-routes.ts`, `kits/` → `tools.ts` · team, faces `lean/team.ts`, `look/`, `hand/` → `team.ts`, `weemuu.ts`; people on Team `lean/people.ts` team(), `lean/team-people-routes.ts` → `team.ts` · watchdog `lean/watchdog.ts` · lessons `lean/lessons.ts` → `lessons.ts` · culture, ways of thinking, Company's numbers `lean/culture.ts`, `lean/company.ts`, `lean/company-numbers.ts` → `company.ts`, `company-culture.ts` (and `weemuu.ts`) · members, invite sign-in, project people `lean/members.ts`, `lean/who-may.ts`, `lean/people.ts` → `members.ts`; weemuu.com `apps/account`

Fast loop (use these; don't rebuild them by hand):
- `pnpm wt <branch>`: a worktree beside this checkout from origin/main, installed, with its own `.env`, ports and databases. `pnpm wt --remove <branch>` when merged.
- `pnpm vt <file|folder>`: vitest with the test database set, so `*.db.test.ts` run instead of silently skipping.
- `pnpm check:fast`: typecheck, then lint and related tests for what changed against origin/main (about a minute). Full `pnpm check` once, before review.
- One e2e: `pnpm --filter @workforce/web exec playwright test e2e/<page>.e2e.ts --project=desktop`.

## Safety rules (the product's, and while building)
- Never SSH into a server, deploy, or change anything on a server without the owner's yes.
- weemuus work like Claude Code: free in their work folder, and they ask the owner before anything outward-facing. Keys never reach a weemuu: sandboxed runs by the box, unsandboxed runs by their own OS user. The sandbox is a switch per weemuu (`agent.sandbox`, off by default): off, claude runs as `CREW_AGENT_USER` through sudo (`scripts/agent-user.sh` makes it, run once by root) with a clean env and no access to the vault's key, `.env` or ssh keys, and a start-up self-check refuses unsandboxed runs if that user can read them; on, Claude Code's OS sandbox (bwrap) with only its work folder. weemuu (the server) pushes, opens pull requests and runs server commands (the `ssh` broker tool, never raw `ssh`), never the agent. Every task follows the same process: brief, design, plan, build, verify, ship; nothing ships without the owner's yes.
  1. Read: a weemuu may read a real project once the owner gives that project the read yes.
  2. Code: a weemuu may work on any repo the owner opens for work ("Let the team work here", per repo, off by default). weemuu pushes `weemuu/` branches and opens pull requests after the owner's Ship yes. In a chat, a weemuu works in its own folder with a shell (`use_repo` copies a repo there) and asks weemuu to push any branch with the `git` tool: one Allow card with exactly what happens; the default branch and force pushes ask every time, force only with a lease on what the owner saw (docs/plans/acts.md). It never touches `.github/`. The owner merges, or turns on that repo's merge switch.
  3. Servers, read: weemuu reads the servers linked to a task's project for the Tech Lead and Ops (logs, services, configs, disk) through its fixed read list, with each read logged.
  4. Servers, change: a weemuu proposes exact commands; weemuu runs exactly those after the owner's yes in Needs you, on a connection the owner marked "may change", and logs before and after. Production servers always one change at a time, never automatic.
  Builds and tests of weemuu itself use throwaway repos (`crew-sandbox`) and never spend real agent runs on real repos; trials stay on `crew-sandbox`.
- No API keys or secrets in the repo. Use `.env` (git-ignored).

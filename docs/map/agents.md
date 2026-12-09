# Agents

The agents area is everything about a Weemuu as a worker: the one Claude runner and its run tokens (runs/), hiring, trials and the sandbox (lean/team.ts, hire/), its tool kits (kits/), the agent tools it calls (lean/task-tools.ts), chats and live replies (lean/chats.ts, chat/live.ts), memory notes and team settings (lean/team.ts, look/, hand/).
Entry points: the lean routes (`lean/team-routes.ts`, `lean/chat-routes.ts`, `lean/task-tools.ts` for /api/agent/tools/*), all built in `wire/lean.ts`, and the MCP server in packages/agent-tools that agents reach tools through with the run's `WEEMUU_RUN_TOKEN`.
A change usually flows route in `lean/<part>-routes.ts` → the part's create* service → its lean tables → the task log; chat changes also touch the reply (lean/chat-reply.ts) and the tool lists the reply may call.
Tool names and who gets each are only in `packages/agent-tools/src/names.ts`; a repo test fails on a second list.

<!-- map:start (pnpm map writes between these lines; edit only What and Split) -->
| File | Lines | In | Out | Coupling | What | Split |
|---|---|---|---|---|---|---|
| `apps/crew-server/src/chat/live.ts` | 255 | 3 | 15 | 4 | Live replies: in-memory streaming of a Weemuu's text as it writes, with listeners per chat; createLive, isDeltaLine. | no — small, one concern |
| `apps/crew-server/src/hand/hand.ts` | 25 | 1 | 4 | 2 | A Weemuu's handwriting settings (Informal, Bounce): checkHand, the check PATCH /api/agents/:id goes through. | no — small |
| `apps/crew-server/src/hire/branch-push.ts` | 84 | 2 | 9 | 4 | Pushes a weemuu/ branch, never forced, token in git's one-off config; agent words on GitHub as plain text; agentSlug, weemuuBranch. | no — small, kept apart on purpose |
| `apps/crew-server/src/hire/copygit.ts` | 625 | 14 | 10 | 5 | Reads an agent's working copy without running git in it: HEAD, refs, config checks, object import into a Crew-owned repo. | no — one safety boundary (git never runs in the agent's folder); keep it whole for review |
| `apps/crew-server/src/hire/git-push.ts` | 31 | 1 | 8 | 3 |  |  |
| `apps/crew-server/src/hire/handover.ts` | 113 | 6 | 7 | 4 | Hand-over part 1: takes a closed task's commit into Weemuu's own repo, checks it builds on main, lists changed files; handIn. | no — small |
| `apps/crew-server/src/hire/integrate.ts` | 407 | 3 | 13 | 4 | Plan branches: start step copies and read-only copies from plan/<hex>, bring handed-in step commits onto the plan branch; integrateStep. | no — under 500 lines, one concern |
| `apps/crew-server/src/hire/main-bundle.ts` | 57 | 2 | 6 | 3 |  |  |
| `apps/crew-server/src/hire/runconfig.ts` | 495 | 3 | 18 | 5 | Builds each agent run: allowed tools (AGENT_TOOLS), sandbox and freedom settings, package sites, run temp paths; writes and checks the run config. | no — one concern, the run config; safety rule |
| `apps/crew-server/src/hire/sandbox.ts` | 147 | 5 | 13 | 4 | The sandbox folder check: a crew-sandbox clone outside Crew's repo, own copies and read copies; checkSandbox, makeOwnCopy, SandboxDir. | no — small, safety check |
| `apps/crew-server/src/hire/seccomp.ts` | 111 | 3 | 2 | 2 | Linux seccomp for Claude Code's sandbox: pinned apply-seccomp binary, sha256 checks and install; fails closed without it. | no — small |
| `apps/crew-server/src/hire/work-clone.ts` | 145 | 1 | 13 | 4 | Weemuu's work clone of a repo the owner opened for work, <data>/work/github/<owner>/<name>: made and fetched with the app token, real origin only. | no — one job |
| `apps/crew-server/src/kits/conda.ts` | 26 | 0 | 4 | 2 | Turns micromamba's dry-run JSON into a sorted conda explicit lock with sha256; condaLock. | no — small |
| `apps/crew-server/src/kits/install.ts` | 311 | 1 | 6 | 3 | Installs a kit into <data>/kits as Weemuu's user: pinned sha256 downloads, conda and pip locks, progress, cancel; runKits for a run. | no — one job |
| `apps/crew-server/src/kits/kits.ts` | 221 | 4 | 6 | 3 | Catalogue of Weemuu's pinned tool kits per platform (URLs, sha256, locks); KITS, OFFERED, platformOf, kitFolder. | no — small, data |
| `apps/crew-server/src/look/look.ts` | 30 | 2 | 3 | 2 | A Weemuu's face colour and ears: the colours, the ears and checkLook, the check PATCH /api/agents/:id goes through. | no — small |
| `apps/crew-server/src/names/names.ts` | 58 | 2 | 5 | 3 | Work names: parsing PHO-12 style names and the key candidates from a project's name (lean/projects.ts, lean/work.ts). | no — small |
<!-- map:end -->

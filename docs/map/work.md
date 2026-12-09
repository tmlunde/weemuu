# Work

The work area is the server side of how a task moves: connections bring repos and servers in (lean/connections.ts, connections/), projects hold Made of, the library and Show (lean/projects.ts, lean/made-of.ts, spaces/, describe/), and a task (PHO-12) runs brief to ship through lean/work.ts, lean/gate.ts and lean/ship.ts.
Entry points: the task run's agent tools (lean/task-tools.ts), the owner's routes (Connections, Servers, Work, Needs you, project pages) and the gate starting a task's run as a turn in its thread.
A change usually flows: a tool or route writes lean.task, plan or hand_in through lean/work.ts, raises an item in lean/items.ts, logs to tasklog/store.ts, and shows on Work, the record (n.html), Now (now/steps.ts) and Telegram (lean/telegram.ts).

<!-- map:start (pnpm map writes between these lines; edit only What and Split) -->
| File | Lines | In | Out | Coupling | What | Split |
|---|---|---|---|---|---|---|
| `apps/crew-server/src/connections/actions.ts` | 470 | 2 | 16 | 4 | What the Connections page starts beyond saving: Test, the repo list, and New project from GitHub (read-only clone plus project row); createConnectionActions. | no — under 500 lines |
| `apps/crew-server/src/connections/amplify.ts` | 466 | 5 | 7 | 4 | The classic Amplify REST client: SigV4 in node:crypto, the AWS key's shape, the IAM policy, parsers, owner-facing errors, a build log's tail. | no — under 500 lines |
| `apps/crew-server/src/connections/earthgl.ts` | 137 | 4 | 4 | 3 |  |  |
| `apps/crew-server/src/connections/gemini.ts` | 92 | 2 | 7 | 3 | Gemini connection: tests a pasted API key and lists the image models it can use, key sent only in a header; createGemini. | no — small |
| `apps/crew-server/src/connections/github-app.ts` | 544 | 5 | 13 | 4 | Connect GitHub through a GitHub App made from a manifest: start, created, finish, reconnect, app JWT and permissions; createGitHubApp. | no — one connect flow, under 500 lines |
| `apps/crew-server/src/connections/github.ts` | 257 | 13 | 7 | 4 | GitHub with a pasted token: repo parsing and listing, read-only clones, and git auth that never leaks the token; createGitHub, withGitAuth. | no — under 500 lines |
| `apps/crew-server/src/connections/repo-files.ts` | 47 | 2 | 3 | 2 | A repo's files for Made of's scan: no .git, node_modules, vendor or links; at most 5000 entries, 8 deep. | no — small |
| `apps/crew-server/src/connections/servers.ts` | 238 | 6 | 8 | 4 | Server connections: per-server ed25519 key, authorized_keys line, Test login with host key pinning; parse helpers, generateKey. | no — under 500 lines |
| `apps/crew-server/src/connections/store.ts` | 131 | 11 | 8 | 4 | What a connection is: kinds, statuses, the view (never a secret), parseConfig, errors; Connections is lean/connections.ts's service. | no — types and checks |
| `apps/crew-server/src/connections/temp.ts` | 40 | 4 | 3 | 3 | Private 0700 temp folders for secrets a tool needs as a file, removed after each call and swept at start; withPrivateTemp. | no — small |
| `apps/crew-server/src/connections/vault.ts` | 142 | 2 | 6 | 3 | Secrets at rest: AES-256-GCM with a key file in the data folder, ciphertext bound to row id and kind; createVault, openVault. | no — small |
| `apps/crew-server/src/mapping/edits.ts` | 114 | 2 | 9 | 4 | MapError and readEdits: the owner's edits to a map proposal (renames, moved repos, added projects), checked; no database, no Claude. | no — pure, one concern |
| `apps/crew-server/src/mapping/propose.ts` | 224 | 3 | 8 | 4 | Map my servers proposal: prompt from surveys and repos, strict parse of the Tech Lead's JSON into proposed projects; promptInput, jsonOf. | no — under 500 lines |
| `apps/crew-server/src/now/live-activity.ts` | 123 | 2 | 8 | 3 | What an open run does now for Work's faces: the latest step's kind (read, write, tests, look, run, think), its words, times, test outcome. | no — pure, small |
| `apps/crew-server/src/now/redact.ts` | 33 | 3 | 3 | 3 | Hides secret settings and key or token shaped strings in what an agent's run shows; redact, secretValues. | no — small |
| `apps/crew-server/src/now/steps.ts` | 272 | 4 | 6 | 3 | Parses a run's Claude Code stream-json into plain capped steps and activity; StepParser, stepsFrom, activityOf. | no — under 500 lines |
| `apps/crew-server/src/process/merge-rule.ts` | 88 | 1 | 10 | 4 | Whether Weemuu may merge, as a table of facts; an expired install is Reconnect GitHub; shared by merge.ts and lean ship.ts. | no — small, kept apart |
| `apps/crew-server/src/servermap/checks.ts` | 252 | 7 | 11 | 4 | The fixed allowlist of read-only server check commands with strict inputs; FIXED, PROBE, SURVEY; withServer over ssh, withLocal on this server. | no — small |
| `apps/crew-server/src/servermap/issues.ts` | 66 | 2 | 9 | 4 |  |  |
| `apps/crew-server/src/servermap/map.ts` | 147 | 1 | 9 | 3 | What runs where: a project's declared parts from its repos matched with what its servers run, plus issues; buildMap, declaredIn. | no — small |
| `apps/crew-server/src/servermap/parse.ts` | 175 | 3 | 7 | 3 | Strict parsers of server check output into facts: systemctl, docker ps and inspect, meminfo, df, load. | no — small |
| `apps/crew-server/src/servermap/server-script.ts` | 166 | 2 | 5 | 3 | The setup script the owner runs as root: a weemuu user whose forced-command key runs only the checks; setupScript, forcedKeyLine. | no — small |
| `apps/crew-server/src/servermap/service.ts` | 134 | 3 | 11 | 4 | What the Servers page shows of a server's checks: entry and survey shapes, how many are kept, schedules, services from a snapshot. | no — small |
| `apps/crew-server/src/servermap/snapshot.ts` | 142 | 5 | 7 | 4 | One run of a server's checks read into a snapshot: services, containers, memory, disks, deploys, access flags; takeSnapshot, probe. | no — small |
| `apps/crew-server/src/servermap/survey.ts` | 266 | 3 | 8 | 4 | Server survey for Map my servers: app folders, git remotes and commits, nginx and Caddy sites; parsers and survey(). | no — under 500 lines |
| `apps/crew-server/src/spaces/architecture.ts` | 733 | 3 | 13 | 4 | The architecture view from a repo only: walks compose, systemd, nginx, Caddy and package files into parts and links; scanRepo, readInside. | yes — repo-walk.ts (readInside, readInsideBytes, walk), arch-parse.ts (compose, nginx/Caddy, systemd parsers), architecture.ts (scanRepo) |
| `apps/crew-server/src/spaces/design-css.ts` | 98 | 1 | 3 | 2 |  |  |
| `apps/crew-server/src/spaces/design-files.ts` | 19 | 2 | 4 | 3 | Picks which repo files are designs (design-tool files, pictures and pages in design folders); designFiles. | no — small |
| `apps/crew-server/src/spaces/design-kinds.ts` | 13 | 1 | 3 | 2 | Design library words shared by core.ts and design-read.ts: sections, preview kinds, Fact, so the reader stays clear of the old server. | no — small |
| `apps/crew-server/src/spaces/design-read.ts` | 858 | 1 | 7 | 3 | Reads a repo's design library, never running it: CSS, token and Tailwind colours, fonts, logos, icons, components; capped, partial. | no — one reader, about 520 lines; readers per kind could move out if it grows |
| `apps/crew-server/src/spaces/fixtures/ember-grill/index.html` | 37 | 0 | 0 | 1 |  |  |
| `apps/crew-server/src/spaces/fixtures/ember-grill/menu.html` | 26 | 0 | 0 | 1 |  |  |
| `apps/crew-server/src/spaces/pictures.ts` | 47 | 1 | 3 | 2 | A picture pasted on a design card: raster types only, checked by their first bytes, and the size limit. | no — small |
| `apps/crew-server/src/spaces/stack-doc.ts` | 176 | 5 | 5 | 3 |  |  |
| `apps/crew-server/src/spaces/static-site.ts` | 301 | 2 | 5 | 3 |  |  |
| `apps/crew-server/src/tasklog/hash.ts` | 79 | 1 | 2 | 2 | The task log's hash chain: canonical JSON, per-row hash over the previous one, chain verification; hashEntry, verifyChain. | no — small |
| `apps/crew-server/src/tasklog/store.ts` | 157 | 26 | 4 | 5 | The append-only task log in Postgres with an advisory lock for one gap-free chain; TaskLog, appendInTransaction. | no — small; 60 importers |
<!-- map:end -->

# Server core

The HTTP core of crew-server: one Node server, one origin, serving the API and the built web app.
Entry points: `main.ts` (start-up and shut-down: config, pool, migrations, the saved address from lean.owner, then `wire/sandbox.ts`, `wire/lean.ts`, `wire/setup.ts`, `createServer(createApp(...))`) and `app.ts` (`createApp`: health, pages and old pages' redirects, claim, sign-in, sessions, members and who-may.ts, origin checks, then the lean routes in order). `http-core.ts` holds `PlainRoute`, `handled`/`NEXT`, body readers and `sendJson`.
A change usually flows: a service in `src/lean/<part>.ts` (`createX(deps)`), built in `wire/lean.ts`, its route in `src/lean/<part>-routes.ts` (owner only unless who-may.ts names it), and a `*-routes.db.test.ts` through `createApp`.
Setup (`setup/`) and the claim, handoff, sessions and password files are the first-run and sign-in path; `db/migrate.ts` runs the SQL migrations at start.

<!-- map:start (pnpm map writes between these lines; edit only What and Split) -->
| File | Lines | In | Out | Coupling | What | Split |
|---|---|---|---|---|---|---|
| `apps/account/migrations/001_account.sql` | 99 | 104 | 0 | 5 | weemuu.com's tables: account, identity, passkey, team, team_link, used_invite, email_link, session, signing_key, secret; no install secrets. | no — one schema |
| `apps/account/src/account.css` | 79 | 0 | 0 | 1 | weemuu.com's one centred card, Google's branded button (self-hosted Roboto), team picker rows; tokens only. | no — small |
| `apps/account/src/app.ts` | 397 | 1 | 8 | 3 | weemuu.com's routes: invite, Google, passkeys, email links, next step (owner passkey, picker), signed hand-off page, oops pages, invite mail. | no — flows could move out if it grows |
| `apps/account/src/assets.ts` | 52 | 2 | 0 | 1 | Builds weemuu.com's one stylesheet from Weemuu's CSS, serves fonts (Roboto self-hosted), mark, face still and the client script. | no — small |
| `apps/account/src/cli.ts` | 43 | 0 | 3 | 2 | pnpm account key, team add <url>, secret google: the server-side admin commands. | no — small |
| `apps/account/src/client/passkey.ts` | 104 | 0 | 0 | 1 | The page script: WebAuthn create/get for Add and Use a passkey, and the self-posting hand-off form. | no — small |
| `apps/account/src/config.ts` | 64 | 3 | 1 | 2 | weemuu.com's settings from .env: public URL (https unless localhost), Google redirect, RP id, database, data folder, fake Google, mail. | no — small |
| `apps/account/src/db.testkit.ts` | 28 | 0 | 1 | 1 | Test helper: a fresh schema with weemuu.com's migrations. | no — small |
| `apps/account/src/fake-google.ts` | 82 | 1 | 0 | 1 | Dev and test stand-in for Google's OIDC: authorize form, token with PKCE check and nonce. | no — small |
| `apps/account/src/google.ts` | 101 | 2 | 0 | 1 | Continue with Google: code flow with PKCE, state, nonce; checks iss, aud, exp, nonce, email_verified. | no — small |
| `apps/account/src/keys.ts` | 45 | 2 | 1 | 2 | weemuu.com's sealed secrets via crew-server's vault: hand-off signing key, Google client id and secret. | no — small |
| `apps/account/src/mail.ts` | 38 | 2 | 0 | 1 | Pluggable email sender: log (outbox, dev and tests), memory (tests), off. | no — small |
| `apps/account/src/main.ts` | 31 | 0 | 8 | 3 | weemuu.com start-up: config, database, vault, fake Google in dev, the app. | no — small |
| `apps/account/src/pages.ts` | 114 | 1 | 1 | 1 | weemuu.com's server-made pages, escaped: invite, sign in, email, picker, passkey, hand-off, oops. | no — one place for the words |
| `apps/account/src/passkeys.ts` | 76 | 2 | 1 | 2 | Passkeys via @simplewebauthn/server: options and checks against the session's challenge, origin and RP id; UV required. | no — small |
| `apps/account/src/store.ts` | 160 | 3 | 1 | 2 | weemuu.com's SQL: sessions (hash), accounts, identities, passkeys, teams, links, used invites, email links. | no — thin |
| `apps/account/src/wire.ts` | 18 | 3 | 3 | 3 | Opens weemuu.com's database (migrated), store and vault keys for main and the CLI. | no — small |
| `apps/crew-server/src/app.ts` | 551 | 3 | 24 | 5 | createApp: health, the built pages and old pages' redirects, claim, sign-in, sessions, members, origin checks, headers, then the routes in order. | already — into http.ts and src/lean/*-routes.ts |
| `apps/crew-server/src/broker/routes.ts` | 25 | 1 | 6 | 3 | POST /api/agent/tools/ssh with the run's own bearer token: the broker's answer or its refusal code; the body is read only after the token. | no — tiny |
| `apps/crew-server/src/broker/ssh.ts` | 248 | 2 | 18 | 4 | SSH broker: an agent's command on a known server, never this server; reads the checks list only, write anything; key stays here; all logged. | no — one safety rule |
| `apps/crew-server/src/claim.ts` | 101 | 3 | 3 | 3 | Claiming a fresh Weemuu with a one-time MUU code: createClaim, newCode, normalizeCode; sets the owner in one transaction. | no — small, one concern |
| `apps/crew-server/src/config.ts` | 144 | 3 | 8 | 4 | Reads crew-server settings from the environment: ports, database, public origin, web directory, run model, agent user, weemuu.com. | no — small |
| `apps/crew-server/src/db/migrate.ts` | 39 | 2 | 1 | 2 | migrate: applies migrations/*.sql in name order, each once in its own transaction, under an advisory lock. | no — small, one concern |
| `apps/crew-server/src/db/testdb.ts` | 32 | 0 | 1 | 1 | Test helper freshSchema: a fresh migrated schema in CREW_TEST_DATABASE_URL, dropped afterwards. | no — small test helper |
| `apps/crew-server/src/describe/repo-read.ts` | 282 | 1 | 4 | 2 | Reads a clone for APIs (OpenAPI files, FastAPI and Swagger docs paths) and database tables (SQL, Prisma, ORM), names only. | no — one walk, small parsers |
| `apps/crew-server/src/describe/template.ts` | 148 | 9 | 6 | 4 | The description's fixed template: the prompt, and the strict read of the answer (fields, lengths, no links, known ids). | no — pure, one concern |
| `apps/crew-server/src/handoff.ts` | 42 | 2 | 4 | 3 | createHandoff: one-time, five-minute token that carries the owner's sign-in to the new address setup saves. | no — small, one concern |
| `apps/crew-server/src/http-core.ts` | 94 | 28 | 4 | 5 | http.ts's small half: HttpError, handled/NEXT, body readers, sendJson, PlainRoute; lean routes import only this. | no — already split from http.ts |
| `apps/crew-server/src/http.ts` | 19 | 2 | 3 | 2 | What every route shares: RouteContext, Route, HttpError, sendJson, body and cookie readers, body limits, session cookie name, pathSegment. | already — split from app.ts |
| `apps/crew-server/src/instance.ts` | 93 | 3 | 4 | 3 | The instance settings row from first run (company, public URL, owner, setup progress): readInstance, writeInstance, updateInstance, SETUP_STEPS. | no — small, one concern |
| `apps/crew-server/src/lean/access.ts` | 167 | 13 | 8 | 5 | One access level per project (Off, Read, Work, Ship): levelOf, atLeast, mayPush, mayMerge, repoReadable, setLevel; owner only, logged. Safety rule. | no — one rule |
| `apps/crew-server/src/lean/agent-words.ts` | 75 | 3 | 3 | 3 | Words for the Weemuu never shown as its own: instructions and repeated tool answers out of replies, trail and live text. | no — small, pure |
| `apps/crew-server/src/lean/amplify-routes.ts` | 47 | 1 | 8 | 3 | GET /api/projects/:id/hosting, PUT and DELETE /api/repos/:id/amplify; owner only, origin checked on writes. | no — under 500 lines |
| `apps/crew-server/src/lean/amplify.ts` | 627 | 4 | 16 | 4 | Amplify Hosting: link a repo, follow a merge's build, the failed-build card and its answers, the domain card, its DNS records and self-closing. | yes — over 600 lines: the domain card could move to its own file |
| `apps/crew-server/src/lean/architecture-note.ts` | 362 | 5 | 20 | 5 |  |  |
| `apps/crew-server/src/lean/board-asks.ts` | 106 | 1 | 11 | 4 |  |  |
| `apps/crew-server/src/lean/board-files.ts` | 51 | 1 | 5 | 3 |  |  |
| `apps/crew-server/src/lean/board-routes.ts` | 54 | 3 | 9 | 4 |  |  |
| `apps/crew-server/src/lean/board-shape.ts` | 157 | 3 | 2 | 2 |  |  |
| `apps/crew-server/src/lean/boards.ts` | 357 | 5 | 11 | 4 |  |  |
| `apps/crew-server/src/lean/bob.ts` | 37 | 7 | 4 | 4 |  |  |
| `apps/crew-server/src/lean/built-screens.ts` | 81 | 1 | 9 | 3 |  |  |
| `apps/crew-server/src/lean/chat-files.ts` | 206 | 3 | 6 | 3 |  |  |
| `apps/crew-server/src/lean/chat-reply.ts` | 240 | 1 | 15 | 4 | Pure parts of a thread reply: the reply and folded tool calls from stream-json, one stop line, titles, addressee, the prompt with context. | no — small, pure |
| `apps/crew-server/src/lean/chat-repos.ts` | 101 | 2 | 11 | 4 |  |  |
| `apps/crew-server/src/lean/chat-routes.ts` | 154 | 1 | 15 | 4 | Lean Chat routes: the pane, a thread, post, PATCH, live SSE; 410 for the project chat; ask_agent with a run token. | no — small |
| `apps/crew-server/src/lean/chats.ts` | 1423 | 3 | 29 | 5 | The one thread service over lean.chat: list, thread, create, patch, post with runClaude in the thread's mode, ask_agent child threads, closeTask. | no — one service; ask() could move out if part 7 adds more |
| `apps/crew-server/src/lean/check-routes.ts` | 28 | 1 | 4 | 2 |  |  |
| `apps/crew-server/src/lean/checks.ts` | 204 | 6 | 10 | 4 |  |  |
| `apps/crew-server/src/lean/claim.ts` | 47 | 1 | 5 | 3 | The claim: the setup code used once, owner name and password hash written to lean.owner in one transaction. | no — tiny |
| `apps/crew-server/src/lean/coffee-routes.ts` | 34 | 1 | 7 | 3 |  |  |
| `apps/crew-server/src/lean/coffee-settings.ts` | 183 | 4 | 10 | 4 |  |  |
| `apps/crew-server/src/lean/coffee-weather.ts` | 107 | 2 | 7 | 3 |  |  |
| `apps/crew-server/src/lean/coffee.ts` | 666 | 3 | 26 | 5 |  |  |
| `apps/crew-server/src/lean/command-asks.ts` | 223 | 5 | 11 | 4 |  |  |
| `apps/crew-server/src/lean/company-numbers.ts` | 513 | 3 | 11 | 4 | Company's numbers in SQL: asks per shipped task, six weekly points, three guards and the trip rule, one noticed card, the owner's hours. | no — one feature |
| `apps/crew-server/src/lean/company-routes.ts` | 57 | 1 | 9 | 3 | Owner-only Company routes: culture, you, the overview, noticed, settings, acts, week and a Weemuu's numbers. | no — small |
| `apps/crew-server/src/lean/company.ts` | 130 | 5 | 15 | 4 | lean.owner's culture and way: the page, setCulture, setYou (task-logged), and forRun: way, culture, design summary. | no — one service |
| `apps/crew-server/src/lean/connection-routes.ts` | 201 | 1 | 23 | 5 | Lean Connections, Servers and Map routes: list, add, one PATCH, test, repos, server setup, GitHub App flow, checks, schedule, map start and create. | no — one route module per part |
| `apps/crew-server/src/lean/connections.ts` | 564 | 8 | 16 | 5 | Connections over lean tables, same view as connections/store.ts: sealed secrets, role grants, per-agent server grants, spend caps, Telegram's row. | no — one store; Telegram's row could move to telegram.ts later |
| `apps/crew-server/src/lean/culture.ts` | 111 | 11 | 5 | 4 | The one place for the eight culture styles and four ways: words, map places, role defaults, and the prompt's lines. | no — words and two pure functions |
| `apps/crew-server/src/lean/design-copy.ts` | 49 | 1 | 8 | 3 |  |  |
| `apps/crew-server/src/lean/design-read-routes.ts` | 30 | 1 | 8 | 3 |  |  |
| `apps/crew-server/src/lean/example.ts` | 201 | 1 | 13 | 4 |  |  |
| `apps/crew-server/src/lean/fake-github.ts` | 62 | 1 | 6 | 3 | Dev only CREW_LEAN_FAKE_GITHUB: pushes to local bare repos, pull requests and merges in a JSON file, an expired file. | no — dev fake |
| `apps/crew-server/src/lean/follow-on.ts` | 34 | 1 | 4 | 2 |  |  |
| `apps/crew-server/src/lean/gate.ts` | 721 | 3 | 21 | 5 | The gate: startProblems, start a task as a turn in its thread via runClaude, runFor (task copy, tools, mode), onAnswer. | no — one concern |
| `apps/crew-server/src/lean/git-actions.ts` | 382 | 1 | 22 | 5 |  |  |
| `apps/crew-server/src/lean/hire-draft-routes.ts` | 69 | 1 | 8 | 3 |  |  |
| `apps/crew-server/src/lean/hire-draft.ts` | 375 | 7 | 14 | 5 |  |  |
| `apps/crew-server/src/lean/hire-try.ts` | 127 | 2 | 14 | 4 | Try them first (H4): the candidate answers their family's brief in a no-tools run with their real prompt parts, then a strict-JSON verdict. | no — one feature |
| `apps/crew-server/src/lean/item-routes.ts` | 73 | 1 | 5 | 3 | Needs you routes: GET /api/items, one answer and one undo route for every kind; old queue and question routes 410. | no — small |
| `apps/crew-server/src/lean/items.ts` | 566 | 22 | 22 | 5 | Needs you over lean.item: raise, the broker's access ask once per task, answer and undo every kind, task-scoped grants, all logged. | no — one service, under 500 lines |
| `apps/crew-server/src/lean/keeper-review.ts` | 301 | 2 | 17 | 4 | The keeper's look at a hand-in before the owner's ask: no-tools review run, pass / send back / couldn't look, sweep. | no — one concern |
| `apps/crew-server/src/lean/keeps-routes.ts` | 39 | 1 | 4 | 2 | GET /api/keeps, PUT /api/brands/:id/keeper, PUT /api/repos/:id/keeper; owner only. | no — small |
| `apps/crew-server/src/lean/keeps.ts` | 217 | 5 | 8 | 4 | Who keeps a design system and a codebase: set, clear, let go, New project defaults, who reviews a hand-in. | no — one concern |
| `apps/crew-server/src/lean/kit-routes.ts` | 46 | 1 | 5 | 3 | /api/kits: Programs' read, install (202), cancel, remove, who has a kit. Owner only. | no — small |
| `apps/crew-server/src/lean/kits.ts` | 475 | 2 | 13 | 4 | Kits on lean: background installs, state and size (kit_install), who has which (role default or kit_grant), forRun, request_tool's ask. | no — one service; the install queue could move out if it grows |
| `apps/crew-server/src/lean/knows-routes.ts` | 47 | 1 | 6 | 3 | GET /api/agents/:id/knows, owner only. | no — small, one job |
| `apps/crew-server/src/lean/knows.ts` | 103 | 2 | 9 | 4 | What a Weemuu always knows: its run's prompt parts (promptParts), the project's design system, lessons, read-only. | no — small, one job |
| `apps/crew-server/src/lean/lead-answers.ts` | 193 | 1 | 18 | 4 |  |  |
| `apps/crew-server/src/lean/lesson-routes.ts` | 33 | 1 | 7 | 3 | Part 8 routes: GET /api/lessons, POST /api/lessons (the owner's own), POST /api/lessons/:id/retire. | no — small |
| `apps/crew-server/src/lean/lessons.ts` | 176 | 4 | 9 | 4 | lean.lesson: the owner writes one, a Weemuu proposes one as a lesson item, retire, and the lessons a run's prompt reads. | no — one service |
| `apps/crew-server/src/lean/library.ts` | 451 | 5 | 18 | 5 | Brand design library over lean tables: Weemuu's own from code, copy template, read again, pictures, make real, comments; members see it only through their projects. | no — one page |
| `apps/crew-server/src/lean/made-of.ts` | 504 | 7 | 23 | 5 | Made of over part, part_link, flag, view, design_item: views, where it runs (buildMap), architecture scan and design read from clones. | no — one view, its reads |
| `apps/crew-server/src/lean/map.ts` | 179 | 2 | 13 | 4 | Map my servers over lean tables: surveys, the Lead's one proposal (passed in), Create makes brands, projects, repos and project servers. | no — one flow |
| `apps/crew-server/src/lean/member-routes.ts` | 100 | 1 | 9 | 3 | GET /api/members, invites (make, link, cancel), PATCH and DELETE a member. | no — small |
| `apps/crew-server/src/lean/members.ts` | 338 | 3 | 7 | 3 | Members and invites: list, signed invites, Copy link, cancel, role, remove (ends sessions), weemuu.com's hand-off checked and spent once. | no — one service |
| `apps/crew-server/src/lean/next-hire.ts` | 174 | 2 | 7 | 3 | Who's next?, pure: the team's and owner's ways to one role, way, free default name and a one-sentence why. | no — small, pure |
| `apps/crew-server/src/lean/notes.ts` | 194 | 2 | 16 | 4 |  |  |
| `apps/crew-server/src/lean/owner-checks.ts` | 67 | 3 | 7 | 3 |  |  |
| `apps/crew-server/src/lean/owner.ts` | 20 | 2 | 1 | 2 | The owner's password hash and saved public address from lean.owner, read at every sign-in check and at start. | no — tiny |
| `apps/crew-server/src/lean/party-routes.ts` | 38 | 1 | 9 | 3 | GET /api/party, GET /api/party/:ref and POST /api/party/:ref/seen; owner only. | no — three small routes over one service |
| `apps/crew-server/src/lean/party.ts` | 176 | 2 | 8 | 3 | A live task's release party read from what is recorded: team, touches, parts, places; parties waiting; seen. | no — one read and one write over the task |
| `apps/crew-server/src/lean/people.ts` | 160 | 3 | 9 | 4 | The people on a project: list, add, remove (owner, admins), projectsOf and mayOpen over project_person for who-may.ts projectWhere. | no — small |
| `apps/crew-server/src/lean/project-routes.ts` | 197 | 1 | 17 | 4 | Part 3 routes: POST /api/projects, project, access, onboarding, servers, made-of, scan, show, description, organise, library, design items; old ones 410. | no — routes only |
| `apps/crew-server/src/lean/projects.ts` | 647 | 3 | 18 | 5 | Lean projects: the only creator, background onboarding (clone, scan), detail, patch, access, servers, organise that never widens access. | no — one page family |
| `apps/crew-server/src/lean/read-files.ts` | 68 | 1 | 8 | 3 |  |  |
| `apps/crew-server/src/lean/repo-files.ts` | 77 | 4 | 5 | 3 | A repo's default branch unpacked to a temp folder (git archive, then tar) so the one work clone serves reads. | no — small |
| `apps/crew-server/src/lean/repo-requests.ts` | 63 | 1 | 9 | 3 |  |  |
| `apps/crew-server/src/lean/routes.ts` | 92 | 1 | 11 | 4 | The shell's routes: GET /api/shell, /api/home and /api/names (the nav, Home, Find), shaped for the owner or a member. | no — small |
| `apps/crew-server/src/lean/servers.ts` | 351 | 3 | 22 | 5 | Servers page over lean.server_check: read-only checks and surveys through servermap/checks.ts (over ssh, or here for this server), schedule, adding this server, cards with grants. | no — one service |
| `apps/crew-server/src/lean/setup-routes.ts` | 83 | 22 | 7 | 5 | Lean setup and Telegram routes: company, plan, profile, progress, lead; GET/POST/DELETE /api/telegram, pair, test; the origin check. | no — small |
| `apps/crew-server/src/lean/setup.ts` | 259 | 2 | 9 | 4 | First run over lean.owner: state and steps, profile, team name and goals, plan share, address; the first Tech Lead as a live lean agent. | no — one service |
| `apps/crew-server/src/lean/shell.ts` | 301 | 2 | 14 | 4 | Nav, Home and Find reads over the lean tables: brands, projects with state, waiting items, team with faces. | no — one reader |
| `apps/crew-server/src/lean/ship-state.ts` | 82 | 2 | 7 | 3 |  |  |
| `apps/crew-server/src/lean/ship.ts` | 688 | 5 | 26 | 5 | hand_in and close_task: take the commit in, push weemuu/ branch, open the PR at Work or Ship, merge after Ship yes; reconnect. | no — under 500, one path to a PR |
| `apps/crew-server/src/lean/show.ts` | 279 | 8 | 22 | 5 | Show: one read, status, description by the Tech Lead through runClaude (kind describe), facts gathered again, fingerprint kept. | no — one page |
| `apps/crew-server/src/lean/task-delete.ts` | 175 | 2 | 13 | 4 |  |  |
| `apps/crew-server/src/lean/task-screens.ts` | 134 | 5 | 4 | 3 |  |  |
| `apps/crew-server/src/lean/task-setup.ts` | 300 | 3 | 15 | 4 |  |  |
| `apps/crew-server/src/lean/task-status.ts` | 118 | 2 | 9 | 4 |  |  |
| `apps/crew-server/src/lean/task-tools.ts` | 365 | 1 | 24 | 5 | Agent tool routes for a task run: propose_task, submit_plan, ask_owner, hand_in, close_task, on the run's own task. | no — small |
| `apps/crew-server/src/lean/task-trail.ts` | 100 | 1 | 5 | 3 | A task's What happened from the task log: one owner's line per moment, plan and hand-in said once, codes left out. | no — small, pure |
| `apps/crew-server/src/lean/team-people-routes.ts` | 42 | 1 | 8 | 3 | GET /api/team/people (who-may peopleWhere, no emails) and PUT /api/team/you: the viewer's own way only, the owner's through company setYou. | no — small |
| `apps/crew-server/src/lean/team-routes.ts` | 113 | 1 | 13 | 4 | Part 4 routes: /api/team, /api/agents/:id GET and the one PATCH, now, pause, resume, let-go, hires, memory; old setting routes 410. | no — small |
| `apps/crew-server/src/lean/team.ts` | 520 | 2 | 25 | 5 | Team over lean.agent: hire, go live, one checked logged PATCH per agent, Let go freeing the role, Now from runs, notes; createLeanTeam. | no — one service |
| `apps/crew-server/src/lean/telegram.ts` | 279 | 2 | 13 | 4 | Telegram as a connection: connect, pair, test; each new ask told once with signed Allow/No buttons, presses polled to the answer route. | no — small |
| `apps/crew-server/src/lean/tidy.ts` | 311 | 1 | 9 | 3 | Hourly disk sweep: rebuildable folders of ended tasks and idle threads after 3 days, git-saved copies after 14, old temp folders. | no — one sweep, each step small and private. |
| `apps/crew-server/src/lean/tool-routes.ts` | 54 | 1 | 8 | 3 | Part 8 routes: GET /api/tools, PUT /api/tools/:id/grants, POST /api/tools (an MCP server), remove; old kit routes 410. | no — small |
| `apps/crew-server/src/lean/tools.ts` | 188 | 2 | 11 | 4 | lean.tool and tool_grant: grants per Weemuu, logged; MCP servers the owner adds; what one agent's next run gets. | no — one service |
| `apps/crew-server/src/lean/trail.ts` | 195 | 2 | 7 | 3 | A run's trail from stream-json, as Claude Code shows it: Tool(argument), a short result, words between; redacted, cut short. | no — small, pure |
| `apps/crew-server/src/lean/try-briefs.ts` | 72 | 2 | 6 | 3 | One short brief per role family (design, build, plan, test, ops, write), each with one trap kept apart for the verdict. | no — data |
| `apps/crew-server/src/lean/watchdog.ts` | 143 | 1 | 11 | 4 | Lean watchdog, fixed rules: stops a stuck or looping run through the runner, logs it once; its thread gets a stop line. | no — one job |
| `apps/crew-server/src/lean/who-may.ts` | 155 | 11 | 10 | 5 | Who may reach which route: everything owner-only but the member and admin rules listed; whoOf for routes that answer less. | no — the one list |
| `apps/crew-server/src/lean/work-routes.ts` | 363 | 1 | 21 | 5 | Work's routes: GET /api/work (month cost for owner and admins), POST /api/tasks, start/state/push/merge, the record at /api/names/:ref; old work routes 410. | no — small |
| `apps/crew-server/src/lean/work.ts` | 974 | 18 | 25 | 5 | Tasks over lean.task: refs per project, state machine, thread per task, plans and hand-ins; done or dropped closes threads, ends grants. | no — under 500 lines, one table's service |
| `apps/crew-server/src/main.ts` | 94 | 0 | 18 | 4 | Process start and stop: config, pool, migrations, the saved address, wireSandbox, wireLean, Claude's setup, createServer(createApp), signals. | no — small |
| `apps/crew-server/src/next-path.ts` | 7 | 1 | 2 | 2 | safeNext: the after-sign-in path, kept only when it is a path on this site. | no — seven lines |
| `apps/crew-server/src/password.ts` | 35 | 1 | 0 | 1 | hashPassword and verifyPassword for the owner's password, using scrypt. | no — small, one concern |
| `apps/crew-server/src/roles.ts` | 186 | 16 | 12 | 5 | ROLE_TABLE: Weemuu's roles with label, hiring order and run profile, read by hiring, setup, connections and readiness; HIRE_ROLES, roleById. | no — one table by design |
| `apps/crew-server/src/runs/agent-user.ts` | 162 | 7 | 7 | 4 | An unsandboxed run as CREW_AGENT_USER through sudo with a clean env; the start-up self-check refusing it if that user reads keys. | no — one rule |
| `apps/crew-server/src/runs/args.ts` | 105 | 4 | 11 | 4 | A run's claude arguments, MCP config and environment: mode, skills plugin, plan mode's denied ssh; claudeArgs, toolsFor, runEnv. | no — small, pure |
| `apps/crew-server/src/runs/claude-cli.ts` | 226 | 4 | 7 | 4 | The claude CLI called once outside a run: spawn with stdin, read stream-json (reply, cost, tool calls), version check, a clean env. | no — one concern |
| `apps/crew-server/src/runs/identify.ts` | 30 | 2 | 4 | 3 | Who calls an agent tool: the run's own WEEMUU_RUN_TOKEN, only its sha256 stored while the run is open; ended runs refused. | no — tiny |
| `apps/crew-server/src/runs/leftovers.ts` | 67 | 1 | 3 | 2 | After a restart: stops lost runs' claude processes (SIGINT, SIGTERM, SIGKILL) only while the pid's command line is still theirs. | no — small |
| `apps/crew-server/src/runs/mode.ts` | 36 | 9 | 5 | 4 | An agent's mode (plan, design, manual, accept_edits, auto) and its claude --permission-mode, manual when unknown. | no — small |
| `apps/crew-server/src/runs/runner.ts` | 543 | 10 | 21 | 5 | The one Claude runner: budget first, per-run token, skills and values, stream to run_log, stop and lost; runner, runClaude. | no — one engine |
| `apps/crew-server/src/runs/schema.ts` | 13 | 3 | 0 | 2 | Where the lean tables live: lean on a real install, <schema>_lean in a test's own schema. | no — tiny |
| `apps/crew-server/src/runs/skills.ts` | 166 | 6 | 12 | 4 | The skill library (apps/crew-server/skills), role defaults, mounting skills as a plugin for a run, the system prompt with values. | no — small |
| `apps/crew-server/src/runs/store.ts` | 221 | 12 | 9 | 5 | The run and run_log rows for the runner and identifyRun: open, refused, finish, append, log, markLost, byTokenHash. | no — thin SQL |
| `apps/crew-server/src/runs/stream-lines.testkit.ts` | 16 | 0 | 2 | 1 |  |  |
| `apps/crew-server/src/runs/stream.ts` | 113 | 4 | 4 | 3 | Reads claude's stream-json a line at a time: session, model, cost, tokens and how it ended; signedOut. | no — small, pure |
| `apps/crew-server/src/secret.ts` | 30 | 16 | 1 | 4 | Secret: a wrapper that keeps a secret from being printed, logged or serialised; only reveal() gives the value. | no — small, one concern |
| `apps/crew-server/src/sessions.ts` | 93 | 3 | 5 | 3 | Owner sign-in sessions, in memory or in Postgres, storing only the token hash: createSessionStore, createDbSessionStore. | no — small, one concern |
| `apps/crew-server/src/setup/address.ts` | 149 | 3 | 3 | 3 | Setup's Address step: how the owner reached this Weemuu, and whether a domain points here and answers over https; checkAddress, reachedAs. | no — small, one concern |
| `apps/crew-server/src/setup/claude-setup.ts` | 271 | 2 | 7 | 3 | Setup's Claude step: installs Claude Code as the server user and signs it in through the page; createClaudeSetup, loginUrl. | no — under 500 lines, one concern |
| `apps/crew-server/src/setup/claude.ts` | 143 | 3 | 6 | 3 | checkClaude: is Claude Code installed and really signed in, treating an expired token or refused reply as signed out. | no — small, one concern |
| `apps/crew-server/src/setup/plan-shares.ts` | 13 | 1 | 4 | 2 | The three shares of the owner's Claude plan setup offers (light, normal, heavy) in monthly runs, hours and estimated value. | no — tiny |
| `apps/crew-server/src/setup/readiness.ts` | 186 | 1 | 6 | 3 | Setup's last step: can each role be hired here (bwrap, socat, seccomp, sandbox clone, free memory); readiness, createPrepare. | no — small, one concern |
| `apps/crew-server/src/setup/restart.ts` | 12 | 2 | 0 | 1 | RESTART_EXIT_CODE and Restart: a saved setting that needs a fresh start exits 75, which scripts/serve.ts restarts. | no — tiny |
| `apps/crew-server/src/setup/routes.ts` | 58 | 1 | 4 | 2 | Setup's address and its check, readiness and Prepare this server; setupAddressRoutes. | no — small |
| `apps/crew-server/src/test-helpers.ts` | 40 | 0 | 2 | 1 | Test helpers: listen on a random port, read the session cookie, make a short temp dir. | no — small test helper |
| `apps/crew-server/src/test-setup.ts` | 10 | 0 | 0 | 1 | Test setup that blocks fetch to anything but this machine, so tests never reach the internet. | no — eleven lines |
| `apps/crew-server/src/web.ts` | 116 | 1 | 8 | 3 | serveWeb: serves the built web app by exact name, never a file outside the folder; pageRedirect sends old pages' links to their new page. | no — small, one concern |
| `apps/crew-server/src/wire/lean.ts` | 1229 | 1 | 140 | 5 | Builds every route, the runner, the watchdog, the broker and members over the lean schema for main.ts. | no — one builder; by part if it grows |
| `apps/crew-server/src/wire/sandbox.ts` | 68 | 1 | 11 | 4 | Wires where Weemuus work: the data folder, the sandbox, seccomp, setup's Prepare this server and readiness. | no — small |
| `apps/crew-server/src/wire/setup.ts` | 38 | 1 | 8 | 3 | Wires setup's Claude step: Weemuu's own sign-in and the team's (CREW_AGENT_USER's) through the same sudo route as its runs. | no — small |
| `apps/docs/shots/access-dialog.shots.ts` | 15 | 0 | 2 | 1 |  |  |
| `apps/docs/shots/chat.shots.ts` | 11 | 0 | 2 | 1 |  |  |
| `apps/docs/shots/company.shots.ts` | 26 | 0 | 2 | 1 |  |  |
| `apps/docs/shots/connections.shots.ts` | 16 | 0 | 2 | 1 |  |  |
| `apps/docs/shots/fakes-projects.ts` | 97 | 4 | 1 | 2 |  |  |
| `apps/docs/shots/fakes-servers.ts` | 98 | 1 | 1 | 1 |  |  |
| `apps/docs/shots/fakes-team.ts` | 144 | 6 | 1 | 3 |  |  |
| `apps/docs/shots/fakes-tools.ts` | 77 | 1 | 1 | 1 |  |  |
| `apps/docs/shots/fakes-work.ts` | 95 | 2 | 1 | 2 |  |  |
| `apps/docs/shots/hire.shots.ts` | 13 | 0 | 2 | 1 |  |  |
| `apps/docs/shots/lessons.shots.ts` | 13 | 0 | 2 | 1 |  |  |
| `apps/docs/shots/library.shots.ts` | 21 | 0 | 1 | 1 |  |  |
| `apps/docs/shots/members.shots.ts` | 13 | 0 | 2 | 1 |  |  |
| `apps/docs/shots/needs-you.shots.ts` | 17 | 0 | 1 | 1 |  |  |
| `apps/docs/shots/new-project.shots.ts` | 19 | 0 | 2 | 1 |  |  |
| `apps/docs/shots/project-made-of.shots.ts` | 13 | 0 | 2 | 1 |  |  |
| `apps/docs/shots/record.shots.ts` | 13 | 0 | 1 | 1 |  |  |
| `apps/docs/shots/servers.shots.ts` | 19 | 0 | 2 | 1 |  |  |
| `apps/docs/shots/setup.shots.ts` | 28 | 0 | 1 | 1 |  |  |
| `apps/docs/shots/shoot.ts` | 63 | 23 | 0 | 5 |  |  |
| `apps/docs/shots/team.shots.ts` | 13 | 0 | 2 | 1 |  |  |
| `apps/docs/shots/tools.shots.ts` | 12 | 0 | 2 | 1 |  |  |
| `apps/docs/shots/weemuu-page.shots.ts` | 19 | 0 | 2 | 1 |  |  |
| `apps/docs/shots/work-pipeline.shots.ts` | 11 | 0 | 2 | 1 |  |  |
| `apps/docs/theme/docs.css` | 146 | 0 | 0 | 1 |  |  |
| `apps/site/public/about/index.html` | 96 | 0 | 0 | 1 |  |  |
| `apps/site/public/assets/site.css` | 142 | 0 | 0 | 1 |  |  |
| `apps/site/public/changelog/index.html` | 115 | 0 | 0 | 1 |  |  |
| `apps/site/public/index.html` | 1259 | 0 | 0 | 1 |  |  |
| `apps/site/public/privacy/index.html` | 147 | 0 | 0 | 1 |  |  |
| `apps/site/public/security/index.html` | 116 | 0 | 0 | 1 |  |  |
| `apps/site/public/terms/index.html` | 134 | 0 | 0 | 1 |  |  |
<!-- map:end -->

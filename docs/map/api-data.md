# API and data

The data layer under crew-server and the web app: Postgres migrations (one file per change, applied in order; 088 on are the lean schema), shared pure helpers and the agent tools MCP server.
Entry points: `apps/crew-server/migrations/NNN_*.sql`, `@workforce/shared` (index.ts, plus `/sandbox` server-only) and `packages/agent-tools/src/main.ts`.
A change usually flows: a new migration adds the column or table, a crew-server store reads and writes it, an API route exposes it, and the web app shows it.
A new agent tool adds a TOOLS entry in mcp.ts and a handler route in crew-server (lean/task-tools.ts).

<!-- map:start (pnpm map writes between these lines; edit only What and Split) -->
| File | Lines | In | Out | Coupling | What | Split |
|---|---|---|---|---|---|---|
| `apps/crew-server/migrations/001_audit_event.sql` | 54 | 6 | 0 | 3 | The task log table: append-only, hash-chained record of every owner, agent and system action, including an old install's imported events. | no — migration |
| `apps/crew-server/migrations/002_inbox_item.sql` | 26 | 0 | 0 | 1 | The Waiting for you queue table, from before the lean schema (088); kept, applied. | no — migration |
| `apps/crew-server/migrations/003_task_contract.sql` | 23 | 0 | 0 | 1 | Crew's old task contract per issue: goal, done-when lines, stage and counters; the approval gate reads it. | no — migration |
| `apps/crew-server/migrations/004_settings_budget_limits.sql` | 23 | 32 | 0 | 5 | Settings table read at run time, seeded with the budget limits so they change without code. | no — migration |
| `apps/crew-server/migrations/005_watchdog.sql` | 21 | 0 | 0 | 1 | Watchdog cursor table: the last task-log seq the watchdog handled while scanning for breaks. | no — migration |
| `apps/crew-server/migrations/006_watchdog_start.sql` | 5 | 0 | 0 | 1 | Watchdog start time, so breaks from before Crew was watching are left as history. | no — migration |
| `apps/crew-server/migrations/007_agent_tools.sql` | 9 | 0 | 0 | 1 | Contract columns for agent tools: who proposed a task, and close_task's proof and closing report. | no — migration |
| `apps/crew-server/migrations/008_access_list.sql` | 94 | 0 | 0 | 1 | Access grant list, written only when the owner approves an access queue item; rows added or revoked, never edited. | no — migration |
| `apps/crew-server/migrations/009_weekly_plan_share.sql` | 48 | 0 | 0 | 1 | Budget limits become a weekly share of the owner's Claude plan instead of a calendar month. | no — migration |
| `apps/crew-server/migrations/010_task_flow.sql` | 15 | 0 | 0 | 1 | Queue decisions move a task's contract stage in the same transaction as the owner's decision. | no — migration |
| `apps/crew-server/migrations/011_chat_message.sql` | 19 | 0 | 0 | 1 | Chat message table: owner and agent chat; an agent reply may link the one queue item it raised. | no — migration |
| `apps/crew-server/migrations/011_inbox_item_company.sql` | 7 | 0 | 0 | 1 | Scopes each old queue item to one company. | no — migration |
| `apps/crew-server/migrations/012_hire.sql` | 21 | 43 | 0 | 5 | Hire table from the hiring studio: role, name, personality, model and stage of each agent Crew hired. | no — migration |
| `apps/crew-server/migrations/013_hire_trial.sql` | 6 | 0 | 0 | 1 | Trial result and time on a hire; going live needs a passed trial. | no — migration |
| `apps/crew-server/migrations/014_hire_trial_report.sql` | 4 | 0 | 0 | 1 | JSON trial report on a hire: each test's progress and result, shown live. | no — migration |
| `apps/crew-server/migrations/015_task_waiting.sql` | 9 | 0 | 0 | 1 | Marks a task waiting on an agent's ask_owner question, so the gate pauses runs until answered. | no — migration |
| `apps/crew-server/migrations/016_plan.sql` | 34 | 65 | 0 | 5 | Plan table for Plan first: the Tech Lead's plan for a goal, approved once as a whole. | no — migration |
| `apps/crew-server/migrations/017_plan_steps.sql` | 34 | 0 | 0 | 1 | Links task contracts to an approved plan's steps, run one at a time in order. | no — migration |
| `apps/crew-server/migrations/018_item_options.sql` | 7 | 0 | 0 | 1 | Answer options (2 to 4, one recommended) on an agent's ask_owner queue item. | no — migration |
| `apps/crew-server/migrations/019_project_spaces.sql` | 124 | 87 | 0 | 5 | Project spaces: brands, projects, teams and one view per role with its keeper and items. | no — migration |
| `apps/crew-server/migrations/020_sessions.sql` | 8 | 1 | 0 | 1 | Owner sign-in sessions, stored as token hashes so a restart keeps the owner signed in. | no — migration |
| `apps/crew-server/migrations/021_setup_claim.sql` | 18 | 3 | 0 | 2 | First-run claim codes (MUU-XXXX-XXXX), hashed, one-hour, that make the first visitor the owner. | no — migration |
| `apps/crew-server/migrations/022_handoff.sql` | 9 | 1 | 0 | 1 | One-time handoff tokens that carry the owner's sign-in to setup's new https address. | no — migration |
| `apps/crew-server/migrations/023_connection.sql` | 30 | 31 | 0 | 5 | Connections table: GitHub, server and API sign-ins with vault-sealed secrets and per-role access. | no — migration |
| `apps/crew-server/migrations/024_project_github.sql` | 14 | 0 | 0 | 1 | Links a project to its GitHub repo, connection and read-only clone folder. | no — migration |
| `apps/crew-server/migrations/025_connection_spend.sql` | 17 | 0 | 0 | 1 | Spend ledger for paid API calls through a connection, reserved against the monthly cap. | no — migration |
| `apps/crew-server/migrations/026_project_server.sql` | 23 | 6 | 0 | 3 | Per-project, per-role server access, read-only by default; writes wait for the owner. | no — migration |
| `apps/crew-server/migrations/027_connection_role_level.sql` | 6 | 0 | 0 | 1 | Read or write level for a role on a GitHub connection; read is the default. | no — migration |
| `apps/crew-server/migrations/028_connection_repo.sql` | 9 | 0 | 0 | 1 | The repos a GitHub connection may see, picked by the owner; none picked means none. | no — migration |
| `apps/crew-server/migrations/029_connection_secret_hint.sql` | 4 | 0 | 0 | 1 | Last four characters of a long key or token so the page can tell keys apart. | no — migration |
| `apps/crew-server/migrations/030_connection_role_read_only.sql` | 7 | 0 | 0 | 1 | Forces stored GitHub write roles back to read until write approvals exist. | no — migration |
| `apps/crew-server/migrations/031_project_server_read_only.sql` | 7 | 0 | 0 | 1 | Forces stored server write access back to read until server change approvals exist. | no — migration |
| `apps/crew-server/migrations/032_project_repo.sql` | 30 | 1 | 0 | 1 | Project repos table: 1 to 5 repos per project with their own clones, replacing project_github. | no — migration |
| `apps/crew-server/migrations/033_project_server_checks.sql` | 4 | 0 | 0 | 1 | Per project server switch for running Weemuu's read-only server checks. | no — migration |
| `apps/crew-server/migrations/034_project_onboarding.sql` | 20 | 1 | 0 | 1 | Tracks how far each of Weemuu's own onboarding steps got for a GitHub project. | no — migration |
| `apps/crew-server/migrations/035_project_read_allowed.sql` | 5 | 0 | 0 | 1 | The owner's yes letting keepers read a project's repos, per project. | no — migration |
| `apps/crew-server/migrations/036_plan_read_copy.sql` | 16 | 0 | 0 | 1 | Records what a view refresh step works in: a read-only project copy or a crew-sandbox copy. | no — migration |
| `apps/crew-server/migrations/037_server_check.sql` | 17 | 3 | 0 | 2 | Server check runs table: snapshot of what a server's read-only checks found, last 30 kept. | no — migration |
| `apps/crew-server/migrations/038_lead_chat.sql` | 17 | 0 | 0 | 1 | Project chats with the Tech Lead: project id on messages and the resumable lead session. | no — migration |
| `apps/crew-server/migrations/039_handover.sql` | 5 | 0 | 0 | 1 | Hand-over part 1: the commit an agent closed its task with, as Weemuu checked it. | no — migration |
| `apps/crew-server/migrations/040_connection_role_write.sql` | 8 | 0 | 0 | 1 | Brings back GitHub write for the hand-over push to a weemuu/ branch and pull request. | no — migration |
| `apps/crew-server/migrations/041_lead_answer.sql` | 14 | 2 | 0 | 1 | Lead answer table: each agent question the Tech Lead looked at, answered or left to the owner. | no — migration |
| `apps/crew-server/migrations/042_hire_roles.sql` | 6 | 0 | 0 | 1 | Drops the hire role CHECK so roles come from src/roles.ts; keeps ids lower-case words. | no — migration |
| `apps/crew-server/migrations/043_plan_project.sql` | 6 | 0 | 0 | 1 | The project a plan is for, as a label for status line and chat. | no — migration |
| `apps/crew-server/migrations/044_project_autonomy.sql` | 16 | 0 | 0 | 1 | Per-project autonomy switches: what the Tech Lead may do without asking, all off by default. | no — migration |
| `apps/crew-server/migrations/045_item_picture.sql` | 22 | 0 | 0 | 1 | A small preview picture the owner pasted on a view item's card. | no — migration |
| `apps/crew-server/migrations/046_kit_extra.sql` | 34 | 0 | 0 | 1 | Requests by a Weemuu for extra Python packages, resolved and installed on the owner's yes. | no — migration |
| `apps/crew-server/migrations/047_kit_roles.sql` | 10 | 0 | 0 | 1 | Which roles may use each tool kit, once the owner changes the default on the Tools page. | no — migration |
| `apps/crew-server/migrations/048_custom_kit.sql` | 22 | 0 | 0 | 1 | Custom tools the owner added from conda-forge or npm at one version, for chosen roles. | no — migration |
| `apps/crew-server/migrations/049_server_survey.sql` | 11 | 0 | 0 | 1 | Server survey results for Map my servers: services, folders, git remotes and web addresses. | no — migration |
| `apps/crew-server/migrations/050_map_proposal.sql` | 13 | 2 | 0 | 1 | The Tech Lead's proposed projects from server surveys and repos, kept until created. | no — migration |
| `apps/crew-server/migrations/051_audit_indexes.sql` | 5 | 0 | 0 | 1 | Two audit log indexes so a project's status line looks up instead of scanning. | no — migration |
| `apps/crew-server/migrations/052_setup_change.sql` | 23 | 0 | 0 | 1 | Setup changes the Tech Lead makes from chat: move, rename or start a main project. | no — migration |
| `apps/crew-server/migrations/053_work_name.sql` | 17 | 0 | 0 | 1 | Short work names like PHO-12 from a project key and counter, each opening one record. | no — migration |
| `apps/crew-server/migrations/054_memory.sql` | 24 | 1 | 0 | 1 | Memory notes per project or per Weemuu that a Weemuu reads first. | no — migration |
| `apps/crew-server/migrations/055_telegram.sql` | 32 | 1 | 0 | 1 | Telegram bot per company, vault-sealed token, for notifications and approvals from chat. | no — migration |
| `apps/crew-server/migrations/056_monthly_budgets.sql` | 56 | 0 | 0 | 1 | Budgets move to calendar-month windows, converting existing limits so none loosen. | no — migration |
| `apps/crew-server/migrations/057_agent_hand.sql` | 12 | 0 | 0 | 1 | A Weemuu's handwriting settings, Informal and Bounce, set on its page. | no — migration |
| `apps/crew-server/migrations/058_agent_face.sql` | 12 | 2 | 0 | 1 | A Weemuu's face colour and ears, set by the owner on its page. | no — migration |
| `apps/crew-server/migrations/059_watchdog_rule.sql` | 16 | 1 | 0 | 1 | Per-company off switches for exactly four watchdog rules. | no — migration |
| `apps/crew-server/migrations/060_design_library.sql` | 15 | 0 | 0 | 1 | Design library sections on designs items and project overrides of brand items. | no — migration |
| `apps/crew-server/migrations/061_item_links.sql` | 12 | 0 | 0 | 1 | Architecture view item links: what each part connects to, read from the repo each scan. | no — migration |
| `apps/crew-server/migrations/062_work_item.sql` | 99 | 0 | 0 | 1 | Work item table for the one fixed process: a task from brief on, its name, plans and stages. | no — migration |
| `apps/crew-server/migrations/063_design_hand_in.sql` | 37 | 0 | 0 | 1 | Design hand-in per work item revision: journeys, states, files, renders and reference check. | no — migration |
| `apps/crew-server/migrations/064_inbox_process.sql` | 20 | 0 | 0 | 1 | New queue item kinds for the fixed process: design plan, change and lesson. | no — migration |
| `apps/crew-server/migrations/065_plan_steps.sql` | 6 | 0 | 0 | 1 | Build plan steps: up to 8 build steps plus the fixed Verify, Use, Retro tail and repairs. | no — migration |
| `apps/crew-server/migrations/066_plan_push.sql` | 19 | 0 | 0 | 1 | Push at Verify: plan branch commit and push state recorded when Verify starts. | no — migration |
| `apps/crew-server/migrations/067_merge_switch.sql` | 18 | 0 | 0 | 1 | Per-repo merge switch on a GitHub connection, off until the owner turns it on. | no — migration |
| `apps/crew-server/migrations/068_test_stack.sql` | 4 | 0 | 0 | 1 | A project's test stack address for Weemuu's Verify and Use pictures on a Mac. | no — migration |
| `apps/crew-server/migrations/069_revisions.sql` | 50 | 0 | 0 | 1 | Work change table and revisions: the Tech Lead's changes to a running task. | no — migration |
| `apps/crew-server/migrations/070_next_up.sql` | 14 | 0 | 0 | 1 | Work item rank: the owner's order across tasks for next-up scheduling. | no — migration |
| `apps/crew-server/migrations/071_message_about.sql` | 6 | 0 | 0 | 1 | Which task a project chat message is about, for the tray's task filter. | no — migration |
| `apps/crew-server/migrations/072_lessons.sql` | 42 | 0 | 0 | 1 | Lessons table: retro-proposed company memory notes, active only on the owner's yes. | no — migration |
| `apps/crew-server/migrations/073_ship_commit.sql` | 4 | 0 | 0 | 1 | The exact commit a Ship card names, so the yes ships only that commit. | no — migration |
| `apps/crew-server/migrations/074_ship_repo.sql` | 5 | 0 | 0 | 1 | The repo the Ship yes will push to, noted when the Ship round is raised. | no — migration |
| `apps/crew-server/migrations/075_no_ci.sql` | 5 | 0 | 0 | 1 | Per-repo owner flag that a repo runs no CI, so merges don't wait forever. | no — migration |
| `apps/crew-server/migrations/076_ship_commit_backfill.sql` | 13 | 0 | 0 | 1 | Backfills ship_commit on Ship cards raised before 073. | no — migration |
| `apps/crew-server/migrations/077_questions.sql` | 8 | 0 | 0 | 1 | Structured ask_owner question on queue items: question, why and options with fixed actions. | no — migration |
| `apps/crew-server/migrations/078_lead_setup.sql` | 7 | 0 | 0 | 1 | Columns for the Tech Lead creating projects and moving work from chat. | no — migration |
| `apps/crew-server/migrations/079_session_prompt.sql` | 5 | 0 | 0 | 1 | Stores a chat session's system prompt so resume happens only under the same prompt. | no — migration |
| `apps/crew-server/migrations/080_chat_names.sql` | 44 | 0 | 0 | 1 | Checked @ names kept on each owner chat message, plus guest speaker on agent rows. | no — migration |
| `apps/crew-server/migrations/081_chat_guests.sql` | 26 | 0 | 0 | 1 | Guest answer columns in chat and owner notes that drive the buttons under them. | no — migration |
| `apps/crew-server/migrations/082_another_round.sql` | 7 | 0 | 0 | 1 | Extra rounds granted by Give it another round on a task stuck at the send-back limit. | no — migration |
| `apps/crew-server/migrations/083_agent_freedom.sql` | 11 | 1 | 0 | 1 | Per-Weemuu command freedom for auto mode, free by default inside the OS sandbox. | no — migration |
| `apps/crew-server/migrations/084_library_home.sql` | 22 | 0 | 0 | 1 | Library items that point at a task's design hand-in, making the library design's home. | no — migration |
| `apps/crew-server/migrations/085_library_items.sql` | 54 | 0 | 0 | 1 | Library items: a preview, an origin, a slot each; brand rows may have a source key; read and template rows real without Approve; synced. | no — one migration |
| `apps/crew-server/migrations/086_project_description.sql` | 21 | 3 | 0 | 2 | A project's description for Show: the Tech Lead's words, the facts they came from, when, from which read, by whom. | no — migration |
| `apps/crew-server/migrations/087_work_yes.sql` | 15 | 0 | 0 | 1 | The old work yes per GitHub repo (Let the team work here) and a plan's work repo; nothing reads it now. | no — migration |
| `apps/crew-server/migrations/088_lean_core.sql` | 95 | 170 | 0 | 5 | Lean core schema: owner, agent (mode, skills, values), run with its token hash, and run_log. | no — one migration |
| `apps/crew-server/migrations/089_lean_shell.sql` | 64 | 100 | 0 | 5 | Lean brand, project (access off/read/work/ship) and item (Needs you) tables, for the nav and Home. | no — one migration |
| `apps/crew-server/migrations/090_lean_connections.sql` | 122 | 96 | 0 | 5 | Lean part 2 tables: connection (all kinds), grant (role or agent), spend, server_check (check or survey), map_proposal, repo, project_server; owner's team and plan. | no — one migration |
| `apps/crew-server/migrations/091_lean_projects.sql` | 155 | 95 | 0 | 5 | Lean part 3 tables: project_member, onboarding, description fingerprint, view, part, part_link, flag, design_item, design_picture, comment; who and when with a level. | no — one migration |
| `apps/crew-server/migrations/092_lean_team.sql` | 31 | 1 | 0 | 1 | Lean part 4: agent.trial report, face and hand shape checks, length checks, and memory_note (notes a Weemuu reads first). | no — one migration |
| `apps/crew-server/migrations/093_lean_run_mode.sql` | 12 | 0 | 0 | 1 | Lean run.mode: the mode a run runs in, so the SSH broker holds plan-mode runs to read-only commands. | no — one migration |
| `apps/crew-server/migrations/094_lean_chat.sql` | 71 | 112 | 0 | 5 | Lean part 5: chat (title, project, task_ref, mode, pinned, closed, peer threads), chat_member with sessions, and message with tool folds and ask cards. | no — one migration |
| `apps/crew-server/migrations/095_lean_items.sql` | 58 | 0 | 0 | 1 | lean.item as the one ask table: payload, state open/yes/no/undone, task_ref, known kinds; grant gets a task scope, its item, ended_at. | no — migration |
| `apps/crew-server/migrations/096_lean_work.sql` | 99 | 124 | 0 | 5 | lean.task (ref per project, state todo/doing/review/done/dropped, mode, trial, thread), plan, step, hand_in; item kind ship. | no — migration |
| `apps/crew-server/migrations/097_lean_rules.sql` | 65 | 46 | 0 | 5 | lean.tool (agent tools, MCP servers), tool_grant per agent, lesson (proposed, active, declined, retired; per project or every). | no — migration |
| `apps/crew-server/migrations/098_lean_no_budget.sql` | 15 | 0 | 0 | 1 | No budgets: drops agent.monthly_cap_usd and the budget_warning item kind; spend is SUM(run.cost_usd). | no — migration |
| `apps/crew-server/migrations/099_lean_watchdog_stop.sql` | 11 | 0 | 0 | 1 | A thread's stop line may say the watchdog stopped its run: stuck or looping. | no — migration |
| `apps/crew-server/migrations/100_lean_agent_sandbox.sql` | 10 | 0 | 0 | 1 | agent.sandbox, the sandbox switch per Weemuu, off by default. | no — migration |
| `apps/crew-server/migrations/101_lean_run_sandbox.sql` | 21 | 0 | 0 | 1 | run.sandboxed (a session from the other setting starts fresh), the quiet note message kind, and the team_signed_out stop line. | no — migration |
| `apps/crew-server/migrations/102_lean_members.sql` | 68 | 25 | 0 | 5 | Members, invites (hash and claims), the install's sealed invite key; owner_session.member_id; today's owner becomes the owner member. | no — one migration |
| `apps/crew-server/migrations/103_lean_chat_started_by.sql` | 12 | 0 | 0 | 1 | chat.started_by: the member who started a thread (null: the owner's or Weemuu's); who-may.ts shows a member only their own threads. | no — migration |
| `apps/crew-server/migrations/104_lean_drop_push_roles.sql` | 9 | 0 | 0 | 1 | Drops project.push_roles: who may push is the access level alone (Work or Ship and a live Weemuu). | no — migration |
| `apps/crew-server/migrations/110_lean_project_people.sql` | 39 | 3 | 0 | 2 | Project people: lean.project_person (project, member, who added them), the one link who-may.ts projectWhere reads. | no — one migration |
| `apps/crew-server/migrations/111_lean_example_project.sql` | 18 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/112_lean_local_server.sql` | 28 | 0 | 0 | 1 | This server: a server row with provider local and no secret, at most one; a trigger refuses any grant on it. | no — small |
| `apps/crew-server/migrations/113_lean_local_agents.sql` | 33 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/114_lean_culture.sql` | 25 | 0 | 0 | 1 | agent.way, owner.culture (0–2 of eight styles) and owner.way, with CHECKs; agents' way backfilled from their role. | no — migration |
| `apps/crew-server/migrations/115_lean_writer_way.sql` | 9 | 0 | 0 | 1 | Backfills a Writer's way of thinking to Finisher where 114 left none. | no — migration |
| `apps/crew-server/migrations/116_lean_run_draft.sql` | 10 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/117_lean_company_numbers.sql` | 22 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/118_lean_keepers.sql` | 19 | 0 | 0 | 1 | brand.keeper_id and repo.keeper_id (who keeps a design system and a codebase), hand_in.keeper_review, run kind review. | no — migration |
| `apps/crew-server/migrations/119_lean_design_rules.sql` | 14 | 0 | 0 | 1 | design_item.section takes rules and space, so Start from Weemuu's library copies the owner's rules and the space tokens. | no — migration |
| `apps/crew-server/migrations/120_lean_stop_not_installed.sql` | 11 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/121_lean_member_way.sql` | 11 | 0 | 0 | 1 | member.way: each invited person's own way of thinking, the same four as agent.way and owner.way; null until they say. | no — one migration |
| `apps/crew-server/migrations/122_lean_kits.sql` | 43 | 2 | 0 | 1 |  |  |
| `apps/crew-server/migrations/123_lean_architecture_note.sql` | 20 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/124_lean_design_picture_read.sql` | 15 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/125_lean_boards.sql` | 54 | 25 | 0 | 5 |  |  |
| `apps/crew-server/migrations/126_lean_coffee_day.sql` | 18 | 1 | 0 | 1 |  |  |
| `apps/crew-server/migrations/127_lean_coffee_settings.sql` | 17 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/128_lean_coffee_light.sql` | 12 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/129_lean_run_coffee.sql` | 11 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/130_lean_coffee_chat.sql` | 46 | 1 | 0 | 1 |  |  |
| `apps/crew-server/migrations/131_lean_task_steps.sql` | 53 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/132_lean_coffee_surprise.sql` | 13 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/133_lean_board_under_task.sql` | 32 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/134_lean_chat_files.sql` | 30 | 1 | 0 | 1 |  |  |
| `apps/crew-server/migrations/135_lean_task_spec.sql` | 11 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/136_earthgl_provider.sql` | 15 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/137_project_hidden.sql` | 9 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/138_git_item.sql` | 14 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/139_design_sound.sql` | 13 | 0 | 0 | 1 | Lets a design item sit in the sound section: Weemuu's own voices, signature and tune in its design library. | no — migration |
| `apps/crew-server/migrations/140_voice.sql` | 12 | 0 | 0 | 1 | Adds agent.voice (the voice picked at hire) and message.voice (each reply's sentences, moods and weighted words); only adds. | no — migration |
| `apps/crew-server/migrations/141_repo_checks.sql` | 20 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/142_resume_due.sql` | 19 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/143_command_grants.sql` | 23 | 3 | 0 | 2 |  |  |
| `apps/crew-server/migrations/144_owner_parts.sql` | 15 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/145_task_setup.sql` | 12 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/146_task_ship_left.sql` | 11 | 0 | 0 | 1 |  |  |
| `apps/crew-server/migrations/147_task_party_seen.sql` | 9 | 0 | 0 | 1 | task.party_seen_at: when the owner first watched a live task's release party. | no — migration |
| `apps/crew-server/migrations/148_amplify.sql` | 16 | 0 | 0 | 1 | repo.amplify (the Amplify app and branch that build a repo) and task.amplify (a merge's build being followed). | no — migration |
| `packages/agent-tools/src/main.ts` | 31 | 0 | 1 | 1 | Entry point: runs Crew's agent tools as a stdio MCP server for Claude Code, reading CREW_URL, WEEMUU_RUN_TOKEN and CREW_TOOLS. | no — small entry point |
| `packages/agent-tools/src/mcp.ts` | 987 | 1 | 1 | 1 | Agent tool definitions (TOOLS: propose_task, ask_owner, close_task and more) and the JSON-RPC MCP handler that forwards calls to crew-server. | no — safety rule; names live in names.ts |
| `packages/agent-tools/src/names.ts` | 156 | 7 | 0 | 3 | The one list of agent tool names (TOOL_NAMES, ToolName) and who is offered which: task runs, chats, Tech Lead, guests. Safety rule. | no — one list by design |
| `packages/shared/src/common-words.ts` | 60 | 1 | 0 | 1 | COMMON_WORDS: English and Norwegian words that count as a name only after @ or with a capital. | no — data list |
| `packages/shared/src/index.ts` | 16 | 3 | 0 | 2 | Browser-safe shared exports: health path, HealthResponse type and guard. | no — tiny |
| `packages/shared/src/names-find.ts` | 379 | 5 | 1 | 3 | Pure @ name matcher shared by browser and server: fold, NAME_KINDS, NameEntry and finding names in text. | no — under 500 lines, one matcher |
| `packages/shared/src/sandbox.ts` | 71 | 7 | 0 | 3 | Server-only sandbox rules: crew-sandbox repo, data and sandbox folders, isInside and remote checks. | no — small |
| `packages/shared/src/signed-token.ts` | 146 | 7 | 0 | 3 | Ed25519 one-time tokens between weemuu.com and an install: sign, verify kind, audience, expiry; invite and handoff claims. | no — small |
| `packages/shared/src/site-path.ts` | 48 | 3 | 0 | 2 | sitePath: one rule for safe same-site paths for sign-in next and web links, robust to normalisation. | no — small |
| `packages/shared/src/spoken.ts` | 118 | 8 | 0 | 3 | The voice tags a Weemuu writes (⟪mood⟫, ⟪^word⟫): stripped for the owner, kept as sentences; the chat rule; a stored voice checked in range. | no — one concern |
| `packages/shared/src/template-library.ts` | 341 | 4 | 0 | 2 | TEMPLATE_LIBRARY: Weemuu's template design library data, and templateBrief for keepers. | no — data |
<!-- map:end -->

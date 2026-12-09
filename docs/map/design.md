# Design

The design area is the look every page shares: `packages/ui` (tokens, base styles, components, the Weemuu face and its WebGL creature, brand SVGs) and the CSS and shared modules of `apps/web/src`.
Entry points: `@workforce/ui` (`index.ts`, `styles.css` imported once per page), `nav.ts` `mountNav()` (the shell every signed-in page mounts), and `base.css` (with `setup-steps.css`, `first-run.css`, `setup-done.css`), which most page CSS builds on.
Most web features come in pairs: a pure `*-view.ts` (shapes and words, unit-tested) and a page script that draws it with `h()` from `work-parts.ts`/`spaces-parts.ts`, plus one CSS file per page.
A change usually flows tokens.ts (regenerate tokens.css) → styles.css/components.ts → the page's `*-view.ts` → its page script → its CSS; check with `pnpm check` and `pnpm a11y`.

<!-- map:start (pnpm map writes between these lines; edit only What and Split) -->
| File | Lines | In | Out | Coupling | What | Split |
|---|---|---|---|---|---|---|
| `apps/web/src/access-view.ts` | 53 | 7 | 0 | 3 | A project's access level Off, Read, Work, Ship: words, shape guard, lowering question; exports LEVELS, LEVEL_WORDS, isAccessState. | no — pure, small |
| `apps/web/src/alive-view.ts` | 451 | 5 | 2 | 3 | The alive Work page's state table: aliveOf maps GET /api/work facts to face, motion, dim and words; floorOf, diffOf, trailState, guards. | no — one pure table, unit-tested row by row |
| `apps/web/src/alive.css` | 91 | 1 | 0 | 1 | Board motion for faces: loops while a run is open, dims, one-shots (hop, boing, jolt, wake, pass), the You chip; reduced motion stills all. | no — one concern |
| `apps/web/src/alive.ts` | 121 | 4 | 6 | 3 | DOM side of the alive faces: aliveFace wrapper, paintFace, oneShot, FLIP, the six-loop budget and off-screen pause, floorNow for Team. | no — small, one concern |
| `apps/web/src/all.css` | 396 | 1 | 0 | 1 | Styles the All projects home: Needs you, Moving and Resting groups, calm grey surfaces. | no — small, one page |
| `apps/web/src/arch-note-view.ts` | 128 | 3 | 0 | 2 |  |  |
| `apps/web/src/architecture.css` | 340 | 1 | 0 | 1 | Styles for a project's Architecture view: services, links, places, parts and scan. | already — split from projects.css |
| `apps/web/src/attach.css` | 155 | 1 | 0 | 1 |  |  |
| `apps/web/src/base.css` | 144 | 20 | 0 | 4 | Base most pages build on: sr-only, the setup head and its steps, the page column and buttons. | already — split from setup.css |
| `apps/web/src/board-card.ts` | 70 | 3 | 3 | 3 |  |  |
| `apps/web/src/board-view.ts` | 157 | 9 | 0 | 3 |  |  |
| `apps/web/src/board.css` | 378 | 2 | 0 | 1 |  |  |
| `apps/web/src/brief-card.css` | 321 | 0 | 0 | 1 | Styles the brief card of the fixed process (board WeemuuProcess, section 1). | no — one card |
| `apps/web/src/budgets-view.ts` | 140 | 1 | 1 | 1 | Pure words for the Budgets page: money, month total hero, cap steps of $5, share of a cap. | no — small |
| `apps/web/src/chat-answers.css` | 262 | 0 | 0 | 1 | Chat styles for what the owner answers: answered items, questions, picks, asks, updates and changes. | already — split from chats.css |
| `apps/web/src/chat-extras.css` | 160 | 1 | 0 | 1 | Chat extras: back to newest, rich text, voice, memory notes, a project's thread on Chat. | already — split from chats.css |
| `apps/web/src/chat-thread.css` | 369 | 2 | 0 | 1 | One chat's layout: full-screen page, scrolling messages, fixed composer, needs and status lines. | already — split from chats.css |
| `apps/web/src/chat-view.ts` | 460 | 7 | 3 | 3 | Chat's pure parts: shapes and guards, pane sections and filters, row words, folds, ask cards, where ?thread/agent/project/task opens, ⌘K hits, keys. | no — pure, tested |
| `apps/web/src/chat.css` | 1071 | 2 | 0 | 1 | Chat's page: the Chats pane, thread head, tool fold, ask card, stop line, mode pill, popovers, ⌘K switcher and the phone sheet. | no — one page's styles; split with chat.ts if it splits |
| `apps/web/src/chats-list.css` | 216 | 2 | 0 | 1 | The Chats list page: hero, rows and suggestions, phone first. | already — split from chats.css |
| `apps/web/src/chats-view.ts` | 199 | 9 | 0 | 3 | Pure chat contract and words: ChatSummary, ChatMessage, reply errors, MAX_MESSAGE, chatHref, stampText; used by every chat surface. | no — small, shared types |
| `apps/web/src/checks-view.ts` | 40 | 2 | 0 | 1 |  |  |
| `apps/web/src/coffee-room.css` | 310 | 1 | 0 | 1 |  |  |
| `apps/web/src/coffee-view.ts` | 154 | 4 | 0 | 2 |  |  |
| `apps/web/src/coffee.css` | 243 | 1 | 0 | 1 |  |  |
| `apps/web/src/company.css` | 714 | 3 | 0 | 2 | Company: the culture map and picker, the overview (bars, Quality held, one card, day one's marks), Culture's faces, Your week's dots; shared with weemuu.ts. | no — one page's look |
| `apps/web/src/composer-names.ts` | 114 | 4 | 0 | 2 | Pure range map for @ names in the composer: remap on edit, insertPick, payload sent with a message. | no — small, pure |
| `apps/web/src/connections-api.ts` | 120 | 4 | 2 | 3 | Typed client for /api/connections and from-github; checks every answer shape, returns Result values; connectionsApi. | no — small |
| `apps/web/src/connections-view.ts` | 745 | 17 | 1 | 4 | Pure Connections model and words: Connection, Model shape guards, roles and access rows, merge switches, failure and token warnings. | no — pure words for one page; split connections.ts instead |
| `apps/web/src/connections.css` | 781 | 4 | 0 | 2 | Styles Set up Connections: side nav, connection rows, panel, GitHub access, hero, steps, merge switches, shared repos. | no — one page; follows connections.ts if that splits per kind |
| `apps/web/src/conversations.css` | 66 | 1 | 0 | 1 | A project's Conversations: one column of thread groups, the head with chips and New conversation. | no — small |
| `apps/web/src/data-models.css` | 76 | 1 | 0 | 1 | Styles for a project's Data and models view: pipes and roles. | already — split from projects.css |
| `apps/web/src/design-card.css` | 486 | 1 | 0 | 1 | Styles the design-and-plan card, design full view, Ship and Change cards and Verify checks (board WeemuuProcess). | no — under 500 lines, process cards |
| `apps/web/src/first-run.css` | 332 | 17 | 0 | 4 | First run design styles: steps in a side column, the Weemuu's face beside them, fields and cards, phone first. | already — split from setup.css |
| `apps/web/src/found-line.ts` | 101 | 2 | 2 | 2 | Pure found line above the composer: names Weemuu found in typed text, language guess, ask-which choices; foundItems. | no — small |
| `apps/web/src/gallery.css` | 232 | 1 | 0 | 1 | Layout for the component gallery page only. | no — small |
| `apps/web/src/github-facts.ts` | 82 | 1 | 0 | 1 | Reads a task's GitHub facts from its record: repo, pull request, merge switch; words for Ship lines. | no — small |
| `apps/web/src/hand-in-pages-view.ts` | 91 | 1 | 0 | 1 | Pure shapes and labels for Weemuu's pictures of handed-in pages: pagesFrom, renderLabel, pagesHref. | no — small |
| `apps/web/src/hand-in-pages.ts` | 148 | 1 | 3 | 2 | Draws pictures of handed-in pages on results, thumbnails on Needs you, and opens a page in a sandboxed frame. | no — small |
| `apps/web/src/hire-view.ts` | 266 | 5 | 0 | 2 | Pure Who's next shapes: HiringView with suggestion, role choices, the shown hero, role · way, failed-hire words, guards. | no — small |
| `apps/web/src/hire.css` | 816 | 2 | 0 | 1 | Styles Who's next (wn-*: hero, chips, bar, Meet, failed) and the hire cards; shared with Team's day one. | no — one page |
| `apps/web/src/history-view.ts` | 105 | 2 | 1 | 2 | Pure trail of places this tab visited, for back links with scroll and tab: arrive, cameFrom, parseTrail. | no — small, pure |
| `apps/web/src/history.ts` | 260 | 8 | 1 | 3 | The app's one history model: entry ids, kept scroll, back links and goBack, used by every page via nav.ts. | no — under 300 lines, one concern |
| `apps/web/src/home-view.ts` | 124 | 22 | 4 | 5 | Pure Home words: waiting summary, setup notes, Claude-out words, sign-in href and next path; imported very widely. | no — small; high coupling, avoid touching |
| `apps/web/src/home.css` | 62 | 1 | 0 | 1 | Styles Home and sign-in; builds on setup.css. | no — small |
| `apps/web/src/item-card-view.ts` | 333 | 6 | 1 | 3 | One ask's card words: Item shape and guard, buttons per kind, the Allow line, what an answer did, scope words. | no — small, pure |
| `apps/web/src/item-card.css` | 318 | 1 | 0 | 1 | The item card's look: hairline needs card, face and title, commands in mono, pills, the answered line with Undo. | no — small |
| `apps/web/src/item-card.ts` | 325 | 3 | 7 | 3 | One ask's card everywhere: Allow, plan OK, question, design pick with pictures, a hand-in's diff and PR, Ship it; answer and Undo. | no — small |
| `apps/web/src/keeps-picker.ts` | 135 | 4 | 5 | 3 | Who keeps it on the library and Made of (Change → team select → Save) and a Weemuu's Keeps row (Give <name> …). | no — one concern, shared by three pages |
| `apps/web/src/keeps-view.ts` | 113 | 7 | 0 | 3 | Pure: keeps shapes and guards, the Keeps row's words, Give choices, New project's suggestion, the card's keeper lines. | no — pure, small |
| `apps/web/src/keeps.css` | 153 | 1 | 0 | 1 | Styles for who keeps what: the keeper line, the native select picker, the Keeps list, Made of's codebases. | no — small |
| `apps/web/src/knows.css` | 150 | 2 | 0 | 1 | What a Weemuu always knows: the card, five quiet rows, their open words. | no — small, one job |
| `apps/web/src/lessons.css` | 209 | 1 | 0 | 1 | Styles the Lessons page: count, proposed lesson card, numbered lessons with stage chips. | no — one page |
| `apps/web/src/library-preview.css` | 649 | 1 | 0 | 1 | Styles the library's previews: swatch, ramp, logo, type, icon, voice, screen, generic and live components, creatures and their mocks. | no — one per kind, under 500 lines |
| `apps/web/src/library-try.css` | 88 | 1 | 0 | 1 | Try a sentence's styles in the library panel: the text, mood tags, sentences as read, who says it. | no — one concern |
| `apps/web/src/library.css` | 901 | 1 | 0 | 1 | Styles the design library page: head, scope and legend, section tabs, overview card, card grid, creatures hero, the 320 px panel. | already — previews split to library-preview.css |
| `apps/web/src/live-view.ts` | 99 | 2 | 0 | 1 | Pure live reply state and the working line's words: liveFrom, lineWords, elapsedText, trailText. | no — small |
| `apps/web/src/map-servers-view.ts` | 338 | 5 | 0 | 2 | Pure board model for Map my servers and Organise: proposed projects under main projects, moves, undo and what to keep. | no — pure, tested |
| `apps/web/src/map-servers.css` | 233 | 2 | 0 | 1 | Styles the Map my servers page in a terminal-dense layout. | no — one page |
| `apps/web/src/map-view.ts` | 115 | 2 | 1 | 2 | Where it runs on Made of (was map.html): runs guard, a part's words, grouping by server, headline; exports isRuns, partWords. | no — pure, small |
| `apps/web/src/members.css` | 104 | 1 | 0 | 1 | Members page: invite panel, member and invite rows, confirm; tokens only. | no — small |
| `apps/web/src/mention-list.ts` | 74 | 2 | 2 | 2 | Pure @ list rows: six ranked groups of names, listQuery from caret, screen-reader summary. | no — small |
| `apps/web/src/names-composer.ts` | 455 | 3 | 6 | 3 | Adds @ names to a composer textarea: chip mirror, @ list, found line, who-answers line; attachNames. | no — under 500 lines, one widget |
| `apps/web/src/names-data.ts` | 39 | 4 | 3 | 3 | Loads the company's names list once per page, kept in memory; loadNames, currentNames. | no — tiny |
| `apps/web/src/names.css` | 465 | 1 | 0 | 1 | Styles name chips, @ list, found line, sent names, cant-read and connect cards in chats. | no — under 500 lines |
| `apps/web/src/nav-view.ts` | 688 | 4 | 0 | 2 | Pure sidebar model: top and setup links, page titles, badge text, lesson-waiting dot, fold state rules. | no — under 400 lines, pure |
| `apps/web/src/nav.css` | 926 | 1 | 0 | 1 | Styles the shell: sidebar, counts, faces, project rows, panel, header row, drawer, phone line, name links, project tabs. | no — one component, the shell |
| `apps/web/src/nav.ts` | 804 | 25 | 15 | 5 | The app shell every signed-in page mounts: sidebar, header row, phone drawer, shortcuts, finder; mountNav, shareTimeZone. | no — mostly one mountNav; most-imported module, keep stable during PR 2 |
| `apps/web/src/new-project.css` | 239 | 1 | 0 | 1 | Styles Projects New project and its onboarding steps. | no — one page |
| `apps/web/src/now-panel.css` | 101 | 2 | 0 | 1 | Styles what a Weemuu is doing now, on the chat's Now tab and its page. | no — small |
| `apps/web/src/now-view.ts` | 161 | 4 | 1 | 2 | Pure shapes and words for the Now tab: steps, activity, progress, paused; isNowView, activityText. | no — small |
| `apps/web/src/onboarding.css` | 1088 | 1 | 0 | 1 | Onboarding's look: Create and Name, Hello, the split step frame with dots and preview, scan rows, Telegram phone, the landing's chat (board: project-board.css). | no — one page's styles, in screen order |
| `apps/web/src/organise-view.ts` | 252 | 2 | 2 | 2 | Organise projects, pure: state guard, board of existing projects, Save body of only what changed, Undo history with words, waiting-map texts. | no — small, one job |
| `apps/web/src/organise.css` | 146 | 1 | 0 | 1 | Organise projects' own look over the map board: rows without a Keep box, the Under list, the waiting-map line, the Saved word. | no — small, one job |
| `apps/web/src/palette-view.ts` | 133 | 2 | 1 | 2 | Pure slash palette: global commands, ordering, query parsing and matching. | no — small |
| `apps/web/src/palette.css` | 275 | 2 | 0 | 1 | Styles the slash palette and finder list. | no — small |
| `apps/web/src/palette.ts` | 229 | 1 | 5 | 3 | Slash command palette over composers and the Cmd-K finder; attachPalette, setPageCommands, openFinder. | no — small |
| `apps/web/src/party-link.css` | 47 | 1 | 0 | 1 | Needs you's live-task notice and the task page's Watch the party line. | no — two small blocks |
| `apps/web/src/party-view.ts` | 499 | 2 | 1 | 2 | The release party, pure: shape guards, cast and acts, the timeline and cues, stations, stage layout, credits roll and words. | no — pure and tested together; layout and timeline could part if they grow |
| `apps/web/src/party.css` | 942 | 1 | 0 | 1 | The release party's stage, ask card, way to live, party props, credits, end card and controls; tokens only. | no — one film's look |
| `apps/web/src/pipeline-view.ts` | 217 | 5 | 2 | 3 |  |  |
| `apps/web/src/pipeline.css` | 332 | 1 | 0 | 1 |  |  |
| `apps/web/src/plan-view.ts` | 289 | 4 | 1 | 2 | Pure plan pages model: Plan, PlanStep, OwnerDecision, planFrom, plan item kinds, cost text. | no — under 300 lines |
| `apps/web/src/prepare-card.ts` | 127 | 8 | 4 | 4 | Hiring isn't ready card with Prepare this server and copyable root lines; on Set up, Home and Team. | no — small |
| `apps/web/src/project-board.css` | 317 | 3 | 0 | 2 | The map's board on the landing and Map my servers: sections, project rows, repo chips, New project, the tray, Undo, rename fields. | no — one component |
| `apps/web/src/project-board.ts` | 421 | 3 | 3 | 3 | The map's drag-and-drop board shared by onboarding, Map my servers and Organise: repo chips, Move here, undo, rename. | no — one board |
| `apps/web/src/project-cards.css` | 60 | 0 | 0 | 1 | Cards waiting for the owner in the project thread: plan cards and wait lines. | already — split from project-page.css |
| `apps/web/src/project-composer.css` | 76 | 1 | 0 | 1 | Project page composer as a floating pill with round send, and the quiet status line. | already — split from project-page.css |
| `apps/web/src/project-context.css` | 152 | 1 | 0 | 1 | The project page's context column: sections, rows, heads and its toggle. | already — split from project-page.css |
| `apps/web/src/project-extras.css` | 123 | 0 | 0 | 1 | Project page small parts: shared repos, a Weemuu's head link, designs named in messages. | already — split from project-page.css |
| `apps/web/src/project-head.css` | 339 | 1 | 0 | 1 | Project page layout: thread left, pane right, head, team faces, stage and project cards. | already — split from project-page.css |
| `apps/web/src/project-own-chat.css` | 63 | 0 | 0 | 1 | One Weemuu's own chat in the same quiet manner: face, name and role header. | already — split from project-page.css |
| `apps/web/src/project-picture.css` | 144 | 0 | 0 | 1 | A design's picture button and the Picture and name dialog, or a quiet well without one. | already — split from project-page.css |
| `apps/web/src/project-tabs.ts` | 30 | 1 | 1 | 1 | One tab row on project pages: Chat, Work, Made of, Show; projectTabs. | no — tiny |
| `apps/web/src/project-thread.css` | 184 | 1 | 0 | 1 | Project thread styles: owner bubbles, team text, folded event lines. | already — split from project-page.css |
| `apps/web/src/project-tray.css` | 208 | 0 | 0 | 1 | The tray under the tabs: status button, task chips, filter and reply-to bar. | already — split from project-page.css |
| `apps/web/src/project-views.css` | 543 | 1 | 0 | 1 | A project's view: tiles, thumbs, panels, facts and head. | already — split from projects.css |
| `apps/web/src/projects-list.css` | 234 | 1 | 0 | 1 | Projects page and view basics: spaces, project rows, flags and panels. | already — split from projects.css |
| `apps/web/src/projects-view.ts` | 384 | 7 | 4 | 4 | Pure Projects and project views model: Person, Project, Brand, DesignItem, tones, safeUrl, dayText. | no — under 300 lines, shared types |
| `apps/web/src/projects-wide.css` | 69 | 1 | 0 | 1 | Project spaces responsive rules: stacking on a phone, tiles and projects on wider screens. | already — split from projects.css |
| `apps/web/src/promo-sound.ts` | 272 | 2 | 2 | 2 | The commercial's sound: every voice and effect on the film's timeline, the tune's arrangement, the mix; renderSound, wavBytes. | no — one score; the synthesis lives in packages/ui/src/sound.ts |
| `apps/web/src/promo-view.ts` | 127 | 2 | 1 | 2 | The commercial as pure maths: cast, cues, captions, steps, the ask, the end card and the layout for upright and wide. | no — small |
| `apps/web/src/promo.css` | 148 | 1 | 0 | 1 | The commercial page's look: the stage, captions, step chips, the ask card, the end card and Sound on. | no — small |
| `apps/web/src/questions.css` | 343 | 0 | 0 | 1 | Styles the question card. | no — under 400 lines |
| `apps/web/src/queue-view.ts` | 599 | 11 | 1 | 4 | Pure Needs you model: QueueItem, decisions, titles, ages, selection, hero order, hash parsing, error words. | no — about 600 lines but one screen's pure words |
| `apps/web/src/queue.css` | 895 | 2 | 0 | 1 | Styles Needs you: overview lines, item page, plans, answer lists, v1 list, hero card, chat groups, page thumbs. | no — one screen; could follow by component later |
| `apps/web/src/record-view.ts` | 538 | 4 | 4 | 3 | Pure record page model: name parsing and links, splitNames, waiting-on, recordFrom, stage tones. | no — about 540 lines, one record model |
| `apps/web/src/record.css` | 824 | 1 | 0 | 1 | Styles the record page: body and facts column, stage strip, failed checks, lessons, teammate notes. | no — one page |
| `apps/web/src/request.ts` | 19 | 45 | 0 | 5 | The one JSON request helper pages move to: never throws, status 0 for no answer. | no — tiny |
| `apps/web/src/rich-text.ts` | 142 | 5 | 0 | 2 |  |  |
| `apps/web/src/run-trail.css` | 116 | 2 | 0 | 1 | A run's trail: mono tool lines, small step dots (the yellow working dot breathing), ⎿ results, folded runs in grey. | no — small |
| `apps/web/src/servers-view.ts` | 452 | 6 | 1 | 3 | Pure server check model and words: risk flags, access words, what runs where. | no — under 500 lines |
| `apps/web/src/servers.css` | 476 | 2 | 0 | 1 | Styles the Servers list and one server. | no — one page |
| `apps/web/src/setup-done.css` | 100 | 17 | 0 | 4 | Setup once done: the prepare card, the setup hub, and the design library. | already — split from setup.css |
| `apps/web/src/setup-steps.css` | 501 | 17 | 0 | 4 | Setup steps A to D: welcome, tools, roles, fields and repos, phone first. | already — split from setup.css |
| `apps/web/src/setup-view.ts` | 537 | 15 | 0 | 4 | Pure first-run setup model: step ids and labels, setup state, Claude words, address, readiness and hiring needs. | no — about 500 lines, pure; setup.ts splits per step instead |
| `apps/web/src/shell-parts.ts` | 121 | 12 | 3 | 4 | Shared shell pieces: empty state with the Weemuu's face, tab row, keys line, page keys, toast. | no — small |
| `apps/web/src/shell.css` | 203 | 3 | 0 | 2 | Styles shell pieces: empty state, tab row, keys line. | no — small |
| `apps/web/src/show.css` | 461 | 1 | 0 | 1 | Styles the Show page and Present on a dark ground. | no — one page |
| `apps/web/src/spaces-parts.ts` | 42 | 14 | 3 | 4 | DOM helpers shared by Projects pages: h, flag, failure, loaded, getJson. | no — tiny |
| `apps/web/src/stage-strip-view.ts` | 30 | 2 | 0 | 1 |  |  |
| `apps/web/src/status-line.css` | 146 | 0 | 0 | 1 | Styles a project's status line. | no — small |
| `apps/web/src/status-line.ts` | 166 | 4 | 2 | 3 | A project's status line words: Doing, Waiting on, Done last, This month; statusParts, trayLine. | no — small |
| `apps/web/src/talk-view.ts` | 42 | 3 | 1 | 2 | Pure helpers for asking a Weemuu about something and where the answer comes back: talkPath, talkHref. | no — tiny |
| `apps/web/src/task-page-view.ts` | 140 | 4 | 1 | 2 |  |  |
| `apps/web/src/task-page.css` | 630 | 1 | 0 | 1 |  |  |
| `apps/web/src/team-view.ts` | 261 | 5 | 1 | 3 | Pure Team screen model: Member, TeamView, the four way columns, the mix line, each row's now. | no — small |
| `apps/web/src/team.css` | 324 | 1 | 0 | 1 | Styles Team: the four way columns, the yellow you, dashed gaps, rows, day one; builds on setup.css and hire.css. | no — one page |
| `apps/web/src/tools.css` | 459 | 1 | 0 | 1 | Styles the Tools page: Programs and Connections parts, quiet rows, switches, compact actions. | no — one page |
| `apps/web/src/usage-view.ts` | 109 | 1 | 0 | 1 | Pure This month usage of the owner's Claude plan: UsageView, levels, runs, hours, value text. | no — small |
| `apps/web/src/voice-picker.css` | 56 | 1 | 0 | 1 |  |  |
| `apps/web/src/weemuu-view.ts` | 213 | 3 | 4 | 3 | Pure parts of a Weemuu's profile: id from URL, status and role lines, house rules; exports agentIdFrom, houseRulesOf. | no — small |
| `apps/web/src/weemuu.css` | 527 | 2 | 0 | 1 | Styles a Weemuu's own profile page, and its numbers fold. | no — one page |
| `apps/web/src/work-parts.ts` | 116 | 62 | 3 | 5 | Work task card DOM parts and the shared h() helper: track, done-when, limits, hand-in view; most-imported web module. | no — small; very high coupling, avoid moving |
| `apps/web/src/work-view.ts` | 473 | 10 | 0 | 3 | Pure Work screen model: WorkTask, stages, tabs, track steps, hand-in words, whenText, taskHref. | no — under 500 lines |
| `apps/web/src/work.css` | 833 | 2 | 0 | 1 | Styles Work and a task page: track, timeline, hand-in, pictures, pages, review-2 list, Now and Next up. | no — one screen |
| `apps/web/src/working.css` | 127 | 1 | 0 | 1 | Styles the live working line under the last message. | no — small |
| `packages/ui/src/avatar.ts` | 11 | 2 | 1 | 2 | colourFor: a stable colour for a Weemuu outside the cast. | no — tiny |
| `packages/ui/src/babble.ts` | 125 | 1 | 4 | 2 | Words as babble: syllables from text, a pitch shape per mood, weighted words lifted; every Weemuu's voice, picked or from way and id. | no — one concern |
| `packages/ui/src/brand-files.ts` | 53 | 0 | 1 | 1 | brandFiles: the brand SVGs as files by repo path, for the brand script. | no — tiny |
| `packages/ui/src/brand.ts` | 195 | 5 | 1 | 3 | Weemuu logo, favicon and wordmark as SVG strings, and the cast (names, roles, colours); castFor. | no — under 300 lines |
| `packages/ui/src/components.ts` | 196 | 1 | 3 | 2 | Base DOM components: button, actionPill, iconButton, kbd, card and avatar builders. | no — small |
| `packages/ui/src/contrast.ts` | 18 | 1 | 0 | 1 | WCAG relative luminance and contrastRatio for hex colours. | no — tiny |
| `packages/ui/src/creature/brain.ts` | 852 | 1 | 2 | 2 | The WebGL creature's brain: looks per Weemuu and per-frame springs for body, tufts, eyes and mouth; pure maths. | no — one animation model |
| `packages/ui/src/creature/renderer.ts` | 441 | 2 | 5 | 3 | Shared WebGL2 renderer behind face(): live faces, baked sprites, still fallback, bakeStill; attachCreature. | no — under 400 lines |
| `packages/ui/src/creature/select.ts` | 52 | 1 | 0 | 1 | Pure choice of which faces draw live and sprite sizes: pickLive, frameFor. | no — tiny |
| `packages/ui/src/creature/shader.ts` | 397 | 1 | 0 | 1 | Vertex and ray-marching fragment shaders for the creature: VS, FS. | no — shader source |
| `packages/ui/src/creature/stills.ts` | 63 | 2 | 2 | 2 | Baked PNG stills behind face(): which still a look uses, at which size, and every file pnpm logo bakes. | no — small, pure |
| `packages/ui/src/creature/temperament.ts` | 114 | 5 | 0 | 2 | How a Weemuu moves by its way of thinking plus a twist from its id: energy, calm, fidget, gesture weights; the ten gestures. | no — small, one concern |
| `packages/ui/src/face.css` | 261 | 1 | 0 | 1 | Styles of the face: the still's motion per state, and the needs-you mark. | no — one component |
| `packages/ui/src/face.ts` | 251 | 7 | 6 | 4 | The Weemuu face component: states, looks per Weemuu, a baked PNG still with the WebGL creature on top; face, lookFor. | no — under 300 lines |
| `packages/ui/src/hand.ts` | 29 | 1 | 1 | 1 | A Weemuu's handwriting settings (Informal, Bounce) per cast member; applyHand. | no — tiny |
| `packages/ui/src/icons.ts` | 37 | 1 | 0 | 1 | Weemuu's line icons by name (LINE_ICONS), for the shell and Weemuu's design library. | no — tiny |
| `packages/ui/src/index.ts` | 16 | 89 | 15 | 5 | Barrel of @workforce/ui: re-exports tokens, contrast, avatar, brand, components, face, hand. | no — barrel |
| `packages/ui/src/mug.ts` | 78 | 1 | 0 | 1 |  |  |
| `packages/ui/src/sound.ts` | 423 | 3 | 0 | 2 | Weemuu's synthesised sound: each Weemuu's babble voice and identity, its arrival sound, the G C E D signature, the singing, instruments, WAV. | no — one synthesiser; voices and instruments could part if it grows |
| `packages/ui/src/styles.css` | 622 | 28 | 2 | 5 | Weemuu base styles: fonts, page basics, pills, icon buttons, rows, keys, status, type, avatar, logo, card. | no — the base layer, about 500 lines |
| `packages/ui/src/tokens.css` | 123 | 1 | 0 | 1 | Generated CSS variables from tokens.ts; do not edit. | no — generated |
| `packages/ui/src/tokens.ts` | 203 | 6 | 0 | 3 | Design tokens source of truth: palette, dark, brand, colours, status, Weemuu colours, fonts. | no — small, generates tokens.css |
| `packages/ui/src/voices.ts` | 400 | 2 | 1 | 2 | The approved Sound design's instruments, rendered offline: syllables, marks, moods, arrivals, signature and sing; chat babble sings on it. | no — one engine |
<!-- map:end -->

# Web pages

Every page of the Weemuu web app (vanilla TS + Vite, no framework). Entry points are the `apps/web/*.html` files; each loads one `src/<page>.ts` that fetches, builds DOM and wires events, usually with a pure `src/<page>-view.ts` beside it that holds shapes, words and decisions and is unit-tested.
Shared page modules here (cards, panels, strips) are used by one or two pages, mostly the project chat, the chat and the record.
A change usually flows: crew-server route shape → `isX()` guard and words in the `-view.ts` (plus its test) → drawing in the page or card `.ts` with `textContent`/`h()` → the page's CSS → its `e2e/<page>.e2e.ts` and fixtures. A new page also needs its entry in `vite.config.ts`.

<!-- map:start (pnpm map writes between these lines; edit only What and Split) -->
| File | Lines | In | Out | Coupling | What | Split |
|---|---|---|---|---|---|---|
| `apps/web/board.html` | 14 | 0 | 1 | 1 |  |  |
| `apps/web/chat.html` | 14 | 0 | 1 | 1 | One-agent chat page entry; loads chat.ts. | no — HTML entry, a title and one script tag |
| `apps/web/coffee-room.html` | 14 | 0 | 1 | 1 |  |  |
| `apps/web/coffee.html` | 14 | 0 | 1 | 1 |  |  |
| `apps/web/company.html` | 14 | 0 | 1 | 1 | Company entry; loads company.ts. | no — HTML entry, a title and one script tag |
| `apps/web/connections.html` | 14 | 0 | 1 | 1 | Set up › Connections entry; loads connections.ts. | no — HTML entry, a title and one script tag |
| `apps/web/conversations.html` | 14 | 0 | 1 | 1 | A project's Conversations page (the old Chat tab); loads src/conversations.ts. | no — html shell |
| `apps/web/gallery.html` | 14 | 0 | 1 | 1 | Component gallery entry (design system v1 on one page, a11y target); loads gallery.ts. | no — HTML entry, a title and one script tag |
| `apps/web/hire.html` | 14 | 0 | 1 | 1 | Hiring studio entry; loads hire.ts. | no — HTML entry, a title and one script tag |
| `apps/web/index.html` | 17 | 0 | 1 | 1 | Home entry (sign-in, then All projects); loads main.ts with the favicon mark. | no — HTML entry, a title and one script tag |
| `apps/web/lessons.html` | 14 | 0 | 1 | 1 | Setup › Lessons entry; loads lessons.ts. | no — HTML entry, a title and one script tag |
| `apps/web/library.html` | 14 | 0 | 1 | 1 | Brand design library entry; loads library.ts. | no — HTML entry, a title and one script tag |
| `apps/web/map-servers.html` | 14 | 0 | 1 | 1 | Map my servers entry; loads map-servers.ts. | no — HTML entry, a title and one script tag |
| `apps/web/members.html` | 14 | 0 | 1 | 1 | Members page entry. | no — one line |
| `apps/web/n.html` | 14 | 0 | 1 | 1 | The record page entry, one page per name (n.html?PHO-12); loads record.ts. | no — HTML entry, a title and one script tag |
| `apps/web/new-project.html` | 14 | 0 | 1 | 1 | New project onboarding entry; loads new-project.ts. | no — HTML entry, a title and one script tag |
| `apps/web/organise.html` | 14 | 0 | 1 | 1 | Organise projects page shell; loads src/organise.ts. | no — small, one job |
| `apps/web/party.html` | 14 | 0 | 1 | 1 | The release party page (party.html?task=EAR-1), full screen, no nav. | no — a page shell |
| `apps/web/project.html` | 14 | 0 | 1 | 1 | Project spaces entry (designs, architecture, data); loads project.ts. | no — HTML entry, a title and one script tag |
| `apps/web/promo.html` | 14 | 0 | 1 | 1 | The commercial page, dev only and not in the nav: pnpm promo films it frame by frame. | no — entry |
| `apps/web/queue.html` | 14 | 0 | 1 | 1 | Needs you inbox entry; loads queue.ts. | no — HTML entry, a title and one script tag |
| `apps/web/servers.html` | 14 | 0 | 1 | 1 | Servers page entry; loads servers.ts. | no — HTML entry, a title and one script tag |
| `apps/web/setup.html` | 20 | 0 | 1 | 1 | First-run setup entry; loads setup.ts with the favicon mark. | no — HTML entry, a title and one script tag |
| `apps/web/show.html` | 14 | 0 | 1 | 1 | Show (project as review slides) entry; loads show.ts. | no — HTML entry, a title and one script tag |
| `apps/web/src/access-picker.ts` | 65 | 1 | 3 | 2 | The Off · Read · Work · Ship segmented picker with its one line; New project and Made of's header use it. | no — small |
| `apps/web/src/all-view.ts` | 129 | 1 | 4 | 2 | Pure words and cards of All projects on home: greeting, need cards, project cards; exports allProjects. | no — small |
| `apps/web/src/answer-form.ts` | 454 | 1 | 8 | 3 | One ask as a question with numbered answers, the recommended one marked, a note and keys to pick; used by the record and Team. | no — one form |
| `apps/web/src/arch-links-view.ts` | 349 | 2 | 1 | 2 | Pure Architecture links: arrows between parts for desktop, chips for phone, stubs for outside ends; exports arrows, chipGroups, stubs. | no — one pure concern, under 500 lines |
| `apps/web/src/arch-links.ts` | 91 | 1 | 1 | 1 | Draws the Architecture arrows as an SVG over the parts on wide screens, redrawn when they move; exports drawArrows. | no — small |
| `apps/web/src/attach-view.ts` | 91 | 1 | 0 | 1 |  |  |
| `apps/web/src/attach.ts` | 222 | 2 | 3 | 2 |  |  |
| `apps/web/src/board.ts` | 233 | 1 | 10 | 4 |  |  |
| `apps/web/src/chat-sound-view.ts` | 54 | 1 | 1 | 1 | Sound in chat's decisions: on or off per device, which live sentences to say, whether an arrived reply is said. | no — pure decisions |
| `apps/web/src/chat-sound.ts` | 150 | 1 | 4 | 2 | The speaker in a chat's head and the player: babbles live sentences and new replies, about 3 s each, never history. | no — one concern |
| `apps/web/src/chat.ts` | 1262 | 1 | 42 | 5 | Chat, one page for every thread: pane, thread head, messages, composer with mode pill, live reply, drafts, ⌘K, the rail, phone sheet. | yes — chat-pane.ts (pane, sheet, switcher) and chat.ts (thread, composer) |
| `apps/web/src/chats-parts.ts` | 67 | 2 | 4 | 3 | Thread rows shared by the Chats pane, the phone sheet, a project's Conversations and siblings; exports chatGroups, threadRows, faces, contextChip. | no — small |
| `apps/web/src/checks-picker.ts` | 63 | 1 | 5 | 3 |  |  |
| `apps/web/src/claude-banner.ts` | 26 | 2 | 3 | 2 | Banner on Home and Chats when Claude is not connected or signed out; loadClaudeBanner reads setup state. | no — small |
| `apps/web/src/coffee-room-view.ts` | 160 | 1 | 1 | 1 |  |  |
| `apps/web/src/coffee-room.ts` | 302 | 1 | 11 | 4 |  |  |
| `apps/web/src/coffee-settings-view.ts` | 81 | 1 | 0 | 1 |  |  |
| `apps/web/src/coffee.ts` | 211 | 1 | 9 | 3 |  |  |
| `apps/web/src/company-culture.ts` | 216 | 2 | 5 | 3 | Culture, one tap deeper: one sentence, the map with styles ringed and faces gliding to where they act, folds, and the picker. | no — one part |
| `apps/web/src/company-view.ts` | 225 | 2 | 0 | 1 | Culture's pure parts: shape guards, toggle at most two, pair line, where the team acts sentence, the aim, measured lines. | no — small |
| `apps/web/src/company-week.ts` | 139 | 1 | 6 | 3 | Your week: shipped and times needed, one dot per ask per day (open outside hours), one line under, your hours and the Monday switch. | no — one part |
| `apps/web/src/company.ts` | 175 | 1 | 12 | 4 | Company, simple: the routes (overview, #culture, #week), one sentence counting from before, six bars, Quality held or one card, rows | no — one page |
| `apps/web/src/connections-amplify.ts` | 105 | 1 | 6 | 3 | AWS Amplify's add panel (key ID, secret, region, the IAM policy with Copy) and the key's own panel; no roles. | no — under 500 lines |
| `apps/web/src/connections-claude.ts` | 25 | 1 | 4 | 2 | Connections page: Claude's panel; claudePanel. | already — split from connections.ts |
| `apps/web/src/connections-github.ts` | 387 | 2 | 7 | 3 | Connections page GitHub panels: app connect and return, token fallback, repo picker, who may use it, merge switches. | already — split from connections.ts |
| `apps/web/src/connections-key.ts` | 137 | 1 | 6 | 3 | Connections page API key panels: add a key, its models, cap and roles; keyNewPanel, keyPanel, modelPicker, capForm. | already — split from connections.ts |
| `apps/web/src/connections-list.ts` | 172 | 7 | 12 | 4 | Connections list and routing: side nav, one row per connection, the Add panel, panelFor the URL hash, draw, refresh. | already — split from connections.ts |
| `apps/web/src/connections-panel-parts.ts` | 182 | 7 | 5 | 4 | Pieces every Connections panel uses: panel, notes, inputs, secret input, links, copy, busy button, form, Remove and Test. | already — split from connections.ts |
| `apps/web/src/connections-server.ts` | 222 | 1 | 9 | 3 | Connections page server panels: add a server, its setup block, and each role's access per project; serverNewPanel, serverPanel. | already — split from connections.ts |
| `apps/web/src/connections-shared.ts` | 48 | 9 | 4 | 4 | Shared Connections state: the api, page element, words and links, page state, connections by id and kind. | already — split from connections.ts |
| `apps/web/src/connections-telegram.ts` | 166 | 1 | 7 | 3 | Telegram on the Connections page: the hero above the list and the three-step bot pairing panel. | already — split from connections.ts |
| `apps/web/src/connections.ts` | 73 | 1 | 15 | 4 | Connections page entry: loads list, setup state, team, projects and Telegram, the failure screen, start and GitHub app return. | already — into connections-shared, -list, -panel-parts, -claude, -github, -server, -key, -telegram .ts |
| `apps/web/src/conversations.ts` | 87 | 1 | 12 | 4 | A project's Conversations: About the project, then per task, with chips and New conversation, from GET /api/chats. | no — small |
| `apps/web/src/design-card-view.ts` | 126 | 2 | 0 | 1 | Pure design-and-plan card: renders, per-change Yes or No, plan as answered, Send state; exports designCardFrom. | no — small |
| `apps/web/src/design-card.ts` | 292 | 1 | 4 | 2 | Draws the design-and-plan card body and the design's full view in a sandboxed frame; exports designCardBody, openDesignFull. | no — one card and its full view, under 500 lines |
| `apps/web/src/follow.ts` | 72 | 3 | 1 | 2 | Keeps a chat thread pinned to the newest line unless the owner scrolls up; exports followThread. | no — small |
| `apps/web/src/gallery.ts` | 271 | 1 | 3 | 2 | Component gallery page: design system v1 colours, type, hand, pills, rows, faces and cards on one page. | no — small |
| `apps/web/src/github-app.ts` | 82 | 2 | 2 | 2 | One-click Connect GitHub via an app manifest, shared by Setup and Connections; exports startApp, finishApp. | no — small |
| `apps/web/src/guest-line.ts` | 55 | 1 | 3 | 2 | A guest Weemuu's answer in a thread: its face and role line, plus the offered ask-the-host button. | no — small |
| `apps/web/src/hire-meet-view.ts` | 83 | 4 | 1 | 2 |  |  |
| `apps/web/src/hire-meet.ts` | 354 | 1 | 7 | 3 |  |  |
| `apps/web/src/hire-steps.ts` | 87 | 2 | 2 | 2 |  |  |
| `apps/web/src/hire-try-view.ts` | 40 | 1 | 1 | 1 | Try them first's shape guard and words: Try <name> first, <name> is on it…, calm error lines. | no — small |
| `apps/web/src/hire-try.ts` | 124 | 1 | 4 | 2 | Try <name> first inside Meet: the brief, a calm working line, the answer folded after four lines, one verdict line, Try again. | no — one part |
| `apps/web/src/hire.ts` | 768 | 1 | 18 | 4 | Who's next? page: the suggestion as hero, roles swapping it in place, Meet's form, Hire; hires not live yet with Take live. | yes — hire.ts (Who's next, Meet) and hire-trial.ts (trial run, report, Go live form) once H2 lands |
| `apps/web/src/hosting-picker.ts` | 54 | 1 | 4 | 2 | The Hosting line under each codebase on the project page, its DNS records still to add, and Connect to Amplify. | no — under 500 lines |
| `apps/web/src/hosting-view.ts` | 76 | 1 | 0 | 1 | Hosting's shapes and words, pure: the Amplify app, branch, address and domains, or what to do next. | no — under 500 lines |
| `apps/web/src/knows-view.ts` | 83 | 1 | 0 | 1 | The knows answer's guard and the five rows' words (none yet, counts). | no — small, one job |
| `apps/web/src/knows.ts` | 91 | 2 | 3 | 2 | The five rows that open on tap, for Hired and a Weemuu's page; reads /knows. | no — small, one job |
| `apps/web/src/lessons-view.ts` | 87 | 1 | 0 | 1 | Pure words of the Lessons page from GET /api/lessons; exports lessonsView, stageWord. | no — small |
| `apps/web/src/lessons.ts` | 220 | 1 | 8 | 3 | Lessons page: lessons in use of 25, a retro's proposed lesson to add, change or reject, and retire. | no — small |
| `apps/web/src/library-fonts.ts` | 110 | 1 | 1 | 1 |  |  |
| `apps/web/src/library-page.ts` | 640 | 2 | 16 | 4 | Draws a design library for a brand or project: head, scope, tabs, overview, section grids, creatures hero, picked panel, Present, empty slide. | no — one page, under 600 lines |
| `apps/web/src/library-preview.ts` | 416 | 1 | 6 | 3 | Draws a library item's preview per kind: swatch, ramp, logo, type, icon, voice and rules, space and motion, screen, generic components, Weemuu's live ones, creatures. | no — one drawing per kind |
| `apps/web/src/library-sound-worker.ts` | 11 | 0 | 1 | 1 | Makes a library sound's samples off the page's thread, so the 15 s tune never stalls the page. | no — small |
| `apps/web/src/library-sound.ts` | 115 | 4 | 3 | 3 | The library's Sound section: which clip an item names, its waveform bars, and Play (after a press; a new one stops the last). | no — small |
| `apps/web/src/library-try.ts` | 82 | 1 | 4 | 2 | Try a sentence in the library's Sound panel: type a reply with tags, pick who says it, Play through the library's player. | no — small |
| `apps/web/src/library-view.ts` | 769 | 4 | 2 | 3 | Pure words and order of the design library: tabs, chips, cards, overview, panel, empty states, contrast, Download all's zip. | no — one page's pure model; the zip writer could move out if it grows |
| `apps/web/src/library.ts` | 54 | 1 | 10 | 4 | Brand design library page entry: reads the brand's library, hands it to library-page.ts, and puts Present in the header. | no — small |
| `apps/web/src/live-reply.ts` | 220 | 2 | 7 | 3 | Streams a Weemuu's reply into the thread as it is written, with the live working line; exports liveReply. | no — small |
| `apps/web/src/local-agents.ts` | 95 | 2 | 4 | 3 | Let Weemuus use this server: the switch, the warning before it turns on, Turn off; PATCH /api/servers/:id {agentsMayUse}. Used by servers.ts and connections-server.ts. | no — one small part |
| `apps/web/src/madeof-view.ts` | 54 | 1 | 2 | 2 |  |  |
| `apps/web/src/main.ts` | 313 | 1 | 20 | 5 | Home page: sign-in, then All projects with the project tabs on top. | no — small |
| `apps/web/src/map-servers.ts` | 222 | 1 | 13 | 4 | Map my servers page: name main projects, read servers, shape the Tech Lead's proposal on the shared board with why each is there, create them. | no — small |
| `apps/web/src/members-view.ts` | 153 | 1 | 0 | 1 | Members shapes and words: page guard, methods line, row actions, invite line, refusals. | no — pure |
| `apps/web/src/members.ts` | 240 | 1 | 8 | 3 | Members page: invite panel, members with role select and Remove, open invites with Copy link and Cancel, owner link-up. | no — one page |
| `apps/web/src/name-links.ts` | 156 | 3 | 3 | 3 | Turns names like PHO-12 and servers in any shown line into record links; loadNameKeys, nameLinks, messageLinks. | no — small |
| `apps/web/src/needs-view.ts` | 33 | 1 | 2 | 2 | Needs you over items: GET /api/items guard, the tab per kind, groups by the conversation an ask came from. | no — small, pure |
| `apps/web/src/new-project.ts` | 495 | 1 | 19 | 4 | New project onboarding in four hash steps: repos, servers, the owner's read-yes, progress with retry. | no — four short sectioned steps sharing hash state, just over 500 lines |
| `apps/web/src/now-panel.ts` | 176 | 2 | 4 | 3 | A chat's Now tab: the agent's live steps with raw output, Pause and Resume; exports nowPanel. | no — small |
| `apps/web/src/numbers-parts.ts` | 67 | 4 | 3 | 3 | Drawing the numbers: bars that rise with this week in ink, a number counting from before, the calm Quality held line. | no — one part |
| `apps/web/src/numbers-view.ts` | 348 | 4 | 0 | 2 | Company's numbers, pure: the overview's shape guard, the headline sentence, bars, the one card's words, day one. | no — one view |
| `apps/web/src/onboarding-view.ts` | 222 | 1 | 1 | 1 | Pure New project wizard model: repo limits, onboarding step ids and states, shape guards and words. | no — small |
| `apps/web/src/organise.ts` | 152 | 1 | 15 | 4 | Organise projects page: loads GET /api/organise, draws organiseView, keeps the draft and Undo, saves with one POST, shows refusals. | no — small, one job |
| `apps/web/src/owner-look-view.ts` | 25 | 1 | 0 | 1 | Pure words of Verify it yourself; exports lookLine, isLookView. | no — small |
| `apps/web/src/owner-look.ts` | 55 | 1 | 4 | 2 | Verify it yourself: built page pictures beside designs and Looks right, ticking Verify's shots check; exports ownerLook. | no — small |
| `apps/web/src/party-link.ts` | 34 | 2 | 5 | 3 | Where the party is offered: Needs you's notice (GET /api/party) and the task page's line (GET /api/party/:ref). | no — two small views over the same words |
| `apps/web/src/party.ts` | 1019 | 1 | 11 | 4 | The release party film: loads the task's party, draws the stage with real faces, a time-driven clock, sound, Skip, the end card. | no — one film on one clock; the scenes could part later |
| `apps/web/src/pipeline-drag.ts` | 105 | 1 | 0 | 1 |  |  |
| `apps/web/src/pipeline.ts` | 539 | 1 | 6 | 3 |  |  |
| `apps/web/src/project.ts` | 842 | 1 | 34 | 5 | Project spaces page: Designs shelf, Architecture with arrows and chips, Data and models, one view at a time. | no — under 500 lines, views already in spaces-views.ts |
| `apps/web/src/promo.ts` | 230 | 1 | 5 | 3 | Draws the commercial from the time alone: faces on cues, captions, chips, the ask, the drawn wordmark; its sound and a WAV for pnpm promo. | no — one page |
| `apps/web/src/question-view.ts` | 157 | 1 | 1 | 1 | Pure question card model from /api/questions: options, touches, chat; guards and isQuestionItem. | no — small |
| `apps/web/src/queue.ts` | 229 | 1 | 18 | 4 | Needs you page: GET /api/items in one request, hero or tabs and groups, each ask answered in place with the item card. | no — under 250 lines |
| `apps/web/src/record-lean-view.ts` | 301 | 2 | 3 | 2 | A task record's lean part: guard, asks split, Start/Go on/Push/Merge/Drop buttons, Reconnect GitHub words, state line. | no — pure view |
| `apps/web/src/record.ts` | 1000 | 1 | 38 | 5 | The record page, one per name (n.html?PHO-12): header with Discuss, stage strip, stage panels, waits, facts and design. | no — one render flow, parts already in stage-strip and cards |
| `apps/web/src/run-trail-view.ts` | 62 | 3 | 0 | 2 | Pure trail grouping: shape guard, Tool(argument) lines, runs of reads or shell commands folded, the newest open while live. | no — small, pure |
| `apps/web/src/run-trail.ts` | 41 | 2 | 4 | 3 | A run's trail on the page: open with a working dot while live, folded to its summary line after; Weemuu words in pencil. | no — small |
| `apps/web/src/servers.ts` | 641 | 1 | 20 | 5 | Servers page: a card per server with its last read-only check, one server's detail, worth fixing and fixes; the offer to check this server. | no — sectioned list and detail, just over 500 lines |
| `apps/web/src/session.ts` | 25 | 1 | 0 | 1 | Pure sign-in words and shape guard; exports sessionText, signInError, isSession. | no — small |
| `apps/web/src/setup-address.ts` | 164 | 1 | 5 | 3 | First run Address step: choose and check the public address; address, usePublicUrl. | already — split from setup.ts |
| `apps/web/src/setup-claim.ts` | 114 | 1 | 5 | 3 | First run before the owner is in: the no-code screen and claiming with the code; noCode, claim. | already — split from setup.ts |
| `apps/web/src/setup-claude.ts` | 311 | 1 | 7 | 3 | First run Claude step: install, browser sign-in with code, or the terminal way; claude, startSignIn. | already — split from setup.ts |
| `apps/web/src/setup-company.ts` | 166 | 2 | 3 | 2 | First run Company and goals step: the form, saving and the restart notice; company, companyView. | already — split from setup.ts |
| `apps/web/src/setup-flow-view.ts` | 225 | 6 | 3 | 3 | Onboarding's pure words and decisions: You's greeting, Claude's share bar, GitHub repo list, server parsing and scan rows, main projects for the map, Telegram lines. | no — one view per flow, tested |
| `apps/web/src/setup-github.ts` | 86 | 1 | 6 | 3 | First run optional GitHub step after Claude; githubStep. | already — split from setup.ts |
| `apps/web/src/setup-hires.ts` | 72 | 1 | 4 | 2 | First run First Weemuus step: cards to hire the first Weemuus; hires, weemuuCard. | already — split from setup.ts |
| `apps/web/src/setup-hub.ts` | 84 | 1 | 5 | 3 | First run hub: coming back mid-setup and the page once setup is done; hub. | already — split from setup.ts |
| `apps/web/src/setup-land.ts` | 238 | 1 | 10 | 4 | Onboarding's landing: Duuni's chat in the app nav around the map board (project-board.ts), Create, or what first. | already — the board moved to project-board.ts |
| `apps/web/src/setup-lead.ts` | 55 | 1 | 3 | 2 | Claude step's Duuni joining: GET then POST /api/setup/lead, the face, the words, Try again when he can't. | no — small |
| `apps/web/src/setup-name.ts` | 126 | 1 | 4 | 2 | Onboarding's Name your Weemuu (company from a name, this server's address) and Hello (creature, wordmark, 1.8 s, waits out the restart). | no — two short screens that hand over |
| `apps/web/src/setup-parts.ts` | 331 | 15 | 20 | 5 | First run shared parts: page chrome and steps list, h and other builders, api and ApiError, shared state, failure screens, render. | already — split from setup.ts |
| `apps/web/src/setup-servers.ts` | 290 | 1 | 6 | 3 | Onboarding's Servers: add hosts, show the key or root block, Scan (Test, survey), start Duuni's map, the scan rows preview. | no — one step |
| `apps/web/src/setup-shell.ts` | 110 | 9 | 3 | 4 | Onboarding's frame: stepScreen (Back, n of 5, dots, preview), centerScreen, faces, rows, ok line, fields, pen text that settles. | no — shared parts |
| `apps/web/src/setup-telegram.ts` | 126 | 1 | 6 | 3 | Onboarding's Telegram, phase 1: BotFather, the token, the pairing link with a poll, Open Weemuu; the phone preview. | no — one step |
| `apps/web/src/setup-you.ts` | 69 | 1 | 4 | 2 | Onboarding's You: name and what you do (/api/setup/profile), Skip or Continue, Duuni's pen preview as you type. | no — one step |
| `apps/web/src/setup.ts` | 18 | 1 | 8 | 3 | First run entry: imports the setup CSS and calls render from setup-parts.ts on load and hash change. | already — into setup-parts.ts and setup-claim, -hub, -address, -claude, -github, -company, -hires .ts |
| `apps/web/src/show-view.ts` | 273 | 1 | 2 | 2 | Pure Show slides from Weemuu's records, the one gap question, and the description's template sections, byline and status. | no — pure, tested |
| `apps/web/src/show.ts` | 434 | 1 | 19 | 4 | Show page: the project's description card (Write it again, polling), four tech-review slides, the open question, thumbnails and Present. | no — one page |
| `apps/web/src/spaces-views.ts` | 130 | 1 | 1 | 1 | Pure Architecture and Data and models views for project spaces; exports places, scanText, isScanResult. | no — small |
| `apps/web/src/stage-strip.ts` | 42 | 1 | 2 | 2 | Draws the record's stage strip as 44 px buttons; exports stageStrip. | no — small |
| `apps/web/src/status.ts` | 5 | 1 | 1 | 1 | Tiny status text helper; exports statusText. | no — small |
| `apps/web/src/task-page.ts` | 219 | 2 | 6 | 3 |  |  |
| `apps/web/src/task-work.ts` | 140 | 1 | 11 | 4 | A task's work on its record: its Weemuu's turns with folded trails, and the turn in flight live (run-trail, live-reply). | no — small |
| `apps/web/src/team.ts` | 338 | 1 | 18 | 4 | Team page: faces in four columns by way, the mix line, a row per Weemuu with Review, Who's next; day one is the suggestion. | no — small |
| `apps/web/src/telegram-view.ts` | 60 | 6 | 1 | 3 | Pure Telegram connection state, row and step words for Connections; exports telegramFrom, telegramRow. | no — small |
| `apps/web/src/tools-view.ts` | 159 | 1 | 0 | 1 | Pure Tools words: Programs (kit states, sizes, actions, who has it, disk) and Connections (tools per Weemuu); shape guards. | no — small |
| `apps/web/src/tools.ts` | 330 | 1 | 14 | 4 | Tools page: Programs (a row per kit, Install or Cancel, who has it, Remove) and Connections for weemuus (tools per Weemuu, add an MCP server). | no — small |
| `apps/web/src/trial-view.ts` | 484 | 3 | 0 | 2 |  |  |
| `apps/web/src/voice-picker.ts` | 82 | 3 | 3 | 3 | Voice row for hiring and a Weemuu's page: its own voice and those near it, each saying its name. | no — small |
| `apps/web/src/voice.ts` | 61 | 1 | 1 | 1 | Mic button using browser speech recognition for the composer; exports voiceButton. | no — small |
| `apps/web/src/weemuu.ts` | 768 | 1 | 22 | 5 | A Weemuu's profile page: face editor, personality, hand sliders, memory, model, freedom, tools and budget. | no — sections are small part functions in one page, just over 500 lines |
| `apps/web/src/work-new.ts` | 29 | 1 | 0 | 1 | New task on Work: the projects and Weemuus GET /api/work offers, and a refusal in words. | no — pure, small |
| `apps/web/src/work.ts` | 381 | 1 | 18 | 4 | Work page: Active and Finished tabs, rows grouped by Waiting for you, Working, Next, Stopped. | no — small |
| `apps/web/team.html` | 14 | 0 | 1 | 1 | Team page entry; loads team.ts. | no — HTML entry, a title and one script tag |
| `apps/web/tools.html` | 14 | 0 | 1 | 1 | Tools page entry; loads tools.ts. | no — HTML entry, a title and one script tag |
| `apps/web/weemuu.html` | 14 | 0 | 1 | 1 | A Weemuu's own profile page entry; loads weemuu.ts. | no — HTML entry, a title and one script tag |
| `apps/web/work.html` | 15 | 0 | 1 | 1 | Work page entry (Active and Finished tabs); loads work.ts. | no — HTML entry, a title and one script tag |
<!-- map:end -->

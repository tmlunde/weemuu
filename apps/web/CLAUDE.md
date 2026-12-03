# web map (vanilla TS + CSS, Vite; no framework)
A page is `<page>.html` → `src/<page>.ts` (fetch, DOM, events) + `src/<page>-view.ts` (pure: shapes, text, decisions; unit-tested in `-view.test.ts`) + `src/<page>.css` + `e2e/<page>.e2e.ts`.
New page: add the html, and its entry to `rollupOptions.input` in `vite.config.ts`.

Exceptions to the rule:
- `n.html` (a record, PHO-12) → `src/record.ts` · old page addresses (chats, tasks, queue-item, map…) are redirected by crew-server (`apps/crew-server/src/web.ts` `pageRedirect`), not by a page
- `chat.html` → `src/chat.ts` (one page for every thread: pane, thread, ⌘K, rail; attachments (paperclip, paste, drop, chips, a message's files) in `attach.ts` + `attach-view.ts`; a coffee chat's faces, Keep it? and fading words come from `chat-view.ts`) + `chat-view.ts` (pure) + `chats-parts.ts` (thread rows) + `chat.css`; `conversations.html` → `src/conversations.ts` (a project's threads)
- `project.html` → `src/project.ts` (project spaces: designs, architecture)
- `index.html` (home) → `src/main.ts`, `src/home-view.ts`, `src/all-view.ts`, `src/coffee-view.ts` (the coffee machine's date line and cards), `src/home.css`, `src/all.css`; `coffee.html` (What they may bring up) → `src/coffee.ts` + `coffee-settings-view.ts` + `coffee.css`; `coffee-room.html` (the coffee room) → `src/coffee-room.ts` + `coffee-room-view.ts` + `coffee-room.css` (mugs: @workforce/ui mug(); faces' lookAt and sip)
- `connections.html` → `src/connections.ts` (load) + `connections-{shared,list,panel-parts}.ts` and one file per kind (`-claude`, `-github`, `-server`, `-key`, `-telegram`); `connections-api.ts` (API client), `github-app.ts`
- `setup.html` → `src/setup.ts` + `setup-parts.ts` (two roots, render) + `setup-shell.ts` (onboarding's split frame, rows, pen) and one file per screen: onboarding (`setup-claim` (Create your Weemuu), `-name` (Name, Hello), `-you`, `-claude` + `-lead` (Duuni joins), `-github`, `-servers`, `-telegram`, `-land` (Duuni's chat, the map's drag and drop)) and Setup's own pages (`-hub`, `-address`, `-company`, `-hires`); views `setup-view.ts` (steps, screens) and `setup-flow-view.ts`; the map's board is `project-board.ts` + `project-board.css` (shared with `map-servers.ts`), its model in `map-servers-view.ts`; styles `onboarding.css`; e2e fakes `e2e/onboarding-fixtures.ts`
- `hire.html` (Who's next?, and Hired: "<name> joined", H3) → `src/hire.ts` + `hire-view.ts`; Meet <name> (the drafted profile, sample reply, change one thing) is `src/hire-meet.ts` + `hire-meet-view.ts`, opened in place, with Try <name> first (H4: the brief, the answer, one verdict line) in `src/hire-try.ts` + `hire-try-view.ts`; its `wn-*` styles in `hire.css` are shared with `team.html` (Team's day one), so `team.ts` imports `hire.css` before `team.css`
- What a Weemuu always knows (Hired and `weemuu.html`'s rows): `src/knows.ts` + `knows-view.ts` + `knows.css` · `weemuu.html` → `src/weemuu.ts` (hero, then quiet rows that open in place) + `weemuu-view.ts`
- `company.html` → `src/company.ts` (Company, simple: one answer, six bars, Quality held or one noticed card, quiet rows; `#culture` and `#week` one tap deeper) + `numbers-view.ts` (pure: shapes, words) + `numbers-parts.ts` (bars that rise, the count, Quality held; also weemuu.ts) + `company-culture.ts` (the culture map and picker) + `company-week.ts` (Your week, your hours, the Monday switch) + `company-view.ts` (the culture's words); owner only. A Weemuu's numbers are a fold on `weemuu.html` (`weemuu.ts` numbersPart, styles from `company.css`)
- `work.html` → `src/work.ts` (tabs Pipeline, List, Finished) + `work-view.ts`; the Pipeline (docs/plans/process.md W3: six step columns from 1280 px, step tabs below) is `src/pipeline.ts` + `pipeline-view.ts` (pure; also the record's step strip, holder line, parts and links in `record.ts`) + `pipeline.css`
- `library.html` → `src/library.ts` + `src/library-page.ts` · `show.html` → `src/show.ts` · `queue.html` (Needs you) → `src/queue.ts` (uses `src/queue-view.ts`, `needs-view.ts`)
- Made of's Where it runs is `project.html?…#runs` (words in `map-view.ts`; a site from git, the owner's note and the keeper's explanation in `arch-note-view.ts`) · `servers.html` uses `src/servers.css`, `src/connections.css`, as Where it runs does; This server's "Let Weemuus use this server" switch is `src/local-agents.ts` (servers.ts and connections-server.ts) · `gallery.html` → design system v1 on one page
- e2e shared fakes: `e2e/*-fixtures.ts`, helpers `e2e/checks.ts`, axe checks `e2e/a11y.e2e.ts`

Shared modules (`src/`):
- `nav.ts` + `nav-view.ts` (app bar, ⌘K palette via `palette.ts`) · `shell-parts.ts` (empty state, tab row, keys line, toast) · `work-parts.ts` (`h()` element builder)
- Every ask (Needs you, the thread): `item-card.ts` + `item-card-view.ts` (one card, POST /api/items/:id/answer|undo); `needs-view.ts` (Needs you's groups). Older cards still used: `design-card*`, `prepare-card.ts`
- Who keeps what (docs/plans/keepers.md): `keeps-picker.ts` (whoKeeps on the library and Made of, givePart on `weemuu.html`) + `keeps-view.ts` (pure) + `keeps.css`
- `answer-form.ts` (approve or open) · `rich-text.ts`, `name-links.ts`, `mention-list.ts`, `names-composer.ts` (PHO-12 links) · `status-line.ts`, `stage-strip.ts`
- `session.ts` (sign-in state) · `history.ts` (URL state) · `live-view.ts`, `live-reply.ts` (streamed replies)
- Faces: the saved ones come with the nav's shell and are cached (`nav.ts`); a page that draws faces awaits `nav.ready()` first, and a hire saves the face it was shown (`hire-view.ts` drawnFace).
- Components and tokens come from `@workforce/ui` (`packages/ui/src/`), never re-styled per page; faces are its WebGL creatures, and the only Weemuu anyone sees is `face()`/`avatar()`: no flat drawing of one.

Conventions:
- Server text goes in with `textContent`/`h()`, never `innerHTML` (the few uses are constant SVG). `src/bundle.test.ts` checks no secret reaches the bundle.
- Every response is checked against its shape (`isX()` guards in the view file) before use; types mirror crew-server's, not imported from it.
- Each page imports its own CSS, and CSS is shared: `src/base.css` (+ `setup-steps.css`, `first-run.css`, `setup-done.css`, imported together in that order) is the base for most pages; the `project-*.css` pieces and `queue.css` are used by chat too. A split CSS file's pieces are imported in their old order: keep it, the cascade depends on it. Grep a class across `src/*.css` before changing it.
- Light theme by default; 48 px touch targets; phone first (e2e runs phone, touch, desktop).
- `/api` is proxied to crew-server in dev (`vite.config.ts`, CREW_PORT); e2e never needs a server.

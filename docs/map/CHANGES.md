# Where to change what

Pick the kind of change, do its steps in order, run its check. `tests/recipes.test.ts` fails when an easy-to-miss step is skipped, and its message names what to add. A change that spans kinds (a new screen with data) does each recipe in this file's order: Data → Backend → API → Front end → Design.

Worked example through every layer, a Weemuu's tools (part 8): `apps/crew-server/migrations/097_lean_rules.sql` (tables) → `apps/crew-server/src/lean/tools.ts` (service) → `apps/crew-server/src/wire/lean.ts` (built) → `apps/crew-server/src/lean/tool-routes.ts` (GET /api/tools) → `apps/crew-server/src/lean/tool-routes.db.test.ts` → `apps/web/src/tools-view.ts` (shape guard) → `apps/web/src/tools.ts` (page) → `apps/web/e2e/tools.e2e.ts`.

## Design (look, colours, type, components)
1. A colour, size or font: `packages/ui/src/tokens.ts`, then `pnpm --filter @workforce/ui tokens` writes `packages/ui/src/tokens.css` (a test keeps them in sync; text pairs stay 4.5:1).
2. A shared component (button, pill, avatar): `packages/ui/src/components.ts` and `packages/ui/src/styles.css`. Faces are the WebGL creatures in `packages/ui/src/creature`; never replace them.
3. One page's look: its CSS in `apps/web/src`, using `var(--…)`. Shared base rules: `apps/web/src/base.css`. Grep a class across `apps/web/src/*.css` first: CSS is shared.
4. Check: `pnpm a11y` (axe and layout at phone, touch, desktop), and look at the page.

Guard: no hex colours in page CSS (`apps/web/src/*.css`).

## Front end (a page or part of one)
1. Shapes, words and decisions: `apps/web/src/<page>-view.ts` (pure, no DOM) with its `-view.test.ts`. Every response is checked by an `isX()` guard here before use.
2. Drawing and events: `apps/web/src/<page>.ts`, text through `h()` from `apps/web/src/work-parts.ts` or `textContent`, never `innerHTML`.
3. A new page: `apps/web/<page>.html` and its entry in `apps/web/vite.config.ts`; mount the nav with `mountNav()` from `apps/web/src/nav.ts`.
4. The e2e: `apps/web/e2e/<page>.e2e.ts`, with the API faked by `page.route("**/api/**")` (fixtures in `apps/web/e2e/*-fixtures.ts`). Shape the fakes like live data, including empty and failed answers.
5. Check: `pnpm vt apps/web`, then the one e2e: `pnpm --filter @workforce/web exec playwright test e2e/<page>.e2e.ts --project=desktop`.

Guards: every html is a build entry; every `-view.ts` has a test.

## Backend (a service: logic and SQL)
1. The logic: `apps/crew-server/src/lean/<part>.ts` exporting `createX(deps)`; failures throw `XError` with a `code`.
2. Build it in `apps/crew-server/src/wire/lean.ts`, after the services it needs, and hand it to the routes that call it.
3. Test: `*.test.ts` for pure parts, `*.db.test.ts` with `freshSchema()` from `apps/crew-server/src/db/testdb.ts` for SQL. Tests can't reach the internet.
4. Check: `pnpm vt apps/crew-server/src/lean`, then `pnpm check:fast`.

Guard: every exported `create*` is used outside its file.

## API (a route)
1. The route: `apps/crew-server/src/lean/<part>-routes.ts`, a `PlainRoute` inside `handled()`; return `NEXT` to fall through. Writes from the browser check the origin; bodies go through `readJson`/`objectBody` from `apps/crew-server/src/http-core.ts` with a size cap; map `XError` codes in an `X_ERROR_STATUS` table there. Error text never reaches the browser.
2. A new handler: push it in `apps/crew-server/src/wire/lean.ts`; its place in the list is its match order. It is the owner's only until `apps/crew-server/src/lean/who-may.ts` names it for a member or admin (and `apps/crew-server/src/lean/who-may.test.ts` lists it).
3. Test it through `createApp` and `listen()` from `apps/crew-server/src/test-helpers.ts` in `apps/crew-server/src/lean/<part>-routes.db.test.ts`.
4. The browser side mirrors the shape (types are not shared): change the `isX()` guard in the page's `-view.ts` and the e2e fixtures in the same PR.
5. Check: `pnpm vt` on both tests, then `pnpm smoke` before review.

Guard: every route path a `routes.ts` names is called by a server test.

## Data (a table or column)
1. A new file in `apps/crew-server/migrations`, `NNN_snake_case.sql` with the next free number. Never edit an applied one; `apps/crew-server/src/db/migrate.ts` runs them in name order at start.
2. The service that reads and writes it, in `apps/crew-server/src/lean`, with a `*.db.test.ts`; lean tables live in the lean schema (088 on, `apps/crew-server/src/runs/schema.ts`).
3. Check: `pnpm vt apps/crew-server/src/lean`. Two sessions may take the same number, so recheck it after rebasing.

Guard: migration numbers are unique and follow each other.

## Agent tool
1. Its name, and which runs get it, in `packages/agent-tools/src/names.ts` (the only place tool names are written).
2. Its definition (description, input schema) in `packages/agent-tools/src/mcp.ts`.
3. Its handler: a task run's tools in `apps/crew-server/src/lean/task-tools.ts` (`POST /api/agent/tools/<name>`, the run's own token), `ask_agent` in `apps/crew-server/src/lean/chat-routes.ts`, `ssh` in `apps/crew-server/src/broker/routes.ts`. A tool a Weemuu is given on Tools goes in `LEAN_GRANTABLE_TOOLS`.
4. Check: `pnpm vt packages/agent-tools apps/crew-server/src/lean`, then `pnpm safety`.
5. `pnpm docs:reference` rewrites the docs' Agent tools page from it (`tests/docs.test.ts` fails until you do).

Who gets a tool is a safety rule: the owner's yes before merge. Guards: `packages/agent-tools/src/names.test.ts` and `tests/repo.test.ts`.

## Safety rule (approval gate, watchdog, access, sign-in, the runner, the broker, agent tools)
1. Change the rule where it lives (the gate `apps/crew-server/src/lean/gate.ts`, the watchdog `apps/crew-server/src/lean/watchdog.ts`, project access `apps/crew-server/src/lean/access.ts`, who may reach a route `apps/crew-server/src/lean/who-may.ts`, the runner `apps/crew-server/src/runs`, the SSH broker `apps/crew-server/src/broker`, the sandbox `apps/crew-server/src/hire/runconfig.ts`), in a small diff with nothing else in it.
2. Test first: the failing test, then the change. Each rule's tests are listed in `scripts/lib/safety.ts`; a new test file in a rule's folder must be added there.
3. Check: `pnpm safety` on an isolated stack (never against the owner's live one), and commit with a `safety:` subject.
4. The owner's yes before merge.

Guard: every file in a rule's folder is reached by that rule's tests.

## Docs (docs.weemuu.com, `apps/docs`)
Plan and rules: `docs/plans/docs-site.md`. Every page is one kind (tutorial in `start/`, how-to, why, reference) and describes the current release as it behaves, not plans.
1. A change users can see: `pnpm docs:stale` lists the pages whose `covers:` names a file you changed. Read each, fix it in the same pull request, and set `verified:` to the release you clicked it through on.
2. Something new users can do: a how-to page in `apps/docs/pages/how-to/`, with front matter as in its neighbours (`scripts/lib/docs.ts` checks it). Words and buttons exactly as the app shows them, in bold.
3. Code-made reference (agent tools, settings, commands): never by hand; `pnpm docs:reference`.
4. Screenshots: `pnpm docs:shots` (Playwright on faked data, `apps/docs/shots`).
5. Check: `pnpm vt tests/docs.test.ts`, then `pnpm docs` and look at the page.

Guard: `tests/docs.test.ts` (front matter, covers that exist, links, nothing private, a current reference). The docs are public: no real server names, addresses, emails or people.

## Any change, at the end
`pnpm docs:stale` (the docs pages your change touches), `pnpm map` (refreshes `docs/map`; fill the What and Split cells of new files), update the folder's CLAUDE.md if you moved code, then `pnpm check`.

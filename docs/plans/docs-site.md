# docs.weemuu.com

Docs for people who use Weemuu, and for the AI agents that help them. They are easy to keep current because they change in the same pull request as the code. The approved design has five boards: four kinds of page, how the docs stay true, home, how-to page and reference page.

## Decision: the docs live in this repo, under `apps/docs`
Why:
1. **The same PR changes code and docs.** That is what keeps the docs true. Each page lists the code it describes (`covers:`), and a check compares a PR's changed files with those lists. A separate docs repo would mean cross-repo syncing and two PRs per change.
2. **Reference pages are built from source.** The tool reference comes from `TOOLS` (`packages/agent-tools/src/mcp.ts`) and the lists in `names.ts`, settings from `.env.example`, and commands from `package.json`. Here that is an import.
3. **Docs match the version.** The `pnpm release` tarball can carry the docs for that release, so a Weemuu, or the version picker, reads the docs for the version it runs.
4. **The design comes for free.** The tokens in `packages/ui/src/tokens.css` and the Atkinson `@fontsource` fonts in `packages/ui` are workspace imports.
5. **The repo is public.** Every page gets "Edit on GitHub" (the page's file here) and "Something wrong? Tell us" (a new issue here).

- **CI minutes.** The docs checks run inside `pnpm test` (`tests/docs.test.ts`), so `ci.yml` doesn't change. They add seconds, not a job.
- **A public repo.** Pages name no real servers, addresses, customers or people. `tests/docs.test.ts` refuses generic leaks in `apps/docs`: IP addresses, email addresses and home-folder paths (`/Users/…`, `/home/…`). Examples use `example.com`, `team.example.com` and made-up server names.

**No framework: a small builder of our own** (`scripts/docs.ts`, `scripts/lib/docs.ts`, `scripts/lib/docs-render.ts`, a few hundred lines). Built on two pinned packages, `markdown-it` and `yaml`. VitePress 1 pulls in Vite 5 beside our Vite 8, and Starlight brings Astro's dozens of packages, all of which `pnpm audit` would have to pass. Ours renders the four kinds, the home page, search (`search.json` plus `apps/docs/theme/docs.js`), the `.md` copies and `llms.txt` in one pass, in the Weemuu look, and an agent can read all of it in one go.

## Steps (one branch `feat/docs-site`, one draft PR, commit per step after `pnpm check:fast`)

**1. The site runs locally.** `apps/docs` (pages, theme, public files; no package of its own).
- `scripts/docs.ts`: sidebar by kind, from the pages' front matter.
- A theme that imports `@workforce/ui` tokens.css and fonts. Light, Spruce, yellow only for the Start button.
- Folders `pages/start/`, `pages/how-to/`, `pages/reference/`, `pages/why/` and `pages/index.md` (the home page).
- Root scripts: `pnpm docs` (dev server) and `pnpm docs:build`.
- Check: the home page and an empty page of each kind open at desktop and phone width.

**2. Front matter as a contract.** `scripts/lib/docs.ts`:
- Parses every page, with `yaml`, which the repo already has.
- Requires `title`, `kind` (`tutorial|how-to|reference|why`), `summary` and `covers` (paths that exist), plus `verified` (a release) on tutorials and how-tos. `keeper` is optional.
- The folder must match `kind`.
- Internal links must resolve. The leak patterns above are refused.
- `tests/docs.test.ts` runs this, so `pnpm test` (and CI) refuses a broken page.

**3. Generated reference.** `scripts/docs-reference.ts` (`pnpm docs:reference`) writes:
- `reference/agent-tools.md` (one section per tool) and `public/reference/agent-tools.json` from `TOOLS` and `names.ts`: the fields, limits, where each tool is offered and whether it is plan-safe.
- `settings.md` from the comments in `.env.example`.
- `commands.md` from root `package.json` and `scripts/`.
- `tests/docs.test.ts` fails when the generated files differ from a fresh run, so a tool change can't ship stale reference pages.
- Not in v1: the HTTP API. Routes are written as code (`path === …` in `lean/*-routes.ts`), not declared, so they can't be generated cleanly yet.

**4. Document how it works now: what users can see.**

Rules:
- Pages describe the current release as it behaves when you click through it, not plans. Nothing from `docs/plans/` or an open PR goes in until it ships. A page that would need "soon" is not written yet.
- Every user-facing screen has a page. Words, buttons and order are copied from the running app. `verified:` names the release it was clicked on (0.2.0-rc.46 at the start).
- First, an inventory: walk every menu item, card kind and button in the release, on a local stack with live-shaped data. The inventory is a table in this plan (screen → what a user can do there → page). It is the list of pages, and it shows what is missing.
- Screenshots come from Playwright (`pnpm docs:shots`: `apps/web/playwright.docs.config.ts` runs `apps/docs/shots/*.shots.ts` against the built web app with every API answer faked from `apps/web/e2e` fixtures), never drawn, and only of made-up data. PNGs land in `apps/docs/public/shots/`, `-phone` where the phone layout differs.
- User pages come first. The agent-tool, settings and command reference sits in a "For builders" section and is not on the home page's first screen.

Inventory of rc.46 (walked through the code of every screen, 3 Dec), and the page for each:

| In the app | What a user can do there | Page |
|---|---|---|
| First run (`setup`) | Create the Weemuu, connect Claude, meet Duuni, hire a designer, skip GitHub | Tutorial: `start/first-hour` |
| Projects › New project, Made of | Connect GitHub, make a project, let the team read it, ask about it | Tutorial: `start/first-project` |
| Needs you | Answer plan, question, proposal, Ship, result, Allow, program and lesson cards; Undo | How-to: `answer-needs-you` · Reference: `needs-you-cards` |
| Chat | Start a thread, bring in a Weemuu or project, attach files, set the mode | How-to: `chat` |
| Work | Make or start a task, read the pipeline and a task's page, move it or its parts | How-to: `new-task`, `follow-a-task`, `move-a-task` |
| Team, Who's next?, a Weemuu's page | Hire, meet first; mode, model, skills, thinking, personality, notes, face; sandbox; let go | How-to: `hire`, `weemuu-settings`, `sandbox` · Reference: `roles`, `modes` |
| Tools | Install a program, switch tools per Weemuu, add an MCP server | How-to: `tools` |
| Lessons | Accept a proposed lesson, write one, retire one | How-to: `lessons` |
| Members | Invite by link or email, change role, remove, cancel an invite | How-to: `members` · Reference: `who-may` |
| Company | Culture styles, the numbers, hours, Monday message | How-to: `culture` |
| A project's Access | Off / Read / Work / Ship | How-to: `access-levels` |
| New project, Organise | Make a project from repos; move repos, rename, nest, save | How-to: `new-project`, `organise` |
| Design library, Show | Copy, approve drafts, ask for changes; four slides, who is on it | How-to: `design-library`, `show` |
| Connections | GitHub app and repos; add a server, who can use it, This server | How-to: `connect-github`, `connect-server` |
| Servers, Map my servers | Check now or on a schedule, needs a look, plan a fix; map servers to projects | How-to: `servers`, `map-servers` |

- Why pages: `your-yes`, `brief-to-ship`, `not-in-a-box`, `never`.
- Reference: `glossary` (hand-written); `agent-tools`, `settings`, `commands` (generated, "For builders").
- Found while writing, for the product (not documented as promises): a server's **No access** still lets every Weemuu run the read-only checks; the Ship card sits under the Permissions tab; the Stuck tab never fills; on a phone the chat's ask card runs past the screen edge.

**5. Kept true.**
- `pnpm docs:stale` matches the files changed against origin/main with each page's `covers:` and lists the pages to look at.
- `check:fast` prints its list.
- `docs/map/CHANGES.md` gains a "Docs" recipe. The Agent tool recipe gains "run `pnpm docs:reference`", and `tests/recipes.test.ts` guards it.

**6. For AI readers.** The build (`scripts/docs.ts`) also writes:
- `llms.txt`: one line per page, grouped by kind.
- `llms-full.txt`.
- A `.md` copy beside each page, and the reference JSON.
- "Copy page as Markdown" on each page.

**7. Published at docs.weemuu.com.** The owner says yes before any server step.
- `pnpm docs:build` output goes into the `pnpm release` tarball and to the web server that serves weemuu.com, as its own site with https.
- New docs go live with each release, after the owner's merge yes.

**Later, each with its own owner yes (not this PR):**
- A Weemuu keeps the docs, through keeps (`docs/plans/keepers.md`).
- The install serves its own docs, so Weemuus read the docs for their version.
- "Learn more" links from app pages.
- HTTP API reference once routes are declared.

## Critical files
- New: `apps/docs/**`, `scripts/docs.ts`, `scripts/docs-reference.ts`, `scripts/docs-stale.ts`, `scripts/lib/docs.ts`, `scripts/lib/docs-render.ts`, `tests/docs.test.ts`, `apps/web/playwright.docs.config.ts`, `apps/web/e2e/docs.e2e.ts`.
- Changed: root `package.json` (scripts), `pnpm-lock.yaml`, `docs/map/CHANGES.md`, `tests/recipes.test.ts`, `scripts/release.ts` (bundle the built docs), `README.md` (one line).
- Reused: `TOOLS` and `ToolDef` (`packages/agent-tools/src/mcp.ts`), the tool lists (`names.ts`), `packages/ui/src/tokens.css`, the `@fontsource-variable` fonts in `packages/ui`, `apps/web` Playwright setup and e2e fixtures, `.env.example`.

## Verification
- `pnpm check` (typecheck, lint, test with `tests/docs.test.ts`, audit, secrets, a11y), plus `pnpm smoke` because scripts change.
- `pnpm docs:build`, then open it locally:
  - home, one page of each kind, phone and desktop
  - search finds "sandbox"
  - `/llms.txt` lists every page
  - `/how-to/access-levels.md` is plain Markdown
- Break it on purpose:
  - Edit a tool's description in `mcp.ts`: `pnpm test` fails until `pnpm docs:reference` runs.
  - Touch `lean/connections.ts`: `pnpm docs:stale` names "Connect a server".
  - Put an IP address in a page: `pnpm test` fails.
- `pnpm a11y` also serves the built docs and runs `apps/web/e2e/docs.e2e.ts`: axe (WCAG 2.2 AA), no sideways scroll, hit areas for the site's own controls (links in running text are exempt, WCAG 2.5.8), search, and every `.md` in `llms.txt`.
- Screenshots of every page in the PR description. The owner then reads the site locally, or on docs.weemuu.com after the server step.

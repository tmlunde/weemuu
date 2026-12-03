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

**Framework: VitePress, pinned.** It is built on Vite, which the repo already uses, so it brings fewer new dependencies past `pnpm audit` (which fails on moderate). It has local search built in, and Markdown with front matter is its native format. `llms.txt` and the `.md` copies come from our own small script, not a plugin. Fallback if VitePress fails the audit at install: Astro Starlight.

## Steps (one branch `feat/docs-site`, one draft PR, commit per step after `pnpm check:fast`)

**1. The site runs locally.** `apps/docs`, package `@workforce/docs`.
- `apps/docs/.vitepress/config.ts`: nav and sidebar by folder.
- A theme that imports `@workforce/ui` tokens.css and fonts. Light, Spruce, yellow only for the Start button.
- Folders `src/start/`, `src/how-to/`, `src/reference/`, `src/why/` and `index.md` (the home page).
- Root scripts: `pnpm docs` (dev server) and `pnpm docs:build`.
- Check: the home page and an empty page of each kind open at desktop and phone width.

**2. Front matter as a contract.** `scripts/lib/docs.ts`:
- Parses every page, with `yaml`, which the repo already has.
- Requires `title`, `kind` (`tutorial|how-to|reference|why`), `summary` and `covers` (paths that exist), plus `verified` (a release) on tutorials and how-tos. `keeper` is optional.
- The folder must match `kind`.
- Internal links must resolve. The leak patterns above are refused.
- `tests/docs.test.ts` runs this, so `pnpm test` (and CI) refuses a broken page.

**3. Generated reference.** `scripts/docs-reference.ts` (`pnpm docs:reference`) writes:
- `src/reference/agent-tools/<name>.md` and `agent-tools.json` from `TOOLS` and `names.ts`. Each page gives the parameters, limits, which runs have the tool and whether it is plan-safe.
- `settings.md` from the comments in `.env.example`.
- `commands.md` from root `package.json` and `scripts/`.
- `tests/docs.test.ts` fails when the generated files differ from a fresh run, so a tool change can't ship stale reference pages.
- Not in v1: the HTTP API. Routes are written as code (`path === …` in `lean/*-routes.ts`), not declared, so they can't be generated cleanly yet.

**4. Document how it works now: what users can see.**

Rules:
- Pages describe the current release as it behaves when you click through it, not plans. Nothing from `docs/plans/` or an open PR goes in until it ships. A page that would need "soon" is not written yet.
- Every user-facing screen has a page. Words, buttons and order are copied from the running app. `verified:` names the release it was clicked on (0.2.0-rc.46 at the start).
- First, an inventory: walk every menu item, card kind and button in the release, on a local stack with live-shaped data. The inventory is a table in this plan (screen → what a user can do there → page). It is the list of pages, and it shows what is missing.
- Screenshots come from Playwright (`apps/docs/e2e/shots.ts`, reusing `apps/web`'s setup and fixtures), never drawn, and only of made-up data.
- User pages come first. The agent-tool, settings and command reference sits in a "For builders" section and is not on the home page's first screen.

Pages, by what the menu shows (`apps/web/src/nav-view.ts`):

| In the app | Page kind: title |
|---|---|
| First run (`setup`) | Tutorial: Your first hour: install, sign in, meet the team, a first task |
| Needs you | How-to: Answer what's waiting (plan, question, Ship, tool, Allow cards) · Reference: every Needs you card |
| Chat | How-to: Talk to a Weemuu, or to the team · Turn a chat into a task |
| Work | How-to: Follow a task from brief to ship · Move a task or its parts |
| Team | How-to: Hire a Weemuu · Let a Weemuu go · Reference: roles |
| Company | How-to: Set the company's culture and ways of thinking · Read the company's numbers |
| Projects (+ New project, Organise, Design library) | Tutorial: Your first project · How-to: Start a project · Let the team work on a repo · Use a design library |
| Connections | How-to: Connect GitHub · Connect a server |
| Servers (+ map) | How-to: Read the server map · Mark a server "may change" · Mark a problem as fine |
| Tools | How-to: Give a Weemuu a program · Turn the sandbox on for one Weemuu |
| Lessons | How-to: Keep a lesson the team should learn |
| Members | How-to: Invite a member · Reference: what a member may reach |

- Why pages: Nothing ships without your yes · From brief to ship · Why Weemuus aren't in a box · What a Weemuu can never do.
- Reference: Glossary (hand-written).
- The inventory may rename or merge rows above. It is the source of truth; this table is the starting guess.

**5. Kept true.**
- `pnpm docs:stale` matches the files changed against origin/main with each page's `covers:` and lists the pages to look at.
- `check:fast` prints its list.
- `docs/map/CHANGES.md` gains a "Docs" recipe. The Agent tool recipe gains "run `pnpm docs:reference`", and `tests/recipes.test.ts` guards it.

**6. For AI readers.** `scripts/docs-llms.ts` runs after the build and writes:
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
- New: `apps/docs/**`, `scripts/docs-reference.ts`, `scripts/docs-llms.ts`, `scripts/docs-stale.ts`, `scripts/lib/docs.ts`, `tests/docs.test.ts`.
- Changed: root `package.json` (scripts), `pnpm-lock.yaml`, `docs/map/CHANGES.md`, `tests/recipes.test.ts`, `scripts/release.ts` (bundle the built docs), `README.md` (one line).
- Reused: `TOOLS` and `ToolDef` (`packages/agent-tools/src/mcp.ts`), the tool lists (`names.ts`), `packages/ui/src/tokens.css`, the `@fontsource-variable` fonts in `packages/ui`, `apps/web` Playwright setup and e2e fixtures, `.env.example`.

## Verification
- `pnpm check` (typecheck, lint, test with `tests/docs.test.ts`, audit, secrets, a11y), plus `pnpm smoke` because scripts change.
- `pnpm docs:build`, then open it locally:
  - home, one page of each kind, phone and desktop
  - search finds "sandbox"
  - `/llms.txt` lists every page
  - `/how-to/repo-work.md` is plain Markdown
- Break it on purpose:
  - Edit a tool's description in `mcp.ts`: `pnpm test` fails until `pnpm docs:reference` runs.
  - Touch `lean/connections.ts`: `pnpm docs:stale` names "Let the team work on a repo".
  - Put an IP address in a page: `pnpm test` fails.
- Axe run over the built docs pages, added to `pnpm a11y`.
- Screenshots of every page in the PR description. The owner then reads the site locally, or on docs.weemuu.com after the server step.

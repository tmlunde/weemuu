# Weemuus keep things: design systems and codebases

A weemuu can own a design system, so that when a project is created or the weemuu is assigned to one, it keeps that design system; the same goes for codebases.
One concept, **keeps**: one keeper per design system and per codebase, a live Weemuu or none.

## 1. Data (migration 118)

| Piece | Today | New |
|---|---|---|
| A design system | a brand's library (`lean/library.ts`), `keeper: null` | `brand.keeper_id` (agent, on delete set null) |
| A codebase | a `lean.repo` row of a project | `repo.keeper_id` (same) |
| A project's views | `view.keeper_id` per kind, set only at New project | unchanged; New project defaults designs to the brand's keeper and architecture to the main repo's (position 0) |
| The keeper's review | none | `hand_in.keeper_review` jsonb: each keeper's state (`looking`, `pass`, `send_back`, `couldnt`), line, when |
| Run kind | … `draft` | … `review` (a keeper's no-tools review run, cost recorded) |

Why columns, not `view`: a view belongs to one project, but a design system is shared by every project of its brand and a codebase can move between projects (Organise). A column on the thing kept moves with it, needs no join table and gives "one keeper each" for free. `view.keeper_id` stays what the project page shows.

Weemuu's own library (`brand=weemuu`, served from code) is kept through the install's builtin brand row (`brand.builtin = 'weemuu'`).
Setting a keeper also fills a project's empty designs or architecture view keeper. Let go clears everything the Weemuu keeps, in the same transaction, and says so ("Nuvi kept the Weemuu design system; it has no keeper now").

## 2. Routes (owner only, checkOrigin, who-may tests)
- `GET /api/keeps`: design systems and codebases with their keepers (the picker).
- `PUT /api/brands/:id/keeper`, `PUT /api/repos/:id/keeper` `{agentId | null}`.
- `GET /api/agents/:id` gains `keeps: [{kind, id, name}]`; Let go answers with `cleared`.
- `GET /api/projects/:id/made-of` gains `repos: [{id, fullName, keeper}]`; the brand library's `keeper` is real.

## 3. The Weemuu knows it (its own commit, instruction text only)
`runs/skills.ts` promptParts gains `keeps`: "You keep: the Weemuu design system; the weemuu codebase. Keep them true: their structure, conventions and docs short and current; review changes others make to them." (read in `company.forRun`; shown under "Who <name> is").

## 4. Review by the keeper (a `safety:` commit; the Ship yes is untouched)
In `lean/ship.ts` handIn, after the push and before the owner's ask (`lean/keeper-review.ts`):
- **When**: the hand-in's repo has a keeper, or a changed file is a design file (`spaces/design-files.ts isDesignFile`) and the project's brand has a keeper. Skipped when the keeper is the author, not live, or paused. close_task never asks.
- **What the keeper sees**: one no-tools run (kind `review`, `--tools ""`, its own prompt parts): the task, what changed, how to check it, the docs line, and the changed files with lines added and removed (the design files marked). Answer: strict JSON `{"verdict": "pass" | "send_back", "line": "…"}` (one or two lines).
- **pass**: the owner's ask is raised as before, its card says "Duuni looked: <line>". **send back**: the task goes back to doing, its author is told in its thread "<keeper> keeps <what> and sent it back: <line>". A third hand-in on the same task goes to the owner even on a send back ("Duuni would send it back: …"): never a loop.
- **Never blocks**: a run that fails, answers badly, or takes more than 5 minutes → the ask is raised with "Duuni couldn't look". A restart mid-review: a one-minute sweep finishes any review older than 6 minutes the same way.
- Two keepers (design system and codebase) review side by side; both lines go on the card; one send back sends it back.
- The author's hand_in answers at once: "Handed in. Duuni keeps … and looks first; then the owner."

## 5. Web (kit components; one hero, quiet rows, few words; no accent bars, bracket markers or thick dark stripes; 48 px targets)
- `weemuu.html`: a quiet "Keeps" row: the list, and "Give <name> …" with the design systems and codebases.
- Library page: "Who keeps it" (set or change there). Made of: the codebases, each with who keeps it.
- New project: the keepers suggested from the brand's and the repos' keepers, changeable.
- The hand-in card: "Duuni looked: …" / "Duuni couldn't look" / "Duuni would send it back: …".

## 6. Checks
`pnpm vt` (db tests: pass, send back, timeout, author is keeper, let go clears), `pnpm check:fast`, `pnpm safety`, e2e weemuu, library, project, record, `A11Y_PORT=4196 pnpm a11y`; a click-through on our own stack over a copy of the DB with a fake claude for the review run, screenshots at 390 and 1440.

# Code map by area

Making a change? Start with [CHANGES.md](CHANGES.md): the files to touch, in order, for each kind of change.

One file per area, one row per source file: what it does (at most 25 words), how coupled it is, and whether it should be split. Read the area you are about to change; nothing here is loaded into CLAUDE.md.

- Facts (Lines, In = files importing it, Out = files it imports, Coupling 1–5 from In + Out: ≤2, ≤5, ≤10, ≤20, more) come from the import graph in `scripts/lib/import-graph.ts`. `pnpm map` refreshes them after code moves and adds a blank row for each new file; fill its What and Split by hand. `tests/repo.test.ts` fails when a mapped file is gone.
- Areas: web modules imported by three or more pages count as Design; a migration counts as imported by each server file naming its table.

## What can be built in parallel

The table at the end counts imports between areas. Read it by rows: the web side (Web pages, Design) imports nothing from the server areas, and the server areas import nothing from the web. So:

1. **Web and server can always run in two sessions at once.** They meet only in route shapes (mirrored, not imported), so agree the shape first.
2. **Web pages and Design collide** (419 imports from pages into Design). A session that changes shared modules (`work-parts.ts`, `nav.ts`, `home-view.ts`, `queue-view.ts`, `@workforce/ui`) or the base CSS works alone on the web side.
3. **On the server, routes live in `src/lean/<part>-routes.ts` and are built in `src/wire/lean.ts`,** so two server sessions meet in `wire/lean.ts` (a few lines each). Parts can run in parallel if they keep off the shared stores below.
4. **Shared server stores serialise work:** `tasklog/store.ts`, `wire/lean.ts`, `lean/items.ts`, `lean/chats.ts`, `lean/work.ts`, `runs/runner.ts` and `lean/who-may.ts`. Two sessions both changing one of these is a merge conflict and often a behaviour clash.
5. **Migrations:** two sessions both taking the next number collide; take the number when you merge.
6. **Safety** (gate, watchdog, access, who may reach a route, the runner, the broker, agent tool names) is changed in its own small diff with the owner's yes, never alongside other work.

## Areas and coupling

<!-- map:start (pnpm map writes between these lines; edit only What and Split) -->
| Area | Files | Lines | Coupling 4–5 |
|---|---|---|---|
| [Server core](server-core.md) | 189 | 32072 | 77 |
| [Safety](safety.md) | 1 | 39 | 0 |
| [Agents](agents.md) | 17 | 3141 | 8 |
| [Work](work.md) | 37 | 7310 | 16 |
| [Web pages](web-pages.md) | 152 | 26609 | 30 |
| [Design](design.md) | 160 | 44816 | 18 |
| [API and data](api-data.md) | 155 | 5848 | 14 |

Imports that cross areas (a migration counts as imported by each server file naming its table):

| from ↓ / to → | Server core | Safety | Agents | Work | Web pages | Design | API and data |
|---|---|---|---|---|---|---|---|
| Server core | · | 1 | 36 | 92 | 0 | 1 | 834 |
| Safety | 0 | · | 0 | 1 | 0 | 0 | 2 |
| Agents | 12 | 0 | · | 5 | 0 | 0 | 109 |
| Work | 25 | 0 | 1 | · | 0 | 0 | 174 |
| Web pages | 0 | 0 | 0 | 0 | · | 594 | 7 |
| Design | 0 | 0 | 0 | 0 | 0 | · | 7 |
| API and data | 0 | 0 | 0 | 0 | 0 | 0 | · |
<!-- map:end -->

---
title: Keep what runs and where on one short page
summary: Every repo has docs/README.md, one strict block per thing that runs. The team keeps it true as it builds, and the project's pages follow it.
kind: how-to
order: 25
verified: 0.2.0-rc.71
covers:
  - apps/crew-server/src/spaces/stack-doc.ts
  - apps/crew-server/src/spaces/architecture.ts
  - apps/crew-server/src/lean/ship.ts
  - apps/crew-server/src/lean/built-screens.ts
---

Each repo the team works in has one page, `docs/README.md`, that says what runs, where it runs and how it gets there. It is kept short on purpose: one block for each thing that runs, with fixed lines and no prose.

```
## Sky view
kind: frontend
what: The painted sky and tomorrow's light
runs: https://app.example.com
deploy: Amplify, from main
needs: light-api, Sign-in
config: VITE_API_URL
check: https://app.example.com/
```

| Line | What it says |
| --- | --- |
| **kind** | `frontend`, `api`, `machine`, `worker` or `data`. The only line a block must have. |
| **what** | What it is, in one short line. |
| **runs** | Where it runs: a web address, a server or a host. |
| **deploy** | How it gets there. |
| **needs** | What it needs, by name: another block, a repo or an outside service. |
| **config** | Its settings, by name only. A value is left out, since it could be a secret. |
| **check** | How to see that it works: an address or a command. |

A new repo the team makes starts with this page, filled from the brief you OK'd.

## How the team keeps it true

- A builder changes the block in the same commit as the change: a new deploy file, script, service or setting.
- A hand-in that changes what runs but not `docs/README.md` is refused, so is a page that leaves the template. The builder fixes it and hands in again.
- The tester reads the page beside what they tried. A block that isn't true fails the check.

## What follows it

After each merge, weemuu reads the repo again by itself. It costs nothing.

- **Made of**, **Architecture**: each block is a part, with where it runs, how it deploys and its settings. What it **needs** is drawn as a line to the other part, or to a service outside the repo. A line that leaves the template shows as a note.
- **Made of**, **Design library**: when a part built from a design passes its check, the tester's picture of it is added under **Screens**, marked **(built)**, beside the sketch it came from.
- **Show**: the addresses in **runs** lines are the project's sites. If what Show was written from has changed, the Tech Lead writes **About** again, at most once a day.

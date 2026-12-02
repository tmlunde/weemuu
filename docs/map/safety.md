# Safety

The safety rules on the server: nothing ships without the owner's yes, a stuck or looping run is caught, and nobody reaches more than their role allows.
Entry points: `lean/gate.ts` (starts a task's run as a turn in its thread), `lean/ship.ts` (push, pull request and merge after the Ship yes), `lean/watchdog.ts` with `watchdog/stuck-rule.ts` (stuck 45 min, one call 6 times), `lean/access.ts` (Off, Read, Work, Ship per project), `lean/who-may.ts` (what a member or admin may reach), `runs/` (the runner and run tokens), `broker/` (the SSH broker) and `hire/runconfig.ts` (the sandbox). No budgets.
A change usually flows: the owner's answer in Needs you (lean/items.ts) → the gate or ship acts → the runner runs it → the watchdog stops it and raises an item when it hangs, all in the task log.
Changes here are safety rules: small, separately reviewable diffs with the owner's yes before merge.

<!-- map:start (pnpm map writes between these lines; edit only What and Split) -->
| File | Lines | In | Out | Coupling | What | Split |
|---|---|---|---|---|---|---|
| `apps/crew-server/src/watchdog/stuck-rule.ts` | 39 | 1 | 3 | 2 | When a run last made progress (steps, progress lines, hand-ins) and the 45-minute stuck rule; Paperclip-free, shared with the lean watchdog. | no — small |
<!-- map:end -->

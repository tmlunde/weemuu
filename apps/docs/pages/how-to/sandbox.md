---
title: Turn the sandbox on for one Weemuu
summary: Switch one Weemuu between working like Claude Code on the server and running inside a box with only its work folder.
kind: how-to
order: 12
verified: 0.2.0-rc.46
covers:
  - apps/web/src/weemuu.ts
  - apps/web/src/weemuu-view.ts
  - apps/crew-server/src/lean/team.ts
---

The sandbox is a switch per Weemuu. It is **Off** for every Weemuu until you turn it on. Only the owner can switch it.

| Sandbox | What the page says |
|---|---|
| **Off** | *Works like Claude Code on the server, as its own user, without access to Weemuu's keys.* |
| **On** | *Runs inside a box (bwrap) with only its work folder.* |

With the sandbox off, what a Weemuu starts while it works (a preview server, a headless browser for its screenshots) is stopped when its turn ends. Weemuu stops only the programs that turn started, never another Weemuu's.


![A Weemuu’s page with Mode open: the five modes and the Sandbox switch](/shots/weemuu-page-mode.png)

## Steps

1. Open **Team** and press the Weemuu's row.
2. Open the **Mode** row. **Sandbox** is under the modes.
3. Press **On**.
4. Read *Kooti starts fresh in open conversations; what was said stays visible.*
5. Press **Turn it on**, or **Keep it** to leave it as it was.

The message says *Kooti's sandbox is on from its next start. It's logged.* Press **Undo** in it to switch back.

To turn the sandbox off again, press **Off**, then **Turn it off**.

Why Weemuus aren't boxed by default: [Why Weemuus aren't in a box](/why/not-in-a-box/).

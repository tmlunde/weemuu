---
title: Modes
summary: The five modes a Weemuu can work in, what each means for server changes and pushes, and where you set them.
kind: reference
order: 3
covers:
  - apps/crew-server/src/runs/mode.ts
  - apps/crew-server/src/broker/ssh.ts
  - apps/crew-server/src/lean/chats.ts
  - apps/crew-server/src/lean/ship.ts
  - apps/web/src/weemuu-view.ts
  - apps/web/src/weemuu.ts
  - apps/web/src/chat.ts
---

A mode says how much a Weemuu does before it asks you. A Weemuu runs Claude Code, and each mode starts Claude Code in one of its permission modes.

## The five modes

| Mode | What the app says | Claude Code runs in |
|---|---|---|
| Plan | Reads and looks around anywhere, then writes a plan and stops for your OK. It changes nothing first. | plan |
| Design | Makes designs into the library and stops for your pick. Anything outward is asked. | manual |
| Manual | Asks you before every outward action: an Allow card for each. | manual |
| Accept edits | Edits files without asking; anything outward, like a push or a server command, is still asked. | acceptEdits |
| Auto | Works without asking. Its server grants, the project's access level and its sandbox setting still hold. | auto |

A mode Weemuu doesn't know runs as Manual.

## Server changes

Every Weemuu may read every server it has access to, in every mode. Reads never ask. A change depends on the mode and on the Weemuu's access to that server in **Connections**: **No access**, **Read only** or **Read and change**.

| Mode | A change on a server |
|---|---|
| Plan | Never runs. The Weemuu is told to put the change in its plan. |
| Design, Manual, Accept edits | Asks once per task and server, with an Allow card in Needs you. After **Allow for this task**, every change on that server runs until the task is done. |
| Auto, with **Read and change** | Runs without asking. |
| Auto, with **Read only** | Asks once per task and server, as Manual does. |

**No access** and **Read only** work the same in rc.46: every Weemuu may still run weemuu's read-only checks on every server you connect. Only a change depends on the level. A mode never widens a Weemuu's access, and **Read and change** never skips the ask outside Auto. Every command is logged, before it runs and after.

## Pushes and merges

No mode lets a Weemuu push or merge by itself. A Weemuu never holds the keys: Weemuu pushes for it.

- Weemuu pushes a hand-in to a new `weemuu/` branch and opens a pull request only when the project is at **Work** or **Ship**.
- In a conversation, a Weemuu asks with a **Push** card, in every mode. After one **Allow**, new branches, pushes on them and pull requests on that repo in that conversation go without asking. The default branch and force pushes ask every time.
- Weemuu merges only in a project at **Ship**, after you press **Ship it**, once its checks pass.

See [Set a project's access level](/how-to/access-levels/).

## Where you set it

- **A Weemuu's own mode.** On its page, open **Mode** and pick one. The toast says *Duuni works in Manual mode from its next start. It's logged.*, with **Undo**. See [Change a Weemuu's settings](/how-to/weemuu-settings/).
- **One conversation's mode.** In a chat, press the mode pill by the message box. Under *This conversation's mode*, pick a mode, or **The Weemuu's own (…)** to go back to each Weemuu's own. Only the owner can change it.

A conversation's mode wins over a Weemuu's own mode in that conversation.

## For a new hire

A new hire works in **Manual** until you change it. So does Duuni, the Tech Lead that setup hires.

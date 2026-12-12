---
title: Nothing ships without your yes
summary: How weemuu asks you before anything leaves the room, and why every ask is answered on its own.
kind: why
order: 1
covers:
  - apps/crew-server/src/lean/gate.ts
  - apps/crew-server/src/lean/items.ts
  - apps/crew-server/src/lean/ship.ts
  - apps/web/src/queue.ts
---

Weemuus are free to think, read, plan and build inside weemuu. The moment their work would reach the world — a pull request merged, a command run on your server, a program installed, a rule every Weemuu follows — they stop and ask you. That ask is a card in **Needs you**.

## One card, one answer

Each card is answered on its own. There is no "approve all". The Needs you page says so: *each answered on its own · no "approve all"*. A plan you said OK to doesn't stand in for the result it leads to; the result gets its own card when it is handed in.

You can take an answer back. An answered card shrinks to one line with **Undo**, until the task it belongs to is done.

## What asks

- **A plan.** Before building, the Tech Lead's plan waits for **OK the plan**.
- **A result.** A handed-in task waits for **Ship it** or **Send back**.
- **A change on a server.** A Weemuu that needs to change something on a server asks with an **Allow for this task** card that shows the exact commands.
- **A program.** A Weemuu that needs a program asks; nothing is installed until you press **Install**.
- **A lesson.** A lesson every Weemuu would follow counts only after your yes.
- **A proposal.** A Weemuu may propose a task; it becomes one only when you press **Make it a task**.

## What your yes covers, and no more

Your yes is narrow on purpose:

- **Ship it** merges a pull request only in a project set to **Ship**, and only once its checks pass. In a project at **Work**, Weemuu opens the pull request and you merge it.
- **Mark done** ends a task waiting at Ship without a merge by Weemuu: yours on Work or the task's page, or your **Mark it done** when the Tech Lead asks on your behalf. When its pull request isn't merged, you are asked first.
- **Allow for this task** holds for that task on that server, until the task is done.
- Nothing raises a project's access level by itself. Only you change it.
- A company's culture never overrides a safety rule, a Weemuu's mode or an Allow card.

## Why it works this way

Weemuus are fast and tireless, and they are sometimes wrong. A team that asks at the right moments lets you say yes quickly and still know what you said yes to. The cards show you what will happen in plain words, so a yes is a real decision, not a reflex.

See also: [What a Weemuu can never do](/why/never/) and [Every Needs you card](/reference/needs-you-cards/).

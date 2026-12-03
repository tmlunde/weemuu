---
title: Move a task to another step
summary: Drag a task, or its parts, to another step on Work, or use Move to on its page.
kind: how-to
order: 5
verified: 0.2.0-rc.46
covers:
  - apps/web/src/pipeline.ts
  - apps/web/src/pipeline-view.ts
  - apps/web/src/record.ts
  - apps/crew-server/src/lean/gate.ts
---

Only the owner moves tasks.

## On Work

1. Open **Work**, on the **Pipeline** tab.
2. Drag the task's card to another column. On a touch screen, press and hold the card first.
3. A note confirms it, such as *WEE-12 moved to Build.* If it says *That didn't move. Try again.*, nothing changed.

## On the task's page

1. Open the task.
2. Under **Move to**, pick a step, and press **Move**. For a task split into parts, it reads **Move its parts to**.

## What can't move

- Nothing can be moved into **Ship**. A task gets there by being handed in, and leaves it with your Ship yes.
- A task split into parts can only move to **Design**, **Build** or **Verify**.

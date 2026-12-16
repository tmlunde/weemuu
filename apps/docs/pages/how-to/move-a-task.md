---
title: Move a task to another step, or mark it done
summary: Drag a task, or its parts, to another step on Work, or use Move to on its page. Mark a task waiting at Ship done.
kind: how-to
order: 5
verified: 0.2.0-rc.46
covers:
  - apps/web/src/pipeline.ts
  - apps/web/src/pipeline-view.ts
  - apps/web/src/record.ts
  - apps/crew-server/src/lean/gate.ts
  - apps/crew-server/src/lean/ship.ts
  - apps/web/src/work.ts
---

Only the owner moves tasks.

## On Work

1. Open **Work**, on the **Pipeline** tab.
2. Drag the task's card to another column. On a touch screen, press and hold the card first.
3. A note confirms it, such as *WEE-12 moved to Build.* If it says *That didn't move. Try again.*, nothing changed.

## On the task's page

1. Open the task, and press **⋯**.
2. Under **Move to**, pick a step, and press **Move**. For a task split into parts, it reads **Move its parts to**.
3. A note at the bottom of the screen says what happened. **Merge again**, **Drop it** and **Mark done** say it the same way.

## What can't move

- Nothing can be moved into **Ship**. A task gets there by being handed in, and leaves it with your Ship yes.
- A task split into parts can only move to **Design**, **Build** or **Verify**.

## Mark a task done

A task waiting for you at **Ship** can be marked done without your Ship yes. Use it when the work is already live, for example deployed and checked another way.

1. On **Work**, press **Mark done** under the task's card in **Ship**. Or open the task, press **⋯**, then **Mark done**, or pick **Done** under **Move to** and press **Move**.
2. If Weemuu finds the pull request merged on GitHub, the task is done.
3. If it isn't merged, Weemuu asks first. Say yes and the task is done as it is. Weemuu doesn't merge it, and the pull request stays open on GitHub for you to merge or close.

You can also ask the Tech Lead in a chat, such as *mark EAR-28 done*. With the pull request merged, the Tech Lead marks it done. Otherwise you get one card in **Your turn** on Work, and only your **Mark it done** there closes it. The Tech Lead can also move a task between Brief and Verify when you ask.

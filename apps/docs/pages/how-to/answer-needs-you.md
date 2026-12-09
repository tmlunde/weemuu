---
title: Answer what's waiting for you
summary: Open Needs you, answer each card, and take an answer back if you change your mind.
kind: how-to
order: 1
verified: 0.2.0-rc.46
covers:
  - apps/crew-server/src/lean/lead-answers.ts
  - apps/web/src/queue.ts
  - apps/web/src/queue-view.ts
  - apps/web/src/item-card.ts
  - apps/web/src/item-card-view.ts
---

Needs you is only for the owner. Members and admins don't see it.

When your Tech Lead, such as Duuni, works in **Auto**, it answers the other Weemuus' Allow cards for you: their commands, pushes and pull requests, and changes on a server it may change itself. You see only the cards it passes on, with its reason. You can undo any of its answers.


![Needs you with an Allow card on top, then a plan and a result to ship](/shots/needs-you.png)

## Steps

1. Open **Needs you** in the menu. The yellow number beside it is how many cards wait.
2. Read the card at the top. With fewer than four cards, the oldest one is shown large and the rest follow under **Then**.
3. Press the answer you mean, such as **OK the plan**, **Ship it** or **Allow for this task**. Each card's buttons are listed in [Every Needs you card](/reference/needs-you-cards/).
4. To answer a question in your own words, press **Or answer in your own words**, write, and press **Send**.

With four or more cards, Needs you groups them by the conversation they came from and adds tabs: **All**, **Plans**, **Results**, **Permissions** and **Stuck**. Pick a card on the left; it opens on the right. **J** and **K** move between cards, and **Enter** opens its conversation.

## Take an answer back

An answered card shrinks to one line with **Undo**. Press it, and the card says *You undid your answer. Answer again when you're ready.* Answers you gave lately are listed under **Answered lately**. You can't undo once the task is done or dropped.

## When nothing is waiting

The page says *Nothing needs you.* and *The team is working. We'll tell you when it's your turn.* It checks for new cards every 15 seconds.

Cards also appear in the chat they belong to, so you can answer them there too.

## A task gone live

When a task goes live on the web, it waits at the top of **Needs you** with **Watch the party** until you watch it: see [Watch the release party](/how-to/release-party/).

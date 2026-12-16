---
title: Answer what's waiting for you
summary: Your turn, at the top of Work, holds every card that waits for you. Answer each in place, and take an answer back if you change your mind.
kind: how-to
order: 1
verified: 0.2.0-rc.46
covers:
  - apps/crew-server/src/lean/lead-answers.ts
  - apps/web/src/work-turn.ts
  - apps/web/src/work-turn-view.ts
  - apps/web/src/item-card.ts
  - apps/web/src/item-card-view.ts
---

Your turn is only for the owner. Members and admins don't see it. It used to be its own page, Needs you; its old address opens Work.

When your Tech Lead, such as Duuni, works in **Auto**, it answers the other Weemuus' Allow cards for you: their commands, pushes and pull requests, and changes on a server it may change itself. You see only the cards it passes on, with its reason. You can undo any of its answers.


![Work with Your turn on top: an Allow card, a plan and a result to ship](/shots/needs-you.png)

## Steps

1. Open **Work**. The yellow number beside it is how many cards wait. On a phone it is on **Work** in the bar at the bottom.
2. **Your turn** is at the top, the card that has waited longest first.
3. Press the answer you mean, such as **OK the plan**, **Ship it** or **Allow for this task**. Each card's buttons are listed in [Every card in Your turn](/reference/needs-you-cards/).
4. To answer a question in your own words, press **Or answer in your own words**, write, and press **Send**.

A link to one card, such as from Telegram or a task's page, opens Work at that card.

## Take an answer back

An answered card shrinks to one line with **Undo**. Press it, and the card says *You undid your answer. Answer again when you're ready.* You can't undo once the task is done or dropped.

## When nothing is waiting

There is no Your turn: Work starts with its tabs. It checks for new cards every 15 seconds.

Cards also appear in the chat they belong to, so you can answer them there too.

## A task gone live

When a task goes live on the web, it waits at the top of **Work** with **Watch the party** until you watch it: see [Watch the release party](/how-to/release-party/).

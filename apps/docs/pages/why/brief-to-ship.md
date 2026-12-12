---
title: From brief to ship
summary: The six steps every task goes through, who holds each one, and where you come in.
kind: why
order: 2
covers:
  - apps/web/src/pipeline-view.ts
  - apps/crew-server/src/lean/gate.ts
  - apps/crew-server/src/lean/work.ts
---

Every task in weemuu moves through the same steps, the way a good software team works. You see them as columns on **Work**, and as a strip on each task's page.

| Step | Who holds it |
|---|---|
| Brief | The Tech Lead writes it |
| Design | The designer designs |
| Plan | The Tech Lead plans |
| Build | The builder builds |
| Verify | The tester tries to break it |
| Ship | The keeper looks, you ship |

## Two paths

- **A small task:** brief, build, verify, ship.
- **The full path:** all six steps.

At the plan step, a big task can be split into parts. Each part then moves through the steps on its own, and the task page shows them.

At Verify, the tester opens every screen and checks it against the design, on a phone and on a big screen, with real data. This needs the **See your work** program (see [Tools](/how-to/tools/)). Without it, the tester tells you which screens it couldn't check.

## Where you come in

You come in where a step needs a decision: the plan waits for your OK, a design may wait for your pick, and the finished work waits for your Ship. On **Work**, those tasks say *Your turn*. Between those moments the team hands work to each other without asking you.

Under the step strip, the task page counts how often you stepped in since the brief: *You stepped in 4 times since the brief: 4 answers.* Your answers on the task's and its parts' cards count, and so do your messages in their threads. The brief itself doesn't count, and nor do answers the Tech Lead gave for you or a plan OK'd inside the brief you OK'd.

## Live, and fixes after Ship

When the brief you OK'd names a site (such as `https://app.earnest.io` on AWS Amplify), Ship doesn't end at the merge. The task stays at Ship with your Tester, who waits until the site serves the new version and changes nothing. The Tester then looks at every screen on a phone and a big screen and sets each beside its sketch. When it matches and Weemuu sees the site answer, the task is done and its thread says what was seen. When something is wrong, it becomes a fix part, built, verified and shipped again.

When a task's work is already live another way, such as deployed and checked while its pull request waits, mark it done at Ship instead of saying Ship it. See [Move a task to another step, or mark it done](/how-to/move-a-task/).

After a task is done, write in its thread to ask for a fix. Your words become a new part, *What you said: …*, which starts at Build with the team's Engineer (or the Tech Lead). It goes through Verify and asks for your Ship again. No one answers in the thread itself: the part's own thread does the work.

## Why steps

Steps make work visible. You can see at a glance what is waiting for you, what is moving, and what is stuck. Each step has one holder, so there is always someone responsible for the next move — and it is never unclear whether a task is "nearly done".

See also: [Follow a task from brief to ship](/how-to/follow-a-task/).

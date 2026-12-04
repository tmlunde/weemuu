---
title: Follow a task from brief to ship
summary: Read Work's pipeline, open a task's page, and see what it made, what it cost and what waits for you.
kind: how-to
order: 4
verified: 0.2.0-rc.46
covers:
  - apps/web/src/work.ts
  - apps/web/src/pipeline.ts
  - apps/web/src/pipeline-view.ts
  - apps/web/src/record.ts
---

## See every task

Open **Work**. It has three tabs:

- **Pipeline**: a column for each step, Brief, Design, Plan, Build, Verify and Ship. The line at the top says how many wait for you, how many are moving and how many are in line. On a phone the steps are tabs, starting with **Your turn**.
- **List**: tasks grouped as **Waiting for you**, **Working**, **Next** and **Stopped**, with what each Weemuu is doing now.
- **Finished**: what is done.

A card says *Your turn: Ship it?*, *Your turn: look at it* or *Your turn: it stopped* when it needs you.


![Work’s Pipeline: a column for each step from Brief to Ship](/shots/work-pipeline.png)

## Open a task

Press a task to open its page. Each task has a name such as WEE-12. The page shows:

- the steps, with who holds the task now
- **Done when** and **Limits**: what counts as finished, and what it may not do
- **What happened**, **What it made**, and **Asked and answered**
- on the side, **Who**, **Your yes**, **Cost**, **Branch** and **Pull request**

Press **Discuss** to talk about the task in its chat.


![A task’s page: its steps, what happened, and who, cost, branch and pull request on the side](/shots/record.png)

## Act on a task

Depending on where it is, the task page offers **Let … go on**, **Push again**, **Merge again** or **Drop it**. Results to ship wait in [Needs you](/how-to/answer-needs-you/).

After your Ship yes, the task says **Shipping** while the pull request's checks still run. You don't need to do anything: weemuu tries again every minute and merges as soon as the checks pass. **Check now** tries straight away. If the checks fail, the task says so, and you can send it back.

### Checks on this machine

When a codebase has no CI on GitHub, or GitHub's CI minutes run out, weemuu can run the checks itself. On the project's **Made of** page, under **Codebases**, choose **Change** beside "Checked by CI on GitHub" and pick one of these:

- **CI on GitHub**: weemuu waits for the pull request's checks. This is the default.
- **A command on this machine**: weemuu runs your command, for example `pnpm install --frozen-lockfile && pnpm test`, in a fresh copy of exactly the handed-in commit. It runs as the weemuus' own user, without keys, and the start and end are logged. It starts as soon as weemuu pushes, so it is often done by the time you say Ship it. A check stops after 20 minutes.
- **No checks**: weemuu merges 10 minutes after the push.

With a command on this machine, the task shows what ran. If the check fails, weemuu doesn't merge, and **What it printed** shows the last lines.

See also: [From brief to ship](/why/brief-to-ship/).

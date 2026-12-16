---
title: Follow a task from brief to ship
summary: Read Work's pipeline, open a task's page, see the newest build beside its design, and say what to change.
kind: how-to
order: 4
verified: 0.2.0-rc.72
covers:
  - apps/web/src/work.ts
  - apps/web/src/pipeline.ts
  - apps/web/src/pipeline-view.ts
  - apps/web/src/alive-view.ts
  - apps/web/src/alive.ts
  - apps/web/src/record.ts
  - apps/web/src/task-page.ts
  - apps/web/src/task-page-view.ts
---

## See every task

Open **Work**. It has three tabs:

- **Pipeline**: a column for each step, Brief, Design, Plan, Build, Verify and Ship. On a phone the steps are tabs, starting with **Your turn**.
- **List**: tasks grouped as **Waiting for you**, **Working**, **Next** and **Stopped**, with what each Weemuu is doing now.
- **Finished**: what is done.

Work keeps itself up to date while it is open: every 10 seconds, or 5 while a Weemuu is working. Nothing jumps; a card that changes moves once to where it belongs.

### The floor

Above the columns is one face per Weemuu, in the same order every time, with what it is doing now and on which task, and one sentence such as *Duuni waits for you, and a part is yours. Kiko and Kooti are at work; Nuvi stopped.* What waits for you comes first, in bold. Press a face to go to its card.

### What a card says

Each card shows its Weemuu's face and one line that says what is really happening. A face only moves while that Weemuu is working on the task.

| The line says | It means |
|---|---|
| *Reading src/cache.ts · 40 s*, *Editing src/tiles.ts*, *Running the tests*, *Looking at screens: /forecast, phone* | It is working on it now: its latest step, and for how long. |
| *Thinking · quiet 6 min* | It is working, but hasn't said or done anything for 3 minutes. |
| **Plan waits for your OK**, **Hand-in waits for your look**, **Waits for your Allow** … | It is your turn. Only these are in bold, with the yellow dot. |
| *Between turns · 2 min* | It is between two turns of work. |
| *Stood still 16 min · nudged, 1 of 2* | Nothing has happened for 15 minutes. Weemuu nudges it twice, then asks you. |
| *Stopped: no progress for 45 min* | Its run was stopped (the watchdog, a restart or a failure). The card has a thin orange-brown edge. When it asks you what to do, it says **Stopped: it asks what to try** instead. |
| *In line: Kooti is on PHO-14* | Its turn is due, but its Weemuu is busy with another task. |
| *Starts after PHO-14* | It waits for another part to be handed in. |
| *Not started* | It hasn't started yet. |

A turn ends once its Weemuu has written its answer. Whatever it left running in the background, such as a web server for a check, is stopped then, so the next turn can start.

If Weemuu restarts while a Weemuu works, that turn comes back by itself: its Weemuu gets it again within half a minute, at any step, the live check after Ship too. If it had already asked you something, it waits for your answer instead, so you are never asked twice. A task at its live check that then stands still for 15 minutes gets a nudge like any other.

| *Paused by you* | You paused its Weemuu. |
| *Shipping: checks running* | After your Ship yes, Weemuu waits for the checks and merges. |
| **For you: …** | A part only you can do, with a yellow **You** instead of a face. |

A task with parts is one card with a row per part, each with its own face and line. A finished part says *Built, ships with the task*: it is built and checked, and nothing of it goes out until the whole task is verified and shipped.

With reduced motion turned on in your system settings, the faces stay still in their pose; the words and the yellow say the same.

![Work’s Pipeline: a column for each step from Brief to Ship](/shots/work-pipeline.png)

## Open a task

Press a task to open its page. Each task has a name such as WEE-12. From the top, the page shows:

- **One status line**, such as *Build · 2 of 4 parts in · Kiko is on it · 3 h in it*, beside its Weemuu's face, and the steps from Brief to Ship. Under it, the same line as on its card. While its Weemuu works, the face follows each step: reading, writing, running tests. When something needs you, a yellow **1 waits for you** takes you to it.
- **Waits for you**: the cards you answer, right on the page.
- **The screens**: the newest build of a screen beside the design it should match, with what changed and whether the tester has checked it. A screen built since you last looked says **New**. Press **‹** and **›** to look at older versions. Press a screen's name to switch to it.

  A part built from a design can't go on without its pictures. Its builder works from the picked design's own files, set beside its folder. Before it hands over to the Tester it takes a picture of each screen and shows them on the part's board. The Tester shows its own pictures of what it tried before the part is in. So each screen you see here is the build as the team last saw it, never an empty box beside a part that's in.
- **Parts**: one line each, with its Weemuu's face and the same line as on Work, or **For you: …** for a part only you can do.
- **Conversation**: what the team said, with your messages, and a box to write in.

Press **⋯** for the rest: **Discuss in Chat**, where the task came from, **Move**, **Start over**, **Drop** and **Delete for good**. **What happened** at the bottom lists every step it took.

### Say what to change

Press **Say what to change** under a screen. The box under the conversation starts with the screen and its version, such as *On Where will you stand? v2:*. Write what's wrong and press **Send** (or ⌘ Enter). The team fixes it, and the next version shows up in the same place, beside the design.

### All screens

Press **All screens** to see every screen at once, each with its design, its newest build and where it is: **✓ In**, **Being checked**, **Being built** or **Not built yet**. Press one to open it.

Under it, **Designs** marks each design: **Being built** is the one you picked, and the team builds from it. **Archived** is a design or a version you didn't pick. It is kept, but nobody builds from it. **To pick from** means you haven't picked yet. A design's own page shows the same mark, on the design and on each of its versions.


![A task’s page: the status line, what waits for you, the newest build beside its design, and the conversation](/shots/record.png)

## Act on a task

Depending on where it is, the task page offers **Let … go on**, **Push again**, **Merge again** or **Drop it**. Results to ship wait in [Your turn on Work](/how-to/answer-needs-you/).

### Start over, or delete a task

- **Start over** takes a task that isn't done back to its brief. Write what the task is now. Its parts, boards, cards and folders go, its conversation keeps only your new words, and the Tech Lead writes the brief again. The task keeps its name, such as EAR-1.
- **Delete for good** is offered once a task is done or dropped. The task, its parts, conversations, cards, boards and folders go. What it pushed to GitHub or changed on a server stays: undo that on its own. The log keeps one line saying what was deleted, and the task's number isn't used again.

Neither can happen while a Weemuu is working on the task. Wait for its turn to end, or stop it.

A part of a task (such as WEE-12.2) that is finished says **Handed over · it ships with WEE-12** until its whole task ships: nothing of it is on GitHub or live before then.

A task can change more than one codebase, such as an app and the API it uses. Its Weemuu hands in each one, and you get the Ship card only once all of them are handed in and pushed. One **Ship it** merges them all, the other codebases first. If weemuu couldn't push one, you get a question instead of the Ship card, with why and **Push again**. If a codebase's work is still in the task's folder and was never handed in, the task goes back to the Weemuu that holds Ship, who hands it in. If that Weemuu finds the work isn't this task's (for example, it came from the task this one started from), it says why in the thread and you get the Ship card for the rest; that work isn't asked for again. Your Ship yes never merges half of it.

When you write in a task's thread without naming anyone, the Weemuu that holds the task now answers.

A task at Ship always says where it stands on Work, and a card in Your turn matches it:

- **Ready** (*Ready: earnestio-app #4 waits for your Ship yes*): its Ship card is in Your turn.
- **Blocked** (*Blocked: lumen-api's project isn't at Work or Ship*): a card says why and holds the fix: **Push again**, or **Set earnest.io API to Work and push** when a codebase's project is below Work (logged like a change on the project's page, and **Undo** puts it back), with a link to the project or to Connections. When GitHub can't merge it (a conflict with the default branch, or failed checks), the card links to the pull request and offers **Send back**: the Weemuu that holds it rebuilds its own commits on today's main, checks it and hands it in again, and the pull request's branch is replaced with the new work. Each turn a Weemuu's folder gets today's main from GitHub, and a hand-in that conflicts with it goes straight back to its Weemuu with the files that clash, so a conflict rarely reaches you at all. If you choose **Leave it for now**, weemuu doesn't ask again until something new is handed in.
- **Shipping**: your yes is given, and weemuu merges as soon as the checks pass.
- **Shipped** (in Finished): what was merged, such as *Shipped: earnestio-app #4 and earnestio-userbackend #1 merged*.

After your Ship yes, the task says **Shipping** while the pull request's checks still run. You don't need to do anything: weemuu tries again every minute and merges as soon as the checks pass. **Check now** tries straight away. If the checks fail, the task says so, and you can send it back.

### Checks on this machine

When a codebase has no CI on GitHub, or GitHub's CI minutes run out, weemuu can run the checks itself. On the project's **Made of** page, under **Codebases**, choose **Change** beside "Checked by CI on GitHub" and pick one of these:

- **CI on GitHub**: weemuu waits for the pull request's checks. This is the default.
- **A command on this machine**: weemuu runs your command, for example `pnpm install --frozen-lockfile && pnpm test`, in a fresh copy of exactly the handed-in commit. It runs as the weemuus' own user, without keys, and the start and end are logged. It starts as soon as weemuu pushes, so it is often done by the time you say Ship it. A check stops after 20 minutes.
- **No checks**: weemuu merges 10 minutes after the push.

If a codebase has no CI and you haven't chosen yet, weemuu asks you once after your Ship yes: **Check it on this machine** (with the build and test from its `package.json`), **Ship without checks**, or **Leave it for now**. Your answer is kept for that codebase, and the merge goes on.

With a command on this machine, the task shows what ran. If the check fails, weemuu doesn't merge, and **What it printed** shows the last lines.

### Live

When the task's brief names a site, such as app.earnest.io, the task stays at Ship after the merge until its Tester has looked at the site. If the address doesn't answer at all, for example because the domain isn't connected yet, you get a **For you** card with the steps: connect the repo at the host, add the domain and its DNS record. **Done** checks that the address answers, and then the Tester looks.

See also: [From brief to ship](/why/brief-to-ship/).

## When it is live

A done task that is live on the web says *It's live at* its address on its page, with **Watch the party**; after you have watched it, **Watch the party again**. See [Watch the release party](/how-to/release-party/).

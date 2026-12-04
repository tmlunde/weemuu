---
title: Needs you cards
summary: Every card that can wait for you in Needs you, with its label, its title, what it holds, its buttons, and what Undo takes back.
kind: reference
order: 1
covers:
  - apps/crew-server/src/lean/items.ts
  - apps/crew-server/src/lean/gate.ts
  - apps/crew-server/src/lean/work.ts
  - apps/crew-server/src/lean/ship.ts
  - apps/crew-server/src/lean/kits.ts
  - apps/crew-server/src/lean/lessons.ts
  - apps/crew-server/src/lean/task-tools.ts
  - apps/crew-server/src/lean/repo-requests.ts
  - apps/crew-server/src/lean/chats.ts
  - apps/crew-server/src/lean/library.ts
  - apps/crew-server/src/broker/ssh.ts
  - apps/web/src/item-card.ts
  - apps/web/src/item-card-view.ts
  - apps/web/src/needs-view.ts
  - apps/web/src/queue.ts
---

Only the owner answers a card. A member or admin who sees a card in a conversation reads *Waits for the owner's answer.* under it. How to answer: [Answer what's waiting for you](/how-to/answer-needs-you/).

## Every card

| Label | Who raises it, and when | Title | Buttons |
|---|---|---|---|
| **Allow** | A Weemuu tries to change a server it has no yes for in this task | *Duuni wants to make changes on server web1 for this task* | **Allow for this task**, **No** |
| **Plan** | A Weemuu sends its plan at the Plan step | *Duuni's plan for WEE-12: Add a sign-up page* | **OK the plan**, **No** |
| **Question** | A Weemuu asks you something | The Weemuu's question | One button per answer, and **Or answer in your own words** with **Send** |
| **Proposal** | A Weemuu proposes a new task from a project's conversation or task | *Duuni proposes: Add a sign-up page* | **Make it a task**, **No** |
| **Ship** | A Weemuu hands in a task in a project set to **Ship** | *Duuni handed in WEE-12: Add a sign-up page* | **Ship it**, **Send back** |
| **Result to review** | A Weemuu hands in a task in a project at **Work**, or closes a task with nothing to push | *Duuni handed in WEE-12: Add a sign-up page* | **Done**, **Send back** |
| **Push** | A Weemuu in a conversation asks Weemuu to push its work or open a pull request | *Duuni wants to make the branch test on example-org/earnest.io* | **Allow** (or **Push to main**, **Force-push main**, **Open it**), **No** |
| **Program** | A Weemuu asks for a program it doesn't have | *Formi asks for Blender* | **Install and give to Formi** (or **Give it to Formi** when it is installed already), **Not now** |
| **Lesson** | A Weemuu proposes a lesson for every Weemuu | *Kooti proposes a lesson: …* | **Yes**, **No** |
| **Sent back** | You send a comment in a design library back to the Weemuu who made the design | *Sent back: …* | None. It is answered when it appears. |

The label is the small word on the card's row in Needs you.

## What each card holds

### Allow

- The commands the Weemuu wants to run, in the order it asked. Up to 20; later ones join its next card.
- Under the buttons: *Asked once for WEE-12, then remembered until it's done. Reads on web1 never ask.* In a conversation with no task it says *this conversation* and *until it ends*.

One card per Weemuu, server and task. While it waits, the Weemuu's next changes on that server join the same card.

**Allow for this task** lets that Weemuu change that server for the rest of the task, without asking again. The yes ends when the task is done. **No** means the commands don't run. See [Modes](/reference/modes/) for when a change asks.

### Push

- Why the Weemuu wants it, in its words.
- Exactly what happens: a new branch and how far it is beyond the default branch, the commits a branch moves on by, or, for a force push, how many commits on GitHub go.
- *This changes main, the default branch: what's live.* when it is the default branch.

**Allow** pushes exactly that, once; the Weemuu then goes on and the card says what happened. A force push goes ahead only if the branch on GitHub is still where the card showed it. After one **Allow**, new branches, pushes on them and pull requests on that repo in that conversation go without asking; the default branch and force pushes ask every time. A push can't be undone, so the card has no **Undo** after **Allow**.

### Plan

- What the plan says, then its steps, numbered.
- When the work splits into parts: *It splits into 3 parts. Your OK makes them, and each starts with its builder.* Each part folds open to its story, **Design:**, **APIs and data:** and **Test criteria**.

**OK the plan** lets the Weemuu go on. When the plan has parts, your OK also makes them, each as its own task. **No** goes back to the Weemuu in its conversation.

### Question

- Why the Weemuu asks.
- The answers it offers, two to four, or none. The one it suggests is yellow.
- When it asks about designs it drew: *Duuni made 2 designs. Pick one.*, each design's first screen over its answer, and a link **See … ›** to the board.

Weemuu raises a question of its own in two cases:

- **A Weemuu stopped.** *Feeni stopped on WEE-12: the watchdog saw no progress for 45 minutes. What should Feeni try?* The answers are **Go on as you were** and **Stop and tell me where you are**. The same happens when the watchdog sees the same step over and over, or when a run fails.
- **A Weemuu needs another repo.** A link to the project's page comes first, such as **Open Website ›**. The answers are **Done, it's added** or **Done, it's on** (after you set it up on that page) and **Not now**, or **Yes, for this task** and **No** when the repo is in a project already. A yes gives the task a copy of that repo to work in.

Your answer, or your own words, go back to the Weemuu, which goes on in its conversation.

### Proposal

- Why the Weemuu proposes it.

**Make it a task** makes the task in the project the proposal came from, for the Weemuu that proposed it. It joins the line and starts when that Weemuu is free.

### Ship and Result to review

Both are a hand-in. They hold:

- A line from each keeper who looked at it first.
- The change in short, such as *3 files · +120 −14*, and up to eight of the files it changed.
- **Pull request #41**, a link to it on GitHub, when Weemuu pushed it.
- *How to check it:* in the Weemuu's words.
- *Design system and docs:* what it changed there, when it says.
- On a Ship card: *Ship it merges the pull request once its checks pass.*

**Ship it** merges the pull request once its checks pass, and the task is done. **Done** takes the result as it is, and the task is done; in a project at **Work** you merge the pull request yourself. **Send back** sends the task back to the Build step.

When the push failed, the card says why. The fix is a link: **Reconnect GitHub** or **Open Connections**. A Ship card then shows **Push again** and **Send back**, and says *Push again once that's fixed; then Ship it merges the pull request once its checks pass.*

### Program

- Why the Weemuu needs it.

**Install and give to …** installs the program and gives it to that Weemuu. **Give it to …** gives one that is installed already. The Weemuu has it from its next run. **Not now** means it goes on without it.

### Lesson

- The lesson, and why the Weemuu proposes it.

**Yes** puts the lesson in use, so every Weemuu reads it. When 25 lessons are in use already, the yes is refused: *25 lessons are in use. Retire one on Lessons first.* **No** declines it. You can also answer a lesson on **Lessons**: see [Lessons](/how-to/lessons/).

### Sent back

- Your comment, sent to the Weemuu who made the design.

It shows under **Answered lately** with **Undo**.

## Tabs

With four or more cards waiting, Needs you adds tabs. Each card sits under **All** and one other tab.

| Tab | Cards |
|---|---|
| **Plans** | Plan, Question, Proposal |
| **Results** | Result to review, Sent back |
| **Permissions** | Allow, Ship, Program, Lesson |
| **Stuck** | None in this release. A stopped Weemuu asks with a Question, under **Plans**. |

## On Telegram

When Telegram is connected, each new card is also sent there. Allow, Plan, Proposal and Result to review cards get two buttons: **Allow for this task** or **Yes**, and **No**. The others are answered in weemuu.

## Undo

An answered card shrinks to one line, such as *You OK'd the plan.*, with **Undo**. **Answered lately** lists the last 20 answers from the past seven days.

**Undo** opens the card again. It says *You undid your answer. Answer again when you're ready.* and takes back what the answer did:

| Card | What Undo takes back |
|---|---|
| Allow | The yes for this task ends at once. |
| Question | An answer that set a project to Read sets it back. |
| Program | The Weemuu no longer has the program. An install stays; remove it on **Tools**. |
| Lesson | The lesson is proposed again. Refused if the lesson was retired since. |
| Sent back | The send-back is taken back. |
| Proposal | Only the answer. A task already made stays. |

Rules:

- No Undo once the card's task is done or dropped. The answer stands.
- A card is answered once. A second press changes nothing.
- Every answer and every Undo is written to the task's log.

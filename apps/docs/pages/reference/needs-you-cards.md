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
  - apps/crew-server/src/lean/amplify.ts
---

Only the owner answers a card. A member or admin who sees a card in a conversation reads *Waits for the owner's answer.* under it. How to answer: [Answer what's waiting for you](/how-to/answer-needs-you/).

## Every card

| Label | Who raises it, and when | Title | Buttons |
|---|---|---|---|
| **Allow** | A Weemuu tries to change a server it has no yes for in this task | *Duuni wants to make changes on server web1 for this task* | **Allow for this task**, **No** |
| **Brief** | The Weemuu with a task's Brief step sends the brief and what the work needs | *Brief for EAR-1: earnest.io on the web* | **OK the brief**, **No** |
| **Plan** | A Weemuu sends its plan at the Plan step | *Duuni's plan for WEE-12: Add a sign-up page* | **OK the plan**, **No** |
| **Question** | A Weemuu asks you something | The Weemuu's question | One button per answer, and **Or answer in your own words** with **Send** |
| **Proposal** | A Weemuu proposes a new task from a project's conversation or task | *Duuni proposes: Add a sign-up page* | **Make it a task**, **No** |
| **Ship** | A Weemuu hands in a task in a project set to **Ship** | *Duuni handed in WEE-12: Add a sign-up page* | **Ship it**, **Send back** |
| **Question** (from Ship) | weemuu couldn't push a hand-in, or a codebase has no CI after your Ship yes | *Weemuu couldn't push WEE-12 yet, so it isn't ready to ship* | **Push again**, **Leave it for now**; or **Check it on this machine**, **Ship without checks**, **Leave it for now** |
| **Question** (Mark done) | You asked the Tech Lead to mark a task at Ship done, and its pull request isn't merged | *Mark EAR-28 done? catalog-api #11 isn't merged* | **Mark it done**, **Leave it open**. Only your answer closes it; Weemuu doesn't merge, and the pull request stays open on GitHub |
| **Result to review** | A Weemuu hands in a task in a project at **Work**, or closes a task with nothing to push | *Duuni handed in WEE-12: Add a sign-up page* | **Done**, **Send back** |
| **Push** | A Weemuu asks Weemuu to push its work or open a pull request, from a conversation or a task (a task never pushes the default branch) | *Duuni wants to make the branch test on example-org/earnest.io* | **Allow** (or **Push to main**, **Force-push main**, **Open it**), **No** |
| **For you** | A plan names a part only you can do, such as making a repo or connecting a host | *For you: Make the repo and connect Amplify* | **Done**, **I can't** |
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
- Screenshots of what is pushed, when the Weemuu took them with **See your work**. Press one to see it full size. Without them the card says *No screenshots came with it.*
- *The project is at Read, so this asks you each time, and only you answer it.* when the project is at **Read**. Such a card comes to you even in Auto, and Duuni never answers it for you.

**Allow** pushes exactly that, once; the Weemuu then goes on and the card says what happened. A force push goes ahead only if the branch on GitHub is still where the card showed it. After one **Allow**, new branches, pushes on them and pull requests on that repo in that conversation go without asking; the default branch and force pushes ask every time. A push can't be undone, so the card has no **Undo** after **Allow**.

### Brief

At the Brief step, the Weemuu that has the task sends you the brief once, with everything the work needs, so that one OK covers it. The card holds:

- The brief: what done means and who does which step.
- What your OK covers, as a list: a new project and the repo you make for it, the other projects' repos it reads, where it goes live, and the server changes it already knows of.
- That the team works in **Auto** on this task, so it doesn't ask you about each command. Pushes, server changes and **Ship** still ask you.

**OK the brief** keeps all of this on the task, and the task goes on to Design. A small task with no design and no plan needs no Brief card.

After your OK, a plan that stays inside the brief is OK'd for you. Its only parts for you check the brief's repo and site. Its card says *OK'd for you: it stays inside the brief you OK'd*, and you can undo it. A plan that needs anything else asks you, as before. When your For you part shows the new repo is ready, Weemuu makes the project from it, at **Ship**, and moves the task there.

### Plan

- What the plan says, then its steps, numbered.
- When the work splits into parts: *It splits into 3 parts. Your OK makes them, and each starts with its builder.* Each part folds open to its story, **Design:**, **APIs and data:** and **Test criteria**.

**OK the plan** lets the Weemuu go on. When the plan has parts, your OK also makes them, each as its own task. **No** goes back to the Weemuu in its conversation.

### Question

- Why the Weemuu asks.
- The answers it offers, two to four, or none. The one it suggests is yellow.
- When it asks about designs it drew: *Duuni made 2 designs. Pick one.*, each design's first screen over its answer, and a link **See … ›** to the board.
- When it asks on a board, such as *Kiko asks on EAR-1.5-B1: How close should Stand get to the A3 sketch?*: one card per question on the board. Answer here or on the board; it's the same answer, and the other closes. When a new version of the board asks again, the old cards go. Its task shows **Waits for you** on Work until you answer.

- When a Weemuu's reply in a conversation ends on a question for you, such as *Duuni asks in "Logo": Where should it go? Or should it replace the bird too?*: one card, with a box for your own words. Your answer goes into the conversation as your own line, and the Weemuu answers it there. Writing in the conversation yourself closes the card too, and so does a newer question in the same conversation.

Weemuu raises a question of its own in two cases:

- **A Weemuu stopped.** *Feeni stopped on WEE-12: the watchdog saw no progress for 45 minutes. What should Feeni try?* The answers are **Go on as you were** and **Stop and tell me where you are**. The same happens when the watchdog sees the same step over and over, or when a run fails. A task's run that only ran past its time limit, or past the output cap, goes on by itself instead, twice in a row at most, with a note in its thread; the third time you get the card.
- **A Weemuu asks to work in Auto.** *Kiko asks to work in Auto.* A Weemuu asks this once, saying why, when your Allow cards keep stopping work it would do anyway. **Put Kiko in Auto** switches Kiko to Auto, and switches its task too if the task had a mode of its own. **Undo** switches both back. **Not now** keeps Kiko where it is, and it won't ask again that week. Only you can answer it.
- **A Weemuu wants to push, but the project is Off.** *Duuni wants to push to example-org/earnest.io, but Website is Off.* **Set it to Work** sets the project to **Work** at once (Undo sets it back), and the Weemuu then asks for the push itself on a **Push** card. **Not now** leaves it.
- **A task stood still.** A task is doing, but nothing runs, nothing is asked and nothing has been said in its thread for 15 minutes. Its Weemuu first gets two more turns that say so; then you get *WEE-12 is stuck at Verify: what should Kiko do?* with the Weemuu's last words. The answers are **Go on, and ask me what you need** and **Stop and tell me where you are**.
- **A Weemuu wants to run a command.** *Kiko wants to run: npm ci --ignore-scripts.* Its mode asks before anything that isn't local work in its own folder (looking around, git's local commands, making folders there run without asking). **Allow for EAR-1.5** lets it run that command (or, for a simple one, that program and subcommand, such as `npm ci …`) until the task is done; **Always allow for Kiko** lets it everywhere, until you undo it; **No** keeps it from trying again. The Weemuu waits for your answer and goes on once you give it. The same command never asks twice, and at most three wait at once per task.
- **Amplify couldn't build it.** *Amplify couldn't build EAR-1*, with the last lines of the build's log. The answers are **Send back to** the Weemuu who built it, **Build again** and **Leave it for now**. Only you answer it. See [Host a site on AWS Amplify](/how-to/amplify/).
- **A Weemuu needs another repo.** A link to the project's page comes first, such as **Open Website ›**. The answers are **Done, it's added** (after you add it on that page) or **Give it Read** (which sets that project to **Read** at once; Undo sets it back) and **Not now**, or **Yes, for this task** and **No** when the repo is in a project already. A yes gives the task a copy of that repo to work in.

Your answer, or your own words, go back to the Weemuu, which goes on in its conversation. When that Weemuu is busy with another task, the answer waits and reaches it as soon as it is free; it is never lost.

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

### For you

A plan can give you a part of the task: something only you can do, such as making a repo on GitHub, connecting a host, or pointing a domain at it. Its card holds:

- Why it is yours, in the planner's words.
- Your steps, numbered, with the exact names and values.
- What Weemuu checks when you press **Done**, such as *When you press Done, Weemuu checks that its GitHub App sees example-org/earnestio-web.*

After a merge, a For you card can also ask you to make the task's site answer (connect the host and the domain). Its **Done** checks that the address answers, and then the Tester looks at the site live. When the site is on AWS Amplify, the card first offers **Add app.example.org to Amplify**; after that it lists the DNS records to add and closes by itself once the address answers. See [Host a site on AWS Amplify](/how-to/amplify/).

**Done** runs that check first. If it doesn't pass, the card stays open and says what's missing, such as adding the repo to Weemuu's GitHub App, or a first commit in a repo that is still empty (press **Add a README** on GitHub). Once it passes, the parts that wait for yours start. **I can't** asks what stops you, and the Weemuu that made the plan finds another way. Only you answer a For you card; the Tech Lead never answers one for you. **Done** can't be undone, because the team has gone on from it.

On Work, your part shows **You** as who has it.

If the brief's repo was made empty before this check came in, Weemuu makes its first commit: a README and *docs/README.md*, written from the brief you OK'd. Then the team has a branch to work from, and it keeps both pages true as it builds. A repo that already has a commit is left alone.

### Can't start

When Weemuu can't give a Weemuu its task's folder, the task's conversation says why, and a Question asks you once: *EAR-1.3 can't start: …*. The Weemuu doesn't answer in the task's conversation without its folder and tools. **Try again** starts it again once you've put it right. **Leave it for now** leaves it. An empty repo is the one cause Weemuu fixes itself, as above.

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

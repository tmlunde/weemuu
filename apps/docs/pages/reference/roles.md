---
title: Roles
summary: The roles a Weemuu can have, when each can be hired, what each does in a task's six steps, and the four ways of thinking.
kind: reference
order: 2
covers:
  - apps/crew-server/src/roles.ts
  - apps/crew-server/src/lean/culture.ts
  - apps/crew-server/src/lean/team.ts
  - apps/crew-server/src/lean/next-hire.ts
  - apps/crew-server/src/lean/gate.ts
  - apps/crew-server/src/lean/keeps.ts
  - apps/web/src/hire.ts
  - apps/web/src/pipeline-view.ts
  - apps/web/src/weemuu-view.ts
---

Every Weemuu has one role. You pick it when you hire: see [Hire a Weemuu](/how-to/hire/).

## The roles

| Role | Name it starts with | Way of thinking it starts with | Can be hired | What the hire page says it does |
|---|---|---|---|---|
| Designer | Feeni | Explorer | Any time | Gets to know you and your customers first, and turns what they need into screens before anything is built. |
| Tech Lead | Duuni | Finisher | Any time | Like a COO: turns the plan into tasks for you to approve and makes sure every one is done right. |
| Writer | Ordo | Finisher | Once a Tech Lead is on the team | Keeps the docs true: the README, how to set up, how things work. Updates them at the end of every plan. |
| Ops | Vakki | Finisher | Once a Tech Lead is on the team | Knows what runs where. Checks the servers after each deploy and tells you when something drifted. |
| Industrial designer | Formi | Explorer | Once a Tech Lead is on the team | Designs physical things in CAD: parts, housings and mechanisms, with drawings and renders you can check. |
| Tester | Kooti | Skeptic | Once a Tech Lead is on the team | Tries to break what the team built, and writes down exactly how, so anyone can repeat it. |
| Engineer | Rakki | Maker | Once a Tech Lead is on the team | Builds what the tasks ask for, front end to back end: small, tested changes that match the design. |

- Setup hires the Tech Lead, Duuni, for you.
- When the name is taken, a new hire gets another name.
- Several Weemuus can share a role.
- You change a Weemuu's way of thinking on its page, under **How … thinks**.

## The team limit

A team holds at most 12 Weemuus. With 12, the hire page says **Your team is full**. Let a Weemuu go on its page to make room.

## Roles in the six steps

A task moves through six steps: Brief, Design, Plan, Build, Verify, Ship. A small task skips Design and Plan. See [From brief to ship](/why/brief-to-ship/).

| Step | Work shows | Who holds it |
|---|---|---|
| Brief | *The Tech Lead writes it* | The Tech Lead |
| Design | *The designer designs* | The Designer, else the Industrial designer |
| Plan | *The Tech Lead plans* | The Tech Lead |
| Build | *The builder builds* | The Weemuu the task or part is given to, else the Engineer, else the Tech Lead |
| Verify | *The tester tries to break it* | The Tester |
| Ship | *The keeper looks, you ship* | The Tech Lead; the hand-in waits for your answer |

When no one on the team has the step's role, the Weemuu that has the task holds it. With one Weemuu, it holds every step.

The Writer and Ops hold no step of their own. They do tasks given to them, and keep their part of a project true.

## Keepers

A keeper keeps a design library or a codebase true. Any Weemuu on the team can keep one, whatever its role. You give it under **Who keeps it**, on the design library or on the project's **Made of** page. When a hand-in touches what a Weemuu keeps, that Weemuu looks first, and its line is on the card you answer.

## Ways of thinking

Every Weemuu has one of four ways of thinking. Each shapes how it works. None overrides a safety rule, a Weemuu's mode or an Allow card.

| Way | What the app says | What the Weemuu is told to do |
|---|---|---|
| Explorer | Asks "what if?" and tries new things. | Bring two or three options, try small experiments, say what you learned. |
| Maker | Gets it built, steady and practical. | Build in small working steps; finish one before the next. |
| Finisher | Plans, checks the details, ships. | Plan in small steps with done-when lines; close loose ends; ship. |
| Skeptic | Questions everything, finds what breaks. | Try to break it before the owner sees it; write down exactly how. |

No role starts as a Maker. Give a Weemuu that way on its page.

People have a way of thinking too. Everyone sets their own on **Team**, under **How do you think?**. **Team** shows the team in four columns, one per way, and says which ways are missing. Nothing forces a mix: you may build any team.

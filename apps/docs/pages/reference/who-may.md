---
title: Who may do what
summary: What the owner, an admin and a member each see and may do, screen by screen.
kind: reference
order: 4
covers:
  - apps/crew-server/src/lean/who-may.ts
  - apps/crew-server/src/lean/work-routes.ts
  - apps/crew-server/src/lean/chats.ts
  - apps/web/src/nav-view.ts
  - apps/web/src/item-card.ts
  - apps/crew-server/src/lean/party-routes.ts
---

A weemuu has one owner. The owner invites everyone else, as an admin or a member: see [Invite people](/how-to/members/).

- **Owner**: everything.
- **Admin**: what a member may, and also invites and removes people, and puts people on projects they are on.
- **Member**: chats with the team, and sees the work and the projects they are on.

Members and admins see only the projects the owner or an admin put them on. A project, task or conversation they may not see is not found, as if it weren't there.

## By screen

| Screen | Owner | Admin | Member |
|---|---|---|---|
| **Needs you** | Sees and answers every card | Not in the menu | Not in the menu |
| A card in a conversation | Answers it | Reads it: *Waits for the owner's answer.* | Reads it: *Waits for the owner's answer.* |
| **Chat** | Every conversation | Conversations they started, and those of their projects and their tasks | Same as admin |
| Writing in a conversation, renaming it, adding a Weemuu | Yes | Yes | Yes |
| A conversation's mode | Changes it | No | No |
| **Work** | Every task, and this month's cost | Tasks of their projects, and this month's cost | Tasks of their projects, without cost |
| **New task**, moving a task | Yes | No | No |
| A live task's release party, and **Watch the party** on its page | Yes | No | No |
| A task's record | Every task | Tasks of their projects, to read | Same as admin |
| **Team** | Every Weemuu and every person | Every Weemuu and every person | Every Weemuu; people: themselves, the owner, and people who share a project with them |
| Their own way of thinking, on **Team** | Sets it | Sets it | Sets it |
| A Weemuu's page, hiring, letting go | Yes | No | No |
| **Company** | Yes | Not in the menu | Not in the menu |
| Projects in the menu | Every project, with who works there now, what waits for you and when it last moved; **+** for a new one; **Organise projects** and **Map my servers** | Their projects, with who works there now and when they last moved; no cards waiting | Same as admin |
| A project's **Conversations**, **Work**, **Made of**, **Show** | Every project | Their projects, to read | Their projects, to read |
| A project's access level | Changes it | No | No |
| People on a project, on **Show** | Adds and takes off | Adds and takes off, on their projects | Reads |
| **Design library** | Reads, comments, approves; changes who keeps it | Reads, for their projects | Reads, for their projects |
| **Connections**, **Servers**, **Tools**, **Lessons** | Yes | Not in the menu | Not in the menu |
| **Members** | Invites, changes roles, removes | Invites, changes roles, removes; never the owner | Not in the menu |
| Setup (**Set up Weemuu**) | Yes | No | No |

The menu follows the same rules: an admin's **Setup** holds only **Members**; a member has no **Setup**, and neither sees **Needs you** or **Company**.

## The rule underneath

Every request to weemuu is the owner's alone unless it is named as open to admins or members. A new screen is owner only until someone opens it on purpose. Emails never show on **Team**.

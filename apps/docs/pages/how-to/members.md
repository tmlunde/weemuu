---
title: Invite people to your weemuu
summary: Invite someone by link or email as a Member or an Admin, change their role, remove them, or cancel an invite.
kind: how-to
order: 15
verified: 0.2.0-rc.46
covers:
  - apps/web/src/members.ts
  - apps/web/src/members-view.ts
  - apps/web/src/team.ts
  - apps/crew-server/src/lean/members.ts
---

The owner and admins manage members. Open **Setup** › **Members** (on a phone, **More** › **Members**), or press **Invite someone** on **Team**.

People sign in through weemuu.com. If the page says *Sign-in through weemuu.com isn't set up on this server yet, so invite links can't be made.*, you can't invite anyone yet.


![Members: the invite panel, the members and an open invite](/shots/members.png)

## Invite someone

1. Under **Invite people to** your team's name, pick **Join as**: **Member** or **Admin**.
2. Pick **Expires after**: **1 day**, **7 days** or **30 days**. It starts at 7 days.
3. Either:
   - press **Make an invite link**, then **Copy link**, and send the link to the person yourself, or
   - write their email in **Or send it to an email** and press **Send**.

An invite works once, for the person you send it to.

| Role | May |
|---|---|
| **Member** | chat with the team, and see the work and the projects |
| **Admin** | the same, and invite and remove people |

Only you, the owner, change Setup, access and what the Weemuus may do. What each role sees is in [Who may do what](/reference/who-may/).

## Change someone's role

1. Under **Members**, find the person.
2. Pick **Member** or **Admin** in their row.

It counts at once. Nobody can change the owner's role or their own.

## Remove someone

1. Press **Remove** in their row.
2. Read *Remove Ada? They are signed out at once and can't come back without a new invite.*
3. Press **Remove Ada**, or **Keep** to change your mind.

## Cancel an invite

Invites not used yet are listed under **Invited**, with who it is for and when it expires.

- Press **Copy link** to copy the link again.
- Press **Cancel** to cancel it. Its link no longer works.

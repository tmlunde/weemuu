---
title: Check your servers and fix what needs a look
summary: See how each server is doing, check it now or on a schedule, and have the Tech Lead plan a fix for your yes.
kind: how-to
order: 27
verified: 0.2.0-rc.46
covers:
  - apps/web/src/servers.ts
  - apps/web/src/servers-view.ts
  - apps/crew-server/src/lean/servers.ts
---

Open **Servers** under **Setup** in the sidebar. Weemuus read your servers freely; a change asks you once per task. At a task's Verify step, nothing changes a server.


![Servers: the list, with one server open beside it](/shots/servers.png)

## Read the list

Each server shows how it stands:

- **All running**: nothing needs a look.
- **N needs a look** or **N need a look**: see below.
- **Checking…**, **Check failed** or **Not checked yet**.

Press a server to open it. With no server, the page says *No server is connected yet.* Press **Add a server**, or **+ Connect a server** under the list. See [Connect a server](/how-to/connect-server/). To add the machine weemuu runs on, press **Check the server Weemuu runs on**.

## Read one server

A server's page shows:

- **How it's doing**: **Memory**, **Disk** and **Load**.
- **What runs here**: its services and containers. Press **Show the system's own services** to see the rest.
- **Deploys**: the folders checked out from git, marked **Behind main** when they are.
- **Projects here**: the projects linked to it.
- **What Weemuus may do here**: what they may read and change. **Who may change things, in Connections** opens the server's connection.
- **Fixes**: fixes for this server, marked **Waiting for your yes**, **Working** or **Done**.

## Check it now, or on a schedule

- Press **Check now** to check it at once.
- Under **Check it**, pick **Only when I press Check now**, **Every hour**, **Every 6 hours** or **Once a day**.

## Fix what needs a look

**Needs a look** lists what is wrong: a stopped service, a service that keeps restarting, a disk 80% full or more, memory 90% used or more, or a deploy behind main.

1. Press **Ask … to look**, such as **Ask Duuni to look**. With several problems it says **Ask Duuni to look at all N**. To ask about one problem only, press **Ask** beside it.
2. The page says *Asked … to plan the fix. It comes to you for a yes.* Press **Open the chat** to follow it.
3. The Tech Lead's plan, with the exact commands, comes to you in [Your turn on Work](/how-to/answer-needs-you/). Nothing changes on the server before your yes.

The fix then shows under **Fixes**.

## Mark something as fine

If a problem is on purpose, such as a service you stopped, press **It's fine** beside it. The page says *Noted: … is fine. It won't count again.*

It moves to **Checked and fine**. Open that list and press **Undo** to count it again.

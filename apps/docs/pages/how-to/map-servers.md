---
title: Map your servers into projects
summary: Have the Tech Lead read what runs on your servers and propose projects, then keep what's right and create them.
kind: how-to
order: 28
verified: 0.2.0-rc.46
covers:
  - apps/web/src/map-servers.ts
  - apps/web/src/map-servers-view.ts
  - apps/web/src/project-board.ts
  - apps/crew-server/src/lean/map.ts
---

You need a Tech Lead and at least one connected server. The Tech Lead matches what runs to your GitHub repos. See [Hire a Weemuu](/how-to/hire/), [Connect a server](/how-to/connect-server/) and [Connect GitHub](/how-to/connect-github/). Only you can map servers.

Nothing is made until you say so. The scan only reads: nothing on the servers changes.

## Ask for the map

1. In the sidebar, press the **…** beside **Projects**, then **Map my servers**. Or press **Map my servers** on the Servers page.
2. Under **Your main projects**, write your main projects, separated by commas, such as `Acme, Bluebird`.
3. Optional: under **Anything to know (optional)**, tell the Tech Lead what helps, such as which server is an old test.
4. Press **Scan the servers**.

It takes about a minute and counts as one of the Tech Lead's chats. The page shows **Scanning · read only** and a line for each server. You can leave the page and come back: the sidebar says **Map my servers · N waiting** when the map is ready.

## Shape the proposal

The page says *Here's what I found:* and shows the proposed projects under your main projects:

- **Running on your servers**: projects tied to something that runs or is served. These are ticked.
- **On GitHub only**: repos that don't run on a server Weemuu read. Open it to see them.
- **Repos I couldn't place**.

Then:

1. Untick a project to leave it out. Press **Why** under a project to see why it was proposed.
2. To move a repo, drag it to another project, or tap it and press **Move here**. Drop it on **New project** under a main project to make a new one.
3. To leave a repo out, tap it and press **Leave out**.
4. Tap a project's name to rename it.

A project you already have is placed under its main project, not made again.

## Create the projects

Press **Create N projects**. When some are projects you already have, it says **Create N projects, place M**.

The page says *Created N projects*. Each new one copies its repos and reads them, linked to its servers. They start at **Read**. See [Set what the team may do on a project](/how-to/access-levels/).

## Ask again

If the map is wrong, open **Not right? Tell the Tech Lead and ask again**, write where things belong in a sentence, and press **Ask again**. After you've created projects, open **Map the servers again** to do the same.

Without a Tech Lead, the page says *There's no Tech Lead yet. Hire one first, then ask again.*

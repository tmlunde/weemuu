---
title: See which projects are alive
summary: Read at a glance in the sidebar who works where now, what waits for you, what moved lately, and what has gone quiet.
kind: how-to
order: 29
verified: 0.2.0-rc.72
covers:
  - apps/web/src/nav.ts
  - apps/web/src/nav-view.ts
  - apps/web/src/nav.css
  - apps/crew-server/src/lean/shell.ts
---

Every project in the sidebar shows how alive it is. Its place never changes: brands and projects keep their order, and only the row changes.

## Read a project's row

- **A face, breathing**: that Weemuu is working on the project now. Two faces overlap when two work there.
- **A yellow dot, name in bold**: a card waits for you on the project, in **Your turn** on Work.
- **A solid dot**: something happened there in the last 7 days.
- **A ring, lighter name**: the last thing happened 8 to 28 days ago.
- **A dashed ring**: nothing for more than 28 days. The project is in **Quiet**.

Something happened means a Weemuu started or finished work there, someone wrote in one of its chats, one of its tasks changed, or a card was opened or answered. Opening the project yourself doesn't count.

Hold the pointer over a row to see how long ago, such as *3 h* or *16 d*. On a project someone works on, it says who and for how long, such as *Duuni · 12 min*.

A screen reader hears the same in words, such as *earnest.io web, Duuni working now* or *earnest.io atlas, quiet, last active 5 weeks ago*.

## Find a quiet project

Projects untouched for more than 28 days leave their brand for **Quiet** at the end of **Projects**. A brand whose projects are all quiet goes there whole, with its **Design library**.

1. Press **Quiet · N** to open it. It stays open until you close it.
2. Press a project to open it.

A quiet project goes back to its place in its brand the moment anything happens there. The project you have open never moves to **Quiet**.

## See changes as they happen

The sidebar reads the projects again every 15 seconds while the page is in view, and when you come back to the page. When a Weemuu starts, its face takes the dot's place. When it finishes, the dot lands in its colour and settles. A new card's yellow dot hops in once, with the count on **Needs you**.

A folded brand shows the faces of whoever works inside it, and the yellow dot when something waits.

With reduced motion turned on in your system settings, nothing breathes or hops. The rows and the words change all the same.

---
title: Organise your projects
summary: Move repos between projects, rename projects and put them under main projects, then save it all at once.
kind: how-to
order: 22
verified: 0.2.0-rc.46
covers:
  - apps/web/src/organise.ts
  - apps/web/src/organise-view.ts
  - apps/web/src/project-board.ts
  - apps/crew-server/src/lean/projects.ts
---

Only you can organise projects. Nothing changes until you save.

## Steps

1. In the sidebar, press the **…** beside **Projects**, then **Organise projects**.
2. To move a repo to another project, drag it there. Or tap the repo, then press **Move here** on the project you want.
3. To rename a project or a main project, tap its name and type.
4. To put a project under another main project, pick it in the project's **Under** list.
5. To add a main project, press **+ New main project** and name it. To make a project from a new repo, press **+ New project**.
6. To take your last change back, press **Undo**.
7. Press **Save N changes**. The button says **Nothing to save** when nothing changed.

The page says *Saved.* When repos moved, it also says which projects Weemuu reads again.

## A move that is refused

A repo can't move into a project where the team may do more with it. The page says *A repo can't move into a project where the team may do more with it. Lower that project's level first.* Lower that project's level in [Set what the team may do on a project](/how-to/access-levels/), then try again.

A project with work going on says so under its name, and takes no repo until that work is done.

## No projects yet

The page says *No projects yet. Make one from New project, or let the Tech Lead propose them from Map my servers.* See [Start a project from a GitHub repo](/how-to/new-project/) or [Map your servers into projects](/how-to/map-servers/).

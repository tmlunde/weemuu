---
title: Your first project
summary: Connect GitHub, make a project from a repo, let the team read it, and ask Duuni about it.
kind: tutorial
order: 2
verified: 0.2.0-rc.46
covers:
  - apps/web/src/connections-github.ts
  - apps/web/src/new-project.ts
  - apps/web/src/project.ts
  - apps/crew-server/src/lean/access.ts
---

In this lesson you give the team a repo to read. At the end, Duuni has read it and you can ask about it. Nothing in the repo changes.

You need weemuu set up, as in [Your first hour](/start/first-hour/), and a GitHub repo of yours.

## 1. Connect GitHub

1. In the menu, open **Setup**, then **Connections**.
2. Press **Add a connection**, then **Connect GitHub**.
3. GitHub opens. Pick the repos weemuu may see and confirm. You come back to Connections.

weemuu reads only the repos you tick. It never pushes anything you haven't said yes to.

## 2. Make a project

1. In the sidebar, next to **Projects**, press **+** (New project).
2. Under **New project from GitHub**, pick your repo. Use **Find a repo** if the list is long.
3. Give it a **Project name**.
4. Under **What the team may do**, leave it at **Read**: *The team reads the code and answers. Nothing changes.*
5. Press **Create project**. Pressing Create is your yes to that level.

The next screen asks **Which servers does it run on?** Press **Skip for now**. Then **Under way** shows each step as it happens. When it is done, press **Open the project**.

## 3. See what it is made of

Open the project's **Made of** tab. It shows *What your project is made of*: **What it is**, **Its parts**, and what lies outside the repo. Duuni wrote it by reading the repo.


![Made of for a project: the access level, what it is, its parts and where it runs](/shots/project-made-of.png)

## 4. Ask Duuni about it

Press **Discuss with the Tech Lead** and ask, for example:

> Where would a new developer start?

Duuni answers from the code. Because the project is at **Read**, nobody changes anything.

## What you have now

A project the team can read and talk about. When you want the team to change code, raise its level to **Work**: see [Set what the team may do on a project](/how-to/access-levels/).

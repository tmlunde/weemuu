---
title: Start a project from a GitHub repo
summary: Make a project from one to five of your GitHub repos, link its servers, and watch weemuu read it.
kind: how-to
order: 21
verified: 0.2.0-rc.46
covers:
  - apps/web/src/new-project.ts
  - apps/web/src/onboarding-view.ts
  - apps/web/src/access-picker.ts
  - apps/crew-server/src/lean/projects.ts
---

Only you can make a project. You need GitHub connected first: see [Connect GitHub](/how-to/connect-github/). Without it, the page says *Connect GitHub first. It takes a minute, all in the browser.* and offers **Connect GitHub**.

New project has three steps: **Repos**, **Servers** and **Under way**.


![New project from GitHub: a repo picked, the name, and What the team may do set to Read](/shots/new-project.png)

## 1. Repos

1. In the sidebar, press the **+** beside **Projects**. The page is *New project from GitHub*.
2. Tick 1 to 5 repos. Type in **Find a repo** to narrow the list.
   - A repo already in a project says *In … already*, with **Open …**.
   - A repo Weemuu may not read yet says *Not shared with Weemuu yet*. Press **Share it in Connections** to share it.
3. Write a **Project name**.
4. If you have main projects, pick one under **Main project**, or **None**.
5. Under **Who works on it**, pick who **Maps the architecture** and who **Collects the designs**, or leave **No one yet**. Weemuu reads the repos itself either way.
6. Under **What the team may do**, pick **Off**, **Read**, **Work** or **Ship**. It starts at **Read**. See [Set what the team may do on a project](/how-to/access-levels/).
7. Press **Create project**. Pressing it is your yes to the level you picked.

## 2. Servers

The page asks *Which servers does it run on?*

1. Tick the servers it runs on. Servers the repo names are marked **Named in the repo**.
2. Leave **Check this server** on to let Weemuu check what runs there.
3. Optional: under **Deploy folders (optional)**, write where the project is checked out on that server, one per line.
4. Press **Save and continue**, or **Skip for now**.

With no server connected yet, the page says *No servers are connected yet. Add one in Connections, or skip this for now.* Press **Continue**. See [Connect a server](/how-to/connect-server/).

## 3. Under way

The page shows each step, as it happens: **Copy the repos from GitHub**, **Read the repos' structure**, **Servers** and **Map what runs where on the servers**.

- If a step says *Didn't work*, press **Retry**.
- Press **Link servers** to go back to the servers step.
- Press **See what runs where** once the servers are mapped.
- Press **Open the project** to go to it.

A project set to Off waits here: it goes on by itself once you raise it to Read or more.

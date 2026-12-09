---
title: Set what the team may do on a project
summary: Pick a project's access level, Off, Read, Work or Ship, and know what each one lets weemuu do with its code.
kind: how-to
order: 20
verified: 0.2.0-rc.46
covers:
  - apps/web/src/project.ts
  - apps/web/src/access-view.ts
  - apps/web/src/madeof-view.ts
  - apps/crew-server/src/lean/access.ts
  - apps/crew-server/src/lean/ship.ts
---

Each project has one access level. Only you can change it. Members and admins see it but can't change it.


![What may the team do on Photon Scan? Off, Read, Work and Ship](/shots/access-dialog.png)

## Steps

1. Open the project and its **Made of** tab.
2. Press **Access** at the top right. It shows the level now, such as **Access Read**.
3. In *What may the team do on …?*, press the level you want:
   - **Off**: *Nobody reads it.*
   - **Read**: *The team reads the code and answers. Nothing changes.*
   - **Work**: *Plans and builds. Weemuu pushes weemuu/ branches and opens pull requests you review and merge.*
   - **Ship**: *As Work. After your Ship yes, Weemuu merges once checks pass.*
4. Press **Set it to …** to change it, or **Keep …** to leave it as it is.

The page then says *… is at … now. It's logged.*

A project that is Off shows *Let the team read …* in Made of. Press **Set it to Read** there to raise it in one step. Once a project is at Read or more, weemuu copies its repos by itself within a minute, including a repo you add later, and tries again if GitHub didn't answer. A Weemuu that wants to push in a project that is Off asks you with **Set it to Work**, which sets the level at once (Undo sets it back).

## Lowering a level

When you pick a lower level, the window warns: *Plans under way stop at their next step.* Work already handed in is not undone.

Nothing raises a level by itself. A Weemuu can never change it; only your press does.

## What each level allows with the code

| Level | Read the code | Push a `weemuu/` branch and open a pull request | Merge |
| --- | --- | --- | --- |
| Off | No | No | No |
| Read | Yes | Only after your **Allow** on its **Push** card, each time | No |
| Work | Yes | Yes, after you approve the result | No: you merge on GitHub |
| Ship | Yes | Yes, after you approve the result | Yes, after your Ship yes, once checks pass |

At Work and Ship, a task's hand-in goes to a new `weemuu/` branch. At Read, a Weemuu can still ask to push a branch, such as `test` for a test site. Each push waits for your **Allow** on a **Push** card with screenshots of what is pushed, in every mode, and only you can answer it. In a conversation, a Weemuu may also ask to push other branches, the default branch, or with force: each waits for your **Allow** on a **Push** card, and the default branch and force pushes ask every time. Weemuu never changes files in `.github/`. A Weemuu never pushes; it hands its work to Weemuu, which pushes it. Weemuu merges only the commit that was handed in, and only once checks pass, or once you said the repo runs none.

See also: [Nothing ships without your yes](/why/your-yes/).

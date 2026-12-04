# Weemuus act: a shell in every chat, their own repo, git behind one Allow

about a chat where Duuni answered "I can't create the branch from here … do it
yourself in GitHub": "I want it to behave like you (run commands on terminal, etc) and fix
problems." Then: "it should find the relevant repo (weemuu already has them). So I should allow it
to push to the default branch, and force push. Remember weemuu is for small teams building their
organization with AI agents."

The rule this plan follows is Claude Code's own: **do the work; ask before anything outward-facing,
in one click, never with a how-to.** An answer that tells the owner to do a step themselves is a
bug, unless only a person can do that step (a payment, a sign-in).

## Why Duuni couldn't act (today)

- A chat reply runs with `--tools ""`, or with Read/Glob/Grep on a project's plain copy
  (lean/chats.ts reply). It has no shell and no working copy.
- A server's chat has no project, so it gets no repo at all.
- Only `hand_in` pushes, from a task run, to `weemuu/<agent>/<branch>`, never forced and never
  to the default branch (hire/branch-push.ts).

## 1. Every chat has a work folder and a shell

A chat's Weemuu works in the thread's own folder, `<data>/chats/<chat id>`, which is kept across
turns like a task's copy. It works there with the same profile a task run gets (hire/runconfig.ts
`runConfig`, freedom "free"): Bash, Edit and Write inside the folder; the sandbox switch per Weemuu
(boxed: bwrap with only its folders; off: `CREW_AGENT_USER`, clean env, the start-up self-check).
Nothing outside the folder changes. Its kits' programs are on its PATH, as in a task run.
Coffee chats and guests stay as they are, with no shell.

## 2. It finds the repo itself

The chat's system prompt lists every repo Weemuu has, with its project and access level. A new
chat tool, `use_repo { repo }`, makes a working copy of one of them in the chat's folder
(`<chat folder>/<owner>__<name>`, from Weemuu's own clone, as task copies are made), checked out
on the default branch, and answers with the path. Rules:
- The project is at **Read** or more: it gets the copy at once.
- The project is **Off**: a Needs you card, "Duuni asks to use earnest.io/app here". On the owner's
  yes the copy is made and the Weemuu is resumed (the same resume path as ssh's Allow).
- A repo Weemuu doesn't have: it says so and offers `request_repo`'s card (connect it on Connections).

So in the thread from the screenshot, Duuni calls `use_repo("…/earnest.io")`, makes `test` from
`main` locally, and asks to push it.

## 3. `git`: weemuu does the outward part, after the owner's yes

The agent never holds a token. A new tool, `git`, used from task runs and chats, takes one exact
outward action on a repo copy in the run's own folders:

| action | what weemuu runs |
|---|---|
| `push { repo, branch, from }` | pushes the copy's commit `from` (a branch or commit in its copy) to `branch` on GitHub |
| `push { …, force: true }` | the same with `--force-with-lease=<branch>:<sha seen when asked>` |
| `pull_request { repo, branch, base, title, body }` | opens a pull request |

**The ask.** Every `git` action is held, and its card goes in the thread and in Needs you. The card
says exactly what will happen: the repo, the branch, "new branch from main@3f2a1c0" / "moves main
from 3f2a1c0 to 9b8e7d1 (2 commits)" / "**overwrites** test: 3 commits on GitHub go". It has
**Allow** and **No**. On Allow weemuu runs exactly that action, logs it before and after (audit_event,
as the broker does) and resumes the Weemuu with the result.

- **A new branch or a fast-forward of a branch that isn't the default:** one Allow covers this repo for
  the rest of the task, or the rest of the thread (like ssh's Allow). In Auto mode with the repo's
  "Weemuus may push" switch on, it doesn't ask.
- **The default branch, and any force push:** these always ask, every time, in every mode. The card
  says it in words ("This changes main, what's live").
- **Never:** `.github/` changes (the GitHub App has no workflow permission, and workflows run with
  secrets), deleting a branch, tags, or a repo the run has no copy of.

A force push uses the SHA shown on the card as its lease. If the branch moved after the owner looked,
GitHub refuses, and the Weemuu is told so: nothing that the owner didn't see is overwritten.

`hand_in` stays as it is (its weemuu/ branch, its pull request and Ship). `git` is for everything
else a small team asks for: a `test` branch, a hotfix straight on main, tidying a branch.

## 4. The words

The chat system prompt says: you have a shell in your folder; find the repo with `use_repo`; do the
work; for anything outward-facing use `git` or `ssh` and let the card ask. Don't send the owner
steps they could Allow instead.

## 5. Build order (each its own diff; 1, 2 and 3 are safety rules and go separately)

1. Chats: the work folder and the shell (lean/chats.ts reply, wire/lean.ts). Tests: a chat run's
   profile is the task profile with only the chat's folder; coffee stays without tools.
2. `use_repo` (names.ts LEAN_CHAT_TOOLS, mcp.ts, lean/task-tools.ts or a new lean/chat-repos.ts), the
   access check, the Off card.
3. `git`: hire/git-actions.ts (push with lease, never `.github/`), the gate (lean/items.ts: an
   `outward` item; the default branch and force are never covered by a standing Allow), routes,
   audit log, resume. Tests for each refusal.
4. The card in the web app (item-card.ts): the exact action, the commits, the red words for main and force.
5. Prompt and docs (docs.weemuu.com: "What Weemuus may do"), CLAUDE.md's safety rule 2.

## What changes in the safety rules

Rule 2 (Code) becomes: weemuu pushes after the owner's yes, never the agent: `weemuu/` branches
through hand_in and Ship, and any other branch through `git`'s Allow. The default branch and force
pushes ask every time, force only with a lease on what the owner saw. It never touches `.github/`.

## As built (4 Dec)

- 1, 2, 3, 4 and 5 are in, each its own commit. `git` is for a conversation only: a task still hands in
  with `hand_in` (its weemuu/ branch and Ship), and `git` from a task run says so.
- After one Allow in a thread, new branches, fast-forwards and pull requests on that repo in that
  thread run without asking. There is no per-repo Auto switch yet.
- A thread's copy isn't refreshed: running git as weemuu's own user in a folder the agent writes
  could run a hook or config the agent planted. Follow-up: a fresh copy beside the old one, made
  the same way use_repo makes the first.
- A force push carries `--force-with-lease=<ref>:<tip shown>` and no `+` refspec: with `+`, git
  forces past a stale lease (seen on git 2.54; hire/git-push.test.ts keeps it).


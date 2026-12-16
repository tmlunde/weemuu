---
title: Why Weemuus aren't in a box
summary: Weemuus work like Claude Code on your server, as their own user and without your keys; the sandbox is a switch for when you want one.
kind: why
order: 3
covers:
  - scripts/install.sh
  - apps/crew-server/src/runs/agent-user.ts
  - apps/crew-server/src/hire/runconfig.ts
  - scripts/agent-user.sh
  - apps/web/src/weemuu-view.ts
---

A Weemuu runs Claude Code. By default it works the way Claude Code works for a developer: it can look around, read, run tools and build in its work folder. A Weemuu locked in a tiny box can't do the job of a Tech Lead, Ops or a Tester.

## Free to work, never holding the keys

With the sandbox **Off** (the default), a Weemuu *works like Claude Code on the server, as its own user, without access to Weemuu's keys*. That user is a separate account on a Linux server. An admin makes it once, with the line the installer shows (`sudo bash scripts/agent-user.sh …`), because it needs root. It can't read weemuu's settings, its key vault or its SSH keys. weemuu checks this at start and refuses to run a Weemuu without a sandbox if that user could read them.

weemuu also uses that user to clear up after it: the installs an ended task or an idle conversation left, and that user's old temp folders. It removes only inside weemuu's task folder and /tmp, and never a folder a run still writes in.

Until that line has run, and on a Mac, a Weemuu runs as weemuu's own user, with a clean environment. It still gets no key from weemuu, but nothing stops it reading files that user can read. Run the line, or turn the sandbox on.

So a Weemuu can work freely, but anything that needs a key goes through weemuu itself:

- weemuu, not the Weemuu, pushes branches and opens pull requests, from a task or a conversation.
- weemuu, not the Weemuu, runs commands on your servers, through its own connection.
- Each of those asks you first, as described in [Nothing ships without your yes](/why/your-yes/).

## When you want a box

Turn the sandbox **On** for one Weemuu and it *runs inside a box (bwrap) with only its work folder*. That is useful for a Weemuu you are trying out, or for work on something sensitive. See [Turn the sandbox on for one Weemuu](/how-to/sandbox/).

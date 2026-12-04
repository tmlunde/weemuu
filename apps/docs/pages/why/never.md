---
title: What a Weemuu can never do
summary: The limits weemuu enforces on every Weemuu, whatever its mode, its grants or its instructions.
kind: why
order: 4
covers:
  - apps/crew-server/src/lean/ship.ts
  - apps/crew-server/src/lean/access.ts
  - apps/crew-server/src/broker/ssh.ts
  - apps/crew-server/src/connections/github-app.ts
---

These hold in every mode, including **Auto**. They are enforced by weemuu's server, not by asking the Weemuu nicely.

## Keys

- A Weemuu never sees a key, token or password. weemuu holds them and acts for the Weemuu.
- Agents never push. They hand their work to weemuu, which pushes it.

## Code

- A task's hand-in goes to weemuu's own branch, named `weemuu/…`.
- Any other push, from a conversation, waits for your **Allow** on a **Push** card that says exactly what happens. A push to the default branch and every force push ask every time, in every mode. A force push goes ahead only if the branch on GitHub is still where the card showed it.
- Nothing weemuu pushes includes anything in `.github/`, where a repo's automation lives.
- weemuu pushes only in a project at **Work** or **Ship**, and merges only in a project at **Ship**, after your **Ship it**, at the commit that was checked, once checks pass, and never a draft.
- The token for a push is for that one repo, and lasts an hour.

## Servers

- Any Weemuu may run the read-only checks on a server weemuu knows. A change needs a **Read and change** grant or your **Allow for this task**.
- In **Plan** mode, nothing on a server changes.
- Every command and its result is logged with the Weemuu's name.
- A refused command is final. The Weemuu asks you instead of trying another way.

## Levels and rules

- Nothing raises a project's access level by itself.
- A company's culture never overrides a safety rule, a Weemuu's mode or an Allow card.

See also: [Why Weemuus aren't in a box](/why/not-in-a-box/).

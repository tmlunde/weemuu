---
title: Change how a Weemuu works
summary: Open a Weemuu's page to change its mode, model, skills, way of thinking, personality, notes, hand and face, or to let it go.
kind: how-to
order: 11
verified: 0.2.0-rc.46
covers:
  - apps/web/src/weemuu.ts
  - apps/web/src/team.ts
  - apps/web/src/weemuu-view.ts
  - apps/crew-server/src/lean/team.ts
  - apps/crew-server/src/lean/team-routes.ts
---

Only the owner changes a Weemuu.


![Duuni’s page: the face, Talk to Duuni, and the rows that open](/shots/weemuu-page.png)

## Open its page

1. Open **Team**, under **More** on a phone.
2. Press the Weemuu's row. Each row says what the Weemuu is doing now, as Work does, such as *On WEE-12.2 · writing* or *Stopped · WEE-8*. Its page opens with its face, name, role and what it is doing now.

The page is a list of rows. Press a row to open it.

## Change a setting

| To change | Open | Then |
|---|---|---|
| How much it asks you | **Mode** | Press **Plan**, **Design**, **Manual**, **Accept edits** or **Auto**. Each shows one line on what it means. The modes are in [Modes](/reference/modes/). |
| The model its tasks run on | **Model and tools** | Under **Model**, press **Opus** or **Sonnet**. Its chats don't change. |
| Its skills | **Skills** | Press a skill to turn it on or off. |
| Its way of thinking | **How Kooti thinks** | Press **Explorer**, **Maker**, **Finisher** or **Skeptic**. |
| How it sounds in a conversation with sound on | **Voice** | Press **Its own** or a voice near it, such as **Higher** or **Rounder**. Each says its name; the one you press is saved. |
| Its personality or values | **About** | Press **Edit** beside **Personality** or **Values**, write, and press **Save**. |
| What it remembers | **About** | Under **What Kooti remembers**, write a note, such as *Uses pnpm, never npm*, and press **+ Add a note**. Press **Remove** beside a note to drop it. |
| Its handwriting | **About** | Under **Hand**, press **Adjust**, move **Informal** and **Bounce**, and press **Save**. |
| Its face | the face at the top | Press the face, pick a **Colour** and **Ears**, and press **Save**. **Use the cast's face** goes back to its first face. |

Kooti stands for the Weemuu's name.

Its way of thinking also shows in how its face moves. An explorer glances around and peeks, a maker bounces and fidgets, a finisher keeps steady and nods, and a skeptic is slow, with one brow up. Now and then it stretches, yawns or hums while it waits. With reduced motion turned on in your system settings, the faces stay still.

Each change is saved at once. A message says when it counts, such as *Kooti works in Auto mode from its next start. It's logged.* Press **Undo** in that message to take the change back.

Notes have no Undo: press **Remove** instead. They are read before every task. A Weemuu keeps 25 notes at most.

**Model and tools** also shows its **Programs**, a link to **Kooti's tools**, and what it has **Spent this month**. To give it a program or a tool, see [Give a Weemuu a program or a tool](/how-to/tools/). The sandbox switch is under **Mode**: see [Turn the sandbox on for one Weemuu](/how-to/sandbox/).

## Let a Weemuu go

1. On its page, press **Let Kooti go…** at the bottom.
2. Read *Let Kooti go? Kooti stops now and leaves the team. Its records and memory stay.*
3. Press **Let Kooti go**, or **Keep Kooti** to change your mind.

Weemuu goes back to Team. Letting a Weemuu go makes room on a full team.

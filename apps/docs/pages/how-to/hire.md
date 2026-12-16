---
title: Hire a Weemuu
summary: Pick the Weemuu that weemuu suggests or a role of your own, meet them first if you like, and hire them onto your team.
kind: how-to
order: 10
verified: 0.2.0-rc.46
covers:
  - apps/web/src/hire.ts
  - apps/web/src/hire-view.ts
  - apps/web/src/hire-meet.ts
  - apps/web/src/hire-try.ts
  - apps/web/src/voice-picker.ts
  - apps/web/src/team.ts
  - apps/crew-server/src/lean/team.ts
  - apps/crew-server/src/lean/next-hire.ts
  - apps/crew-server/src/roles.ts
---

Only the owner hires.


![Who’s next?, suggesting Kooti, a Tester, with Meet and Hire](/shots/hire.png)

## Steps

1. Open **Team** (under **More** on a phone) and press the **Who's next?** row. It says *Weemuu suggests …* with a name and a role. On a team with nobody on it yet, Team shows the suggestion itself.
2. Read the suggestion: a face, a name, the role and the way they think (such as *Tester · Skeptic*), and one line on why.
3. To hire another role instead, press it in the row of roles under the face. Press it again to go back to the suggestion.
4. To meet them first, press **Meet** followed by the name, such as **Meet Kooti**. You see who they are and a sample reply in their voice. On Meet you can:
   - open **About** to change their **Name**, **How they work** and **What they care about**
   - write in the line under the reply what to change, such as *a bit more playful*, and send it
   - press **Try Kooti first** to see how they handle **The brief** for their role
5. Under **Voice**, press **Its own** or one of the voices near it, such as **Higher**, **Lower**, **Chirpy** or **Flutter**, to hear them say their name. The one picked is how they sound in a conversation with sound on. You can change it later on their page, under **Voice**.
6. Press **Hire** followed by the name, such as **Hire Kooti**.

The page says *Kooti joined*. Press **Chat with Kooti** to give them a first task, or **See the team**.

## Describe someone in your own words

1. On **Who's next?**, open **I know who I want…**.
2. Under **Who do you want? One sentence.**, write one sentence, such as "A writer who keeps manuals short and plain."
3. Press **Draft**. Meet opens with a Weemuu drafted from your sentence. Go on from step 4 above.

Drafting needs Claude. While Claude isn't connected, the row says *I know who I want… (needs Claude)*.

## What happens after you hire

- The Weemuu is live at once, in **Manual** mode: it asks before every outward action. Change that on its page: see [Change how a Weemuu works](/how-to/weemuu-settings/).
- While Claude isn't connected, the page says *Claude isn't connected. Hires start work once it is.*

## Which roles you can hire

The Designer and the Tech Lead are open from the start. The Writer, Ops, Industrial designer, Tester and Engineer open once a Tech Lead is on the team. Two Weemuus may share a role, but not a name. The roles are listed in [Roles](/reference/roles/).

## When the team is full

A team holds 12 Weemuus. Then the page says *Your team is full*. Let one go on its page to make room: see [Let a Weemuu go](/how-to/weemuu-settings/#let-a-weemuu-go).

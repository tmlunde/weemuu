---
title: Your first hour
summary: Install weemuu, set it up in the browser, meet Duuni your Tech Lead, and hire a designer.
kind: tutorial
order: 1
verified: 0.2.0-rc.46
covers:
  - scripts/install.sh
  - apps/web/src/setup.ts
  - apps/web/src/setup-claim.ts
  - apps/web/src/setup-claude.ts
  - apps/web/src/setup-land.ts
  - apps/web/src/hire.ts
---

In this lesson you install weemuu on a server, set it up, talk to your Tech Lead and hire your first designer. At the end you have a team of two and you know where they ask for you.

You need:

- A Linux server or a Mac, and an ordinary user on it. No sudo is needed.
- A Claude plan. Your Weemuus run Claude Code on your own plan.

GitHub, your servers and Telegram are optional. You can skip them today.

## 1. Install weemuu

On the server, as your ordinary user, run:

```sh
curl -fsSL https://weemuu.com/install | sh
```

To give it its own address, add it at the end: `curl -fsSL https://weemuu.com/install | sh -s -- --domain team.example.com`.

The install ends by printing one link. Open that link in your browser. It works once, for an hour.

## 2. Create your Weemuu

The link opens **Create your Weemuu**.

1. Type **Your name** and a **Password** of at least 12 characters. Your password stays on this server; weemuu keeps only a hash of it.
2. Press **Create your Weemuu**.
3. Under **Your company or team**, type the name of your team and press **Create**.


![Create your Weemuu: your name and a password](/shots/setup-claim.png)

## 3. Tell weemuu who you are

On **Who's the boss?**, fill in **Name** and **What you do**, and press **Continue**. Duuni, your Tech Lead-to-be, answers in a preview as you type. You can press **Skip**.

## 4. Connect Claude

This step can't be skipped: without Claude, nobody can work.

1. Press **Sign in with Claude ↗** and sign in to your Claude account in the new tab.
2. If the page asks for it, copy the code Claude shows and press **Paste the code**.
3. Pick **Your Weemuus' share of the plan**: **Light**, **Normal** or **Heavy**. This is how much of your Claude plan the team may use.
4. Press **Continue**.

You see *Duuni is joining as your Tech Lead…*. Duuni is your first Weemuu.

If this sign-in runs out later, Home asks you to sign in again. With Telegram connected (step 5), you also get a message.


![Connect Claude, signed in, with Duuni joined and the share of the plan](/shots/setup-claude.png)

## 5. Skip GitHub, servers and Telegram for now

The next three screens are **Connect GitHub**, **Connect your servers** and **Connect Telegram**. Press **Skip** on each. You can connect them later in [Connections](/how-to/connect-github/).

## 6. Talk to Duuni

You land in weemuu. Under **Ask Duuni**, write something about your work, for example:

> We make a booking app for small hotels. What should we look at first?

Duuni answers in the chat. Press **Go to Duuni's chat** to keep talking. Every conversation is in **Conversations**: under **More** on a phone, and ⌘K finds it anywhere.

## 7. Hire a designer

Under **Next, when you want**, press **Hire Feeni, a designer**. You can also go to **Team** and press **Who's next?**.

1. Press **Meet Feeni** to read Feeni's profile and a sample reply. To change something, write it in the field under the profile, such as *a bit more playful*.
2. Press **Hire Feeni**.

You see *Feeni joined*. Feeni starts in **Manual** mode; [Modes](/reference/modes/) says what that means.

## 8. Find where they ask for you

Open **Work**. Whenever a Weemuu needs a yes — a plan, a question, a program, a change on a server, a result to ship — a card waits at the top, under **Your turn**, and **Work** shows a yellow count. Right now nothing waits, so there is no Your turn.

## What you have now

- A weemuu of your own, with Duuni as Tech Lead and Feeni as designer.
- A chat with Duuni.
- **Your turn** at the top of **Work**, where every yes is asked for.

Next: [Your first project](/start/first-project/) connects a GitHub repo so the team can read and work on real code.

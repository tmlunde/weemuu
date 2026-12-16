---
title: Talk to a Weemuu, or to the team
summary: Start a conversation, bring in another Weemuu or a project, attach files, and set how a Weemuu works in it.
kind: how-to
order: 2
verified: 0.2.0-rc.46
covers:
  - apps/web/src/chat.ts
  - apps/web/src/chat-view.ts
  - apps/web/src/attach.ts
  - apps/web/src/chat-sound.ts
  - apps/crew-server/src/lean/chats.ts
  - apps/crew-server/src/lean/chat-repos.ts
  - apps/crew-server/src/lean/git-actions.ts
---


![Chat: the conversations on the left, a thread with Olli on the right](/shots/chat.png)

## Start a conversation

1. Open **Conversations**: under **More** on a phone, or with ⌘K. A project's conversations are in the project.
2. Press **New conversation** (**+**).
3. Write to a Weemuu and press **Send**. *The title is made from your first message. Rename it any time.*

To talk to one Weemuu, you can also open its page from **Team** and press **Talk to** followed by its name.

## Bring someone in, or a project

At the top of a conversation, next to **With**:

- **Add a Weemuu** brings another Weemuu into the conversation. **Without** followed by a name takes one out.
- **Add a project** ties the conversation to a project, so the Weemuus read it. **Not about this** unties it.

When one Weemuu asks another, a card *X asked Y* appears. Open it to read their conversation; you can't write in it.

## Attach files

Press **Add files** (the clip icon) to attach pictures, PDFs, videos or documents. You can also paste a picture into the message.

## Set how a Weemuu works here

The owner can set the mode for a conversation with the mode pill at the top: **Plan**, **Design**, **Manual**, **Accept edits** or **Auto**, or the Weemuu's own. See [Modes](/reference/modes/).

## Let a Weemuu do the work

In a conversation a Weemuu works the way a developer at a terminal does. It has a folder of its own for the conversation, kept between messages, where it runs commands and changes files.

- **Code.** It finds the repo it needs among your projects' repos and gets a copy in its folder. A repo in a project that is **Off** asks you first, with a link to the project.
- **GitHub.** To push or open a pull request, it asks you with a **Push** card that says exactly what happens. See [Your turn cards](/reference/needs-you-cards/).
- **Servers.** It reads freely, and a change asks you, as in a task.
- **Commands.** Its own work in its folder runs; anything else, such as installing packages, asks you once with an Allow card. See [Modes](/reference/modes/).
- **The board.** Ask *How is EAR-3.3 going?* and it looks: every Weemuu sees a task and its parts as they are now (their step, who has them, what waits for you, the last words in their thread). A task you name in a message is looked up before it answers.

So when you ask for something it can do, it does it, and asks you only for the outward step.

## Hear the team

Press the speaker at the top of a conversation to turn sound on. The Weemuu says its name, and from then on each Weemuu babbles its replies in its own voice as it writes them: not words, but you hear whether it is happy, asking, thinking or grumpy, and which words matter. You hear at most about three seconds of a reply. Press the speaker again to turn it off.

Sound starts off, and stays the way you left it on that device. Replies from before you opened the conversation are never played.

## Find a conversation

Use **Search chats** (⌘K), or the chips **All**, **Weemuus**, **Projects**, **Tasks** and **Between Weemuus**. Conversations are grouped under **Needs you**, **Pinned**, **Recent** and **Done tasks**. Press **Pin** to keep one at the top.

A conversation about a task that is done becomes read-only.

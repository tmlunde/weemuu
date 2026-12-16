---
title: Use a project's design library
summary: Open a design library, copy what you need, approve drafts, ask for changes and present it.
kind: how-to
order: 23
verified: 0.2.0-rc.46
covers:
  - apps/web/src/library.ts
  - apps/web/src/library-page.ts
  - apps/web/src/library-view.ts
  - apps/web/src/keeps-picker.ts
  - apps/crew-server/src/lean/library.ts
---

A design library holds what a project looks like: its logo, colours, type, icons, voice and components, each with the file it lives in. A main project has one library; each project under it uses it and may add or override items.


![A design library’s overview, with its section tabs](/shots/library.png)

## Open it

- For a main project: in the sidebar, press **Design library** under its group.
- For one project: open the project, then **Made of**, then the **Design library** tab.

## Find and copy what you need

1. Pick a tab: **Overview**, **Rules**, **Logo**, **Weemuus**, **Sound**, **Colour**, **Type**, **Space and motion**, **Icons**, **Voice**, **Components** or **Screens**. A tab shows how many items it holds.
2. In a project under a main project, pick **Everything** or **Only …'s own** to see only what the project adds or overrides.
3. Press an item. Its panel shows **Value**, **Where it lives**, **Who keeps it** and **Record**.
4. Press what you need, such as **Copy #…** for a colour, **Copy the import** for a component, **PNG** or **SVG** for a logo or icon, **Play** for a sound, **Copy path**, or **Open it**.

Weemuu's own library also has **Weemuus** and **Sound**. **Weemuus** shows each face, its states, how it moves its way of thinking, its gestures, and Suomu, a sketch of a big pangolin. **Sound** has each Weemuu's voice, the sound each makes as it arrives, its nine moods (each with a **Play** for every Weemuu, such as **Play Duuni**), the four-note signature in three moods, Weemuu singing it, and the tune. A sound plays only when you press **Play**.

To hear how a reply sounds in chat, open **How a reply is said: try a sentence**. Under **Try a sentence**, write a reply, add a mood with a button such as **⟪grumpy⟫**, wrap a word in ⟪^…⟫ to give it weight, pick who says it, and press **Play**.

Press **Download all** at the top to get the whole library in one file.

## Approve a draft

A draft item is marked **Draft**, or **Waiting for your yes** when it waits in Your turn on Work.

1. Press the item.
2. Under **Record**, press **Approve**.

The page says *Approved "…". Later work is checked against it.* Approving an item in a main project's library changes it for every project under it.

## Ask for a change

1. Press **Ask for a change**, on an item's panel or in a tab.
2. The box to tell the team opens, with the ask already started, such as *Ask Feeni to change … in the … library:*. Finish it and send it.

An item with a change on the way shows **in flight**, with a link to the task.

## Read and answer comments

When an item has comments, its panel shows **Comments · N**.

1. Open **Comments** to read them.
2. Write in the box. Type **@** and a Weemuu's name to have that Weemuu look.
3. Press **Comment**.

A comment may offer **Send back on WEE-…** or **Make it a task for …**.

## Present it

Press **Present** in the header. The page shows only the overview card, ready to share on a screen. Press **Done presenting** to go back.

## The design you picked

When you pick a design on a task, the designer adds it to the project's library: the picked direction's colours, type, rules and screens. Every Weemuu that builds the task reads it from there. The team can add to it later, such as a component the build needs, and each addition is logged. These items belong to the project, not to its main project's library.

When a part built from the design passes its check, the tester's picture of it is added under **Screens**, marked **(built)**, beside the sketch it came from.

## When there is no library yet

The page says *… has no design library yet.* Press **Ask … to draft it** to have your designer draft one from the repo, or **Hire a designer** if you have none. For a main project, **Start from Weemuu's library** copies Weemuu's own library as a start.

Weemuu's own library can be read but not changed.

## Who keeps it

The keeper keeps the library in step with the code after each merge. The top of the page says who, under the title.

On a main project's library, **Who keeps it** shows the keeper. To change it, press **Change** (or **Give it to someone**), pick a Weemuu or **No one**, and press **Save**. Only you can change it.

Press **Read the repo again** to have Weemuu read the repo for the library now.

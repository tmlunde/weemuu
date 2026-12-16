# Simple navigation: Work · Projects · More

## Why
The owner uses two things: the yellow cards and the project they work on. Chat is never used, and on a
phone Work had three rows of tabs (Pipeline/List/Finished, then step pills that scroll sideways, then
one step's cards) while the menu held ten rows with Projects folded in the middle. Design: the canvas
"Simpler navigation: Work on phone" (16 Dec 2026).

## What changes
1. **Needs you becomes Work's "Your turn".** Every waiting ask (GET /api/items' open list) is at the
   top of Work, each the same card as before (`item-card.ts`), answered in place. The release party's
   notice moves with it. `/queue.html` and `/queue-item.html` redirect to `/work.html`, keeping the
   hash, and Work opens and marks the ask a hash names (`#<id>`, or Needs you's old `#all/<id>`).
   Every link that went to Needs you goes to Work. G then N opens Work.
2. **The sidebar is short.** Work, with the yellow count, on top; then Projects, open; then Team and
   Company; then Setup, folding. Chat leaves the sidebar: a project's talk is in the project, and
   all conversations are in More and ⌘K.
3. **On a phone, a bottom bar replaces the menu:** Work (the yellow count), Projects (All projects,
   `/`) and More (`more.html`: Team, Company, Conversations, Setup's pages, Sign out). The menu
   button and its drawer are gone on a phone.
4. **Work on a phone opens on the List**, not the Pipeline's columns. The Pipeline stays a tab and
   is still first on a wide screen.

## Roles
The owner sees Your turn. An admin and a member have no asks (part 8b): Work has no Your turn for
them, and More shows only what their sidebar shows.

## Not here
`queue.html`'s own page stays in the build for now, unreachable once the server redirects it;
removing it and its tests is a follow-up.

# Servers, again: what needs a look, what's fine, what Weemuus may do

the Servers pages are "a bit cluttered", "no clear visual hierarchy or thought-through
workflow"; "we want Weemuus to have permissions to fix things on servers, so it is the messaging
which is wrong"; "we need Weemuus to actually evaluate the error messages, and maybe even raise in
the chat if they find something 'need you' if they can't fix it themselves". Approved: "looks good …
I trust you". Design: https://claude.ai/artifact/GE3Q4LGK5afyVEbrKU1PoD (6 artboards).

## 1. Honest words (every page)

"Read only" / "checked read-only" / "Weemuu only reads this server" go. The truth, everywhere:
**Weemuus read freely; a change asks you once per task.** A server's key is said once, plainly, in
"What Weemuus may do here": "They log in as deploy, which has sudo, so the limit is Weemuu's asking,
not the server", with an optional "Make it stricter" (Weemuu's own user). Key weaknesses are never
again "to fix" items.

## 2. No false alarms (the check)

A unit that is stopped *as designed* is not an issue: a oneshot unit that exited 0 (ufw), a wrapper
whose real instance runs (postgresql → postgresql@16-main), a unit started by a timer (certbot,
hc-net-scan via *.timer). The check records each unit's Type, Result and its timer; such units go
under "Checked and fine" with the reason, and never count.

## 3. Duuni reads what the check found (only when it found something)

After a check with at least one issue, the lead Weemuu (Tech Lead, else Ops) gets one run in the
server's own thread: read-only ssh to read each issue's unit and log lines, then a strict answer per
issue: `fine` (with why), `retired` (left out of later checks), or `needs_you` (the diagnosis in two
sentences, how soon: today / this week / when you like, and the exact commands). Nothing runs: a
`needs_you` becomes a Needs you item with the commands, the same Allow card the broker uses; Allow
runs exactly those commands, logged before and after. No issue, no run.

## 4. The page (servers.html)

Header: Servers + the honest line; Map my servers again, + Connect a server.
Left: one row per server, worst first: name, a dot and "N need you" / "All running" / "Check failed".
Right, the server: name, address, checked at · Check now, "Weemuus read · change asks ▾" (opens What
Weemuus may do here). Then, in order: **Needs you** (worst first, one open at a time with Duuni's
diagnosis, commands and the one yellow Allow; "Allow all N as one plan"); **What Duuni found / sorted
alone**; **Checked and fine** (folded, each with why); How it's doing (memory, disk, load in one
row); What runs here (and the system's own on ask); What Weemuus may do here; footer: Check it
(schedule), Manage the connection, Projects here. No more "Fix for <project>" buttons: Duuni finds
the project.

## 5. Build order

S1 the check's unit types, timers and wrappers; issues leave fine ones out · S2 honest words ·
S3 the page · S4 Duuni's look after a check, its answers, Needs you items with the commands (its own
safety commit: a new automatic run and what it may raise).

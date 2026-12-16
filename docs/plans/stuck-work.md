# Stuck work: what EAR-1 on photon.example.com showed, and the fixes

On photon.example.com, EAR-1 ("Fresh look for the earnest.io main app") and EAR-3 branched into ten
parts over 3 December. By 6 December nothing had reached GitHub, five parts sat at "doing" with
nothing running and nothing asked, and the Weemuus kept saying they could not read, commit or
push. The diagnosis (read-only, 6 December 2026) found seven faults in Weemuu, not in the team.
Each fix below is its own branch and commit, merged here in this order.

## 1. An answer is never lost (and no task stalls in silence)
**Fault.** `chats.resume` ran once. When the Weemuu was in another run (Kiko verifying one part
while the owner answered for another), `reply` threw, the log said only `chat turn failed: Error`,
and nothing retried. EAR-1.4, 1.5, 3.2 and 3.3 never moved again. A turn that ended without
`hand_over` or an ask (EAR-1.4 asked in prose) left its task the same way.

**Fix.** An answer that resumes a Weemuu is kept due on the item (`item.resume_due`) until a turn
really starts; the gate's tick retries due resumes when the Weemuu is free. The real error is
logged. A doing task with nothing running, nothing asked and nothing due for 15 minutes is
stalled: the gate gives its holder one more turn that says so, and after two such turns asks the
owner in Needs you, with the holder's last words.

**Success.** `items`/`chats` db tests: an answer while the Weemuu has a task run open is delivered
when that run ends (one reply, not zero, not two). A restart between answer and resume still
delivers it. A stalled task gets exactly one nudge turn per 15 minutes, at most two, then one
Needs you card. On photon after deploy: EAR-1.4, 1.5, 3.2, 3.3 each get a turn or a card within
30 minutes, and no EAR task is "doing" with nothing running, open or due.

## 2. "Set it to Work" sets it to Work
**Fault.** The git tool's ask ("…wants to push, but earnest.io app is at Read") was a plain
question; answering "Done, it's at Work" changed nothing, and the owner answered it twice.

**Fix.** The option raises the level itself (like the read ask's option), through `access.setLevel`
by the owner via an Allow card, logged; undo puts the level back. The ask's words say so.

**Success.** db test: answering the option sets the project to Work with a task-log line; Undo
sets it back. The resumed Weemuu's push goes through without a second ask.

## 3. A Weemuu's commands get an Allow card, and Allow sticks
**Fault.** Runs use Claude Code's manual mode but no `--permission-prompt-tool`, so every command
off the allow list was refused without an ask (165 times in EAR). The Weemuu then asked "may I
run git?" in words; the yes changed nothing.

**Fix.** Every task and chat run (not plan, not auto) gets `--permission-prompt-tool
mcp__crew__permission` (`runs/args.ts`), answered by `lean/command-asks.ts`. Local, contained work
in the run's own folders runs outright: `cd`/`git -C` into them, git's local commands (never push,
pull, fetch, remote, config, `-c`), reading and listing, `mkdir`/`touch` inside them. A command an
earlier Allow covers (`command_grant`: this task or thread, or Always for this Weemuu; exact, or a
prefix such as `npm ci …`, never past a pipe or a second command) runs. Anything else raises one
Allow card (same command, same card; at most 3 waiting per task) and is refused for now with
"asked the owner, you're resumed with the answer". Allow adds the grant and resumes the Weemuu;
Undo ends it, and a task's own grants end when it is done. A No stays a no. The deny lists still
win: Claude Code asks the tool only what they don't settle.

**Success.** args tests: the flag on manual, design and accept-edits runs, never plan or auto.
Pure tests: the commands photon's runs were refused (cd + git in their folder) run; reaching out,
running code, redirects and substitution ask. db test: an unknown command makes one card; a second
call makes no second card; Allow lets the next try run and resumes the Weemuu once; Undo and the
task's end take it back. MCP test: every answer, a failure too, is Claude Code's shape. Safety suite
green.

## 4. A project's repos are there to read
**Fault.** EAR was made by the server map (`lean/map.ts`), which never starts a project's
onboarding: its two repos were never cloned for the project (`repo.dir` empty), so Made of, the
library, Show and the design scan saw no code. (Threads clone on demand, and had copies: their "I
can't read it" was fault 3's silent refusals.) A repo added after a project's clone step was never
cloned either, and a failed clone stayed failed.

**Fix.** `projects.sweep()`, at start and each minute: any project at Read or more with no
onboarding, an uncloned repo, or a failed step that has waited 30 minutes gets its onboarding
(two at a time, in the background). The clone step clones only repos not cloned yet.

**Success.** db test (project-sweep): a map-made project at Read gets both repos cloned and its
scan; an Off project is left alone; a repo added later is cloned alone; a failed clone waits 30
minutes, then is tried again. On photon: both EAR repos have `cloned_at` set within a minute.

## 5. Weemuus can see the board
**Fault.** A chat had no tool that shows tasks, so "how is @EAR-3.3 going" got "I can't see it",
and Duuni's answer in EAR-1's thread was three days old.

**Fix.** A `task_status` tool (read only, so Plan mode runs it too) for every chat and task run:
a task and its parts, each with its state, step and since when, holder, whether it runs now, its
hand-in branch and commit, what waits for the owner, and its Weemuu's last words
(`lean/task-status.ts`). A message that names tasks (EAR-3.3, up to three) is told their state
before its words. A task in an Off project is shown only to runs in that project.

**Success.** db test (task-status): `task_status EAR-1` lists both parts with their real state, the
open ask and the last words; a run's own task when none is named; a turn naming EAR-1.2 is told its
state once. On photon: asking "How is EAR-3.3 going" in a fresh chat names its step and its open
problem.

## 6. A part that is done says "handed over"
**Fault.** Parts showed "done" while nothing had shipped.

**Fix.** A task's parent carries its state (`lean/work.ts`). Work's row and status line say
"Handed over · ships with EAR-1" for a done part of an unshipped task (`shipsWith`); the record's
tag says "Handed over", its line "Nothing of it is shipped yet: it ships with EAR-1", and a whole
task's parts list says "Handed over" until it ships.

**Success.** view tests (work-view, record-lean-view), the server's `shipsWith` (work-steps db
test), and a record e2e for a done part.

## 7. A follow-on task builds on the work it came from
**Fault.** EAR-3, proposed from inside EAR-1.3, started from `main`, without any of EAR-1's work.

**Fix.** A yes on a proposal raised in a task's thread records that task (`came_from.taskRef`).
When the new task's copy is first made, and the source task is in the same project and the same
repo, Weemuu fetches the source task's copy (on this machine, no network) and starts the new
branch at its last commit (`lean/follow-on.ts`). Every turn of the new task is told it builds on
that work. With no source copy, it starts from the default branch as before, and the log says why.

**Success.** git test (follow-on): a fresh copy moves to the source copy's last commit on its own
branch and later turns are told; with no source copy it stays on the default branch. db test
(gate-steps): a yes on a proposal from EAR-1's thread makes a task whose `cameFrom` names EAR-1.

## 8. A Weemuu's two tasks never share one run's rules
**Fault.** A Weemuu's task turns shared one settings file (`agents/<id>/settings.json`). The gate
prepares a turn, writing the file, before the run copies it at its start, so a turn for EAR-1
started with EAR-3's folder rules: its own edits asked, and git refused its copy as "dubious
ownership" (Kiko's EAR-1.5 runs on photon, 6 Dec). Before §3 those edits were refused in silence.

**Fix.** `runKeyOf("task", id)` gives each task's turns their own settings and temp folder
(`agents/<id>/runs/t<16 hex>`), as chat turns had (`c<16 hex>`).

**Success.** runconfig test: two tasks of one Weemuu get two settings files, each allowing edits
only in its own copy.

## 9. A Weemuu works like Claude Code's auto mode
**Fault.** §3's own rule for what runs without a card was a short list of reading commands, so a
Weemuu's ordinary work in its own folder asked: `sed` without `-n`, a `grep "a\|b"` (split at the
quoted `|`), a `for` loop, `node` on its own script, `npm ci … | tail`. 16 cards in two hours on
photon, every one a yes, and a yes on one didn't cover the next.

**Fix.** The owner's policy: the same as Claude Code's auto mode. Design, Manual and Accept edits
run Claude Code in `auto` (`runs/mode.ts`) with Weemuu's permission tool: auto mode's classifier
lets local work through and stops what's risky; what it would put to a person (an `ask` rule, or
its fallback after repeated blocks) comes to the owner as §3's Allow card. Outward acts stay
Weemuu's own tools, each with its own yes (push and pull request, ship, server commands), and the
deny lists (push, `curl`, `ssh`, `sudo` …) hold in every mode, auto included. Where auto mode can't
run, Claude Code starts in manual and §3's cards take every ask. Checked on Claude Code 2.1.337:
auto with `--restricted` runs; an `ask` rule in auto mode reaches the permission tool.

**Success.** args tests: Design, Manual and Accept edits run `--permission-mode auto` with the
permission tool; Plan stays plan; Auto has no tool; an unknown mode runs as Manual. Live: a task
turn on photon edits and runs its own scripts without a card.

## 10. Auto is standing trust: no micro-decisions
**Ask.** The owner (6 Dec): give Duuni permanent permission for pushes and server changes, so
they aren't asked about each one. Their decisions: every push (the default branch and force
pushes too), and production servers too.

**Fix.** Auto is the trusted mode, set per Weemuu (or per conversation). In Auto the git tool
pushes and opens pull requests at once (`lean/git-actions.ts` inAuto): the default branch, and a
force push with a lease on the tip it saw; still only at Work or Ship, never `.github/`, every push
logged. Server changes already ran without asking in Auto on a connection at Read and change
(`broker/ssh.ts`), production included. Pushes, merges and server commands still go through
weemuu: a Weemuu never holds a key. A task's hand-in still ships after the owner's Ship yes.

**Success.** db test: in Auto, a push to main and a force push go without a card and are logged;
`.github/` is still refused. Live: Duuni set to Auto pushes from a conversation without a card.

## 11. Kiko asks Duuni
**Ask.** The owner (6 Dec): "Kiko should ask Duuni". The other Weemuus' Allow cards go to the lead
the owner trusts, not to the owner.

**Fix.** `lean/lead-answers.ts`. When a card is raised (items notify), the Tech Lead that is live,
not paused and in Auto (§10) takes the team's command cards, push and pull request cards, and server
change cards on a server it may change itself (its own standing write grant). Never its own cards,
a project's level, a plan, a ship or a question in words. It answers in one no-tools run (kind
lead_answer) from the card alone: allow (for this task or thread only, never Always), no, or
owner. Allow and no go through `items.answer` as the lead's (answered_by lead, logged as the
lead's), so the grant, the resume ("Duuni, your lead, allowed it") and Undo are the owner's
answer's. Owner, or a run that fails or answers badly: the card stays the owner's with the lead's
line on it, and the owner is told only then. The owner may undo any answer of the lead's.

**Success.** db test: Kiko's npm ci card is allowed by Duuni for EAR-1.5, with the grant, the
resume and the log as Duuni's, and the owner not told; Undo ends it; a no and a pass-on; a run
that answers badly passes on; Duuni's own card, a server it can't change, a level card, and any
card once Duuni is out of Auto are the owner's. Live: Kiko's next card on photon is answered by
Duuni.

## 12. A tester sees what it tests, and a turn is never lost

**Seen (8 Dec, EAR-1).** All six parts were in and Kiko had the whole of it at Verify, but nobody
had seen a screen: the parts were checked by reading code, and test.earnest.io still ran the old app.
Kiko asked for See your work; the owner gave it; then nothing. Three causes:
1. `look` took one picture of one local file: no app served, no taps, no phone size, and a page
   served here can't reach its API (CORS), so it would have shown "couldn't reach the forecast".
2. request_tool said "Don't wait", and an Install never woke anyone; Kiko had ended its turn
   waiting for it.
3. The stall nudge that came next raced Kiko's EAR-3 run: "This agent already has a task run open",
   a "failed" line in EAR-1, the turn lost and a nudge spent.

**Fix.**
- `kits/look.py` (See your work, `-3`): a file's folder or a built app's folder is served on
  127.0.0.1 (an app's routes get index.html), or an http(s) address is opened; `--phone`, `--size`,
  `--click "text"` taps in order with a picture after each, `--at lat,lon`, `--text`, and
  `--pass host`: the page's GET calls to that host go out from look with CORS allowed, without the
  page's cookies or Authorization, and any other method is refused and said. It prints what the
  page reported broken (failed calls, script errors). No new packages: the kit's browser over its
  DevTools pipe. A sandboxed run still has no network, so --pass fails there, as curl would.
- Verify's words (gate.ts stepWords): tap through every screen with look at phone and big size,
  with real data, set each beside its design sketch, check the design's rules on real data, and
  never call screens nobody has seen working.
- A kit's Install wakes who asked (kits onReady → wake → chats resume, item kind tool): once it is
  installed, or at once when it was there, or with why it failed; once per ask, two days at most.
- `chats.turn(…, { onBusy })`: a turn whose run is refused as busy says nothing and is owed again
  (task.turn_due); a stall nudge refused so is given back.

**Success.** look.chrome.test.ts taps a served app at phone size with a passed GET (no keys, POST
refused) and without --pass sees it blocked; kits db test wakes once on install, on failure and at
once when installed; a gate test gives a busy stall turn later, nudge unspent; a chats test shows no
failed line for a busy turn. Live: Kiko on EAR-1 gets its turn with look, and its verify shows the
screens beside the sketches (found by hand on 8 Dec: five gold days of seven, and the map's worker
failing to load in the build).

## 13. Push with one click, seeing what goes; ask for Auto

**Seen (8 Dec, EAR-1).** The owner asked the team to put EAR-1 on test.earnest.io (Amplify deploys
the test branch). Nobody could: EAR-1 is a task (git was for conversations), the project is at
Read, and a push below Work first asked the owner to raise the level, then asked for the push. The
owner: "or that I can push with a button click … in that case I need to see screenshots of what I
am pushing", and "like you, they should propose to go to auto mode if needed".

**Fix.**
- git in a task (LEAN_TASK_TOOLS): its folder's copy (its repo's, or one in <folder>-repos, by the
  origin in .git/config read as text) to any branch but the default one, which ships with hand_in.
- At Read a push or pull request asks on its own card each time, in every mode (Auto too), and is
  the owner's: git.owner, which the lead never takes. Off still asks to raise the level.
- pictures: up to 8 PNG or JPEG files from the Weemuu's own folder (no links, nothing outside it,
  checked by their first bytes, 5 MB each), copied out at the ask into <data>/item-pictures/<item>;
  the card shows them (GET /api/items/:id/pictures/:n, only one the card names, owner only).
- ask_auto: one card, owner only (the lead can't), "Put Kiko in Auto" sets the Weemuu and the task
  it asked from (when that has a mode of its own); Undo sets both back; one at a time, none again
  that week. The task prompt offers it in Manual, Accept edits and Design.
- A kit installed at an older pinned version installs its new one at start (See your work -3).

**Success.** db tests: a task pushes ear-1/all to test with a screenshot on the card and never to
main; at Read in Auto the push still asks and the next one asks again; pictures refused from
outside the folder, through a link, or not a picture; the picture route serves only named ones;
the lead leaves both cards to the owner; ask_auto's yes, Undo and once-a-week; the kit upgrade.
Live: Kiko pushes EAR-1 to test from a card with its screens; test.earnest.io shows the new app.

## 14. A run cut off by time goes on by itself
**Why.** In the 28 days to 15 Dec, one team's owner answered "Go on as you were" to 78 of 86
"stopped" cards. The steadiest cause was a task run that passed its 30-minute time limit: 4 to 7
a day. A tap the owner always gives is no decision.

**What.** A task run that is cut off by its time limit or by the output cap goes on by itself
(`lean/chats.ts` `goOnByItself`). Weemuu writes a note in the thread, such as "Kiko ran past its
time limit, so Weemuu sent it on by itself (1 of 2)", and owes the holder its turn
(`task.turn_due`). The gate's tick gives that turn once the Weemuu is free, after a restart too.

This happens at most twice in a row (`AUTO_GO_ON`), counted since the Weemuu last replied or the
owner last wrote. The third time, and for any other stop (a crash, the watchdog, a lost sign-in),
the stop line and the card come as before. A thread that isn't a task's keeps its card.

**Success.** db test: two cut-offs in a row each leave a note, a turn owed and no card; the third
raises the card and owes nothing; a crash asks at once.

## Done means
`pnpm check` and `pnpm safety` green on the merged main; deployed to photon.example.com as a new
release; the live checks above hold; nothing changed on any other server or instance.

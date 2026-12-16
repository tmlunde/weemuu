# Tidy: Weemuu clears up after itself

## Why
On 15 Dec 2026 x.weemuu.com's server ran out of disk: 75 GB full, 28 GB of it Weemuu's own task and
thread folders (each a git clone with its node_modules, ~300–650 MB), none of them ever removed;
5 GB of temp folders; 155 unpacked release folders and tarballs and two database dumps from
updates. With 0 bytes free Claude Code rewrote the team's sign-in without its refresh token, and
every run failed with "error: success", which Weemuu didn't take for a sign-out.

## What goes, and when (`apps/crew-server/src/lean/tidy.ts`, hourly, first 10 minutes after start)
| What | When | Kept |
|---|---|---|
| Rebuildable folders (node_modules, .venv, __pycache__, .next, .turbo, .vitest, .cache…) in an ended task's folders (`<ref>`, `<ref>-repos`, `<ref>-*`) | a day after done or dropped (1 hour when the disk is low) | everything else |
| An ended task's copy and `-repos` folder, whole | 14 days after, never sooner | anything with uncommitted or untracked files, a stash, or a commit that is neither on a remote branch nor in the task's kept hand-in (`<data>/handover/<REF>…`); the log says which and why |
| The same in a thread's folder (`tasks/_chats/<id>`) | 1 and 14 days after its last word | the thread's own loose files, while the thread exists |
| A gone thread's folder, whole | 14 days after it last changed, all copies saved | — |
| Weemuu's temp folders in /tmp (`crew-<hash>`, `weemuu-*`), owned by Weemuu's user | 3 days unchanged, inside too | a running run's |
| The agent user's own entries at the top of /tmp | 3 days unchanged, inside too, also while its runs are on | any a run still writes in |

Never touched: an open task, a task with an open part, a task with repos still left to ship, a
task an open task starts from (`came_from.taskRef`), a thread with a run on. Before a whole copy
goes the task is read again, so a fix part opened in between keeps it.

Files the agent user made, and Weemuu's user may not remove, go as the agent user through the
sudoers line `scripts/agent-user.sh` already writes (`/bin/bash`), only for paths inside
`<data>/tasks` or /tmp.

Low disk (under 10 % or 3 GB free) is logged each sweep.

16 Dec: the same server filled again within a day (96 %): 156 thread folders, each with its own
clone and install, and 4 GB of the agent user's /tmp that never went, because a busy server always
has a run on. So installs go after a day, not 3, and the agent user's /tmp is swept while runs are
on, entry by entry, only when nothing inside changed for 3 days.

## Updates (`scripts/install.sh`, helpers in `scripts/lib/releases.ts`)
- Before the new code starts: one `pg_dump` of Crew's database to `<data>/backups/crew-before-<version>.dump` (0600); the newest 2 stay. A failed backup is said and the update goes on.
- Once it runs: beside the release file it was given, older `weemuu-<version>.tar.gz`, `.sha256` and unpacked `weemuu-<version>` folders go; the newest 3 versions stay, the installed one always.

## Sign-in
`AUTH_REFUSED` also knows "OAuth session expired" and `authentication_failed`, so such a run counts
as signed out: Home's banner asks for a new sign-in, and the owner gets one Telegram message (at
most every 6 hours per sign-in).

## Not here
The systemd journal (3.9 GB on one server) is the machine's: an admin sets `SystemMaxUse=500M` in
`/etc/systemd/journald.conf`.

# Running and developing weemuu

The long version of the README: how the local stack, the installer, the agent sandbox and the main pages work. The code still says crew (package names `@workforce/*`, `CREW_*` settings, crew-server): weemuu was code-named Crew.

## Brand and design system

The logo and the cast (Feeni the Designer, Duuni the Tech Lead, Tellu the Modeller, Ordo the Writer, Vakki in Ops, Ropi in Marketing, Formi the Industrial designer and Kooti the Tester) come from the "soft letters" design. The logo mark and favicon are the yellow brand Weemuu creature rendered to PNGs in `apps/web/public/` by `pnpm logo` (`scripts/render-logo.ts`; run it again after a creature change). The wordmark SVG is a string in `packages/ui/src/brand.ts`; `pnpm --filter @workforce/ui brand` writes it to `packages/ui/brand/`. Every Weemuu is drawn by `face()` in `packages/ui/src/face.ts`, the WebGL creature: the cast member of its name, else tufts in a stable colour from its id.

The design system (v1) is in `packages/ui/src/tokens.ts`: Spruce `#151A16` ink with Slate and Lichen for quieter text, a pale green-grey sidebar around a near-white panel, ok blue and danger orange only ever with a word or a mark, and one signal yellow `#FFD60A` that means only "your turn", always with Spruce (never yellow text). The fonts are Atkinson Hyperlegible Next (every word in the app), Atkinson Hyperlegible Mono (names, files, hosts, with the slashed zero) and Shantell Sans (a Weemuu's hand, with its Informal and Bounce axes), bundled from pinned `@fontsource-variable` packages and served by Weemuu itself, because the page's CSP allows fonts from its own origin only. All three are under the SIL Open Font License 1.1; the notices ship with the app as `font-licenses.txt`. `/gallery.html` shows the whole system.

## Run it locally (macOS or Linux)

You need:

- **Node 24** with corepack (`corepack enable pnpm`). pnpm's version comes from `package.json`.
- **PostgreSQL 16**, running, and a user that may create databases.
  - macOS: `brew install postgresql@16 && brew services start postgresql@16`
  - Ubuntu: `sudo apt install postgresql-16`, then `sudo -u postgres createuser --createdb --pwprompt "$USER"`. Put the password in the two `*_DATABASE_URL` lines of `.env`, for example `postgres://you:pass@localhost:5432/crew`.
- **git**. Docker isn't needed.

Optional, depending on what you do:

- **gitleaks**, for `pnpm check` (`brew install gitleaks`; on Ubuntu, download a release as the CI workflow does).
- **Claude CLI** and **Python 3**, for Weemuus that use the Claude subscription.
- **gh**, if you want Claude Code to open pull requests and read CI results (`brew install gh && gh auth login`).

`pnpm prereqs` lists what's missing on this machine, with install commands. `pnpm bootstrap` runs the same check first and stops before changing anything if a required tool is missing or Postgres is older than 16.

Then:

```sh
pnpm install
pnpm bootstrap   # creates .env with random secrets, Weemuu's database and its test database, and the crew-sandbox clone
pnpm dev         # crew-server on :3200 (migrations on start) and web on http://127.0.0.1:5173
pnpm setup-link --base-url http://127.0.0.1:5173   # the one-time link that claims this Weemuu
```

Open the link and choose the owner's name and password.

### Production mode: no Vite, no dev mode

```sh
pnpm build   # the web app into apps/web/dist
pnpm start   # crew-server under scripts/serve.ts: migrations, then the API and the web app on CREW_PORT
```

Open http://CREW_HOST:CREW_PORT directly: one port, one origin. crew-server serves the files in `CREW_WEB_DIR` (default `apps/web/dist`) by their exact names, `/` as `index.html`, and anything else as a 404. Leave `CREW_ALLOWED_ORIGINS` empty and it allows that origin. Without a build, crew-server serves only `/api` and `pnpm dev` works as before.

### Owner sign-in

**First run, in the browser.** A fresh install has no owner. `pnpm setup-link [--base-url https://team.example.com]` prints a one-time link (`…/setup.html#code=MUU-XXXX-XXXX`, valid an hour, used once; only its hash is stored). Whoever opens it chooses the owner's name and password and is signed in. Until then crew-server answers every route but the claim with 403 `not_claimed`, and wrong codes lock the claim like wrong passwords do. Setup keeps its progress and what it saves (the team's name and goals, you, the public address) on the one `lean.owner` row; a value in `.env` (`CREW_PUBLIC_URL`, `CREW_OWNER_PASSWORD_HASH`) wins and setup shows it as set there. Only a new address needs a fresh start, and it restarts crew-server: `scripts/serve.ts` (`pnpm start` and the services) starts it again when it exits with code 75; under `pnpm dev`, restart it by hand.

Setup's later steps, all owner only:
- **Address:** `GET /api/setup/address/check?domain=` compares the domain's A/AAAA records with this server's public IP, and checks that `https://<domain>/api/health` answers as this very server.
  - https itself is one root command, shown in setup: `sudo scripts/enable-https.sh <domain> [alias…]` (nginx if installed, else Caddy; only its own marked site file; certbot webroot with a renew hook; `--dry-run` to see the plan).
  - Saving the address restarts crew-server and hands the owner a one-time token that signs them in on the new address.
- **Claude:** the page can install Claude Code as the server's user (Anthropic's installer, no root) and sign it in. `claude auth login` prints a claude.com link; the owner opens it and pastes the code back, which crew-server writes to the CLI once. On a Mac this replaces the Mac user's own Claude Code sign-in, and setup says so.
- **Readiness:** `GET /api/setup/readiness` names what each role needs to be hired here (bubblewrap, socat, user namespaces, apply-seccomp, the crew-sandbox clone, memory), with the root line that fixes it.

**Recovery, or without the browser:** `pnpm owner-password` (without a terminal it reads the first line of stdin, for scripts). It stores only a scrypt hash in `.env` (`CREW_OWNER_PASSWORD_HASH`). Restart `pnpm dev` and sign in on the page. Sessions last 7 days and are kept in Weemuu's database (only a hash of each cookie), so a restart doesn't sign you out. After 5 wrong passwords, sign-in is locked for 15 minutes.

Secrets stay in crew-server: connection tokens are sealed in its vault (`apps/crew-server/src/connections/vault.ts`), and each run gets its own token (`WEEMUU_RUN_TOKEN`, only its sha256 stored, refused once the run ends). `apps/web/src/bundle.test.ts` checks no secret reaches the browser. Serve Weemuu over https and set `CREW_COOKIE_SECURE=true` anywhere other than your own machine.

### weemuu.com sign-in (`apps/account`)
One central sign-in page for every team: weemuu.com. Only people a team's owner (or an admin) invites can join. They open the invite link, sign in with **Continue with Google**, a **passkey**, or an **email link**, and weemuu.com hands them to their team's install with a signed one-time token (Ed25519, for that install only, 2 minutes, used once). A team's owner confirms with a passkey after Google. No SMS, no open sign-up.

- Dev: set `ACCOUNT_*` in `.env` (see `.env.example`), make its database (`createdb weemuu_account`), then `ACCOUNT_FAKE_GOOGLE=4401 pnpm --filter @workforce/account watch` (not part of `pnpm dev`). It prints the `CREW_ACCOUNT_URL` and `CREW_ACCOUNT_KEY` lines for the install's `.env`. Add the install as a team: `pnpm --filter @workforce/account cli team add http://127.0.0.1:5590 Example` (it reads the install's invite key from `/api/auth/invite-key`). Invites are made on the install's Members page.
- Email links go to the data folder's `outbox/` (`ACCOUNT_MAIL=log`); no real sender is wired yet.
- Before going live: a Google OAuth client (scopes `openid email profile` only, redirect `https://weemuu.com/auth/google/callback`), then `pnpm --filter @workforce/account cli secret google` on the server; DNS and https for weemuu.com (passkeys need https; RP ID `weemuu.com`); a mail sender; and each install's `CREW_ACCOUNT_KEY`. Nothing here deploys it.

### The sandbox repo: `pnpm sandbox`

A hire's trial works in one repo only: `tmlunde/crew-sandbox`, a throwaway repo. Live Weemuus work in Weemuu's own clone of a repo the owner opened for work (Work or Ship on its project). `pnpm sandbox` clones it with plain git into `CREW_SANDBOX_DIR`, or fetches if it's already there. Left empty, that's your data folder: `$XDG_DATA_HOME/crew/crew-sandbox`, else `~/.local/share/crew/crew-sandbox`, the same on Linux and Mac. It's never inside this repo, because the repo's `.env` holds Weemuu's secrets. It refuses any other repo and never deletes a folder. `pnpm bootstrap` runs it too. For a private sandbox, put its SSH URL in `CREW_SANDBOX_REPO`. Before a trial's task starts, crew-server checks that the folder is the top of a clone whose only remote is origin, with every fetch and push URL on crew-sandbox, outside Weemuu's repo; a real repo's work clone gets the same check against its own repo.

### How hired agents run

Every run is `claude -p`, started by crew-server's one runner (`apps/crew-server/src/runs/`). The runner adds the output format, the model, the session and `--permission-mode` from the Weemuu's mode (plan, manual, accept edits or auto, never bypass; `runs/mode.ts`); the rest comes from the Weemuu's run config (`apps/crew-server/src/hire/runconfig.ts`), and nothing else:

- `--restricted`: ignores your own `~/.claude` settings and any settings the repo ships, and keeps the file tools inside the agent's folder.
- `--tools Bash,Read,Edit,Write,Glob,Grep`.
- `--settings` with Weemuu's rules: no push, no changes to git's remotes or config, no ssh, no sudo, no printing the environment.
- The sandbox is a switch per Weemuu, off by default. Off, `claude` runs as `CREW_AGENT_USER` through sudo with a clean env (`scripts/agent-user.sh` makes that user, once, as root), and a start-up self-check refuses such runs if that user can read the vault's key, `.env` or an ssh key. On, Claude Code's OS sandbox runs every shell command (macOS seatbelt, Linux bubblewrap). If the sandbox can't start, Claude Code refuses to run (`failIfUnavailable`) rather than run unsandboxed.
  - **No network**, or, for a Weemuu whose commands are free (the default), only the package sites (npm, PyPI, GitHub; `PACKAGE_SITES` in `runconfig.ts`).
  - **Writes** only in the agent's folder and its own temp folder. Each agent has its own temp folder (`CLAUDE_CODE_TMPDIR`), so it never touches yours.
  - **Reads** are blocked in your home folder, Weemuu's repo and `.env`, Weemuu's data folder, the shared temp folders, database data folders (`/opt/homebrew/var`, `/usr/local/var`, `/var/lib/postgresql`…), other disks and the shared users folder on macOS (`/Volumes`, `Shared`), and `/mnt` and `/media` on Linux. Only the agent's own folder, its temp folder and the node it runs on are let back in.
  - **File edits** only in the agent's own folder.
  - **Git** without push, remote or config.
- `--mcp-config` and `--strict-mcp-config` with Weemuu's tools (`packages/agent-tools/src/names.ts`): in a thread `ask_agent`, `ssh` and `propose_task`; on a task also `submit_plan`, `ask_owner`, `hand_in` and `close_task`; plus any the owner grants on Tools. The run's own token reaches them, in the MCP server's environment only.

The two files are in `~/.local/share/crew/agents/<agent id>/`, readable by you only. Weemuu writes them fresh and checks them, along with the agent's arguments, before every start. If anything differs, or if a sandboxed Weemuu's OS sandbox can't run on this machine, the run doesn't start. macOS has the sandbox built in. On Linux it needs three things, or no sandboxed Weemuu starts:

1. bubblewrap and socat: `sudo apt install bubblewrap socat`. `pnpm prereqs` checks for them.
2. bubblewrap must be allowed to run. Stock Ubuntu 24.04's AppArmor blocks the user namespaces it needs. Allow them for bubblewrap only, Ubuntu's documented way: an AppArmor profile `/etc/apparmor.d/bwrap`
   ```
   abi <abi/4.0>,
   include <tunables/global>
   profile bwrap /usr/bin/bwrap flags=(unconfined) {
     userns,
     include if exists <local/bwrap>
   }
   ```
   then `sudo apparmor_parser -r /etc/apparmor.d/bwrap`. Setup's readiness shows this as one line to copy. Weemuu checks it by running bubblewrap once before every start. Only if that isn't possible: `sudo sysctl kernel.apparmor_restrict_unprivileged_userns=0` (kept in `/etc/sysctl.d/`), which lifts the restriction for every program on the server.
3. `apply-seccomp`, which Claude Code uses to block Unix sockets inside a sandboxed run (without it, it only warns). Claude Code 2.1.328 takes just its path (`sandbox.seccomp.applyPath`); there is no `.bpf` file any more. Either:
   - press **Prepare this server** in setup: it installs `@anthropic-ai/sandbox-runtime@0.0.81` (exactly, with `--ignore-scripts`) into Crew's data folder, checks `vendor/seccomp/<arch>/apply-seccomp` against the sha256 pinned in `apps/crew-server/src/hire/seccomp.ts`, and checks it again before every agent start; or
   - set `CREW_SECCOMP_APPLY` in `.env` to an `apply-seccomp` you installed yourself (a full path). `.env` wins. `CREW_SECCOMP_BPF` is no longer used.

`pnpm bootstrap` is safe to run again. They only add what's missing and never overwrite a value in `.env`. Every setting lives in `.env` (see `.env.example`). Relative paths there are resolved from the repo root.

## Install on a Linux server or a Mac

One command, as the ordinary user Weemuu runs as (for example `weemuu`). It never uses sudo, and it ends with one link: open it to set Weemuu up in the browser (claim it, its address, Claude, your company, your first Weemuus).

```sh
curl -fsSL https://raw.githubusercontent.com/example-org/weemuu/main/scripts/install.sh | bash -s -- --ref main
```

`https://weemuu.com/install` is `scripts/install-bootstrap.sh` (POSIX sh: it runs under dash, Ubuntu's `sh`). It checks the machine (Linux or macOS, x64 or arm64, bash, curl, tar, a sha256 tool, printing the apt or brew line for what's missing), reads `https://weemuu.com/releases/latest.json` (or the release `WEEMUU_VERSION` names), downloads that release, refuses it if its sha256 doesn't match, and hands over to the release's own `scripts/install.sh --from-tarball <file>` with your arguments. On a terminal with no `--domain`, a fresh install asks for the address people will use (blank: only this machine).

Releases are files: `pnpm release <version> [--ref REF]` writes `dist-release/weemuu-<version>.tar.gz` (a `git archive` without the browser tests and design docs, with `VERSION` and `COMMIT`), its `.sha256` and `latest.json`. It publishes nothing; upload all three to `https://weemuu.com/releases/`. An update from a release swaps the code and keeps `.env`, the packages and the data folder. Both install modes mark the app folder with `.weemuu-app`, and only a marked folder (or an old clone) is ever updated or removed.

Or from a clone: `bash scripts/install.sh --ref <tag or branch>`. Run it again to update to another ref. `--help` lists the options (ports, memory caps, folders, database names, `--domain`).

What it does:

1. Checks the machine with `pnpm prereqs --server`: memory, disk, free ports, Postgres (the user's role, CREATEDB, and that no other user owns a database of the same name), and on Linux `systemctl --user`, linger, and whether user services can have a memory cap. Anything that needs root is printed under **Ask an admin to run:**, and the install stops. Run it again afterwards. On stock Ubuntu that's usually:
   - `sudo -u postgres createuser --createdb weemuu` (Weemuu signs in over the local socket, with no password);
   - `sudo loginctl enable-linger weemuu`, so the services run without a login and start at boot.
2. A port that's taken (3290 by default): it offers the next free one, `Use port 3291 instead? [Y/n]`, on the terminal even under `curl | bash`. With no terminal it stops and names the flag to use. An update keeps the ports the last install chose.
3. Installs Node 24 (the version in `.nvmrc`, checksum checked) into `~/.local/share/crew/node`, unless the machine's Node is that version. pnpm comes through corepack.
4. Clones Weemuu into `~/crew/app` at the ref, writes `.env` (mode 600, fresh secrets, `127.0.0.1`, the ports, `CREW_CLI`), then runs `pnpm bootstrap --server` (Weemuu's database `crew`, no sandbox) and `pnpm build`.
5. Puts the `weemuu` command in `~/.local/share/crew/bin`: `weemuu setup-link` makes a fresh link, and `weemuu enable-https <domain>` turns https on (`scripts/enable-https.sh`, run once by an admin as root).
6. Starts the services, crew-server under `scripts/serve.ts`, so setup can restart it:
   - Linux: `crew-server.service` in `~/.config/systemd/user` (the default render is in `deploy/`). It reads `.env` through `EnvironmentFile=`, restarts on failure, and has a `MemoryMax=` (2G by default, `--crew-memory` to change it). `OOMPolicy=continue`: when a run's program (a test's Chrome) runs out of memory, only that run ends, and crew-server keeps going.
   - Mac: the launchd agent `com.weemuu.crew-server` in `~/Library/LaunchAgents`, logging to `~/.local/share/crew/logs`.
7. Waits for `/api/health`, then prints the link and nothing else to do:
   - With `--domain team.example.com`: the line for an admin, `sudo ~/.local/share/crew/bin/weemuu enable-https team.example.com`, with the script's sha256 so they can check what they run, and the link `https://team.example.com/setup.html#code=…`.
   - A Linux server without `--domain`: the ssh tunnel line, `ssh -N -L 3290:127.0.0.1:3290 <server>`, and the link `http://127.0.0.1:3290/setup.html#code=…`.
   - A Mac: the link, which it opens in the browser.
   - On Linux, while `.env` has no `CREW_AGENT_USER`: the line for an admin, `sudo bash ~/crew/app/scripts/agent-user.sh --service-user weemuu` (`--dry-run` first shows every step).

   The link works once, for an hour. The code is in the part after `#`, which browsers don't send, so it never reaches a log.

**The agent user's Claude Code.** `scripts/agent-user.sh` (root, once) makes the agent user unsandboxed Weemuus run as and installs its own Claude Code, pinned to `CLAUDE_PIN` (`apps/crew-server/src/runs/claude-cli.ts`, now 2.1.334), with Anthropic's installer run as that user: `sudo -u weemuu-agent -H /bin/bash -c 'set -o pipefail; cd && curl -fsSL https://claude.ai/install.sh | bash -s 2.1.334'`. It skips the install when that user's claude already says the pin or newer (`--skip-claude` leaves it out), and never signs it in: that is Setup → Claude, "Sign in for the team". If the team's Claude Code is missing, that line says "Claude Code isn't installed for the team" and Install for the team shows the same one line to run on the server (Weemuu doesn't run it itself). A run whose claude isn't there ends with "Claude Code isn't installed for <user>. Set it up in Setup → Claude."

Everything listens on 127.0.0.1 only: through a tunnel, or through the https proxy that `enable-https` sets up. Never give the Weemuu user a sudoers rule for `weemuu enable-https`: the script lives in a folder that user (and later its agents) can write, so that would be a way to root. An admin runs it once, by hand. Data lives in `~/.local/share/crew` (Node, the vault's key, the read-only repos, the work clones, the logs). On a server, bubblewrap and socat are listed as "needed for hiring later", not required: only a Weemuu with its sandbox on needs them.

`bash scripts/install.sh --uninstall` stops and removes the services (or the launchd agents) and `~/crew/app`. It keeps the databases unless you add `--drop-databases`, which drops only Weemuu's database named in `.env`, and only if this user owns them. `--no-start` installs and builds without services.

## What to check

With `pnpm dev` running, sign in at http://127.0.0.1:5173. The nav runs along the top on a computer and along the bottom on a phone.

- **Home** (`/`): Needs you, Moving and Resting, and setup's notes.
- **Needs you** (`/queue.html`): one card per thing the team needs from you: a plan's OK, a question, a hand-in, Allow for this task. One answer and one undo for every kind.
- **Chat** (`/chat.html`): every thread, a Weemuu's own, a project's or a task's, with its live replies.
- **Work** (`/work.html`): every task by state, todo, doing, review, done; open one (`/n.html?PHO-12`) for its record.
- **Team** (`/team.html`): each Weemuu, what it is on now, and its month from its own runs.
- **Set up** (`/setup.html`): your Weemuu's name, you, Claude, GitHub, servers and Telegram.

## Setup

The setup link opens first run, one step at a time: Create your Weemuu (the claim), its name, you, Claude (install and sign in on this machine), GitHub, your servers, Telegram; then Duuni the Tech Lead joins and Home opens. Setup's own pages later hold the address, the team and hires. Everything it keeps is on the `lean.owner` row (`apps/crew-server/src/lean/setup.ts`); every save is in the task log. Routes (owner only): `GET /api/setup/state`, `/api/setup/(company|plan|profile|progress|lead)`, `/api/setup/address`, `/api/setup/claude`, `/api/setup/readiness`.

## Task log

Every owner, Weemuu and server action goes into Weemuu's task log (table `audit_event`, `apps/crew-server/src/tasklog/`), in the same transaction as the change. The log is append-only: the database refuses updates and deletes. Each row's hash covers the row before it, and the store's `verify()` checks the chain.

Each task has its record (`/n.html?<ref>`, such as `/n.html?PHO-12`): its plan, hand-in, asks and runs, with each run's steps. The page shows each entry's summary only, never an entry's details.

Migrations are plain SQL in `apps/crew-server/migrations/` (`NNN_name.sql`). crew-server applies new ones when it starts.

## Checks

`pnpm smoke` builds the web app, starts crew-server from `.env` with a throwaway owner password, runs the server's database tests (in `<crew database>_test`, one throwaway schema per test), signs in and reads every page's route, checks an old page's link goes to its new page, then stops.

**A second stack beside a running one** (to run `pnpm smoke` while `pnpm dev` is up): export `CREW_PORT`, `CREW_DATABASE_URL`, `CREW_ALLOWED_ORIGINS` and `XDG_DATA_HOME` (its own data folder and vault key) first; what is exported wins over `.env`.

`pnpm safety` runs the safety-rule suite against the test database: the agent sandbox, watchdog, the one Claude runner and its run tokens, tools and lessons, sign-in, members, the claim, connections and grants, the SSH broker, project access levels, Needs you, the gate and ship, chats and read-only server checks. Unlike `pnpm test`, a skipped test fails it. It prints a table per rule, and CI's `safety` job puts the same table in its job summary. The rules and their test files are listed in `scripts/lib/safety.ts`.

Weemuus get Weemuu's tools from a small MCP server: `node packages/agent-tools/src/main.ts`, with `CREW_URL` (crew-server) and `WEEMUU_RUN_TOKEN` (the run's own token, in the run's MCP config). It calls crew-server's `POST /api/agent/tools/<name>` (`apps/crew-server/src/lean/task-tools.ts`), which knows the run, and so the Weemuu and its task, from that token. A tool acts only on the run's own task, never one it names.

`pnpm check` runs what CI runs: typecheck, lint, unit tests, dependency audit, a gitleaks secret scan and the accessibility check (below; needs Chromium for Playwright once).

## Design base

Tokens and base components (button, pill, avatar, card) live in `packages/ui`, built from the prototype's Foundations board. `packages/ui/src/tokens.ts` is the source of truth. After changing it, run `pnpm --filter @workforce/ui tokens` to regenerate `tokens.css`. A unit test fails if you forget, and other unit tests check every text colour pair against WCAG AA.

See every component at http://127.0.0.1:5173/gallery.html while `pnpm dev` runs.

The accessibility check builds the web app and runs axe (WCAG 2.2 AA) plus the Foundations rules (48 px touch targets, 17 px body text, nothing under 13 px, focus ring, no sideways scroll) at 390 × 844 and 1440 × 900:

```sh
pnpm --filter @workforce/web exec playwright install chromium   # once
pnpm a11y                                                        # A11Y_PORT=4193 to move it off :4173
```

## Work

A task (`apps/crew-server/src/lean/work.ts`) is named per project (PHO-12), done by one Weemuu, and has its own thread: its runs are turns in it, so the owner watches and talks to the Weemuu there. Its states are todo, doing, review, done, and dropped from any open state.

Only the gate (`apps/crew-server/src/lean/gate.ts`) starts a task's run: the Weemuu is live, not paused and has no other task run open, and the project is at Read or more. The Weemuu raises what the owner answers in Needs you: a plan (`submit_plan`), a question (`ask_owner`), the hand-in (`hand_in`) and proposals for new tasks (`propose_task`). After a hand-in's yes Weemuu, never the agent, pushes a `weemuu/` branch and opens the pull request (`lean/ship.ts`); at Ship it merges once checks pass. A send-back moves review back to doing. Done or dropped makes its threads read-only and ends every server write allowed for that task.

The watchdog (`apps/crew-server/src/lean/watchdog.ts`) has fixed rules: a run with no progress for 45 minutes, or the same tool call 6 times in a row, is stopped, with one line in its thread saying why. It never pauses the Weemuu. There are no budgets; Team shows each Weemuu's month from its runs.

## Chats

One chat page for every thread (`/chat.html`, `?agent=`, `?project=`; `GET /api/chats`, `GET /api/chats/<id>`, `POST /api/chats/<id>/messages`, live replies at `…/live`). A reply runs `claude -p` through the one runner, in the thread's mode (else the Weemuu's own), with its own session per thread. In a thread a Weemuu may ask a teammate (`ask_agent`: a child thread the owner can read, two levels deep at most), use the servers through the broker (`ssh`) and propose a task. One reply at a time per thread. Settings in `.env`: `CREW_LEAD_MODEL` (the model when a Weemuu has none) and `CREW_LEAD_TIMEOUT_MS` (how long a run may take).

## Access

One level per project (`apps/crew-server/src/lean/access.ts`): **Off** (nobody reads it), **Read** (the team reads the code and answers; nothing changes), **Work** (plans and builds; Weemuu pushes `weemuu/` branches and opens pull requests the owner merges) and **Ship** (as Work, and after the owner's Ship yes Weemuu merges once checks pass). Only the owner sets it, each change in one transaction with its task-log line; a project starts at Read.

Servers go through the SSH broker (`apps/crew-server/src/broker/`): reads never ask; a write asks once per task in Needs you (Allow for this task), on a connection the owner marked "may change", unless the Weemuu holds a standing write grant. Weemuu keeps the key and logs every command.

Members (`apps/crew-server/src/lean/who-may.ts`) reach only what that file lists, and only the projects and threads they are on, and the design library of a brand only through one of those projects; Work's month cost is the owner's and admins'. Every other route is the owner's.


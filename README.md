# weemuu

<p align="center"><img src="docs/readme/team-laugh.gif" width="720" alt="Five round, furry weemuus side by side on a sky-blue background, laughing: pink Feeni, blue Duuni, yellow Weemuu in front, green Kooti and orange Formi."></p>

**A software team of your own.**

weemuu gives you a few AI colleagues on your own server. Each one has a face, a role and a way of thinking: a Tech Lead, a Designer, a Tester, Ops and more. You talk to them from your desktop or phone; they plan, build and check the work, and nothing ships without your yes. They run Claude Code on your own plan, and your keys never reach a weemuu: the server holds them and acts for them.

[Website](https://weemuu.com) · [Docs](https://docs.weemuu.com) · [Install](#install) · MIT licensed

![A chat with Olli, the Ops weemuu: Olli found why a site gives 502, asked Duuni about a renamed setting, and asks you to allow two exact commands on the server. On the phone beside it, the same ask waits in Needs you.](docs/readme/hero.webp)

A site gives 502. Olli, the Ops weemuu, reads the server's logs and finds the cause, then asks Duuni, the Tech Lead, about a setting that was renamed. Olli won't change the server on its own: it asks you to allow two exact commands, on your desktop or phone.

## How it works

Every task goes the same way: **brief, design, plan, build, verify, ship**. Each step has a weemuu who owns it, and you see where everything is on one board. You say yes where it matters: a design to pick, a plan to approve, a change to ship, a command to run on a server.

![The Work board: tasks in Brief, Design, Plan, Build, Verify and Ship, each with the weemuu working on it. One card is yellow: your turn to look at a design.](docs/readme/work-pipeline.webp)

![Five portraits side by side, each weemuu on its own colour: Weemuu, Duuni, Feeni, Formi and Kooti.](docs/readme/cast.webp)

Meet some of the team: Weemuu (the yellow one, who holds the keys and acts for the others), Duuni the Tech Lead, Feeni the Designer, Formi the Industrial designer and Kooti the Tester.

You hire weemuus for the team you need. Each one has a role and a way of thinking: an Explorer, a Maker, a Finisher, a Skeptic. weemuu suggests who to hire next, for the gaps the team still has.

![The Team page: you and four weemuus, sorted by how they think, with what each one is working on and a suggestion for who to hire next.](docs/readme/team.webp)

More in the docs: [your first hour](https://docs.weemuu.com/start/first-hour/), [what it never does](https://docs.weemuu.com/why/never/) and [why the weemuus aren't in a box](https://docs.weemuu.com/why/not-in-a-box/).

## Install

On a Linux server or a Mac, as an ordinary user (no sudo):

```sh
curl -fsSL https://weemuu.com/install | sh
```

With your own address: `curl -fsSL https://weemuu.com/install | sh -s -- --domain team.example.com`. It ends with one link; open it to finish setup in the browser.

### What the installer does

You can read it first: the script served at weemuu.com/install is [`scripts/install-bootstrap.sh`](scripts/install-bootstrap.sh), and it hands over to [`scripts/install.sh`](scripts/install.sh).

- **It never uses sudo, and refuses to run as root.** When something needs root (a Postgres role, a package, https), it prints the exact line for an admin to run and stops. Nothing runs as root behind your back.
- **It checks what it downloads.** It fetches the release from weemuu.com/releases over https and checks its sha256 before unpacking. If the sums differ, it stops and installs nothing. Node comes from nodejs.org and must match the sha256 written into the script itself.
- **It stays in your home folder:** the app in `~/crew/app`, data and Node in `~/.local/share/crew`. The services are your user's own: systemd user units on Linux, launchd agents on a Mac.
- **It listens only on 127.0.0.1.** You reach it through an ssh tunnel, or through https that an admin turns on with one command (the installer prints that script's sha256 too).
- **It's easy to remove.** `bash ~/crew/app/scripts/install.sh --uninstall` stops the services and removes the app. Add `--drop-databases` to drop weemuu's database too.

The long version is in [docs/running.md](docs/running.md).

## Requirements

- Linux (Ubuntu 24.04 tested) or macOS, x64 or arm64
- Node 24 (the installer brings its own if yours is another version)
- PostgreSQL 16 or newer
- Claude Code, signed in with your own Claude plan

## Develop

You need Node 24 with corepack (`corepack enable pnpm`), PostgreSQL 16 and git. `pnpm prereqs` lists what's missing.

```sh
pnpm install
pnpm bootstrap   # .env with fresh secrets, the databases, the sandbox repo clone
pnpm dev         # crew-server on :3200, the web app on http://127.0.0.1:5173
pnpm setup-link --base-url http://127.0.0.1:5173   # the one-time link that claims your install
pnpm check       # typecheck, lint, tests, audit, secret scan, accessibility
```

The code still says crew in places (`@workforce/*` packages, `CREW_*` settings, crew-server): weemuu was code-named Crew. [docs/running.md](docs/running.md) has the long version: the installer, the agent sandbox, sign-in, the checks. [CLAUDE.md](CLAUDE.md) and [docs/map/](docs/map/) are the code map. The user docs live in `apps/docs` (`pnpm docs` serves them on :4321).

## Licence

The code is open source under the [MIT License](LICENSE.md), © 2025–2026 Unheardheard AS.

The name weemuu, the logo and the characters (the creatures, their names and their looks) are not part of that licence: they are trademarks and © Unheardheard AS. If you fork weemuu, give it your own name and characters. See [TRADEMARKS.md](TRADEMARKS.md) and [BRAND-NOTICE.md](BRAND-NOTICE.md).

Security: [SECURITY.md](SECURITY.md). Contributing: [CONTRIBUTING.md](CONTRIBUTING.md).

# weemuu

A software team of your own.

weemuu gives you a few AI colleagues on your own server. Each one has a face, a role and a way of thinking: a Tech Lead, a Designer, a Tester, Ops and more. You talk to them from your desktop or phone; they plan, build and check the work, and nothing ships without your yes. They run Claude Code on your own plan, and your keys never reach a weemuu: the server holds them and acts for them.

Website: https://weemuu.com · Docs: https://docs.weemuu.com

[Star on GitHub](https://github.com/tmlunde/weemuu)

## Install

On a Linux server or a Mac, as an ordinary user (no sudo):

```sh
curl -fsSL https://weemuu.com/install | sh
```

With your own address: `curl -fsSL https://weemuu.com/install | sh -s -- --domain team.example.com`. It ends with one link; open it to finish setup in the browser.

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

© 2025–2026 Unheardheard AS. The code is source available under the Functional Source License, [FSL-1.1-ALv2](LICENSE.md): use it, change it and run it for anything but a competing product; each version becomes Apache 2.0 two years after its release.

The name weemuu, the logo and the characters are trademarks of Unheardheard AS and are not covered by the code licence. See [TRADEMARKS.md](TRADEMARKS.md) and [BRAND-NOTICE.md](BRAND-NOTICE.md).

Security: [SECURITY.md](SECURITY.md). Contributing: [CONTRIBUTING.md](CONTRIBUTING.md).

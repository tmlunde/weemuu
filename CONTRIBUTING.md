# Contributing

Thanks for looking. Pull requests, bug reports, ideas and questions are all welcome.

## Where to start

- **Questions and ideas:** [Discussions](https://github.com/tmlunde/weemuu/discussions).
- **Bugs:** an [issue](https://github.com/tmlunde/weemuu/issues/new/choose), with what you did, what you saw and what you expected.
- **A first pull request:** pick an issue labelled [good first issue](https://github.com/tmlunde/weemuu/labels/good%20first%20issue) and say in it that you're on it, so two people don't do the same work.
- **Something bigger:** open an issue or a discussion first, so we can agree on the shape before you spend the time.

## Making a change

1. Set up the local stack: [Develop](README.md#develop) in the README, and [docs/running.md](docs/running.md) for the long version.
2. Find your way around: [CLAUDE.md](CLAUDE.md) is the code map, and [docs/map/CHANGES.md](docs/map/CHANGES.md) lists what to change, in order, for each kind of change (design, front end, API, data, agent tools). Coding agents read the same files.
3. Write the test first where you can. `pnpm vt <file>` runs one test file; `pnpm check:fast` checks what you changed in about a minute.
4. Run `pnpm check` before you open the pull request. It runs everything CI runs: types, lint, tests, audit, secret scan and accessibility.
5. Keep one change per pull request, and say in it how you checked it. For anything you can see, add a screenshot.

## Ask first

These keep people's servers and code safe, so changes to them need an issue and a yes before a pull request: the approval gate, the watchdog, who may reach what (access levels, the server connections and their command lists), the installer's root and sudo steps, and how secrets are kept. For a security problem, don't open an issue: see [SECURITY.md](SECURITY.md).

## Licence and brand

weemuu's code is under the [MIT License](LICENSE.md). By sending a pull request you agree that your contribution is under the same licence.

The weemuu name, logo and characters are not part of that licence. Please don't change the brand files listed in [BRAND-NOTICE.md](BRAND-NOTICE.md) in a pull request, and if you fork weemuu, give it your own name and characters ([TRADEMARKS.md](TRADEMARKS.md)).

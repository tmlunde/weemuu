# Onboarding: the first install, from the design canvas

Design: https://claude.ai/artifact/Fk2W61r5EKQPLEfEumyGur (Main at 1440, Phone at 390; Tweaks → start jumps to any screen).
Owner's flow: `~/Downloads/weemuu onboarding.pdf` (Linear's onboarding, in Weemuu's look).

## 1. What changes for the owner

Today a fresh install prints a claim link, and setup is five pages: Claim, Address, Claude, Company, First Weemuus.
After this the owner goes through nine screens:

1. **Create your Weemuu**: their name and a password, from the claim link.
2. **Name your Weemuu**: a company name, and the address (`name.weemuu.lol` in phase 2; until then this server's own domain or IP, as Address does today).
3. **Hello**: the creature and the wordmark, 1.8 s.
4. **You**: name (already given at the claim, editable) and what you do.
5. **Claude**: sign in, and choose Light, Normal or Heavy. No Skip.
6. **GitHub**: the one-click GitHub App. Skip allowed.
7. **Servers**: add hosts, copy Weemuu's key, Scan. Skip allowed.
8. **Telegram**: connect, then pair. Skip allowed.
9. **Into Weemuu**: Duuni's chat. With GitHub and a server, it shows the server-map proposal with drag and drop, new projects and Create. Without them, Duuni asks "What should the team do first?".

The company description and goals leave onboarding. Duuni asks for them later in chat, and they stay editable in Setup.

## 2. What already exists, and what doesn't

| Screen | Exists today | New work |
|---|---|---|
| 1 Create | claim code, owner name and password (`claim.ts`, `POST /api/setup/claim`) | front end only. Google and email sign-up is phase 2 (section 5). |
| 2 Name | company name (`POST /api/setup/company`), address check (`/api/setup/address[/check]`) | company with name only; description gets a default. `name.weemuu.lol` is phase 2. |
| 3 Hello | the creature (`face()` in `packages/ui`) | front end |
| 4 You | `ownerName` in the instance settings | `ownerRole` (and later a picture) in the same settings record: **no migration**. `GET/PUT /api/setup/profile`. |
| 5 Claude | `/api/setup/claude/login[/code]`, plans (`budgets/plans.ts`, `setPlan`) | front end. The plan is saved here instead of in Company. |
| 6 GitHub | the GitHub App connect (`connections/github-app.ts`) | the return URL goes back to the onboarding step |
| 7 Servers | add a server and its key (`connections/servers.ts`), read-only survey (`servermap/survey.ts`), map proposal (`mapping/`, `/api/map-servers`) | starting the map by itself once GitHub and a server are in, while the owner finishes |
| 8 Telegram | bot token connect and pair link (`notify/telegram.ts`, `/api/telegram[/pair]`) | front end: a guided BotFather step. The one-click shared bot is phase 2. |
| 9 Into Weemuu | Duuni's chat, map proposal and Create (`/api/map-servers/create`) | Create takes **edits**: repos moved between projects, new projects, repos left out. Server change plus front end. |
| — | first hires (`/api/setup/hires`) | Duuni is hired as Tech Lead at the end of the Claude step, so the map and the landing chat have a Lead. No trial for the first Lead; Feeni and the rest are hired later from "Next". |

So phase 1 is mostly routes and front end, as expected, plus three backend pieces: `ownerRole`, map Create with edits, and hiring Duuni automatically. No new tables.

## 3. Build steps (one branch, one PR)

1. **Profile.** `instance.ts` gets `ownerRole` (80 characters). `GET/PUT /api/setup/profile` takes `{name, role}`. The chat brief gets one line: "The owner is <name>, <role>." Tests in `setup/*.test.ts`.
2. **Steps.** `setup-view.ts` gets the new step list: `account, name, you, claude, github, servers, telegram`. `first-run.ts` maps the old progress keys onto them, so an install halfway through setup lands on the right screen. Shrink-only recipe guards stay green.
3. **Company from Name.** `POST /api/setup/company` accepts a name alone; the description defaults to "<name>'s Weemuu". The plan moves to `PUT /api/setup/plan`, called from the Claude step.
4. **Duuni at the Claude step.** Once Claude is signed in, the Tech Lead is hired through the existing hire path with `trial: false`. The step waits for it, and says "Duuni is joining" while it does.
5. **GitHub return.** The App's setup URL carries `?back=setup:github`. Connections hands the owner back to the step.
6. **Map by itself.** When GitHub and at least one server are connected, the Servers step starts the survey (free). Onboarding then calls `POST /api/map-servers` with the brands it found, which is one Duuni run within the plan. The step shows the scan rows; the proposal waits for the landing.
7. **Telegram, guided.** Three lines in the step: open BotFather (`/newbot`), paste the token, open the pairing link. The same routes as Connections.
8. **Create with edits.** `/api/map-servers/create` takes `{keys, repos: {key: string[]}, add: [{brand, name, repos}]}`. Every repo must be one a GitHub connection allows (as today), and each repo is in at most one project. A key whose repo list is empty is made without a repo. Tests in `mapping/service.db.test.ts` and `mapping-routes.test.ts`.
9. **Web.**
   - `setup.html` takes the split layout: the step on the left, the live preview on the right (hidden on a phone), and step dots.
   - Each step's pure parts go in `setup-*-view.ts`, with tests.
   - The landing card's drag and drop goes in `map-servers-view.ts`. Tap, then Move here, works the same without a mouse.
   - Live writing in pen uses the existing live-reply.
10. **We test it ourselves.**
    - A fresh install on the isolated stack and a reinstalled earnest03 test instance.
    - Screenshots of every screen at 390 and 1280, including Skip paths, reduced motion, and a failed Claude sign-in.
    - Then `pnpm check`, `a11y`, `smoke`, `safety`, and one draft PR.

## 4. Safety and access

- No change to the gate, budgets, watchdog or tool names.
- Hiring Duuni without a trial is the owner's own click in setup. It still counts in budgets, and the Tech Lead's limits are unchanged.
- Map Create gives no agent read access. Each project's read yes stays the owner's tap, as `078_lead_setup.sql` says. The "Reads your code, free" line on the GitHub step is Weemuu's own read (`design-read.ts`), not an agent's.
- The access-handling commits (`hire without trial`, `create with edits`) go in `safety:` commits for the owner's yes.

## 5. Phase 2: hosted sign-up (not in this PR)

What the PDF shows on screens 1 and 2, Google or email and `name.weemuu.lol`, is a hosted Weemuu. It needs things that don't exist yet:

- an account service on weemuu.com (Google OAuth client, email links);
- a free-name service: `name.weemuu.lol` → the install's IP, through the registrar's DNS API, rate-limited, with an install token;
- certificates per name on the install (the existing enable-https helper can do it once the name resolves);
- for one-click Telegram: a shared `@WeemuuBot` relayed through weemuu.com, which means messages pass our server.

Each needs the owner's yes, an account or spend, and a server change, so they are planned separately.

## 6. Owner decisions

1. Phase 1 as above: self-hosted claim, no hosted sign-up yet?
2. Hire Duuni without a trial at the Claude step?
3. Telegram guided through BotFather now, shared bot later?
4. Drop the company description and goals from onboarding (Duuni asks later)?
5. A picture for the owner: later, or in phase 1 (a small file next to the settings)?

**** 1 phase 1 without hosted sign-up; 2 Duuni hired without a trial at the Claude step; 3 Telegram through BotFather now; 4 company description and goals leave onboarding; 5 the owner's picture later. The `safety:` commits in section 4 have the owner's yes.

## 7. Built (phase 1, branch feat/onboarding-v2)

Steps 1–9 are in, each its own commit; the two access changes are the `safety:` commits. Where the build differs from the plan or the canvas, and why:

- **Step 5:** besides this tab's storage, an app made from the GitHub step carries `back=setup:github` in its two GitHub URLs, and nothing else is accepted there.
- **Step 6:** the main projects sent with the map are the ones there are, then names at least two repos start with (`photon-…`), then the company; Duuni then places repos under them, and what he can't place goes to "Couldn't place".
- **Step 8:** a project there is already ("already here") is only placed: its chips don't move and it takes no drops. A project's repos must be on one GitHub connection.
- **Claude's share:** the bar is each share's team limit against Heavy's, with the server's runs and hours ("520 runs · 52 h a month"), not the canvas's 25/50/80 %, which Weemuu can't know. On a phone the share is picked in the step, since the preview is hidden.
- **Create:** the yellow button says what it does: "Create 3 projects, place 1" when one is a project there is already.
- **Servers:** each server has its own key (Weemuu makes one per server), so the key bar shows the key of the server picked in the chips; a bare host gets Weemuu's own read-only user and the block to run as root.
- **Name:** phase 1 shows this server's own address and a fixed "This server" under "Where it runs"; a domain stays in Setup › Address.
- Setup's own pages stay for later changes: the hub, Address, Company and goals, First Weemuus.

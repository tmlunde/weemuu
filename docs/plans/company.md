# Company, simple: from the design canvas

Design: https://claude.ai/artifact/D52NeWFU67VXeGSrj4eU7s (page "Simple": SCompany, SGuard, SDayOne, SExplorers, SCulture, SNumbers, SWeek, SDesktop, SMotion).
The owner rejected the first pass as "information overload with no clear visual hierarchy". So:

- ONE answer per screen first, with air. Three levels at most: Company → Culture / Your week; a Weemuu's numbers on its own page.
- Quiet when normal: guards hidden while fine, one calm "Quality held" line at most.
- At most ONE "noticed" card at a time: one button, a small dismiss X.
- Motion explains cause: the hero number counts from the four weeks before to now (600 ms, cubic-bezier(.16,1,.3,1)); bars rise left to right, this week last, in ink; a tripped guard slides in once; on Culture each face glides from the aim to where it acts. Reduced motion: the last frame at once.
- Kit tokens and components, real faces (`face()`/`avatar()`, saved colours), 48 px targets; styles are ink dots with names. No black accent bars, no bracket markers, no thick dark left stripes.

## 1. The numbers (pure SQL over existing tables; `lean/company-numbers.ts`)

Windows are 28 days ending now; "before" is the 28 days before that. Six weekly points for the bars. Shipped = a task (not a trial) that ended `done`.

| Measure | Definition |
|---|---|
| Headline | asks ÷ shipped. Asks: items of the kinds that pull the owner in (`question`, `plan`, `design_plan`, `design_pick`, `access`, `change`, `stuck`), raised in the window, not answered by the Tech Lead. Not the hand-in (`ship`, `result_to_review`), not the owner's own `comment`. |
| Sent back | hand-ins (`ship`, `result_to_review`) answered No ÷ hand-ins answered, by answer time. |
| Fix-ups after ship | tasks shipped in the 28 days ending 14 days ago whose ref appears in a later task's title or goal within 14 days ÷ those tasks. |
| After hours | asks answered outside the owner's hours ÷ asks answered. Hours default Mon–Fri 08–17 in the install's time zone. |

A guard trips when, in the window, it has at least 5 cases, is at least 20 % (the floor), and is at least 15 points worse than the 28 days before (which also needs 5 cases). Until 3 tasks have shipped ever: "Your numbers start after 3 shipped tasks."

One noticed card, in order: the worst tripped guard; else an all-one-way team whose headline got worse (ideas vs shipped, "Who's next?"). Dismissed per kind and week (`owner.company_dismissed`).

Migration 117: `owner.hours_start`, `hours_end` (8, 17), `time_zone` (null: the server's), `week_telegram` (on), `week_sent_on`, `company_dismissed`.

## 2. Build steps (one branch; each ends working, with screenshots)

**C1 · The numbers and the Company overview**
- `lean/company-numbers.ts` + db tests for every measure, the trip rule and day one. `GET /api/company`, `PUT /api/company/noticed`, `PUT /api/company/settings` (owner only; who-may tests).
- Web: `company.html` is the overview (SCompany, SGuard, SDayOne, SExplorers, SDesktop): the sentence, six bars, Quality held or one card, rows Culture ›, Team ›, Your week ›.

**C2 · Culture, one tap deeper** (`company.html#culture`, SCulture)
- The map, the two chosen styles ringed, each live Weemuu's face where it acts, one sentence; "Change styles" reuses the picker; folds: what it means for the Weemuus, How is this measured?, About the eight styles (Groysberg et al. credit).
- Where a Weemuu acts, from its last 28 days (hidden under 3 tasks): together = share of its tasks whose thread asked another Weemuu (ask_agent); stable = share of its tasks with a plan in steps, mixed with how few options it brings per design pick. Formula in the code and in plain words on the page.

**C3 · A Weemuu's numbers and Your week**
- `weemuu.html` "<name>'s numbers" opens its way's number with four 28-day bars (Explorer options per design pick; Maker median days first run → done; Finisher plans OK'd at the first ask; Skeptic shipped tasks it checked before hand-in), "Numbers show after 3 shipped tasks" otherwise.
- `company.html#week` (SWeek): 7 days, shipped, times needed, one dot per ask per day (open outside hours), one suggestion if a guard tripped; your hours and time zone; the Monday 08:00 Telegram message (three lines and a link; a switch, on by default).

## 3. How we check it
Per step: `pnpm vt` on touched tests, `pnpm check:fast`, `A11Y_PORT=4193 pnpm a11y`, e2e company/weemuu at phone/touch/desktop (day one, normal, tripped guard, all-Explorer). Then a click-through on our own stack over a copy of the DB seeded with a realistic month (`scripts/seed-company.ts`, dev only), one number checked by hand against the rows; screenshots at 390 and 1440 compared with the boards. The copies are dropped after.

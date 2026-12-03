# Hiring and the crew: from the design canvas

Design: https://claude.ai/artifact/K76o6cj9FYxj6a8aUTHHR7 (pages Hiring and The crew; phone first, desktop for Hire, Team, a Weemuu's page).
Tracking and culture (next plan): https://claude.ai/artifact/D52NeWFU67VXeGSrj4eU7s (page "Simple").
Background: culture and ways of thinking are already in every run (migration 114, `lean/culture.ts`, `runs/skills.ts`).

## 1. The owner's flow

1. **See who you're missing**: Team shows the faces in four columns by way of thinking (Explorer, Maker, Finisher, Skeptic), the owner as the yellow mark, a dashed circle where a way is empty. Who's next? holds ONE suggestion with one sentence of why. Day one suggests a Tech Lead.
2. **Pick a role**: take the suggestion, or tap another role; the face swaps in place, the page never jumps. Shortcut: "I know who I want…" in one sentence covers steps 2 and 3.
3. **Shape the personality**: drafted from the role's defaults or the owner's sentence (name, face, way, how they work, what they care about, "inspired by … but their own person"), one sample reply in their voice, a field to change one thing in words.
4. **Try them first** (optional, inside Meet): one small brief with a trap, a few takes, one verdict ("asked instead of guessing").
5. **Iterate**: change one thing, see a new sample reply or try again.
6. **Hire**: one tap from step 2 on. Then "What <name> always knows", their place on Team, a first chat one tap away.

Only two steps are required: pick a role, hire. Bottom bar on a phone: explore first ("Meet <name>"), hire second ("Hire <name>").

## 2. What exists, what's new

| Piece | Exists | New |
|---|---|---|
| Roles, defaults | `roles.ts` (role, blurb, template personality), `culture.ts` `wayFor` | Writer → Finisher; a role's default name list (several Weemuus may share a role) |
| One Weemuu per role | `team.hire` refuses `role_taken` | **lifted**: any number per role (an all-Explorer team needs it); a cap on team size stays (`full`) |
| The suggestion | none | `lean/next-hire.ts`, pure: team's ways and roles → one role + way + one sentence. No AI. |
| Draft and sample reply | Show's describe: a no-tools call through the one runner (`lean/show.ts`) | `POST /api/hires/draft` {role? \| describe?, change?, from?} → profile JSON; `POST /api/hires/sample` {profile} → one reply. Both no-tools runs, kind `draft`, cost recorded, owner only. |
| Try them first | trials (stage `trial`, off since part 7) | `POST /api/hires/try` {profile}: one no-tools run with a fixed brief per role that carries a trap; the run's answer + a verdict call ("did it ask or push back, or did it just build?"). Text takes in v1; designers' takes as pictures later. |
| Hire | `POST /api/hires` {role, name, personality} | also `way`, `values` (what they care about), `inspiredBy`; goes live at once (no trial gate) |
| What they always know | the system prompt parts (`runs/skills.ts`) | a read-only view of the same parts: `GET /api/agents/:id/knows` |
| Honest by default | none | one block in every run's prompt (after BODHI, our words): sure → act; unsure and simple → the safe first step and one ask with 1–2 questions and your best guesses; unsure and big → say what you don't know, ask for what's missing, only easy-to-undo steps; "If the owner's idea has a problem, say so first, kindly, with a better option." |
| Team page | `team.html` (list) | the four columns, the gap, Who's next row; desktop and phone |
| A Weemuu's page | `weemuu.html` (way picker, mode, skills…) | the design's hero (face, name, role · way), quiet rows, "Numbers → On Company" slot |

No new tables: `agent.values` and `agent.way` exist; `inspiredBy` goes in the agent's personality text. One migration only to drop the one-per-role rule if it lives in the database.

## 3. Build steps (one branch, one PR; each step ends working, with screenshots)

**H1 · Who's next and the Team columns**
- `lean/next-hire.ts` + tests (day one, gaps, all filled, all Explorers: suggest nothing pushy, just the emptiest way).
- `GET /api/hires` gains `suggestion {role, way, name, why}`; one-per-role lifted (team.ts, tests, e2e).
- Web: Who's next? (hire.html) and Team (team.html) per the design. e2e phone/touch/desktop, a11y.

**H2 · Draft, sample reply, change one thing**
- `lean/hire-draft.ts`: the drafting prompt (role defaults + the owner's sentence + the culture) → strict JSON, validated (lengths, a hireable role, one of the four ways); the sample reply; the "change" round keeps everything else.
- Routes owner only (who-may tests), checkOrigin, a per-minute cap; runs are no-tools (`--tools ""`), so the owner's sentence can't reach anything.
- Web: Meet <name> (phone and desktop), the change field, loading and error states ("Nothing changed").

**H3 · Hire, what they always know, a Weemuu's page**
- Hire takes way, values, inspiredBy; goes live; Hired screen with the five rows (`GET /api/agents/:id/knows`).
- Honest by default in every run's prompt: instruction text only, in its own commit with prompt tests, so it reads on its own. The culture change to `runs/` (085a393) moves into a separate commit the same way before release.
- Web: Hired, weemuu.html redesign.

**H4 · Try them first**
- The briefs with traps, one per role family (design, build, plan, test, ops, write), in `lean/try-briefs.ts`; the verdict call; the result on Meet.
- Web: "Try them first" inside Meet, the takes, the verdict, "Change something" / "Hire".

Then **C1 · Company, simple** from the tracking canvas (its own plan).

## 4. How we check it
- Per step: `pnpm vt` on touched db tests, `pnpm check:fast`, `pnpm a11y`, e2e on phone/touch/desktop, a click-through on the worktree's own stack with a real Claude call for H2 and H4, screenshots to the owner.
- Safety: new routes are owner only (who-may tests); drafting, sample and try runs have no tools and no repo; costs are recorded like every run.
- Release as rc.5 after H3 (the flow without trying works), rc.6 after H4, each with a backup first and the owner's yes.

## 5. Open (decided defaults, change if the owner says)
- Day one suggests the Tech Lead right away (owner's way stays optional).
- Writer starts as Finisher.
- "Try them first" lives inside Meet, not in the bottom bar.

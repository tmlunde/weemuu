# The coffee machine: coming in to work

Home is "a bit uninspiring compared to the philosophy of Weemuu … how can we make
going in there like coming to work. Hanging around the coffee machine?" Then: "how can models carry
the small talk into their work without diluting their context window? And how can we be sure each
agent speaks in short replies and takes turns so it feels dynamic", and "the coffee room should feel
different … what would Weemuus do which bring subtle variations and surprises matching their
personality? Subtle." Design: https://claude.ai/artifact/96Vt9vp6wByj1F9oXE1nxR (rounds 1 and 2).

## Why (what the research says; check sources before quoting)

- Psychological safety (Edmondson; Google's Project Aristotle) predicts team effectiveness best.
  Leaders who say "I got that wrong" in passing make it normal: so Weemuus do, in plain words.
- Informal face-to-face talk predicts performance (Pentland, Waber: sociometric badges; a call
  centre's shared coffee break raised productivity).
- Weak ties carry new information (Granovetter); remote work thins them (Microsoft, Yang et al.).
  So who is at the machine rotates, favouring the Weemuus the owner talks to least.
- Small talk lifts mood and helpfulness, and costs focus when overdone (Methot et al., 2021): short,
  optional, never a count or a badge, never in focus hours.

## 1. Home: the coffee machine

Above the projects, on a day with something to say: the date and the owner's city's weather; one
line each from the one or two Weemuus "at the coffee machine" (what they finished, what they got
wrong, in character); one item From outside (only from the owner's sources: source, date, why it
matters here; "Less of this kind"); one conversation starter from the Weemuu talked to least. A quiet
day: nothing, no run. What they may bring up (owner): topics on/off, city, industries (suggested
from the projects), sources, how chatty (once a morning / a few times a day / off). Never in focus
hours (Your week); the culture sets the tone (Calm and clear keeps it short).

## 2. Small talk never dilutes work

- A coffee chat is its own run kind (`coffee`), its own session: never a work session resumed, and
  a work run never sees a coffee transcript. It fades after a day unless kept.
- At its end one cheap step keeps at most two one-line notes, or none ("The owner thinks clouds are
  earnest.io's most important layer · coffee, 4 Dec"). "Keep as a note" keeps one on purpose.
- Notes per Weemuu: at most ~20, ~1,500 characters; the newest on a subject replaces the older;
  unused ones fade. Tagged with a project when the chat had one: a work run gets its project's and
  the general ones, as one short "What you know about the owner" part of the system prompt (stable,
  so the prompt cache holds).
- The owner sees and deletes every note in What a Weemuu always knows. Nothing from a chat becomes
  work without a visible note or a task the owner says yes to.

## 3. Short, and taking turns (Weemuu conducts, not the models)

- After the owner speaks, one Weemuu answers: the one named, else the one who spoke least. Now and
  then a second chimes in a few seconds later, at most once a chat. A Weemuu may pass.
- Most reactions are faces, not words: the others look at whoever speaks; a good answer gets a
  happy boing, a surprise a surprised face. Turns without tokens.
- Coffee runs: Haiku 5.5, no tools, one turn, a small max-token cap; the prompt asks for one or two
  sentences, a question only sometimes, never a list. A reply over 280 characters is cut at its last
  whole sentence. About four exchanges, then it rests; nobody says goodbye.
- Timing makes it feel alive: "Kooti is typing…" in proportion to the reply; a second voice after a
  short pause.

## 4. The coffee room (round 2): subtle, in character

The room is the same app with a warmer ground, light that follows the time of day, and the owner's
weather in one quiet band (rain: fine slow streaks; sun: a warm wash; snow: a few flakes). The
Weemuus are their real creatures, standing at a counter:

- Each has a mug, a role cue like the headset and pencil, chosen by personality: Duuni's plain and
  always full, Nuvi's painted in the last palette she made, a skeptic's chipped one.
- They look at whoever is talking, and at the composer while the owner types (the eyes already
  follow the pointer); they sip now and then (a new idle beat), never in sync.
- Arrivals follow habits: the finisher is in first, the explorer drifts in with last night's thing.
  A Bob, if hired, is asleep in the corner (lean/bob.ts).
- The way of thinking (culture.ts WAYS) sets the voice: an explorer notices ("The sky's #8A949B
  today"), a maker reports what it built, a finisher closes a loop ("Rain all day: good day for the
  tiles to be fast"), a skeptic tests ("The forecast said rain. It rained. I checked.").
- Rare surprises, at most one a week, always true: remembering the owner's answer when data backs
  it, a first commit's anniversary, the first snow in the city, a small thing made for fun (Nuvi's
  palette from today's sky).

## 5. The weather and the light are earnest.io's own

We do, and they fit better
than a weather service:

- lumen-api `GET https://light.earnest.io/api/v1/briefing?lat&lon&hours` (x-api-key), built as "a
  compact LLM-ready payload": `now` (label, verdict, rarity everyday…mythical, phenomena, up to three
  observations "direction: notice", the next transition "sunset in 40 min", weather: tempC,
  feelsLike, wind, precip, fog) and `nextRare` (the rarest light coming, hours away).
- solar-api `GET https://sunmoon.earnest.io/api/geojson?lat&lon&hours&resolution` (key): the sun's
  elevation and the sky's colour toward it (`towardSunColor`, the light strip's `gradientStart`).

So: the window band is the real sky colour where the owner is, the room's light follows the sun's
real elevation (dawn, day, dusk, dark), and the weather line is earnest.io's. And the true rare
surprise is built in: when `now.rarity` is rare or rarer ("a halo to the west, now"), a Weemuu says
so, once, with where to look. Only the owner's city's coordinates leave Weemuu, to the owner's own
service; the key is a connection in the vault like any other, never in a run. Without the key
(another company's Weemuu), the room still works: time-of-day light from the clock, no weather line.

## 6. Build plan

Each step is a result the owner can check; tests first; screenshots before the owner tests.

C1 · Home's coffee machine (from what already happened). `lean/coffee.ts` `createCoffee`: once a
morning (wire/lean.ts timer, like Your week's), read yesterday's facts: tasks done or handed in,
boards made, server checks and fixes, mistakes admitted in threads (from Work, boards, servers; no
run needed to find them). With at least one fact, one Haiku 5.5 run, no tools, writes one or two
lines, each by the Weemuu whose fact it is, in their way (culture.ts); strict JSON, once more, else
the plain fact line. Stored in `lean.coffee_day` (migration 126: day, lines jsonb, made_at); none on a
quiet day. Web: `home-view.ts` coffee section above the projects; `coffee-view.ts` pure. Tests: no
facts no run; lines ≤ 280 chars; the right Weemuu; e2e phone/touch/desktop, a11y.

C2 · What they may bring up. lean.owner gains `coffee` jsonb (topics on/off, city + lat/lon, industries,
sources, chattiness); PUT /api/coffee/settings (owner only); `coffee.html`/a Setup row. Focus hours
from Your week mute it. City: typed, located once with location-api or the browser's (owner's
choice), stored as coordinates.

C3 · The coffee chat, as a kind of chat (re-planned with ). A coffee chat is an ordinary thread of chat.ts and chat.html with
`chat.kind = 'coffee'`: the same rows, live reply, cards, @-mentions and Needs you. What differs is
set by the kind, in a few places:
  - The run: kind `coffee` (done, safety d385239f), the coffee model (Haiku), its own session per
    thread as every thread; no built-in tools; of Weemuu's agent tools only `propose_task` (safety:
    who gets a tool), so "make this a task in @earnest.io Weather" works as in any thread: the @ joins
    the project (rc.23), the Weemuu proposes, the owner's yes in Needs you makes it a task.
  - The words: chatSystem gains the coffee rule (one or two sentences, a question only sometimes, no
    lists; small talk never starts work by itself; a task only when the owner asks, as a proposal).
    A stored reply is cut at 280 characters, at its last whole sentence.
  - Turns (chats.ts, by kind): the one named answers, else the one who has spoken least; once a chat
    a second one may chime in, or pass ("Nuvi passes, and sips"); faces are turns: a `reaction`
    message kind (happy, surprised, nod) with no text, one listener's, no run. After four exchanges
    the chat rests: no second voices, no reactions, a quiet note; the owner may still write (to make
    a task, say).
  - Where it starts: Reply on a coffee line (Home, the room) seeds the thread with that line; the
    starter card's chip seeds it with the question and the chip; the room's "Say something" starts
    one with who is at the counter. Header: "Coffee with Kooti · Gone tomorrow unless you keep it".
  - Fading: a coffee thread shows in Chat on its day (labelled Coffee) and in the room; after its
    day it is hidden unless kept, and a sweep deletes the unkept after 7 days. It never has a task,
    so no work run's context (contextOf) reads it.
  - Keep it? (chat.html, coffee threads): "Make it a task" puts "Make this a task in @" in the
    composer (the @ list picks the project); "Keep as a note" keeps the thread and runs the note step
    now; "Just chatting" closes the question.
  - Notes: `lean.agent_note` (agent, text ≤ 200, project_id nullable, chat, used_at), ≤ 20 per
    Weemuu, unused for a month they fade; one note step (a coffee run, strict JSON, ≤ 2 notes or
    none) on Keep as a note and when a chat rests; What a Weemuu always knows (knows.ts) lists them
    with Forget; runs/skills.ts promptParts adds "What you know about the owner" (the run's
    project's and the general ones, ≤ 1,500 characters, stable) — the second safety commit.
  - The conversation starter: once a morning with the lines, from the Weemuu the owner talked to
    least, one question and 3–4 answer chips (coffee_day slot `starter`), on Home under the lines.
Tests: a coffee reply is short and run as kind coffee on the coffee model with only propose_task;
turn rules (named, least, second once, pass, rest); reactions cost no run; @project + "make it a
task" gives a proposal item; a work run's prompt never holds a coffee transcript, only notes; note
caps; fading; the safety suite's Chats rows.

C4 · The coffee room. `coffee-room.ts` + `coffee-room.css`: the warmer ground, the window band (sky
colour and sun elevation from C5's earnest.io reading, else the clock), the counter; faces in
packages/ui gain the `mug` cue (by way), a `sip` idle beat, and `lookAt(x, y)` (the brain's look
target; the pointer path already does this). Arrivals by way from the day's activity. Reduced motion:
no sip, no rain, gaze holds.

C5 · earnest.io's light and weather. A connection kind `earnestio` (vault key, like Gemini);
`coffee/earnestio.ts` reads the briefing and the sky colour once a morning and on opening the room
(cached 30 min), for the owner's coordinates only. Rare light (rarity ≥ rare) becomes the week's
one surprise. Tests stub fetch (no network in tests).

C6 · From outside, then the other surprises. The owner's sources only, read once a morning by
crew-server (not a run with web access), one item picked by a short run with why it matters;
anniversaries from git and Work; the first snow from C5; Bob in the corner (lean/bob.ts).

Order: C1 → C2 → C5 → C4 → C3 → C6: Home gets alive from real work first; the room before the chat
because faces carry most of it; the chat (the one safety change) once the room is right.

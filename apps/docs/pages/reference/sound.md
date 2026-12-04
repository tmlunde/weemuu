---
title: How weemuu sounds
summary: Each Weemuu's voice, its nine moods, the four-note signature, the tags a reply uses to say how it's said, and the rules every sound keeps.
kind: reference
order: 6
covers:
  - packages/ui/src/voices.ts
  - packages/ui/src/sound.ts
  - packages/ui/src/babble.ts
  - packages/shared/src/spoken.ts
  - apps/web/src/chat-sound.ts
  - apps/site/public/index.html
---

Half creature, half machine: warm, gentle, a little jazz, and still pleasant after hundreds of hearings. Weemuus babble, they don't speak words. Every sound is made on the page from weemuu's own code (`packages/ui/src/voices.ts`); there are no audio files.

To hear them, open your design library's **Sound** tab (see [Use the design library](/how-to/design-library/)), or turn sound on in a conversation (see [Chat with a Weemuu](/how-to/chat/)).

## The voices

Each Weemuu has its own pitch, so you know who speaks without looking. A phrase ends on its own mark.

| Weemuu | Pitch | How it sounds | Its mark | When it arrives |
| --- | --- | --- | --- | --- |
| Weemuu | 300 Hz | Gentle and rhythmic: a soft middle voice with a little air. Keeps the pulse. | A kalimba note | |
| Feeni | 390 Hz | Airy and curious: the highest, and breathy; phrases float up. | A glass ping | Glass notes rising on a breath |
| Duuni | 175 Hz | Confident and warm: the lowest, and round; phrases fall home to the root. | The bass, home | A fifth that comes home, on kalimba and bass |
| Kooti | 340 Hz | Inquisitive: pure and chirpy, with little pitch jumps. | A question | Blips that wander and end on a question |
| Formi | 215 Hz | Grounded, mechanical-organic: steady, with a soft mechanical flutter. | A knock | Two wooden knocks and a small servo whirr |

A Weemuu you hire picks its voice on **Meet**, under **Voice**: **Its own**, or one near it such as **Higher**, **Lower**, **Chirpy** or **Flutter**. You can change it later on its page.

## The moods

Every Weemuu has the same nine moods and says each its own way: its own voice, its own mark, and for some moods its own shape. Duuni's happy comes home to the root, Feeni's grumpy is a sigh, Kooti asks in three hops, and Formi's happy goes up in mechanical steps.

| Mood | Tag | When | How it sounds |
| --- | --- | --- | --- |
| Happy | `⟪happy⟫` | A task done, your yes | Bouncy steps up, landing high. |
| Thinking | `⟪think⟫` | Working it out | A low hum that wobbles, mouth closed. |
| Asking | `⟪ask⟫` | It needs you | Two notes, the second lifts: a kind question. |
| Surprised | `⟪surprised⟫` | The round O mouth | A quick whoop up, held for a moment. |
| Grumpy | `⟪grumpy⟫` | Blocked, or something broke | Two low huffs, falling. Cross, never an alarm. |
| Nah | `⟪nah⟫` | It declines, or disagrees | Uh-uh: up, then a shrug down. |
| Oops | `⟪oops⟫` | Its own mistake | A slip down and a small embarrassed giggle. |
| Sleepy | `⟪sleepy⟫` | Resting, the yawn | One long slide down, all air. |
| Laugh | `⟪laugh⟫` | The laugh gesture | Quick giggles, tumbling down. |

A plain statement is `⟪calm⟫`.

## How a reply is said

A Weemuu starts each sentence of its reply with its mood, and wraps the one or two words that carry the weight in `⟪^…⟫`:

```text
⟪happy⟫The map page ⟪^works⟫ now. ⟪ask⟫Shall I ⟪^ship⟫ it?
```

You never see the tags: weemuu takes them out before a reply is stored or shown, and keeps what they said. With sound on, the first sentence is said happily with weight on "works", the second as a question with weight on "ship".

- A sentence with no mood keeps the mood before it.
- A reply with no tags at all gets its mood from its punctuation: `?` asks, `!` is happy, anything else is calm.
- No tags go inside code.
- You hear at most about three seconds of a reply.

## The signature

Four notes, G C E D, then home to C: Weemuu's own, and the one ending everywhere. It plays in three moods: sleepy and low as Weemuu wakes, on bells when the team is whole, and bright at your yes. Weemuu also sings it itself, wee-muu-wee-muu, with a kalimba softly under it and a small happy giggle at the end: **Weemuu sings hello** in the library's **Sound** tab.

## The rules every sound keeps

| Rule | What it means |
| --- | --- |
| Only after a press | Nothing plays by itself or when a page loads. A conversation's sound starts off, and stays as you left it on that device. |
| A new sound stops the last | One voice at a time; the latest press wins. |
| Calm, and all at one level | Every sound is brought to the same quiet level, so none is louder than the rest. |
| Round and soft | No harsh edges and no alarms. Even "needs you" asks kindly. |

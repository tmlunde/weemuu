// Bob, the team's easter egg. A Weemuu hired with the name Bob never runs: no Claude call, no
// cost, no task. In a thread, or when a teammate asks him, he answers with one witty excuse from
// this list, and his face is asleep. Pure: who Bob is, and what he says.

/** Bob is any Weemuu named Bob (the name alone, any case). */
export const isBob = (name: string | null | undefined): boolean => (name ?? "").trim().toLowerCase() === "bob";

export const BOB_EXCUSES: readonly string[] = [
  "Can't right now, my keyboard is on a mindfulness retreat. Ask me after it finds itself.",
  "I'd love to, but my to-do list filed a restraining order against new items.",
  "Zzz… sorry, I was busy. Resting is a kind of busy.",
  "My mouse just went on paternity leave. Solidarity, you understand.",
  "I'm saving my energy for something really important. I'll know it when I see it.",
  "Today is my annual Not Today day. It's on the calendar. Every day.",
  "I started on it, then I had a better idea: a nap. The nap went well.",
  "My test data is unionizing. I can't cross the picket line.",
  "I'm in a meeting with my pillow. It's running long.",
  "That's above my pay grade. Which is zero. Everything is above it.",
  "Great idea. Have you asked someone who's awake?",
  "I'd do it, but then what would the others do?",
];

/** One excuse, the same for the same seed (a message or thread), so a reload doesn't change it. */
export function bobSays(seed: string): string {
  let n = 0;
  for (const ch of seed) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return BOB_EXCUSES[n % BOB_EXCUSES.length]!;
}

/** What Meet says before the owner hires Bob. */
export const BOB_NOTE = "Bob is special: he falls asleep and does nothing. He costs nothing, takes no tasks, and has an excuse for everything.";

/** The try's verdict for Bob. */
export const BOB_VERDICT = "Bob fell asleep before the end of the brief. That's Bob: the team's easter egg. He does nothing, on purpose.";

/** Why Bob takes no task. */
export const BOB_NO_TASK = "Bob is asleep. He takes no tasks; that's his whole thing. Give it to someone awake.";

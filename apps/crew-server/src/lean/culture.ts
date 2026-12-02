// Culture and ways of thinking: the one place their words live, for the Company
// page and for every run's system prompt (runs/skills.ts systemPrompt).
//   Culture belongs to the company: eight styles on two axes, after Groysberg, Lee, Price and
//   Cheng, "The Leader's Guide to Corporate Culture" (Harvard Business Review, Jan–Feb 2018).
//   Their axes are how people interact (on their own ↔ together) and how they respond to change
//   (flexible ↔ stable); styles next to each other on the map sit well together, styles across
//   from each other pull in different directions. The words below are our own short paraphrase,
//   not the article's text. The owner picks at most two to lead (lean.owner.culture, 114).
//   Ways of thinking belong to each Weemuu (lean.agent.way) and to the owner (lean.owner.way):
//   exactly four, after the founder-personality research of Braesemann, McCarthy and colleagues
//   (founding teams that mix personality types do better; Scientific Reports 2023). That work is
//   about human founders: Weemuu borrows the idea and claims none of its numbers for AI. Nothing
//   forces a mix: the owner may build any team.
// Culture and ways shape how a Weemuu works; they never override a safety rule, the run's mode
// or an Allow card, and the prompt says so.

export const WAYS = ["explorer", "maker", "finisher", "skeptic"] as const;
export type Way = (typeof WAYS)[number];
export const isWay = (v: unknown): v is Way => (WAYS as readonly unknown[]).includes(v);

export const STYLES = ["learning", "purpose", "enjoyment", "caring", "results", "order", "authority", "safety"] as const;
export type Style = (typeof STYLES)[number];
export const isStyle = (v: unknown): v is Style => (STYLES as readonly unknown[]).includes(v);

/** At most this many styles lead. */
export const MAX_STYLES = 2;

export interface WayWords {
  id: Way;
  name: string;
  /** One line for the page. */
  line: string;
  /** What the run is told to do. */
  does: string;
}

export const WAY_WORDS: Record<Way, WayWords> = {
  explorer: { id: "explorer", name: "Explorer", line: 'Asks "what if?" and tries new things.', does: "Bring two or three options, try small experiments, say what you learned." },
  maker: { id: "maker", name: "Maker", line: "Gets it built, steady and practical.", does: "Build in small working steps; finish one before the next." },
  finisher: { id: "finisher", name: "Finisher", line: "Plans, checks the details, ships.", does: "Plan in small steps with done-when lines; close loose ends; ship." },
  skeptic: { id: "skeptic", name: "Skeptic", line: "Questions everything, finds what breaks.", does: "Try to break it before the owner sees it; write down exactly how." },
};

export interface StyleWords {
  id: Style;
  name: string;
  brings: string;
  watchFor: string;
  /** "Your Weemuus will …": also what a run is told. */
  will: string;
  /** Where it sits on the map, in percent: x from on their own (0) to together (100), y from flexible (0) to stable (100). */
  at: { x: number; y: number };
  /** The two styles beside it on the map (they work well together). */
  near: readonly [Style, Style];
}

// Around the map: learning, purpose, caring, order, safety, authority, results, enjoyment.
export const STYLE_WORDS: Record<Style, StyleWords> = {
  learning: { id: "learning", name: "Learning", brings: "New ideas, quick learning.", watchFor: "Many starts, few finishes.", will: "bring two or three options, try small experiments, and write down what they learned", at: { x: 30, y: 20 }, near: ["purpose", "enjoyment"] },
  purpose: { id: "purpose", name: "Purpose", brings: "Work that serves a bigger why.", watchFor: "The long view crowding out today.", will: "tie every task to the mission and say why it matters", at: { x: 70, y: 20 }, near: ["learning", "caring"] },
  enjoyment: { id: "enjoyment", name: "Enjoyment", brings: "Energy, play, a light tone.", watchFor: "Less discipline.", will: "keep a playful voice and suggest delightful touches", at: { x: 17, y: 39 }, near: ["learning", "results"] },
  caring: { id: "caring", name: "Caring", brings: "Teamwork, trust, help.", watchFor: "Slow consensus choices.", will: "ask each other before asking the owner, and review each other kindly", at: { x: 83, y: 39 }, near: ["purpose", "order"] },
  results: { id: "results", name: "Results", brings: "Goals reached, things shipped.", watchFor: "Stress, skipped collaboration.", will: "set clear done-when lines and finish before starting something new", at: { x: 17, y: 61 }, near: ["enjoyment", "authority"] },
  order: { id: "order", name: "Order", brings: "Smooth, predictable operations.", watchFor: "Rigid rules.", will: "follow the conventions, keep docs current, and change little at a time", at: { x: 83, y: 61 }, near: ["caring", "safety"] },
  authority: {
    id: "authority",
    name: "Authority",
    brings: "Fast, bold decisions.",
    watchFor: "Politics, fear of speaking up.",
    will: "decide quickly and ask the owner less, but never past a safety limit or an Allow card: those still ask",
    at: { x: 30, y: 80 },
    near: ["results", "safety"],
  },
  safety: { id: "safety", name: "Safety", brings: "Fewer risks, steady work.", watchFor: "Bureaucracy, slowness.", will: "plan first, keep a way back, and check before every change", at: { x: 70, y: 80 }, near: ["order", "authority"] },
};

/** Whether two styles sit side by side on the map. */
export const sideBySide = (a: Style, b: Style): boolean => STYLE_WORDS[a].near.includes(b);

/** A role's way when it is hired (the one place this mapping lives; migration 114 backfilled the same). */
const ROLE_WAYS: Record<string, Way> = {
  designer: "explorer",
  industrial_designer: "explorer",
  engineer: "maker",
  builder: "maker",
  tech_lead: "finisher",
  ops: "finisher",
  writer: "finisher",
  tester: "skeptic",
  qa: "skeptic",
};
export const wayFor = (role: string): Way | null => ROLE_WAYS[role] ?? null;

/** The styles in the map's order, without repeats or unknowns, at most MAX_STYLES. */
export const tidyStyles = (v: readonly unknown[]): Style[] => STYLES.filter((s) => v.includes(s)).slice(0, MAX_STYLES);

/** "How you think: …" for a run, or "" without a way. */
export function wayPrompt(way: Way | null | undefined): string {
  if (!way) return "";
  const w = WAY_WORDS[way];
  return `How you think: you are ${way === "explorer" ? "an" : "a"} ${w.name}. ${w.line} ${w.does}`;
}

/** "Our culture: …" for a run, or "" when the owner picked none. */
export function culturePrompt(styles: readonly Style[] | null | undefined): string {
  const list = tidyStyles(styles ?? []);
  if (!list.length) return "";
  const names = list.map((s) => STYLE_WORDS[s].name).join(" and ");
  const lines = list.map((s) => `- ${STYLE_WORDS[s].name}: ${STYLE_WORDS[s].will}.`);
  return [`Our culture: the owner chose ${names} to lead. So the team will:`, ...lines, "Culture shapes how you work. It never overrides a safety rule, your mode or an Allow card: those still hold, and still ask."].join("\n");
}

// Company's fakes (company.e2e.ts, weemuu.e2e.ts): GET /api/company in its four looks from the
// canvas page "Simple" (normal, a guard tripped, day one, an all-Explorer month), the culture's
// words, and the team, shaped like crew-server's lean/company-numbers.ts and lean/culture.ts.

const S = (id: string, name: string, x: number, y: number, near: [string, string], will: string) => ({ id, name, brings: `${name} brings.`, watchFor: `${name} watch for.`, will, at: { x, y }, near });
export const STYLES = [
  S("learning", "Learning", 30, 20, ["purpose", "enjoyment"], "bring two or three options, try small experiments, and write down what they learned"),
  S("purpose", "Purpose", 70, 20, ["learning", "caring"], "tie every task to the mission and say why it matters"),
  S("enjoyment", "Enjoyment", 17, 39, ["learning", "results"], "keep a playful voice and suggest delightful touches"),
  S("caring", "Caring", 83, 39, ["purpose", "order"], "ask each other before asking the owner, and review each other kindly"),
  S("results", "Results", 17, 61, ["enjoyment", "authority"], "set clear done-when lines and finish before starting something new"),
  S("order", "Order", 83, 61, ["caring", "safety"], "follow the conventions, keep docs current, and change little at a time"),
  S("authority", "Authority", 30, 80, ["results", "safety"], "decide quickly and ask the owner less, but never past a safety limit or an Allow card: those still ask"),
  S("safety", "Safety", 70, 80, ["order", "authority"], "plan first, keep a way back, and check before every change"),
];
export const WAYS = [
  { id: "explorer", name: "Explorer", line: 'Asks "what if?" and tries new things.' },
  { id: "maker", name: "Maker", line: "Gets it built, steady and practical." },
  { id: "finisher", name: "Finisher", line: "Plans, checks the details, ships." },
  { id: "skeptic", name: "Skeptic", line: "Questions everything, finds what breaks." },
];

export const DUUNI = { id: "11111111-1111-4111-8111-111111111111", name: "Duuni", role: "Tech Lead", way: "finisher" };
export const FEENI = { id: "22222222-2222-4222-8222-222222222222", name: "Feeni", role: "Designer", way: "explorer" };
export const KOOTI = { id: "33333333-3333-4333-8333-333333333333", name: "Kooti", role: "Tester", way: "skeptic" };
export const FORMI = { id: "44444444-4444-4444-8444-444444444444", name: "Formi", role: "Engineer", way: "maker" };
const TEAM = [DUUNI, FEENI, FORMI, KOOTI];
export const teamView = (team = TEAM) => ({ members: team.map((m) => ({ ...m, status: "asleep", doing: null, paused: false })), working: 0, waiting: 0 });

const weeks = (xs: number[]) => xs.map((r) => ({ asks: Math.round(r * 10), shipped: 10 }));
const quiet = [
  { id: "sent_back", now: { n: 1, of: 10 }, before: { n: 1, of: 9 }, tripped: false },
  { id: "fix_ups", now: { n: 0, of: 8 }, before: { n: 1, of: 7 }, tripped: false },
  { id: "after_hours", now: { n: 1, of: 16 }, before: { n: 2, of: 24 }, tripped: false },
];

/** A normal month (SCompany): 1.6 per thing shipped, down from 2.4; quality held. */
export const NORMAL = {
  ready: true,
  shippedEver: 41,
  firstShipped: [],
  onIt: null,
  headline: { asks: 16, shipped: 10, before: { asks: 24, shipped: 10 } },
  weeks: weeks([2.9, 2.6, 2.4, 1.9, 1.8, 1.6]),
  guards: quiet,
  noticed: null,
  culture: ["learning", "results"],
  team: TEAM,
  week: { shipped: 7 },
};

/** A guard tripped (SGuard): asks down, but 4 of 10 hand-ins came back. */
export const TRIPPED = {
  ...NORMAL,
  headline: { asks: 14, shipped: 10, before: { asks: 21, shipped: 10 } },
  weeks: weeks([2.0, 1.9, 1.7, 1.6, 1.5, 1.4]),
  guards: [{ id: "sent_back", now: { n: 4, of: 10 }, before: { n: 1, of: 9 }, tripped: true }, quiet[1], quiet[2]],
  noticed: { key: "sent_back:2026-11-30", kind: "guard", guard: "sent_back", now: { n: 4, of: 10 }, before: { n: 1, of: 9 }, skeptic: false },
  week: { shipped: 6 },
};

/** Day one (SDayOne): nothing shipped yet, Duuni on the first one, no culture. */
export const DAY_ONE = {
  ...NORMAL,
  ready: false,
  shippedEver: 0,
  onIt: { id: DUUNI.id, name: "Duuni", role: "Tech Lead" },
  headline: { asks: 0, shipped: 0, before: { asks: 0, shipped: 0 } },
  weeks: weeks([0, 0, 0, 0, 0, 0]).map(() => ({ asks: 0, shipped: 0 })),
  guards: quiet.map((g) => ({ ...g, now: { n: 0, of: 0 }, before: { n: 0, of: 0 } })),
  culture: [],
  team: [DUUNI, FEENI],
  week: { shipped: 0 },
};

const EXPLORERS_TEAM = [FEENI, { ...FEENI, id: "55555555-5555-4555-8555-555555555555", name: "Lumi" }, { ...FEENI, id: "66666666-6666-4666-8666-666666666666", name: "Ideo" }];
/** An all-Explorer month (SExplorers): asks up from 2.1 to 4.3, 31 ideas, 3 shipped. */
export const EXPLORERS = {
  ...NORMAL,
  headline: { asks: 13, shipped: 3, before: { asks: 23, shipped: 11 } },
  weeks: [
    { asks: 20, shipped: 10 },
    { asks: 22, shipped: 10 },
    { asks: 30, shipped: 10 },
    { asks: 35, shipped: 10 },
    { asks: 39, shipped: 10 },
    { asks: 13, shipped: 3 },
  ],
  noticed: { key: "one_way:2026-11-30", kind: "one_way", way: "explorer", size: 3, ideas: { now: 31, before: 13 }, shipped: { now: 3, before: 11 } },
  culture: ["learning"],
  team: EXPLORERS_TEAM,
  week: { shipped: 1 },
};

const act = (m: { id: string; name: string; role: string; way: string }, tasks: number, at: { x: number; y: number } | null, together: number, planned: number, options: number | null) => ({ ...m, tasks, at, signals: { together, planned, options } });
/** Where each acts (SCulture): three near Results, Feeni up near Learning, Kooti too new to place. */
export const ACTS = {
  acts: [
    act(DUUNI, 6, { x: 33, y: 72 }, 0.29, 0.83, null),
    act(FEENI, 4, { x: 43, y: 30 }, 0.4, 0, 3.5),
    act(FORMI, 5, { x: 37, y: 57 }, 0.33, 0.6, null),
    act({ ...KOOTI, id: "77777777-7777-4777-8777-777777777777", name: "Ruuti" }, 3, { x: 44, y: 66 }, 0.4, 0.67, null),
    act(KOOTI, 2, null, 0, 0, null),
  ],
};

/** Your week (SWeek): 24 to 30 November, 7 shipped, needed 11 times, one Sunday ask outside hours. */
export const WEEK = {
  from: "2026-11-24",
  to: "2026-11-30",
  days: [
    { date: "2026-11-24", inside: 3, outside: 0 },
    { date: "2026-11-25", inside: 2, outside: 0 },
    { date: "2026-11-26", inside: 2, outside: 0 },
    { date: "2026-11-27", inside: 1, outside: 0 },
    { date: "2026-11-28", inside: 2, outside: 0 },
    { date: "2026-11-29", inside: 0, outside: 1 },
    { date: "2026-11-30", inside: 0, outside: 0 },
  ],
  shipped: ["Export the scan as CSV", "Fix the login redirect", "Lens count chart", "Site list paging", "Dark map tiles", "Faster tide fetch", "Sign-in copy"].map((title, i) => ({ ref: `PHS-${40 + i}`, title })),
  needed: 11,
  outside: 1,
  guard: null,
  hours: { start: 8, end: 17 },
  timeZone: "Europe/Oslo",
};
export const SETTINGS = { hours: { start: 8, end: 17 }, timeZone: "Europe/Oslo", timeZoneSaved: true, weekTelegram: true };

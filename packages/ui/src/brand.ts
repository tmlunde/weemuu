// Weemuu's wordmark and cast. The wordmark: "weemuu" in MuseoModerno
// 600 (SIL OFL 1.1) with our own w, the font's m turned 180°, and the spacing opened 1.2 per cent,
// as outlines, so no font is needed. `pnpm --filter @workforce/ui brand` writes the files to
// packages/ui/brand/ (brand-files.ts: the wordmarks, the lockups, their PNGs), and brand.test.ts
// keeps them equal. A Weemuu itself is only ever drawn by face() (face.ts): the WebGL creature. The
// logo mark and favicon are that creature too, as PNGs `pnpm logo` (scripts/render-logo.ts) renders
// into apps/web/public/. The flat mascot, mark, favicon and cast drawings are gone,
// and so is the old lilac and plum wordmark.
//
// Only presentation attributes (fill=, stroke=), never style=: the CSP has style-src 'self'.

import { weemuu } from "./tokens.ts";

/**
 * The wordmark's outlines, in units where the x-height is 100: the x-line at y 2.4, the baseline
 * at y 102.4 (round letters overshoot 2.3 either side). Quadratic curves, as in the font.
 */
export const WORDMARK = {
  viewBox: "0 0 832.9 104.7",
  width: 832.9,
  height: 104.7,
  xLine: 2.4,
  baseline: 102.4,
  d: "M164.5 2.4V61.8Q164.5 73.5 158.8 83.3Q153.1 93.1 142.5 98.9Q131.8 104.7 116.7 104.7Q109.4 104.7 103.2 103Q97.1 101.4 91.8 98.2Q86.5 95.1 82.5 90.8Q78.2 95.1 72.9 98.2Q67.6 101.4 61.4 103Q55.1 104.7 47.8 104.7Q32.7 104.7 22.1 98.9Q11.4 93.1 5.7 83.3Q0 73.5 0 61.8V2.4H26.9V61.8Q26.9 67.3 29.7 71.8Q32.5 76.3 37.3 79Q42 81.8 47.8 81.8Q53.5 81.8 58.3 79Q63.1 76.3 66 71.8Q68.8 67.3 68.8 61.8V2.4H95.7V61.8Q95.7 67.3 98.5 71.8Q101.4 76.3 106.1 79Q110.8 81.8 116.7 81.8Q122.4 81.8 127.2 79Q132 76.3 134.8 71.8Q137.6 67.3 137.6 61.8V2.4ZM242.7 102.4Q225.7 102.4 213 95.8Q200.4 89.2 193.4 77.8Q186.5 66.5 186.5 52.4Q186.5 36.5 192.9 24.7Q199.4 12.9 210.6 6.5Q221.8 0 235.9 0Q252.7 0 263.2 7.1Q273.7 14.1 278.6 26Q283.5 37.8 283.5 52.4Q283.5 54.3 283.3 57Q283.1 59.6 282.7 61H215.1Q216.7 67.1 220.5 71.2Q224.3 75.3 230.1 77.4Q235.9 79.4 243.1 79.4H271V102.4ZM214.9 42.9H256.7Q256.3 39.2 255.3 36Q254.3 32.7 252.5 30.2Q250.8 27.6 248.4 25.9Q246.1 24.1 242.9 23.1Q239.8 22.2 236.1 22.2Q231.2 22.2 227.4 23.9Q223.5 25.7 221 28.6Q218.4 31.6 217 35.3Q215.5 39 214.9 42.9ZM355.3 102.4Q338.2 102.4 325.6 95.8Q312.9 89.2 306 77.8Q299 66.5 299 52.4Q299 36.5 305.5 24.7Q312 12.9 323.1 6.5Q334.3 0 348.4 0Q365.3 0 375.8 7.1Q386.3 14.1 391.2 26Q396.1 37.8 396.1 52.4Q396.1 54.3 395.9 57Q395.7 59.6 395.3 61H327.6Q329.2 67.1 333 71.2Q336.9 75.3 342.6 77.4Q348.4 79.4 355.7 79.4H383.5V102.4ZM327.5 42.9H369.2Q368.8 39.2 367.8 36Q366.9 32.7 365.1 30.2Q363.3 27.6 361 25.9Q358.6 24.1 355.5 23.1Q352.4 22.2 348.6 22.2Q343.7 22.2 339.9 23.9Q336.1 25.7 333.5 28.6Q331 31.6 329.5 35.3Q328 39 327.5 42.9ZM417.5 102.4V42.9Q417.5 31.2 423.1 21.4Q428.8 11.6 439.5 5.8Q450.2 0 465.3 0Q472.5 0 478.7 1.7Q484.9 3.3 490.2 6.5Q495.5 9.6 499.5 13.9Q503.7 9.6 509 6.5Q514.3 3.3 520.6 1.7Q526.9 0 534.1 0Q549.2 0 559.9 5.8Q570.6 11.6 576.3 21.4Q582 31.2 582 42.9V102.4H555.1V42.9Q555.1 37.5 552.3 32.9Q549.4 28.4 544.7 25.7Q540 22.9 534.1 22.9Q528.4 22.9 523.6 25.7Q518.8 28.4 516 32.9Q513.1 37.5 513.1 42.9V102.4H486.3V42.9Q486.3 37.5 483.4 32.9Q480.6 28.4 475.9 25.7Q471.2 22.9 465.3 22.9Q459.6 22.9 454.8 25.7Q450 28.4 447.2 32.9Q444.3 37.5 444.3 42.9V102.4ZM658.6 104.7Q643.3 104.7 632.4 98.6Q621.4 92.5 615.6 82.4Q609.8 72.2 609.8 59.8V2.4H636.7V59.8Q636.7 65.9 639.6 70.9Q642.5 75.9 647.5 78.8Q652.5 81.8 658.6 81.8Q664.7 81.8 669.7 78.8Q674.7 75.9 677.6 70.9Q680.6 65.9 680.6 59.8V2.4H707.5V59.8Q707.5 72.2 701.7 82.4Q695.9 92.5 685 98.6Q674.1 104.7 658.6 104.7ZM784.1 104.7Q768.8 104.7 757.8 98.6Q746.9 92.5 741.1 82.4Q735.3 72.2 735.3 59.8V2.4H762.2V59.8Q762.2 65.9 765.1 70.9Q768 75.9 773 78.8Q778 81.8 784.1 81.8Q790.2 81.8 795.2 78.8Q800.2 75.9 803.1 70.9Q806.1 65.9 806.1 59.8V2.4H832.9V59.8Q832.9 72.2 827.2 82.4Q821.4 92.5 810.5 98.6Q799.6 104.7 784.1 104.7Z",
} as const;

/** weemuu.lol, the same way: the x-line at y 43.1, the baseline at y 143.1, the l's ascender at y 0 (1.43 x). */
export const WORDMARK_DOMAIN = {
  viewBox: "0 0 1107.6 145.5",
  width: 1107.6,
  height: 145.5,
  xLine: 43.1,
  baseline: 143.1,
  d: "M164.5 43.1V102.5Q164.5 114.3 158.8 124.1Q153.1 133.9 142.5 139.7Q131.8 145.5 116.7 145.5Q109.4 145.5 103.2 143.8Q97.1 142.2 91.8 139Q86.5 135.9 82.5 131.6Q78.2 135.9 72.9 139Q67.6 142.2 61.4 143.8Q55.1 145.5 47.8 145.5Q32.7 145.5 22.1 139.7Q11.4 133.9 5.7 124.1Q0 114.3 0 102.5V43.1H26.9V102.5Q26.9 108 29.7 112.5Q32.5 117.1 37.3 119.8Q42 122.5 47.8 122.5Q53.5 122.5 58.3 119.8Q63.1 117.1 66 112.5Q68.8 108 68.8 102.5V43.1H95.7V102.5Q95.7 108 98.5 112.5Q101.4 117.1 106.1 119.8Q110.8 122.5 116.7 122.5Q122.4 122.5 127.2 119.8Q132 117.1 134.8 112.5Q137.6 108 137.6 102.5V43.1ZM242.7 143.1Q225.7 143.1 213 136.6Q200.4 130 193.4 118.6Q186.5 107.3 186.5 93.1Q186.5 77.3 192.9 65.5Q199.4 53.7 210.6 47.3Q221.8 40.8 235.9 40.8Q252.7 40.8 263.2 47.8Q273.7 54.9 278.6 66.8Q283.5 78.6 283.5 93.1Q283.5 95.1 283.3 97.7Q283.1 100.4 282.7 101.8H215.1Q216.7 107.8 220.5 112Q224.3 116.1 230.1 118.1Q235.9 120.2 243.1 120.2H271V143.1ZM214.9 83.7H256.7Q256.3 80 255.3 76.8Q254.3 73.5 252.5 71Q250.8 68.4 248.4 66.7Q246.1 64.9 242.9 63.9Q239.8 62.9 236.1 62.9Q231.2 62.9 227.4 64.7Q223.5 66.5 221 69.4Q218.4 72.4 217 76.1Q215.5 79.8 214.9 83.7ZM355.3 143.1Q338.2 143.1 325.6 136.6Q312.9 130 306 118.6Q299 107.3 299 93.1Q299 77.3 305.5 65.5Q312 53.7 323.1 47.3Q334.3 40.8 348.4 40.8Q365.3 40.8 375.8 47.8Q386.3 54.9 391.2 66.8Q396.1 78.6 396.1 93.1Q396.1 95.1 395.9 97.7Q395.7 100.4 395.3 101.8H327.6Q329.2 107.8 333 112Q336.9 116.1 342.6 118.1Q348.4 120.2 355.7 120.2H383.5V143.1ZM327.5 83.7H369.2Q368.8 80 367.8 76.8Q366.9 73.5 365.1 71Q363.3 68.4 361 66.7Q358.6 64.9 355.5 63.9Q352.4 62.9 348.6 62.9Q343.7 62.9 339.9 64.7Q336.1 66.5 333.5 69.4Q331 72.4 329.5 76.1Q328 79.8 327.5 83.7ZM417.5 143.1V83.7Q417.5 72 423.1 62.2Q428.8 52.4 439.5 46.6Q450.2 40.8 465.3 40.8Q472.5 40.8 478.7 42.5Q484.9 44.1 490.2 47.3Q495.5 50.4 499.5 54.7Q503.7 50.4 509 47.3Q514.3 44.1 520.6 42.5Q526.9 40.8 534.1 40.8Q549.2 40.8 559.9 46.6Q570.6 52.4 576.3 62.2Q582 72 582 83.7V143.1H555.1V83.7Q555.1 78.2 552.3 73.7Q549.4 69.2 544.7 66.5Q540 63.7 534.1 63.7Q528.4 63.7 523.6 66.5Q518.8 69.2 516 73.7Q513.1 78.2 513.1 83.7V143.1H486.3V83.7Q486.3 78.2 483.4 73.7Q480.6 69.2 475.9 66.5Q471.2 63.7 465.3 63.7Q459.6 63.7 454.8 66.5Q450 69.2 447.2 73.7Q444.3 78.2 444.3 83.7V143.1ZM658.6 145.5Q643.3 145.5 632.4 139.4Q621.4 133.3 615.6 123.1Q609.8 112.9 609.8 100.6V43.1H636.7V100.6Q636.7 106.7 639.6 111.7Q642.5 116.7 647.5 119.6Q652.5 122.5 658.6 122.5Q664.7 122.5 669.7 119.6Q674.7 116.7 677.6 111.7Q680.6 106.7 680.6 100.6V43.1H707.5V100.6Q707.5 112.9 701.7 123.1Q695.9 133.3 685 139.4Q674.1 145.5 658.6 145.5ZM784.1 145.5Q768.8 145.5 757.8 139.4Q746.9 133.3 741.1 123.1Q735.3 112.9 735.3 100.6V43.1H762.2V100.6Q762.2 106.7 765.1 111.7Q768 116.7 773 119.6Q778 122.5 784.1 122.5Q790.2 122.5 795.2 119.6Q800.2 116.7 803.1 111.7Q806.1 106.7 806.1 100.6V43.1H832.9V100.6Q832.9 112.9 827.2 123.1Q821.4 133.3 810.5 139.4Q799.6 145.5 784.1 145.5ZM882 129.6C882 121.5 875.4 114.9 867.3 114.9C859.1 114.9 852.5 121.5 852.5 129.6C852.5 137.7 859.1 144.3 867.3 144.3C875.4 144.3 882 137.7 882 129.6ZM902.2 143.1V0H929V143.1ZM1004.9 145.5Q989.4 145.5 977.3 138.5Q965.1 131.6 958 119.7Q951 107.8 951 93.1Q951 78.5 958 66.6Q965.1 54.7 977.3 47.7Q989.4 40.8 1004.9 40.8Q1020.4 40.8 1032.5 47.7Q1044.7 54.7 1051.8 66.5Q1058.8 78.3 1058.8 93.2Q1058.8 107.8 1051.8 119.7Q1044.7 131.6 1032.5 138.5Q1020.4 145.5 1004.9 145.5ZM1004.9 122.5Q1013.1 122.5 1019.1 118.6Q1025.1 114.7 1028.3 108.1Q1031.6 101.4 1031.6 93.2Q1031.6 84.9 1028.3 78.2Q1025.1 71.6 1019.1 67.6Q1013.1 63.7 1004.9 63.7Q996.7 63.7 990.7 67.6Q984.7 71.6 981.5 78.2Q978.2 84.9 978.2 93.1Q978.2 101.4 981.5 108Q984.7 114.7 990.7 118.6Q996.7 122.5 1004.9 122.5ZM1080.8 143.1V0H1107.6V143.1Z",
} as const;

/**
 * The lockup rule, in x (the x-height), from the Set page. The creature is measured on the visible
 * creature, ears in, never on its image's frame.
 */
export const LOCKUP = {
  /** Beside the word: the creature 1.75 x tall, feet 0.03 x below the baseline, 0.45 x from the word. */
  creature: 1.75,
  overshoot: 0.03,
  gap: 0.45,
  /** Above the word: the creature 2.8 x tall, centred, 0.6 x above the x-line. */
  stackedCreature: 2.8,
  stackedGap: 0.6,
  /** Clear space on every side. */
  clear: 1,
  /** Smallest sizes in CSS px: the word in a lockup (with a 24 px creature), the word alone, the favicon (the creature alone). */
  minWord: 14,
  minCreature: 24,
  minWordAlone: 12,
  favicon: [16, 32],
} as const;

const file = (m: { viewBox: string; d: string }, label: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${m.viewBox}" role="img" aria-label="${label}"><path fill="currentColor" d="${m.d}"/></svg>`;

/** The wordmark as a file (packages/ui/brand/wordmark.svg): one path in currentColor. */
export const wordmark = file(WORDMARK, "weemuu");

/** weemuu.lol as a file (packages/ui/brand/wordmark-domain.svg). */
export const wordmarkDomain = file(WORDMARK_DOMAIN, "weemuu.lol");

/** The wordmark inline in a page: decorative (the link around it carries the name), in currentColor, sized by its class. */
export const wordmarkInline = (cls = "crew-wordmark") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${WORDMARK.viewBox}" class="${cls}" aria-hidden="true" focusable="false"><path fill="currentColor" d="${WORDMARK.d}"/></svg>`;

export type CastId = "feeni" | "duuni" | "tellu" | "ordo" | "vakki" | "ropi" | "formi" | "kooti";

export interface CastMember {
  id: CastId;
  name: string;
  /** The role as the app writes it. */
  role: string;
  /** Other ways the role is written (hire role ids, older role slugs). Lower case. */
  roleKeys: readonly string[];
  /** One line on how they work. */
  blurb: string;
  /** Where the name comes from. */
  from: string;
  /** The circle behind the face, and a text colour that reads on it (4.5:1, tested). */
  bg: string;
  fg: string;
  /** The Weemuu's one colour (tokens.ts `weemuu`): its dot in the app. */
  colour: string;
}

/** Weemuu's eight roles: who they are and their colour. Their faces are face()'s creatures. */
export const cast: readonly CastMember[] = [
  {
    id: "feeni",
    name: "Feeni",
    role: "Designer",
    roleKeys: ["designer"],
    blurb: "Fiddles with spacing until it feels right, then shows you three versions.",
    from: "From fin: nice, pretty",
    bg: "#FCE7DB",
    fg: "#9A3412",
    colour: weemuu[1]!,
  },
  {
    id: "duuni",
    name: "Duuni",
    role: "Tech Lead",
    roleKeys: ["tech lead", "tech_lead"],
    blurb: "Runs the team day to day, and says no to shortcuts, kindly.",
    from: "From Finnish duuni: the job, the work",
    bg: "#E2EBFA",
    fg: "#1C3D6E",
    colour: weemuu[0]!,
  },
  {
    id: "tellu",
    name: "Tellu",
    role: "Modeller",
    roleKeys: ["modeller", "modeler"],
    blurb: "Counts everything twice and tells you how sure it is.",
    from: "From telle: to count",
    bg: "#DDF3EA",
    fg: "#0B6B53",
    colour: weemuu[2]!,
  },
  {
    id: "ordo",
    name: "Ordo",
    role: "Writer",
    roleKeys: ["writer"],
    blurb: "Cuts every sentence by a third. Then by a third again.",
    from: "From ord: word",
    bg: "#ECE5FA",
    fg: "#5B3A99",
    colour: weemuu[3]!,
  },
  {
    id: "vakki",
    name: "Vakki",
    role: "Ops",
    roleKeys: ["ops", "devops", "operations"],
    blurb: "Keeps watch at night so nothing breaks while you sleep.",
    from: "From vakt: the watch",
    bg: "#FBF0CF",
    fg: "#7A4B0B",
    colour: weemuu[4]!,
  },
  {
    id: "ropi",
    name: "Ropi",
    role: "Marketing",
    roleKeys: ["marketing", "marketer"],
    blurb: "Loud ideas, small budget. Asks before it posts anything.",
    from: "From rope: to call out",
    bg: "#FBE3ED",
    fg: "#A21D5E",
    colour: weemuu[5]!,
  },
  {
    id: "formi",
    name: "Formi",
    role: "Industrial designer",
    roleKeys: ["industrial designer", "industrial_designer", "product designer"],
    blurb: "Gives every idea a shape you can hold, then checks it from every side.",
    from: "From form: shape",
    bg: "#F8E4D8",
    fg: "#8A3B16",
    colour: weemuu[6]!,
  },
  {
    id: "kooti",
    name: "Kooti",
    role: "Tester",
    roleKeys: ["tester", "qa"],
    blurb: "Politely sceptical. Tries to break things and writes down exactly how, so anyone can repeat it.",
    from: "From koe: a test, a trial",
    bg: "#E4EEDA",
    fg: "#3B5222",
    colour: weemuu[7]!,
  },
];

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/**
 * The cast member an agent is drawn as: by name first (an agent called Feeni is Feeni,
 * whatever its role), then by role. Null when neither matches; then face() gives it tufts in a colour from its id.
 */
export function castFor(who: { name?: string | null; role?: string | null }): CastMember | null {
  const name = norm(who.name ?? "");
  const byName = cast.find((c) => norm(c.name) === name);
  if (byName) return byName;
  const role = norm(who.role ?? "");
  return cast.find((c) => norm(c.role) === role || c.roleKeys.includes(role)) ?? null;
}

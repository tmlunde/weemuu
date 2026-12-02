// Design tokens: Weemuu design system v1 (canvas note L2, 26 Nov 2026).
// This file is the source of truth; tokens.css is generated from it
// (`pnpm --filter @workforce/ui tokens`) and a test keeps the two in sync.
// Every text pair is 4.5:1 or better; the input border and the focus ring are 3:1 or better.

/**
 * Design system v1 (26 Nov 2026, canvas note L2): Spruce ink on a pale green-grey, Atkinson
 * Hyperlegible for every word, Shantell Sans for a Weemuu's hand, and one signal yellow that
 * only ever means "your turn". These are the new names; `color` below keeps the old ones as
 * aliases so every page keeps working while it moves over.
 */
export const palette = {
  spruce: "#151A16", // ink: text, outlines, the primary pill (17.6:1 on white)
  slate: "#37403A", // secondary text, pencil (10.4:1 on the panel)
  lichen: "#59635C", // labels, meta, times (6.1:1 on the panel, 5.5:1 on the sidebar)
  sidebar: "#EEF1ED", // the sidebar and the page around the panel
  panel: "#FBFCFA", // the content panel
  hairline: "#DDE2DD", // the panel's edge
  active: "#DDE2DD", // the current row
  selected: "#EDF0EC", // the selected row in ⌘K and the slash menu
  lines: "#E6EAE6", // dividers inside the panel
  decor: "#8A938C", // strokes in illustrations only, never text
  quiet: "#A3ADA5", // a dot for what isn't live (asleep, paused, unknown): always with a word
  white: "#FFFFFF",
  ok: "#0060A8", // always with a word or a mark (✓), never colour alone (6.3:1)
  danger: "#B8430A", // always with a word or a mark (!), never colour alone (5.3:1)
  yourTurn: "#FFD60A", // only "your turn"; always with Spruce: Spruce text on it, or a Spruce ring
} as const;

/** The same roles in the dark theme (an option; light is the default). */
export const dark = {
  ground: "#0D110E",
  surface: "#161C18",
  ink: "#EEF2EE", // 15.3:1
  ink2: "#C3CAC4", // 10.4:1
  ink3: "#959E97", // 6.3:1
  nameChip: "#24382B",
  nameChipLine: "#4F7A5D",
  nameMaybe: "#2A2E2B",
} as const;

/** Weemuu's old logo colours, kept as aliases; the logo is the yellow Weemuu now. */
export const brand = {
  lavender: "#B7A3E3",
  lavenderSoft: palette.active, // the current step, soft highlights: the active row now
  peach: "#F6B48F",
  mist: "#E9E5DE",
  blush: "#E86A8A",
  plum: palette.spruce, // lines, text, the main action: Spruce now
  cream: palette.panel,
} as const;

/** The old colour names, mapped onto v1. New code uses `palette` (--spruce, --panel, …). */
export const color = {
  ink: palette.spruce,
  ink2: palette.slate,
  ink3: palette.lichen,
  ground: palette.panel, // the page: the content panel
  surface: palette.white, // cards
  sunken: "#F3F5F2", // hovered and pressed rows, closed tickets
  line: palette.lines,
  border: "#BFC8C1", // a secondary pill's ring
  control: "#78827A", // input outline (must be seen: 3:1)
  action: palette.spruce, // the primary pill
  actionHover: "#2A332C",
  onAction: palette.white,
  focus: palette.spruce,
  yourTurn: palette.yourTurn,
  onYourTurn: palette.spruce,
  needsBg: "#F3F5F2", // no yellow banners: a quiet ground behind what waits
  needsInk: palette.spruce, // never yellow text
  needsDot: palette.yourTurn, // with a Spruce ring
  needsCard: palette.white,
  needsCardBorder: "#BFC8C1", // a quiet ring; the yellow dot and the your-turn pill carry "your turn"
  ok: palette.ok,
  okBg: "#E3EEF8",
  brokenBg: "#FBEADF",
  brokenInk: palette.danger,
  brokenDot: palette.danger,
  nameChip: "#E3EEE6", // a name chip in a composer or message (names.css): a pale green tint under ink
  nameChipLine: "#9DBBA6", // its 1 px inset line
  nameMaybe: "#EDEDEA", // a name Weemuu isn't sure of yet
} as const;

export type Status = "waiting" | "working" | "asleep";

/**
 * Calm status (approved 26 Nov): 13 px muted words with a 6 px dot, no tint and no second
 * accent colour. Only "Waiting for you" gets weight: 700, in ink, with an ink dot. Yellow is
 * for the thing you press, never for a status. `bg` is the quiet ground a status box may use.
 */
export const status: Record<Status, { label: string; bg: string; fg: string; dot: string }> = {
  waiting: { label: "Waiting for you", bg: "#F3F5F2", fg: palette.spruce, dot: palette.spruce },
  working: { label: "Working", bg: "#F3F5F2", fg: palette.lichen, dot: palette.decor },
  asleep: { label: "Resting", bg: "#F3F5F2", fg: palette.lichen, dot: palette.quiet },
};

/**
 * Each Weemuu has one colour: its face. Hues the status colours don't use (no yellow, and
 * not the ok blue or the danger orange), so a face never reads as a status. In cast order,
 * then Kooti the Tester.
 */
export const weemuu: readonly string[] = [
  "#2E4FA3", // Duuni, blue
  "#8E3A86", // Feeni, plum-magenta
  "#3B6E80", // Tellu, teal-grey
  "#6A4CB0", // Ordo, violet
  "#5D6478", // Vakki, slate
  "#7E5C3A", // Ropi, umber
  "#A0522D", // Formi, copper
  "#4F6B2E", // Kooti, moss
];

export const font = {
  sans: '"Atkinson Hyperlegible Next Variable", "Atkinson Hyperlegible Next", system-ui, sans-serif', // every word in the app
  mono: '"Atkinson Hyperlegible Mono Variable", "Atkinson Hyperlegible Mono", ui-monospace, "SF Mono", Menlo, monospace', // names, files, branches, hosts
  hand: '"Shantell Sans Variable", "Shantell Sans", "Comic Sans MS", cursive', // a Weemuu's pencil and ink
  display: '"Atkinson Hyperlegible Next Variable", "Atkinson Hyperlegible Next", system-ui, sans-serif', // the old logo font, an alias
} as const;

/**
 * Four type sizes (approved 26 Nov): 28/700 page title, 17/600 item title, 15 body (lists,
 * reading, buttons, the sidebar), 13 meta (never smaller). 14 stays for a few dense controls.
 * The other names stay as aliases.
 */
export const size = {
  body: 15,
  reading: 15,
  meta: 13,
  ui: 14, // dense controls where the design system keeps 14 (kbd hints, chips)
  pageTitle: 15, // the header row's name
  itemTitle: 17,
  head: 28,
  display: 28,
  title: 28,
  heading: 17,
  lead: 15,
  small: 13,
  label: 13,
} as const;

/** Spacing in px on the 8 px grid. `touch` is the smallest tap target on a touch screen. */
export const space = {
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
  touch: 48,
  row: 36, // a sidebar row with a mouse
  rowTouch: 44, // a sidebar row on a touch screen
  control: 32, // pills and icon buttons, padded to 48 px on touch
  sidebar: 260,
} as const;

/** 8 rows, 14–16 cards and panels, 999 pills. */
export const radius = {
  row: 8,
  card: 14,
  panel: 16,
  pill: 999,
  control: 8, // alias: inputs and buttons
} as const;

/**
 * Every change: 240 ms on one curve; folds turn in 160 ms. Motion that explains a cause (Company:
 * a number counting from the month before, faces gliding to where they act) takes 600 ms, or
 * 900 ms for a large move, on the settle curve. Reduced motion stops all of it.
 */
export const motion = {
  duration: 240,
  fold: 160,
  ease: "cubic-bezier(.2,.8,.2,1)",
  cause: 600,
  causeLarge: 900,
  settle: "cubic-bezier(.16,1,.3,1)",
} as const;

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).replace(/^-/, "");

/** The tokens as CSS custom properties on :root. */
export function tokensCss(): string {
  const lines: string[] = [];
  for (const [k, v] of Object.entries(palette)) lines.push(`--${kebab(k)}: ${v};`);
  for (const [k, v] of Object.entries(brand)) lines.push(`--brand-${kebab(k)}: ${v};`);
  for (const [k, v] of Object.entries(color)) lines.push(`--color-${kebab(k)}: ${v};`);
  for (const [k, s] of Object.entries(status)) {
    lines.push(`--status-${k}-bg: ${s.bg};`, `--status-${k}-fg: ${s.fg};`, `--status-${k}-dot: ${s.dot};`);
  }
  weemuu.forEach((c, i) => lines.push(`--weemuu-${i + 1}: ${c};`));
  for (const [k, v] of Object.entries(font)) lines.push(`--font-${k}: ${v};`);
  for (const [k, v] of Object.entries(size)) lines.push(`--size-${kebab(k)}: ${v}px;`);
  for (const [k, v] of Object.entries(space)) lines.push(`--space-${kebab(k)}: ${v}px;`);
  for (const [k, v] of Object.entries(radius)) lines.push(`--radius-${kebab(k)}: ${v}px;`);
  lines.push(`--motion-duration: ${motion.duration}ms;`, `--motion-fold: ${motion.fold}ms;`, `--motion-ease: ${motion.ease};`, `--motion-cause: ${motion.cause}ms;`, `--motion-cause-large: ${motion.causeLarge}ms;`, `--motion-settle: ${motion.settle};`);
  const darkLines = Object.entries(dark).map(([k, v]) => `--color-${kebab(k)}: ${v};`);
  const block = (sel: string, ls: string[]) => `${sel} {\n${ls.map((l) => `  ${l}`).join("\n")}\n}\n`;
  return `/* Generated from tokens.ts by \`pnpm --filter @workforce/ui tokens\`. Do not edit. */\n${block(":root", lines)}/* Dark is an option, never the default: a page opts in with <html data-theme="dark">. */\n${block(':root[data-theme="dark"]', darkLines)}`;
}

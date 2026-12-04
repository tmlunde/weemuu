// Weemuu's template design library (design system v1, canvas notes L2 and F1; the owner's page
// rules of 26 Nov), shipped as repo data. The web app shows it (template.html), and a project's
// keeper gets it in words when the owner asks to start a project's library from it
// (spaces.ts refresh, from: "weemuu"). Plain data, no DOM: the web test checks the colours
// against @workforce/ui's tokens, so the two never drift.

export interface TemplateColour {
  name: string;
  hex: string;
  /** What it is for, in one line. */
  use: string;
}

export interface TemplateRule {
  title: string;
  sentence: string;
}

export interface TemplateComponent {
  name: string;
  /** Where it lives in this repo. */
  path: string;
  sentence: string;
}

export const TEMPLATE_LIBRARY = {
  name: "Weemuu",
  tagline: "Calm and plain, with a face for each Weemuu",
  sentence: "The look every project can start from: Spruce ink on a pale green-grey, Atkinson Hyperlegible for every word, a hand for each Weemuu, and one yellow that only means your turn.",
  colours: [
    { name: "Spruce", hex: "#151A16", use: "Ink: text, outlines and the main action." },
    { name: "Slate", hex: "#37403A", use: "Second text and a Weemuu's pencil." },
    { name: "Lichen", hex: "#59635C", use: "Labels, meta and times." },
    { name: "Sidebar", hex: "#EEF1ED", use: "The sidebar and the page around the panel." },
    { name: "Panel", hex: "#FBFCFA", use: "The content panel." },
    { name: "Hairline", hex: "#DDE2DD", use: "The panel's edge; as Active, the sidebar's current row (with 600)." },
    { name: "Selected", hex: "#EDF0EC", use: "Selected or current: a picked choice (with a 1 px Spruce ring), the tab on screen, the row in ⌘K. A soft fill, never a bar." },
    { name: "Your turn", hex: "#FFD60A", use: "Your turn: what needs the owner, and only that. Always with Spruce. The logo's yellow Weemuu is the only other yellow." },
    { name: "OK", hex: "#0060A8", use: "Done, passed or moving: a ✓ on a run step or a check, the record's done mark, a working dot. Always with a word or a mark (✓), never colour alone." },
    { name: "Danger", hex: "#B8430A", use: "Failed or broken: a failed step or server, a broken hand-in, an expired connection, an error under a field, a gauge running high. Always with a word or a mark (!), never colour alone." },
  ] satisfies TemplateColour[],
  type: {
    body: { name: "Atkinson Hyperlegible Next", use: "Every word in the app." },
    mono: { name: "Atkinson Hyperlegible Mono", use: "Numbers, ids, paths and readouts." },
    hand: { name: "Shantell Sans", use: "A Weemuu's own words only: its chat reply in ink (400, Spruce) and its thinking aloud in pencil (300, Slate). Never on buttons, labels, numbers or headings; outside a chat thread, a line or two at most." },
    sizes: [
      { px: 28, weight: 700, use: "The page's one title" },
      { px: 17, weight: 600, use: "A section or an item" },
      { px: 15, weight: 400, use: "Body text, pills (600) and rows" },
      { px: 14, weight: 600, use: "Dense controls: keys and chips" },
      { px: 13, weight: 400, use: "Labels (600) and meta" },
    ],
    /** The weights the tokens and styles.css use: 400 words, 600 titles, labels and pills, 700 the page title and "Waiting for you". */
    weights: [400, 600, 700],
  },
  /**
   * The owner's rules (2 Dec), first in the library and first in every run's summary
   * (lean/library.ts designSummary): Never comes first so the prompt's length cap never cuts it.
   */
  rules: [
    {
      slot: "never",
      title: "Never",
      sentence: "Never a black or dark accent bar, never a bracket-like ( or ] marker, never a thick dark stripe on the left of a row or card. Show selected or current with the soft Selected grey instead.",
      say: "Selected: the soft grey #EDF0EC with a thin 1 px outline",
      not: "A Spruce bar or dark stripe on the left edge",
    },
    {
      slot: "selected",
      title: "Selected and current",
      sentence: "Selected grey #EDF0EC: a picked choice adds a 1 px Spruce ring (Hire's role chips), the tab on screen is the fill alone. The sidebar's current row is Active #DDE2DD at 600.",
      say: "The picked role: Selected grey and a 1 px Spruce ring",
      not: "A thick border, a bar or a coloured stripe",
    },
    {
      slot: "simple",
      title: "Simple",
      sentence: "One hero per screen. At most one primary action. Quiet when all is normal: no banner, no colour, no badge. Few words.",
      say: "Nothing waits for you.",
      not: "A banner, two primaries and a paragraph",
    },
    {
      slot: "yellow",
      title: "Yellow",
      sentence: "Yellow means your turn: what needs you, and the owner. The logo's yellow Weemuu is the only other yellow, and it never sits next to an action.",
      say: "The one pill that waits for you, yellow with Spruce",
      not: "Yellow for a status, a heading or decoration",
    },
  ],
  /** The owner's page rules (26 Nov): the creature page "the best page design". */
  principles: [
    { title: "One hero", sentence: "One hero element per page. Everything around it is quiet, and a small kicker replaces a big heading." },
    { title: "Few type sizes", sentence: "28, 17, 15 and 13 px, and 14 for dense controls (keys, chips). Weights 400, 600 and 700. Numbers and readouts in monospace." },
    { title: "Colour from the content", sentence: "The interface uses ink, one grey and one hairline. Yellow only means your turn." },
    { title: "Title, sentence, the thing", sentence: "Each section is a title, one sentence on why it matters, then the live thing itself." },
    { title: "Real size, real place", sentence: "Show components at their real size in a realistic mock, not only in a specimen grid." },
    { title: "Chips and sliders", sentence: "Choices are chips with a filled selected state. Sliders are a label, a track and a live value. Targets 48 px on a touch screen." },
    { title: "Screenshots in every state", sentence: "Never ship without screenshots at phone and desktop widths, in every state, with reduced motion and failure." },
    { title: "Leave it out", sentence: "Leave out anything that doesn't help someone judge or use the thing: no cards around the hero, no shadows, no gradients, no marketing copy." },
  ] satisfies TemplateRule[],
  motion: [
    { state: "idle", title: "Idle", sentence: "A squishy breath and a blink, each Weemuu on its own rhythm." },
    { state: "think", title: "Thinking", sentence: "Eyes up and aside, one brow up, a slow tilt." },
    { state: "read", title: "Reading", sentence: "Eyes narrow and read side to side, line by line." },
    { state: "write", title: "Writing", sentence: "A squint, eyes down, a small nod." },
    { state: "happy", title: "Happy", sentence: "After a finished hand-in: wide eyes, an open smile, one boing in place." },
    { state: "needs", title: "Needs you", sentence: "The only hop: it looks straight at you and waves." },
    { state: "asleep", title: "Asleep", sentence: "Eyes shut, holding still." },
  ],
  components: [
    { name: "Action pill", path: "packages/ui/src/components.ts", sentence: "The one to use for actions. Primary is Spruce, one per screen at most; Your turn (yellow, Spruce ring) only for the one thing that waits for the owner; Secondary (white, a ring, the default) for the rest; Ghost for words only." },
    { name: "Face", path: "packages/ui/src/face.ts", sentence: "A Weemuu at 16 to 96 px, in its state; the creature from 48 px." },
    { name: "Filter chips", path: "apps/web/src/shell-parts.ts", sentence: "Quiet chips with a count, the selected one filled." },
    { name: "Toast", path: "apps/web/src/shell-parts.ts", sentence: "A short note for 5 s, with Undo when there is one." },
    { name: "A Weemuu's hand", path: "packages/ui/src/hand.ts", sentence: "Pencil and ink in Shantell Sans, set per Weemuu." },
  ] satisfies TemplateComponent[],
  assets: [
    { name: "The Weemuu", path: "packages/ui/src/face.ts" },
    { name: "Wordmark", path: "packages/ui/brand/wordmark.svg" },
    { name: "Horizontal lockup", path: "packages/ui/brand/lockup-horizontal.svg" },
    { name: "Stacked lockup", path: "packages/ui/brand/lockup-stacked.svg" },
    { name: "Favicon", path: "apps/web/public/favicon.png" },
  ],
  voice: [
    { say: "Duuni is reading api/src/upload.ts.", not: "Agent execution in progress…" },
    { say: "Approve the plan? It costs up to $6.", not: "Action required: pending approval workflow." },
    { say: "Nothing waits for you.", not: "Inbox zero! You're crushing it!" },
  ],
  /** The voice rules in one place (the library's Voice item and the keeper's brief). */
  voiceRules: "Plain words, and few of them. Name who is doing what. Ask so one press answers, with what it costs. Quiet when nothing waits: no cheering, no exclamation marks, no jargon. Words over icons: every button says what it does.",
} as const;

/** The template in words, for a keeper drafting a project's library from it. */
export function templateBrief(): string {
  const t = TEMPLATE_LIBRARY;
  return [
    `Weemuu's template library: ${t.sentence}`,
    `Rules: ${t.rules.map((r) => `${r.title}: ${r.sentence}`).join(" ")}`,
    `Colours: ${t.colours.map((c) => `${c.name} ${c.hex} (${c.use})`).join("; ")}.`,
    `Type: ${t.type.body.name} for body, ${t.type.mono.name} for numbers and paths, ${t.type.hand.name} for a hand; sizes ${t.type.sizes.map((s) => s.px).join(", ")} px.`,
    `Voice: ${t.voiceRules} Say "${t.voice[0].say}", not "${t.voice[0].not}".`,
    `Page rules: ${t.principles.map((p, i) => `${i + 1}. ${p.sentence}`).join(" ")}`,
  ].join("\n");
}

// ---- The template as library items (docs/plans/design-library.md, section 5) ---------------
// Weemuu's own design library: brand rows of the `weemuu` brand, written by crew-server's
// spaces/defaults.ts with origin "template" and source key template:<slot>, and drawn by the
// library page from each item's preview (a kind and a few safe parameters, never markup).
// This list is the one source: the web test keeps its colours equal to the tokens and its cast
// equal to @workforce/ui's, and every path a real file.

export type TemplateSection = "rules" | "logo" | "creatures" | "sound" | "colour" | "type" | "space" | "icons" | "voice" | "components";
export type TemplatePreview = { kind: string } & Record<string, string | number | boolean | string[]>;
export interface TemplateItem {
  /** Its slot and stable key: colour-spruce. Lowercase, at most 40. */
  slot: string;
  section: TemplateSection;
  title: string;
  /** What it is for, in one line (the card's note, the panel's why). */
  note: string;
  facts: { label: string; value: string }[];
  preview: TemplatePreview;
}

/** The cast as Weemuu's library shows it (brand.ts cast; the web test keeps them equal). */
export const TEMPLATE_CAST = [
  { id: "duuni", name: "Duuni", role: "Tech Lead", colour: "#2E4FA3", coat: "Blue, with tufts and a headset" },
  { id: "feeni", name: "Feeni", role: "Designer", colour: "#8E3A86", coat: "Plum, with long ears, one tooth and a pencil" },
  { id: "tellu", name: "Tellu", role: "Modeller", colour: "#3B6E80", coat: "Teal-grey, with tufts" },
  { id: "ordo", name: "Ordo", role: "Writer", colour: "#6A4CB0", coat: "Violet, with tufts" },
  { id: "vakki", name: "Vakki", role: "Ops", colour: "#5D6478", coat: "Slate, with tufts" },
  { id: "ropi", name: "Ropi", role: "Marketing", colour: "#7E5C3A", coat: "Umber, with tufts" },
  { id: "formi", name: "Formi", role: "Industrial designer", colour: "#A0522D", coat: "Copper, with nubs and goggles" },
  { id: "kooti", name: "Kooti", role: "Tester", colour: "#4F6B2E", coat: "Moss, with one floppy ear and a tooth" },
] as const;

/** The gestures and the ways of thinking (@workforce/ui's GESTURES and WAYS; the web test keeps them equal). */
export const TEMPLATE_GESTURES = ["stretch", "yawn", "flick", "double-take", "sway", "hum", "scratch", "peek", "shake", "nod-off"] as const;
export const TEMPLATE_WAYS = ["explorer", "maker", "finisher", "skeptic"] as const;

/**
 * Each voice's sonic identity, as the Sound section shows it (@workforce/ui's SOUND_IDENTITIES, in
 * packages/ui/src/sound.ts; the web test keeps them equal).
 */
export const TEMPLATE_SOUND = [
  { id: "weemuu", name: "Weemuu", words: "Gentle, rhythmic, thoughtful", voice: "A soft middle voice, 300 Hz, a little air.", own: "Keeps the pulse, and owns the signature: G C E D on a kalimba, which it sings itself at the very end." },
  { id: "feeni", name: "Feeni", words: "Airy, curious, shimmering", voice: "The highest, 390 Hz, breathy; phrases float up.", own: "Glass notes rising on a breath." },
  { id: "duuni", name: "Duuni", words: "Confident, warm, resolving", voice: "The lowest, 175 Hz, round; phrases fall home to the root.", own: "A fifth that comes home, on kalimba and bass." },
  { id: "kooti", name: "Kooti", words: "Inquisitive, slightly unpredictable", voice: "340 Hz, pure and chirpy, with little pitch jumps.", own: "Blips that wander and end on a question." },
  { id: "formi", name: "Formi", words: "Tactile, grounded, mechanical-organic", voice: "215 Hz, steady, with a soft mechanical flutter.", own: "Two wooden knocks and a small servo whirr." },
] as const;

/** The moods every Weemuu sounds, as the Sound section's table shows them (@workforce/ui FEELINGS; the web test keeps them equal). */
export const TEMPLATE_FEELINGS = [
  { id: "happy", name: "Happy", when: "a task done, your yes", how: "Bouncy steps up, landing high." },
  { id: "think", name: "Thinking", when: "working it out", how: "A low hum that wobbles, mouth closed." },
  { id: "ask", name: "Asking", when: "needs you", how: "Two notes, the second lifts: a kind question." },
  { id: "surprised", name: "Surprised", when: "the round O mouth", how: "A quick whoop up, held for a moment." },
  { id: "grumpy", name: "Grumpy", when: "blocked, or something broke", how: "Two low huffs, falling. Cross, never an alarm." },
  { id: "nah", name: "Nah", when: "declines, or disagrees", how: "Uh-uh: up, then a shrug down." },
  { id: "oops", name: "Oops", when: "its own mistake", how: "A slip down and a small embarrassed giggle." },
  { id: "sleepy", name: "Sleepy", when: "resting, the yawn", how: "One long slide down, all air." },
  { id: "laugh", name: "Laugh", when: "the laugh gesture", how: "Quick giggles, tumbling down." },
] as const;

/** The face states, as the Creatures section shows them on one live face. */
export const TEMPLATE_STATES = ["idle", "think", "read", "write", "happy", "surprised", "needs", "asleep"] as const;

/** The line icons Weemuu's own pages use (packages/ui/src/icons.ts LINE_ICONS), by name. */
export const TEMPLATE_ICONS = [
  ["needs", "Needs you", "What waits for the owner: the sidebar's and the header's way to Needs you."],
  ["chat", "Chat", "A chat with a Weemuu, or a project's chats."],
  ["work", "Work", "Work: the tasks and their stages."],
  ["team", "Team", "The team: every Weemuu."],
  ["company", "Company", "Company: the culture and the numbers."],
  ["members", "People", "The people on Weemuu: invite a member."],
  ["connections", "Connections", "Connections: GitHub, Claude, keys and Telegram."],
  ["servers", "Servers", "The servers and where a project runs."],
  ["tools", "Tools", "The tools a Weemuu may use."],
  ["budgets", "Budgets", "Budgets and limits."],
  ["lessons", "Lessons", "The lessons the team learned."],
  ["library", "Design library", "A design library."],
  ["find", "Find", "Find anything (⌘K)."],
  ["tell", "Tell", "Tell a Weemuu something new: a chat or a task."],
  ["gear", "Set up", "Set up: address, company, hires."],
  ["folder", "Project", "A project, in the sidebar's list."],
  ["plus", "Add", "Add one: a project, a hire."],
  ["menu", "Menu", "Open the sidebar on a phone."],
  ["x", "Close", "Close a panel, a sheet or a picker."],
  ["more", "More", "More actions on a row, when they don't fit as words."],
  ["chev", "Fold", "Fold or unfold a group (it turns)."],
] as const;

/** Icons the app has no line icon for yet: words and text marks stand in (a known gap). */
export const TEMPLATE_ICON_GAPS = [
  ["Back", "← Back, in words"],
  ["OK", "the ✓ mark with a word"],
  ["Danger", "the ! mark with a word"],
] as const;

const W = "weemuu:";
const UI = "@workforce/ui";
const BRAND = "packages/ui/brand";
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function templateItems(): TemplateItem[] {
  const t = TEMPLATE_LIBRARY;
  const face = `${W}packages/ui/src/face.ts`;
  const faceImport = `import { face } from "${UI}"`;
  const items: TemplateItem[] = [
    // Rules: the owner's, first (designSummary keeps them first, before the length cap).
    ...t.rules.map((r): TemplateItem => ({ slot: `rule-${r.slot}`, section: "rules", title: r.title, note: r.sentence, facts: [{ label: "Do", value: r.say }, { label: "Never", value: r.not }, { label: "Lives in", value: `${W}packages/shared/src/template-library.ts` }], preview: { kind: "voice", say: r.say, not: r.not } })),

    // Logo: the wordmark, MuseoModerno 600 with our w, and the creature,
    // placed by the lockup rule (packages/ui/src/brand.ts LOCKUP); the files in packages/ui/brand/.
    { slot: "logo-horizontal", section: "logo", title: "Horizontal lockup", note: "The logo: the creature on the left, the word on the right. Use it wherever there is room for one line: the app's header, weemuu.com, the README, a slide's corner.", facts: [{ label: "Value", value: "creature 1.75 x beside the word" }, { label: "File", value: `${BRAND}/lockup-horizontal.svg` }, { label: "PNG", value: `${BRAND}/png/lockup-horizontal-ink.png, -white, @2x` }, { label: "Lives in", value: `${W}${BRAND}/lockup-horizontal.svg` }, { label: "Source", value: "packages/ui/src/brand.ts" }, { label: "Import", value: `import { brandMark } from "${UI}"` }], preview: { kind: "lockup", lockup: "horizontal" } },
    { slot: "logo-wordmark", section: "logo", title: "Wordmark", note: "weemuu in MuseoModerno 600 with our own w (the font's m turned 180°) and the spacing opened a little, as outlines in currentColor: no font needed. Always lowercase.", facts: [{ label: "Value", value: "MuseoModerno 600, our w, outlines" }, { label: "File", value: `${BRAND}/wordmark.svg` }, { label: "Lives in", value: `${W}${BRAND}/wordmark.svg` }, { label: "Source", value: "packages/ui/src/brand.ts" }, { label: "Import", value: `import { wordmarkSvg } from "${UI}"` }], preview: { kind: "lockup", lockup: "word" } },
    { slot: "logo-domain", section: "logo", title: "weemuu.lol", note: "The address, drawn the same way, for the website and things that point people there. Its l's ascender is 1.43 x tall.", facts: [{ label: "Value", value: "weemuu.lol, outlines" }, { label: "File", value: `${BRAND}/wordmark-domain.svg` }, { label: "Lives in", value: `${W}${BRAND}/wordmark-domain.svg` }, { label: "Source", value: "packages/ui/src/brand.ts" }], preview: { kind: "lockup", lockup: "domain" } },
    { slot: "logo-stacked", section: "logo", title: "Stacked lockup", note: "The creature above the word, centred. For square places and big moments: a social card, a profile picture with room, a splash or a title slide.", facts: [{ label: "Value", value: "creature 2.8 x, 0.6 x above the word" }, { label: "File", value: `${BRAND}/lockup-stacked.svg` }, { label: "PNG", value: `${BRAND}/png/lockup-stacked-ink.png, -white, @2x` }, { label: "Lives in", value: `${W}${BRAND}/lockup-stacked.svg` }, { label: "Source", value: "packages/ui/src/brand.ts" }], preview: { kind: "lockup", lockup: "stacked" } },
    { slot: "logo-word-alone", section: "logo", title: "Word alone", note: "When the creature is already on screen nearby, or there is no room for it: a footer, a line of small print, beside a face that is already there.", facts: [{ label: "Value", value: "12 px and up" }, { label: "File", value: `${BRAND}/wordmark.svg` }, { label: "Lives in", value: `${W}${BRAND}/wordmark.svg` }, { label: "Source", value: "packages/ui/src/brand.ts" }], preview: { kind: "lockup", lockup: "word" } },
    { slot: "logo-the-weemuu", section: "logo", title: "The Weemuu alone", note: "The creature without the word: the favicon, the app icon, the sidebar, and wherever the word is already written. Live in the app, a PNG anywhere else. Yellow means your turn, so it is the one yellow face.", facts: [{ label: "Value", value: "face({ name: \"Weemuu\" })" }, { label: "Lives in", value: face }, { label: "Import", value: faceImport }], preview: { kind: "creature", who: "weemuu", state: "idle", size: 96 } },
    { slot: "logo-proportion", section: "logo", title: "Proportion", note: "In x, the word's x-height. Beside the word the creature is 1.75 x tall, ears in, measured on the visible creature, not its image's frame; its feet 0.03 x below the baseline, its head level with an l's ascender (about 1.4 x), 0.45 x from the word. Stacked: 2.8 x, centred, 0.6 x above the word.", facts: [{ label: "Value", value: "1.75 x · 0.45 x gap · 0.03 x · stacked 2.8 x, 0.6 x" }, { label: "Creature", value: "1.75 x beside, 2.8 x above (ears in)" }, { label: "Gap", value: "0.45 x beside, 0.6 x above" }, { label: "Lives in", value: `${W}packages/ui/src/brand.ts` }], preview: { kind: "lockup", lockup: "rule" } },
    { slot: "logo-clear-space", section: "logo", title: "Clear space", note: "Keep 1 x clear on every side of any lockup or the word alone: no text, edge or picture inside it. The PNGs have it built in; the SVGs are tight.", facts: [{ label: "Value", value: "1 x on every side" }, { label: "Lives in", value: `${W}packages/ui/src/brand.ts` }], preview: { kind: "lockup", lockup: "clear" } },
    { slot: "logo-minimum", section: "logo", title: "Minimum sizes", note: "A lockup's word is at least 14 px tall, with a 24 px creature; the word alone at least 12 px. Below that, use the creature alone.", facts: [{ label: "Value", value: "lockup 14 px word · word alone 12 px" }, { label: "In the app", value: "32 px mark, 18 px word (x 17.2 px)" }, { label: "Lives in", value: `${W}packages/ui/src/styles.css` }], preview: { kind: "lockup", lockup: "minimum" } },
    { slot: "logo-favicon", section: "logo", title: "Favicon", note: "The creature alone, rendered from the live creature by pnpm logo, at 16 and 32 px. Never the word, never in a box or a circle.", facts: [{ label: "Value", value: "16 · 32 px" }, { label: "File", value: "apps/web/public/favicon.png" }, { label: "Lives in", value: `${W}apps/web/public/favicon.png` }], preview: { kind: "favicon", src: "/favicon.png" } },
    { slot: "logo-mark", section: "logo", title: "Mark", note: "The header's creature, rendered from the live creature by pnpm logo: 32 px, and 64 for sharp screens.", facts: [{ label: "Value", value: "32 × 32, 64 × 64" }, { label: "File", value: "apps/web/public/mark@2x.png" }, { label: "Lives in", value: `${W}apps/web/public/mark@2x.png` }], preview: { kind: "mark", src: "/mark@2x.png" } },
    { slot: "logo-home-screen-icon", section: "logo", title: "Home-screen icon", note: "On the page colour: iOS fills a clear background with black.", facts: [{ label: "Value", value: "180 × 180" }, { label: "File", value: "apps/web/public/apple-touch-icon.png" }, { label: "Lives in", value: `${W}apps/web/public/apple-touch-icon.png` }], preview: { kind: "favicon", src: "/apple-touch-icon.png" } },
    { slot: "logo-colours", section: "logo", title: "Colours", note: "Spruce ink on a pale ground, or white on Spruce. The creature stays yellow; nothing else of the logo is ever yellow, and it never sits on yellow. Never the old lilac and plum, never a gradient.", facts: [{ label: "Value", value: "#151A16 on pale · #FFFFFF on #151A16" }, { label: "Never", value: "on yellow, lilac or plum, a gradient" }, { label: "Lives in", value: `${W}packages/ui/src/tokens.ts` }], preview: { kind: "lockup", lockup: "colours" } },
    { slot: "logo-donts", section: "logo", title: "Don'ts", note: "Don't stretch it, outline it, add a shadow or re-type it in another font. Don't move the creature's ears or put it in a box or a circle: the old flat drawings are gone. Always lowercase: weemuu.", facts: [{ label: "Value", value: "no stretch, outline, shadow or other font" }, { label: "Never", value: "a box or circle round the creature; Weemuu in capitals" }, { label: "Lives in", value: `${W}packages/ui/src/brand.ts` }], preview: { kind: "spec", lines: ["✕ stretched or squashed", "✕ outlined or shadowed", "✕ re-typed in another font", "✕ the ears moved apart", "✕ the creature in a box or circle", "✕ Weemuu, WEEMUU"] } },
    { slot: "logo-origin", section: "logo", title: "Where it comes from", note: "MuseoModerno by Omnibus-Type, SIL Open Font License 1.1, with our own w. The wordmark, the creature and the lockups are © Unheardheard AS, all rights reserved: see BRAND-NOTICE.md and TRADEMARKS.md.", facts: [{ label: "Value", value: "MuseoModerno 600, SIL OFL 1.1" }, { label: "Rights", value: "© Unheardheard AS, all rights reserved" }, { label: "File", value: "BRAND-NOTICE.md" }, { label: "Lives in", value: `${W}TRADEMARKS.md` }], preview: { kind: "spec", lines: ["MuseoModerno 600 · SIL OFL 1.1", "w: the font's m turned 180°", "© Unheardheard AS"] } },

    // Creatures: only Weemuu's library has them. Every one is drawn with face().
    { slot: "creature-brand", section: "creatures", title: "The brand Weemuu", note: "One raymarched shape, lit like plush, with springs for squash and jiggle. Move the pointer and it looks at it; tap to poke.", facts: [{ label: "Value", value: "Your turn #FFD60A" }, { label: "Lives in", value: face }, { label: "Import", value: faceImport }], preview: { kind: "creature", who: "weemuu", state: "idle", size: 96, hero: true } },
    ...TEMPLATE_CAST.map((c): TemplateItem => ({ slot: `creature-${c.id}`, section: "creatures", title: c.name, note: `${c.role}. ${c.coat}.`, facts: [{ label: "Value", value: c.colour }, { label: "Role", value: c.role }, { label: "Lives in", value: `${W}packages/ui/src/brand.ts` }, { label: "Import", value: faceImport }], preview: { kind: "creature", who: c.id, state: "idle", size: 64 } })),
    { slot: "creature-states", section: "creatures", title: "States", note: "Idle breathes and blinks; think, read and write work; happy boings once; needs you is the only hop, with the yellow dot; asleep holds still.", facts: [{ label: "Value", value: TEMPLATE_STATES.join(", ") }, { label: "States", value: TEMPLATE_STATES.join(", ") }, { label: "Lives in", value: face }, { label: "Import", value: `import { face, FACE_STATES } from "${UI}"` }], preview: { kind: "creature", who: "weemuu", state: "idle", size: 96, states: [...TEMPLATE_STATES] } },
    { slot: "creature-gaze-poke-squish", section: "creatures", title: "Gaze, poke and squish", note: "It looks at the pointer, and a tap pokes it. The click still does what its button does.", facts: [{ label: "Value", value: "pointer gaze · tap" }, { label: "Lives in", value: `${W}packages/ui/src/creature/renderer.ts` }, { label: "Import", value: faceImport }], preview: { kind: "creature", who: "weemuu", state: "happy", size: 96 } },
    { slot: "creature-reduced-motion", section: "creatures", title: "Reduced motion", note: "With reduced motion each state is a still pose: no breath, no hop, no boing.", facts: [{ label: "Value", value: "prefers-reduced-motion" }, { label: "Lives in", value: `${W}packages/ui/src/creature/brain.ts` }, { label: "Import", value: faceImport }], preview: { kind: "creature", who: "duuni", state: "think", size: 96, still: true } },
    { slot: "creature-team", section: "creatures", title: "The team", note: "One shared canvas, four faces. Duuni is thinking, Feeni is happy, Formi is writing, Kooti needs you.", facts: [{ label: "Value", value: "Duuni · Feeni · Formi · Kooti" }, { label: "Lives in", value: `${W}packages/ui/src/creature/renderer.ts` }, { label: "Import", value: faceImport }], preview: { kind: "creature", who: "duuni,feeni,formi,kooti", state: "think,happy,write,needs", size: 64 } },
    { slot: "creature-small-sizes", section: "creatures", title: "Small sizes", note: "Rendered once at 16, 24, 32 and 48 px. Small sizes get bigger eyes and pupils, a thicker mouth and no fuzz, so they still read.", facts: [{ label: "Value", value: "16 · 24 · 32 · 48 px" }, { label: "Lives in", value: `${W}packages/ui/src/creature/select.ts` }, { label: "Import", value: faceImport }], preview: { kind: "creature", who: "duuni,feeni,formi,kooti", state: "idle", sizes: "16,24,32,48" } },
    { slot: "creature-still", section: "creatures", title: "Without WebGL", note: "Where a browser has no WebGL2, each face is a baked still of the same creature, never a drawing.", facts: [{ label: "Value", value: "PNG still, 144 px" }, { label: "Lives in", value: `${W}packages/ui/src/creature/stills.ts` }, { label: "Import", value: faceImport }], preview: { kind: "creature", who: "weemuu", state: "idle", size: 96, still: true, png: true } },
    { slot: "creature-in-the-sidebar", section: "creatures", title: "In the sidebar", note: "A 16 px face before each Weemuu's name; a yellow dot when it needs you.", facts: [{ label: "Value", value: "16 px" }, { label: "Lives in", value: `${W}apps/web/src/nav.ts` }, { label: "Import", value: faceImport }], preview: { kind: "creature", who: "duuni,feeni,kooti", state: "idle,write,needs", size: 16, mock: "sidebar" } },
    { slot: "creature-in-a-chat", section: "creatures", title: "In a chat", note: "A 24 px face beside each reply, in the state of the work.", facts: [{ label: "Value", value: "24 px" }, { label: "Lives in", value: `${W}apps/web/src/chat.ts` }, { label: "Import", value: faceImport }], preview: { kind: "creature", who: "duuni", state: "write", size: 24, mock: "chat" } },
    { slot: "creature-ways", section: "creatures", title: "Ways of thinking", note: "A Weemuu moves its way of thinking. Explorers glance wide and peek; makers bounce, fidget and cheer with both arms; finishers keep steady and nod; skeptics are slow, with a side-eye and one brow up. The calm ones lean in to ask you instead of hopping. Its id adds a small twist, so two makers still differ. Stills don't change.", facts: [{ label: "Value", value: TEMPLATE_WAYS.join(" · ") }, { label: "From", value: "the Weemuu's way of thinking (Company › Culture), and its id" }, { label: "Lives in", value: `${W}packages/ui/src/creature/temperament.ts` }, { label: "Import", value: `import { face } from "${UI}" · face({ name, way: "maker" })` }], preview: { kind: "creature", who: "duuni,feeni,formi,kooti", ways: [...TEMPLATE_WAYS].join(","), state: "idle", size: 64 } },
    { slot: "creature-gestures", section: "creatures", title: "Gestures", note: "Now and then, while idle, a Weemuu does one of ten small gestures, picked by its way of thinking. Working, it only flicks an ear, scratches its head, hums or stretches. Never while asleep or asking you; none with reduced motion.", facts: [{ label: "Value", value: TEMPLATE_GESTURES.join(" · ") }, { label: "Lives in", value: `${W}packages/ui/src/creature/brain.ts` }, { label: "Import", value: `import { face, GESTURES } from "${UI}" · face(…).gesture("stretch")` }], preview: { kind: "creature", who: "weemuu", state: "idle", size: 96, gestures: [...TEMPLATE_GESTURES].join(",") } },
    { slot: "creature-suomu", section: "creatures", title: "Suomu, the big pangolin", note: "A sketch, not in the app yet: a calm, kind, scaly giant beside the team, the one who looks over the work and nods yes. It watches your pointer, chuckles when poked and laughs when its belly is tickled; poke too much and it sulks, back turned, then sighs and forgives you. Drawn live in WebGL in the same felt and light as the Weemuus, with its scales as a pattern on the skin so it stays light to draw. Suomu is Finnish for scale.", facts: [{ label: "Value", value: "a sketch · about 3 Weemuus tall" }, { label: "Status", value: "In the avatars repo, not in the app" }, { label: "Source", value: "github.com/tmlunde/weemuu-avatars: characters/suomu" }, { label: "File", value: "apps/web/public/suomu.png" }], preview: { kind: "picture", src: "/suomu.png" } },

    // Sound: Weemuu's voices, each one's own sound, the signature and the tune (Weemuu's own, like the creatures).
    { slot: "sound-direction", section: "sound", title: "Direction", note: "Half creature, half machine. Warm, gentle, a little jazz, and still pleasant after hundreds of hearings. Gentle tunes, soft jazz chords and babble voices. One signature you would know anywhere; real feeling, from hushed to joyful; moods melt into each other, never cut. Everything is synthesised on the page: no audio files.", facts: [{ label: "Value", value: "half creature, half machine" }, { label: "Lives in", value: `${W}packages/ui/src/voices.ts` }], preview: { kind: "spec", lines: ["warm, gentle, a little jazz", "alive: half creature, half machine", "one signature: G C E D", "round and soft, never harsh"] } },
    ...TEMPLATE_SOUND.map((v): TemplateItem => ({ slot: `sound-${v.id}`, section: "sound", title: `${v.name}'s voice`, note: `${v.words}. ${v.voice} Babble, not words: each has its own pitch, so you know who speaks without looking.`, facts: [{ label: "Value", value: v.words }, { label: "Voice", value: v.voice }, { label: "Its own sound", value: v.own }, { label: "Lives in", value: `${W}packages/ui/src/voices.ts` }, { label: "Import", value: `import { voiceClip } from "${UI}" · voiceClip({ clip: "voice", who: "${v.id}" }, 48000)` }], preview: { kind: "sound", clip: "voice", who: v.id } })),
    ...TEMPLATE_SOUND.filter((v) => v.id !== "weemuu").map((v): TemplateItem => ({ slot: `sound-${v.id}-own`, section: "sound", title: `${v.name} arrives`, note: `${v.own} What plays as ${v.name} pops in: a short sting in its own instrument.`, facts: [{ label: "Value", value: v.own }, { label: "Lives in", value: `${W}packages/ui/src/voices.ts` }, { label: "Import", value: `import { voiceClip } from "${UI}" · voiceClip({ clip: "sting", who: "${v.id}" }, 48000)` }], preview: { kind: "sound", clip: "sting", who: v.id } })),
    ...TEMPLATE_FEELINGS.map((f): TemplateItem => ({ slot: `sound-mood-${f.id}`, section: "sound", title: `Mood: ${f.name}`, note: `${f.how} When: ${f.when}. Every Weemuu has the same nine moods and says each its own way: its own voice, its own mark at the end, and for some moods its own shape. Play each one.`, facts: [{ label: "Value", value: f.how }, { label: "When", value: f.when }, { label: "Lives in", value: `${W}packages/ui/src/voices.ts` }, { label: "Import", value: `import { voiceClip } from "${UI}" · voiceClip({ clip: "feeling", who: "duuni", mood: "${f.id}" }, 48000)` }], preview: { kind: "sound", clip: "feeling", mood: f.id, who: "weemuu", cast: TEMPLATE_SOUND.map((v) => v.id) } })),
    { slot: "sound-signature", section: "sound", title: "The signature", note: "Four notes, G C E D, Weemuu's own: the one ending, everywhere. Sleepy and low as Weemuu wakes, on bells when the team is whole, and bright at your yes, where it comes home to C.", facts: [{ label: "Value", value: "G C E D · home to C" }, { label: "Moods", value: "sleepy · team · yes" }, { label: "Lives in", value: `${W}packages/ui/src/voices.ts` }, { label: "Import", value: `import { voiceClip } from "${UI}" · voiceClip({ clip: "motif" }, 48000)` }], preview: { kind: "sound", clip: "motif" } },
    ...(["sleepy", "team", "yes"] as const).map((m): TemplateItem => {
      const o = ({ sleepy: ["Sleepy", "As Weemuu wakes", "low, slow"], team: ["Team", "When the team is whole", "on bells"], yes: ["Yes", "At your yes", "bright, home"] } as const)[m];
      return { slot: `sound-signature-${m}`, section: "sound", title: `The signature: ${o[0]}`, note: `${o[1]}: the signature ${o[2]}.`, facts: [{ label: "Value", value: o[2] }, { label: "When", value: o[1] }, { label: "Import", value: `import { voiceClip } from "${UI}" · voiceClip({ clip: "motif", mood: "${m}" }, 48000)` }], preview: { kind: "sound", clip: "motif", mood: m } };
    }),
    { slot: "sound-sing", section: "sound", title: "Weemuu sings hello", note: "The surprise under the logo: Weemuu sings the signature itself, wee-muu-wee-muu, a kalimba softly under it, then a small happy giggle. The tune heard all along was Weemuu saying hello.", facts: [{ label: "Value", value: "wee · muu · wee · muu · muu ♪" }, { label: "Lives in", value: `${W}packages/ui/src/voices.ts` }, { label: "Import", value: `import { voiceClip } from "${UI}" · voiceClip({ clip: "sing" }, 48000)` }], preview: { kind: "sound", clip: "sing", who: "weemuu" } },
    { slot: "sound-tune", section: "sound", title: "The tune", note: "The commercial's music: soft plucks with a lilt, a round bass, a warm pad. Hushed at night; the groove grows as the team arrives; busy while they work; tender while they ask (a borrowed F minor); joy and home at your yes. Moods melt into each other, never cut.", facts: [{ label: "Value", value: "Cmaj7 · Am9 · Fmaj7 · G9sus · Fm6 · Cmaj9" }, { label: "Tempo", value: "120 bpm, a light swing" }, { label: "Lives in", value: `${W}apps/web/src/promo-sound.ts` }], preview: { kind: "sound", clip: "music" } },
    { slot: "sound-spoken", section: "sound", title: "How a reply is said: try a sentence", note: "Open it to try one: type a reply, pick who says it, and Play. A Weemuu starts each sentence of a reply with its mood and wraps the one or two words that carry the weight: ⟪happy⟫The map page ⟪^works⟫ now. ⟪ask⟫Shall I ⟪^ship⟫ it? The owner never sees the tags. A sentence with none keeps the last mood; a reply with none asks at ? and is happy at !. The weighted words come out higher and longer.", facts: [{ label: "Value", value: "⟪mood⟫ before a sentence · ⟪^word⟫ for its weight" }, { label: "Lives in", value: `${W}packages/shared/src/spoken.ts` }], preview: { kind: "spec", lines: ["⟪happy⟫The map page ⟪^works⟫ now.", "⟪ask⟫Shall I ⟪^ship⟫ it?", "tags never shown", "no tags: ? asks, ! is happy"], tryIt: true } },
    { slot: "sound-every-voice", section: "sound", title: "Every Weemuu's voice", note: "The cast keep their own voices. Anyone else gets one from its way of thinking and its id: an explorer light and lifting, a maker bouncy, a finisher steady, a skeptic low and dry, and two makers still differ. When hiring, the owner hears it say its name and may pick one near it (higher, lower, brighter, rounder, chirpy, a flutter); it can change on its page.", facts: [{ label: "Value", value: "pitch 150–440 Hz · throat · tilt · breath · rattle · chirp" }, { label: "Lives in", value: `${W}packages/ui/src/babble.ts` }, { label: "Import", value: `import { voiceFor } from "${UI}" · voiceFor({ name, id, way })` }], preview: { kind: "spec", lines: ["the cast: their own", "anyone else: from its way and id", "picked when hiring, changed on its page", "always still a Weemuu"] } },
    { slot: "sound-in-chat", section: "sound", title: "Sound in chat", note: "Off until the owner turns it on with the speaker in a chat's head; kept per device. Then a Weemuu babbles its reply as it writes, each sentence as it is finished, at most about 3 s of it. Never history, never while the page is hidden; a new reply stops the last.", facts: [{ label: "Value", value: "off by default · about 3 s a reply" }, { label: "Lives in", value: `${W}apps/web/src/chat-sound.ts` }], preview: { kind: "spec", lines: ["off until you turn it on", "each sentence as it's written", "about 3 s a reply", "never history"] } },
    { slot: "sound-level", section: "sound", title: "Level and manners", note: "Calm, but clear on a phone. A sound plays only after a press, never by itself, and a new one stops the last.", facts: [{ label: "Value", value: "About −15 LUFS · peaks under −3 dB" }, { label: "Lives in", value: `${W}apps/web/src/library-sound.ts` }], preview: { kind: "spec", lines: ["about −15 LUFS, peaks under −3 dB", "only after a press", "a new sound stops the last", "no files: all synthesised"] } },

    // Colour: the tokens.
    ...t.colours.map((c): TemplateItem => ({ slot: `colour-${slug(c.name)}`, section: "colour", title: c.name, note: c.use, facts: [{ label: "Value", value: c.hex }, { label: "Lives in", value: `${W}packages/ui/src/tokens.ts` }], preview: { kind: "swatch", hex: c.hex } })),
    { slot: "colour-dark-theme", section: "colour", title: "Dark theme", note: "An option, never the default: a page opts in with data-theme=\"dark\" on <html>, and none does yet. It redefines the ground, the surface, the three inks and the name chips only.", facts: [{ label: "Value", value: "#0D110E" }, { label: "Ground", value: "#0D110E" }, { label: "Surface", value: "#161C18" }, { label: "Ink", value: "#EEF2EE · #C3CAC4 · #959E97" }, { label: "Gap", value: "No dark values yet for Spruce, the greys, Selected, Your turn, OK or Danger." }, { label: "Lives in", value: `${W}packages/ui/src/tokens.ts` }], preview: { kind: "swatch", hex: "#0D110E" } },

    // Type: the three faces, five sizes and three weights (tokens.ts size, styles.css).
    { slot: "type-text", section: "type", title: "Text", note: `${t.type.body.use} 400 for words, 600 for item titles, labels and pills, 700 for the page title and "Waiting for you".`, facts: [{ label: "Value", value: `${t.type.body.name} · ${t.type.weights.join(", ")}` }, { label: "Font", value: t.type.body.name }, { label: "Weight", value: t.type.weights.join(", ") }, { label: "Sizes", value: t.type.sizes.map((s) => `${s.px}/${s.weight} ${s.use.toLowerCase()}`).join("; ") }, { label: "Gap", value: "Some pages still use 500 (the tab on screen, a few labels) and a few big numbers 800; new work uses 400, 600 and 700." }, { label: "Lives in", value: `${W}packages/ui/src/tokens.ts` }], preview: { kind: "type", font: t.type.body.name, sample: "Duuni is reading api/src/upload.ts.", size: 17 } },
    { slot: "type-display", section: "type", title: "Display", note: "The page's one title.", facts: [{ label: "Value", value: `${t.type.body.name} · 700 · 28` }, { label: "Font", value: t.type.body.name }, { label: "Weight", value: "700" }, { label: "Lives in", value: `${W}packages/ui/src/styles.css` }], preview: { kind: "type", font: t.type.body.name, sample: "Nothing waits for you.", size: 28, weight: 700 } },
    { slot: "type-numbers", section: "type", title: "Numbers", note: t.type.mono.use, facts: [{ label: "Value", value: `${t.type.mono.name} · 400 · 13 and 15` }, { label: "Font", value: t.type.mono.name }, { label: "Lives in", value: `${W}packages/ui/src/tokens.ts` }], preview: { kind: "type", font: t.type.mono.name, sample: "PHO-12  $1.10 / $8  06:10", size: 15, mono: true } },
    { slot: "type-hand", section: "type", title: "A Weemuu's hand", note: t.type.hand.use, facts: [{ label: "Value", value: `${t.type.hand.name} · 300 pencil, 400 ink` }, { label: "Font", value: t.type.hand.name }, { label: "Axes", value: "Informal and Bounce, set per Weemuu (the cast: Formi 25/0 to Feeni 100/60)" }, { label: "Gap", value: "No cap on Informal or Bounce yet: hand.ts allows 0 to 100." }, { label: "Lives in", value: `${W}packages/ui/src/hand.ts` }, { label: "Import", value: `import { applyHand } from "${UI}"` }], preview: { kind: "type", font: t.type.hand.name, sample: "I passed your answer to Feeni.", size: 17 } },

    // Space and motion: the tokens behind every page (tokens.ts space, radius, motion; styles.css).
    { slot: "space-spacing", section: "space", title: "Spacing", note: "An 8 px grid: 4 and 12 for steps inside a control, 16 and 24 between parts, 32 to 48 between sections.", facts: [{ label: "Value", value: "4 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48" }, { label: "Token", value: "--space-1 … --space-12" }, { label: "Lives in", value: `${W}packages/ui/src/tokens.ts` }], preview: { kind: "scale", values: "4,8,12,16,24,32,48" } },
    { slot: "space-corners", section: "space", title: "Corners", note: "8 for rows and controls, 14 for cards, 16 for panels, 999 for pills.", facts: [{ label: "Value", value: "8 · 14 · 16 · 999" }, { label: "Token", value: "--radius-row, --radius-control, --radius-card, --radius-panel, --radius-pill" }, { label: "Lives in", value: `${W}packages/ui/src/tokens.ts` }], preview: { kind: "radius", values: "8,14,16,999" } },
    { slot: "space-touch", section: "space", title: "Touch targets", note: "48 px on a touch screen. Pills and icon buttons stay 32 px with a mouse and grow their hit area to 48 through ::after; rows are 36, 44 on touch; inputs 40, 48 on touch.", facts: [{ label: "Value", value: "48 px" }, { label: "Token", value: "--space-touch, --space-control, --space-row, --space-row-touch" }, { label: "Lives in", value: `${W}packages/ui/src/styles.css` }], preview: { kind: "target" } },
    { slot: "space-focus", section: "space", title: "Focus ring", note: "Everything you can focus shows it: a 2 px Spruce outline, 2 px outside. Never remove it.", facts: [{ label: "Value", value: "2 px Spruce · 2 px offset" }, { label: "Token", value: "--color-focus" }, { label: "Lives in", value: `${W}packages/ui/src/styles.css` }], preview: { kind: "focus" } },
    { slot: "space-motion", section: "space", title: "Motion", note: "Motion explains a cause, never decorates. Every change: 240 ms on cubic-bezier(.2,.8,.2,1); a fold turns in 160 ms. A cause (a number counting up from last month, a face gliding to where it acts): 600 ms, or 900 ms for a large move, on the settle curve cubic-bezier(.16,1,.3,1).", facts: [{ label: "Value", value: "240 ms · 160 fold · 600 and 900 cause" }, { label: "Curves", value: "change cubic-bezier(.2,.8,.2,1) · cause cubic-bezier(.16,1,.3,1)" }, { label: "Token", value: "--motion-duration, --motion-fold, --motion-ease, --motion-cause, --motion-cause-large, --motion-settle" }, { label: "Lives in", value: `${W}packages/ui/src/tokens.ts` }], preview: { kind: "spec", lines: ["240 ms · every change", "160 ms · a fold", "600 ms · a cause", "900 ms · a large move"] } },
    { slot: "space-reduced-motion", section: "space", title: "Reduced motion", note: "With reduced motion every transition and animation stops: changes are instant, and faces hold a still pose.", facts: [{ label: "Value", value: "instant" }, { label: "Token", value: "prefers-reduced-motion" }, { label: "Lives in", value: `${W}packages/ui/src/styles.css` }], preview: { kind: "spec", lines: ["0 ms", "a still pose"] } },

    // Icons: the app's own line icons.
    ...TEMPLATE_ICONS.map(([name, title, when]): TemplateItem => ({ slot: `icon-${name}`, section: "icons", title, note: when, facts: [{ label: "Value", value: "24 px · 1.6 stroke" }, { label: "Lives in", value: `${W}packages/ui/src/icons.ts` }, { label: "Import", value: `import { lineIcon, LINE_ICONS } from "${UI}"` }], preview: { kind: "icon", icon: name } })),
    { slot: "icon-not-yet", section: "icons", title: "Not drawn yet", note: `No line icon for ${TEMPLATE_ICON_GAPS.map(([n]) => n).join(", ")} yet: ${TEMPLATE_ICON_GAPS.map(([n, w]) => `${n} is ${w}`).join("; ")}.`, facts: [{ label: "Value", value: TEMPLATE_ICON_GAPS.map(([n]) => n).join(" · ") }, { label: "Gap", value: "A known gap: draw them in icons.ts before a page needs them as icons." }, { label: "Lives in", value: `${W}packages/ui/src/icons.ts` }], preview: { kind: "icon", mark: "← ✓ !" } },

    // Voice: the rules in one item, then the examples.
    { slot: "voice-rules", section: "voice", title: "Voice", note: t.voiceRules, facts: [{ label: "Say", value: t.voice[1].say }, { label: "Not", value: t.voice[1].not }, { label: "Lives in", value: `${W}packages/shared/src/template-library.ts` }], preview: { kind: "voice", say: t.voice[1].say, not: t.voice[1].not } },
    ...t.voice.map((v, i): TemplateItem => ({ slot: `voice-${["plain", "your-yes", "calm"][i] ?? i}`, section: "voice", title: ["Say what is happening", "Ask plainly, with the cost", "Quiet when nothing waits"][i] ?? `Rule ${i + 1}`, note: ["Name who is doing what, in plain words.", "A question the owner can answer with one press, and what it costs.", "No cheering, no exclamation marks."][i] ?? "", facts: [{ label: "Say", value: v.say }, { label: "Not", value: v.not }, { label: "Lives in", value: `${W}packages/shared/src/template-library.ts` }], preview: { kind: "voice", say: v.say, not: v.not } })),

    // Components: drawn live from packages/ui.
    { slot: "component-action-pill", section: "components", title: "Action pill", note: t.components[0]!.sentence, facts: [{ label: "Value", value: "Primary · Secondary · Your turn" }, { label: "States", value: "default, hover, focus, disabled" }, { label: "Lives in", value: `${W}packages/ui/src/components.ts` }, { label: "Import", value: `import { actionPill } from "${UI}"` }], preview: { kind: "button", live: "actionPill" } },
    { slot: "component-button", section: "components", title: "Button", note: "The older builder, same look: its Primary is the Action pill's Spruce primary, Quiet is Secondary, Link is Ghost. It has no Your turn and defaults to Primary, so new code uses the Action pill. Either way, one primary per screen.", facts: [{ label: "Value", value: "Quiet · Primary · Link" }, { label: "States", value: "default, hover, focus, disabled" }, { label: "Lives in", value: `${W}packages/ui/src/components.ts` }, { label: "Import", value: `import { button } from "${UI}"` }], preview: { kind: "button", live: "button" } },
    { slot: "component-icon-button", section: "components", title: "Icon button", note: "A round 32 px button with a 16 px line icon and an aria-label; its target is 40 px with a mouse, 48 px on touch.", facts: [{ label: "Value", value: "32 px, 48 px target on touch" }, { label: "States", value: "default, hover, focus" }, { label: "Lives in", value: `${W}packages/ui/src/components.ts` }, { label: "Import", value: `import { iconButton } from "${UI}"` }], preview: { kind: "button", live: "iconButton" } },
    { slot: "component-status-pill", section: "components", title: "Status pill", note: "A word and a dot, never colour alone. Three states: Waiting for you (700, ink dot), Working and Resting (Lichen words).", facts: [{ label: "Value", value: "Waiting for you · Working · Resting" }, { label: "States", value: "waiting, working, asleep" }, { label: "Gap", value: "No stuck, failed or done state. Elsewhere: the record's stage strip marks ✓ done, ✕ a check failed, ● now, ○ not yet and the yellow dot for waits for you; Work says Stopped in words." }, { label: "Lives in", value: `${W}packages/ui/src/components.ts` }, { label: "Import", value: `import { pill } from "${UI}"` }], preview: { kind: "chip", live: "pill" } },
    { slot: "component-key", section: "components", title: "Key", note: "A keyboard key in a hint line.", facts: [{ label: "Value", value: "C · N · ⌘K" }, { label: "Lives in", value: `${W}packages/ui/src/components.ts` }, { label: "Import", value: `import { kbd } from "${UI}"` }], preview: { kind: "chip", live: "kbd" } },
    { slot: "component-avatar", section: "components", title: "Avatar", note: "A Weemuu's face at row size.", facts: [{ label: "Value", value: "24 · 32 · 40 px" }, { label: "Lives in", value: `${W}packages/ui/src/components.ts` }, { label: "Import", value: `import { avatar } from "${UI}"` }], preview: { kind: "states", live: "avatar" } },
    { slot: "component-card", section: "components", title: "Card", note: "A quiet white card on the panel: one hairline, 14 px corners, no shadow, no stripe. One that waits for you gets a quiet grey ring, never a yellow banner.", facts: [{ label: "Value", value: "White on Panel · Hairline" }, { label: "States", value: "default, needs you" }, { label: "Lives in", value: `${W}packages/ui/src/components.ts` }, { label: "Import", value: `import { card } from "${UI}"` }], preview: { kind: "card", live: "card" } },
  ];
  return items;
}

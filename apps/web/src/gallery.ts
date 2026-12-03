// The component gallery: design system v1 on one page (canvas note L2): colour, the yellow
// rule, type, the hand, pills, icon buttons, rows, keys, status, faces and cards. The
// accessibility check (e2e/a11y.e2e.ts) runs against this page at all three sizes.
import "@workforce/ui/styles.css";
import "./gallery.css";
import { actionPill, avatar, bakeStill, button, card, contrastRatio, face, FACE_STATES, GESTURES, iconButton, kbd, lineIcon, palette, pill, status, WAYS, weemuu, type FaceElement, type FaceState, type FaceWay, type Status } from "@workforce/ui";

const team = [
  { id: "duuni", name: "Duuni", role: "Tech Lead", state: "working" },
  { id: "feeni", name: "Feeni", role: "Designer", state: "waiting" },
  { id: "formi", name: "Formi", role: "Industrial designer", state: "working" },
  { id: "kooti", name: "Kooti", role: "Tester", state: "asleep" },
  { id: "tellu", name: "Tellu", role: "Modeller", state: "asleep" },
  { id: "ordo", name: "Ordo", role: "Writer", state: "working" },
  { id: "vakki", name: "Vakki", role: "Ops", state: "asleep" },
] as const satisfies readonly { id: string; name: string; role: string; state: Status }[];

function h(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function section(title: string, ...children: Node[]): HTMLElement {
  const s = h("section", "gallery__section");
  const id = `s-${title.toLowerCase().replace(/\W+/g, "-")}`;
  const heading = h("h2", "gallery__h", title);
  heading.id = id;
  s.setAttribute("aria-labelledby", id);
  s.append(heading, ...children);
  return s;
}

const root = document.getElementById("gallery")!;

const intro = h("header", "gallery__intro");
intro.append(h("h1", "", "Weemuu design system v1"), h("p", "gallery__lead", "Spruce ink, Atkinson Hyperlegible for every word, a hand for each Weemuu, and one yellow that only means your turn."));

// Pills: the one Spruce action, the yellow one that waits for you, a secondary and a ghost.
const pills = h("div", "gallery__row");
pills.append(
  actionPill({ label: "Approve", kind: "your-turn" }),
  actionPill({ label: "Send", kind: "primary" }),
  actionPill({ label: "Ask for changes", kind: "secondary" }),
  actionPill({ label: "Not now", kind: "ghost" }),
  iconButton({ label: "Find anything, ⌘K", icon: lineIcon(["M16.5 16.5 20 20", "M11 4.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13z"]) }),
  iconButton({ label: "Tell Duuni", icon: lineIcon(["M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6", "M17.5 3.5l3 3L12 15H9v-3z"]) }),
);
const oldButtons = h("div", "gallery__row");
oldButtons.append(button({ label: "Start the trial" }), button({ label: "Later", variant: "quiet" }), button({ label: "See details", variant: "link", href: "#details" }));

// Colour: each swatch with its hex and its contrast with Spruce or white.
const swatches = h("ul", "gallery__swatches");
const named: [string, string, string][] = [
  ["Spruce", palette.spruce, "ink, the primary pill"],
  ["Slate", palette.slate, "secondary text, pencil"],
  ["Lichen", palette.lichen, "labels and meta"],
  ["Sidebar", palette.sidebar, "around the panel"],
  ["Panel", palette.panel, "the content panel"],
  ["Hairline", palette.hairline, "the panel's edge, the active row"],
  ["Lines", palette.lines, "dividers"],
  ["Ok", palette.ok, "always with a word or ✓"],
  ["Danger", palette.danger, "always with a word or !"],
  ["Your turn", palette.yourTurn, "only your turn, always with Spruce"],
];
for (const [name, hex, use] of named) {
  const li = h("li", "gallery__swatch");
  const chip = h("span", "gallery__chip");
  chip.style.setProperty("--chip", hex);
  chip.setAttribute("aria-hidden", "true");
  const onWhite = contrastRatio(hex, palette.white);
  const ratio = onWhite >= 4.5 ? `${onWhite.toFixed(1)}:1 on white` : `Spruce on it ${contrastRatio(palette.spruce, hex).toFixed(1)}:1`;
  const text = h("span", "gallery__swatch-text");
  text.append(h("b", "", name), h("span", "mono", hex), h("span", "crew-meta", `${use} · ${ratio}`));
  li.append(chip, text);
  swatches.append(li);
}
const faces = h("ul", "gallery__swatches");
for (const [i, hex] of weemuu.entries()) {
  const li = h("li", "gallery__swatch");
  const chip = h("span", "gallery__chip gallery__chip--round");
  chip.style.setProperty("--chip", hex);
  chip.setAttribute("aria-hidden", "true");
  const text = h("span", "gallery__swatch-text");
  text.append(h("b", "", ["Duuni", "Feeni", "Tellu", "Ordo", "Vakki", "Ropi", "Formi", "Kooti"][i] ?? `Colour ${i + 1}`), h("span", "mono", hex));
  li.append(chip, text);
  faces.append(li);
}

// The yellow rule, shown: the count, the dot, and what never happens.
const yellow = h("div", "gallery__row");
const count = h("span", "gallery__count", "3");
count.setAttribute("aria-label", "3 waiting for you");
const dot = h("span", "gallery__wait-dot");
dot.setAttribute("aria-hidden", "true");
yellow.append(h("span", "", "Needs you"), count, dot, h("span", "crew-meta", "Spruce on yellow, 12.5:1. Never yellow text, never yellow alone on white."));

// Type: 14 UI, 15 reading, 13 meta, page heads; mono with the slashed zero; the hand.
const type = h("div", "gallery__type");
type.append(
  h("p", "gallery__head", "Page head, 22/800"),
  h("p", "gallery__title", "Page title, 14/500"),
  h("p", "", "UI text, 14/400. Rows, labels and buttons at 500–600."),
  h("p", "crew-reading", "Reading text, 15: a chat or a record. The 502s come from Caddy on the api container."),
  h("p", "crew-meta", "Meta, 13: never smaller. 2 min ago · PHO-12"),
  h("p", "mono", "eu-b-photon01 · feat/workshop · 0O 1l 10.0.0.1"),
);
const pencil = h("p", "crew-hand crew-hand--pencil gallery__pencil", "Let me check compose.yml first.");
const ink = h("p", "crew-hand crew-hand--ink gallery__ink", "The api container passes its memory limit on long uploads.");
const hand = h("div", "gallery__type");
hand.append(pencil, ink, h("p", "crew-meta", "Shantell Sans: pencil 300 in Slate while it thinks, ink 400 in Spruce while it writes. Duuni: Informal 55, Bounce 15."));

// Rows and keys.
const rows = h("nav", "gallery__rows");
rows.setAttribute("aria-label", "Sample rows");
for (const [label, cur] of [["Needs you", false], ["Chat", true], ["Work", false]] as const) {
  const a = h("a", "row", label) as HTMLAnchorElement;
  a.href = `#${label.toLowerCase().replace(/\W+/g, "-")}`;
  if (cur) a.setAttribute("aria-current", "page");
  rows.append(a);
}
const keys = h("p", "gallery__row");
keys.append(kbd("⌘K"), h("span", "crew-meta", "find anything"), kbd("C"), h("span", "crew-meta", "tell Duuni"), kbd("G"), kbd("N"), h("span", "crew-meta", "Needs you"));

// Status pills: a word for every state.
const statuses = h("div", "gallery__row");
for (const s of Object.keys(status) as Status[]) statuses.append(pill(s));

// Faces, as they stand today: one tint per person, named next to the face.
const avatars = h("ul", "gallery__faces");
for (const p of team) {
  const li = h("li", "gallery__face");
  li.append(avatar({ name: p.name, role: p.role, id: p.id }), h("span", "", p.name));
  avatars.append(li);
}

// The face in every state at the three app sizes: 16 (the Team row), 24 (chat, the working
// line) and 88 (a Weemuu's page). Only the working states and needs move.
const STATE_WORDS: Record<string, string> = { idle: "Idle", think: "Thinking", read: "Reading", write: "Writing", happy: "Happy (a finished hand-in)", surprised: "Surprised", needs: "Needs you (the only hop)", asleep: "Asleep" };
const states = h("table", "gallery__states");
const cap = h("caption", "crew-sr", "Duuni's face in each state at 16, 24 and 88 px");
const head = h("tr", "");
for (const t of ["State", "16 px", "24 px", "88 px"]) {
  const th = h("th", "", t);
  th.setAttribute("scope", "col");
  head.append(th);
}
const thead = h("thead", "");
thead.append(head);
const tbody = h("tbody", "");
for (const st of FACE_STATES) {
  const tr = h("tr", "");
  const th = h("th", "", STATE_WORDS[st] ?? st);
  th.setAttribute("scope", "row");
  tr.append(th);
  for (const size of [16, 24, 88]) {
    const td = h("td", "");
    td.append(face({ name: "Duuni", role: "Tech Lead", state: st, size, decorative: true }));
    tr.append(td);
  }
  tbody.append(tr);
}
states.append(cap, thead, tbody);
const crew = h("ul", "gallery__faces");
for (const p of [{ name: "Weemuu", role: "" }, ...team]) {
  const li = h("li", "gallery__face");
  li.append(face({ name: p.name, role: p.role, id: p.name.toLowerCase(), size: 48 }), h("span", "", p.name));
  crew.append(li);
}
// Personalities: one Weemuu at 96 px (the biggest, so always live), in a way and a state you pick,
// and a button per gesture. The same creature; only how it moves changes (temperament.ts).
const persona = h("div", "gallery__persona");
persona.dataset.testid = "personalities";
const stage = h("div", "gallery__persona-stage");
let pWay: FaceWay | null = "explorer";
let pState: FaceState = "idle";
let pFace: FaceElement;
const drawPersona = () => {
  pFace = face({ name: "Nuvi", role: "", id: "persona-nuvi", size: 96, way: pWay, state: pState });
  stage.replaceChildren(pFace);
};
const choices = (label: string, items: readonly string[], pick: (v: string) => void, on: string): HTMLElement => {
  const g = h("div", "gallery__persona-row");
  g.setAttribute("role", "group");
  g.setAttribute("aria-label", label);
  g.append(h("span", "crew-meta", label));
  for (const v of items) {
    const b = button({ label: v, variant: "quiet", onClick: () => {
      for (const o of g.querySelectorAll("button")) o.setAttribute("aria-pressed", String(o === b));
      pick(v);
    } });
    b.setAttribute("aria-pressed", String(v === on));
    g.append(b);
  }
  return g;
};
drawPersona();
persona.append(
  stage,
  choices("Way", WAYS, (v) => ((pWay = v as FaceWay), drawPersona()), "explorer"),
  choices("State", ["idle", "think", "read", "write", "happy", "needs"], (v) => {
    pState = v as FaceState;
    pFace.setState(pState);
  }, "idle"),
  choices("Gesture", GESTURES, (v) => pFace.gesture(v as (typeof GESTURES)[number]), ""),
  h("p", "crew-meta", "Explorers glance around and peek; makers bounce and fidget; finishers keep steady and nod; skeptics are slow, with a side-eye. Each Weemuu's id adds its own small twist."),
);

// A face inside a button, as in a Needs you row: a click laughs and the button still acts.
const faceButton = h("button", "row gallery__face-button");
faceButton.setAttribute("type", "button");
faceButton.dataset.clicks = "0";
faceButton.append(face({ name: "Feeni", role: "Designer", state: "needs", size: 24, decorative: true }), h("span", "", "Feeni needs you"));
faceButton.addEventListener("click", () => (faceButton.dataset.clicks = String(Number(faceButton.dataset.clicks) + 1)));

// The "waiting for you" card.
const needs = card({
  tone: "needs",
  as: "article",
  children: [
    h("span", "crew-label", "Waiting for you"),
    h("h3", "gallery__ticket-title", "Stream uploads to disk"),
    h("p", "crew-meta", "Duuni starts as soon as you approve. Cap $6."),
    actionPill({ label: "Review", kind: "your-turn" }),
  ],
});

// A plain card: the team list.
const list = h("ul", "gallery__team");
for (const p of team) {
  const li = h("li", "gallery__member");
  const text = h("span", "gallery__member-text");
  text.append(h("span", "gallery__member-name", p.name), h("span", "crew-meta", p.role));
  li.append(avatar({ name: p.name, role: p.role, id: p.id, decorative: true }), text, pill(p.state));
  list.append(li);
}
const teamCard = card({ as: "section", children: [list] });
teamCard.setAttribute("aria-label", "Your team");

// A form field, to check the field outline and label.
const field = h("div", "gallery__field");
const label = h("label", "", "Message to Feeni") as HTMLLabelElement;
label.htmlFor = "draft";
const input = document.createElement("input");
input.id = "draft";
input.placeholder = "Write to Feeni…";
field.append(label, input);

const details = h("p", "crew-meta", "Body text is 14 px, reading 15, nothing under 13. Hit areas are 48 px on touch screens and 24 px or more with a mouse.");
details.id = "details";

root.append(
  intro,
  section("Pills", pills, oldButtons),
  section("Colour", swatches),
  section("Weemuu colours", faces),
  section("The yellow rule", yellow),
  section("Type", type),
  section("The hand", hand),
  section("Rows and keys", rows, keys),
  section("Status", statuses),
  section("The Weemuu face", states, crew, faceButton),
  section("Personalities", persona),
  section("Faces where a dot was (avatar)", avatars),
  section("Cards", needs, teamCard),
  section("Fields", field, details),
);

// `pnpm logo` (scripts/render-logo.ts) bakes the creature's stills and the logo on this page.
if (new URLSearchParams(location.search).has("bake")) (window as { weemuuBake?: typeof bakeStill }).weemuuBake = bakeStill;

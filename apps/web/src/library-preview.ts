// The design library's previews (docs/plans/design-library.md, section 1, "Preview kinds"): one
// drawing per kind, from the item's few safe parameters, never from markup. Generic kinds work for
// any project and take its own colours (themeOf); Weemuu's own components are drawn live from
// @workforce/ui; every Weemuu is the 3D creature from face(), never a drawing. A project's own
// component (a map pin, a clip player) is never drawn here: it shows Weemuu's render of it as a
// picture, else its states as a strip.
import "./library-preview.css";
import { actionPill, avatar, button, card as uiCard, face, FACE_STATES, isGesture, isLineIcon, isWay, kbd, lineIcon, LINE_ICONS, pill, wordmarkSvg, type FaceState, type FaceWay } from "@workforce/ui";
import { soundBars } from "./library-sound.ts";
import { fact, hexOf, onSwatch, param, sectionOf, statesOf, themeOf, voiceOf, weightOf, type Library, type LibItem } from "./library-view.ts";
import { standInNote, wearFont } from "./library-fonts.ts";
import { h } from "./work-parts.ts";

/** A font name as a CSS family: letters, digits, spaces and dashes only. */
const family = (font: string | null): string | null => {
  const f = font?.replace(/[^A-Za-z0-9 -]/g, "").trim();
  return f ? `"${f}", var(--font-sans)` : null;
};
/** A same-site picture the template names (/mark@2x.png), never another site's. */
const ownSrc = (src: string | null): string | null => (src && /^\/[a-z0-9@._/-]+\.png$/i.test(src) ? src : null);
const img = (src: string, cls: string, alt = ""): HTMLImageElement => {
  const i = h("img", cls) as HTMLImageElement;
  i.src = src;
  i.alt = alt;
  i.loading = "lazy";
  i.decoding = "async";
  return i;
};
const cap = (text: string) => h("span", "lp-cap", [text]);
const stateCol = (node: Node, label: string) => h("span", "lp-st", [node, cap(label)]);

/** Who a creature preview names: "weemuu", or a cast id, or several, comma-separated. */
const whoList = (i: LibItem) => (param(i, "who") ?? "weemuu").split(",").map((s) => s.trim()).filter(Boolean);
const stateList = (i: LibItem) => (param(i, "state") ?? "idle").split(",").map((s) => s.trim() as FaceState);
const NAMES: Record<string, string> = { weemuu: "Weemuu", duuni: "Duuni", feeni: "Feeni", tellu: "Tellu", ordo: "Ordo", vakki: "Vakki", ropi: "Ropi", formi: "Formi", kooti: "Kooti" };
const STATE_WORDS: Record<FaceState, string> = { idle: "Idle", think: "Thinking", read: "Reading", write: "Writing", happy: "Happy", surprised: "Surprised", needs: "Needs you", asleep: "Asleep" };
export const stateWord = (s: FaceState): string => STATE_WORDS[s] ?? s;
export const creatureName = (who: string): string => NAMES[who] ?? who;

/** A Weemuu: always the live creature (face()), its still where WebGL isn't there; `way` its way of thinking (how it moves). */
export function creature(who: string, size: number, state: FaceState = "idle", decorative = true, way: FaceWay | null = null) {
  return face({ name: creatureName(who), size, state: FACE_STATES.includes(state) ? state : "idle", decorative, ...(way ? { way } : {}) });
}
const WAY_WORDS: Record<FaceWay, string> = { explorer: "Explorer", maker: "Maker", finisher: "Finisher", skeptic: "Skeptic" };

function creaturePreview(i: LibItem, big: boolean): HTMLElement {
  const who = whoList(i);
  const states = stateList(i);
  const box = h("div", "lp lp-creature");
  const sizes = (param(i, "sizes") ?? "").split(",").map(Number).filter((n) => n > 0);
  const mock = param(i, "mock");
  if (sizes.length) {
    // Small sizes: each face at 16, 24, 32 and 48 px.
    box.classList.add("lp-creature--sprites");
    box.append(h("span", "lp-sprites lp-sprites--head", [h("span", "lp-cap lp-sprites__name", [""]), ...sizes.map((s) => cap(`${s} px`))]));
    for (const w of who.slice(0, 4)) box.append(h("span", "lp-sprites", [h("span", "lp-cap lp-sprites__name", [creatureName(w)]), ...sizes.map((s) => creature(w, s))]));
    return box;
  }
  if (mock === "sidebar") {
    box.classList.add("lp-creature--mock");
    const rows = who.map((w, n) => h("span", `lp-side__row${n === 0 ? " is-on" : ""}`, [creature(w, 16, states[n] ?? "idle"), h("span", "", [creatureName(w)]), ...(states[n] === "needs" ? [h("span", "lp-side__dot")] : [])]));
    box.append(h("span", "lp-side", rows));
    return box;
  }
  if (mock === "chat") {
    box.classList.add("lp-creature--mock");
    box.append(h("span", "lp-chat", [h("span", "lp-chat__msg", [creature(who[0]!, 24, states[0]), h("span", "lp-chat__bub", ["I read upload.ts. The limit is 25 MB; I'll raise it to 100."])]), h("span", "lp-chat__msg lp-chat__msg--me", [h("span", "lp-chat__bub", ["Go ahead."])])]));
    return box;
  }
  if (i.preview?.png === true) {
    // The no-WebGL still: the same creature, baked.
    box.append(img("/faces/weemuu.png", "lp-still", ""), cap("This browser has no WebGL2. Here is a still one instead."));
    return box;
  }
  if (who.length > 1) {
    // Several: each in its state, or each in its way of thinking (ways: the same idle, moving four ways).
    const ways = (param(i, "ways") ?? "").split(",").map((s) => s.trim()).filter(isWay);
    box.classList.add("lp-creature--team");
    who.forEach((w, n) => {
      const way = ways[n] ?? null;
      box.append(stateCol(creature(w, big ? 72 : 48, states[n] ?? "idle", true, way), `${creatureName(w)} · ${way ? WAY_WORDS[way] : stateWord(states[n] ?? "idle")}`));
    });
    return box;
  }
  const size = big ? 120 : Math.max(80, Math.min(Number(param(i, "size") ?? 80), 96));
  const one = creature(who[0]!, size, states[0]);
  box.append(one);
  // Gestures: it plays them one after another while it is on the page (nothing with reduced motion).
  const gestures = (param(i, "gestures") ?? "").split(",").map((s) => s.trim()).filter(isGesture);
  if (gestures.length && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const label = cap("");
    box.append(label);
    let n = 0;
    const tick = () => {
      if (!one.isConnected) return void clearInterval(timer);
      const g = gestures[n % gestures.length]!;
      // The caption names a gesture only when the face does it (a still, or a face not live now, can't).
      if (one.gesture(g)) {
        label.textContent = g;
        n++;
      }
    };
    const timer = setInterval(tick, 2600);
    setTimeout(tick, 600);
  }
  return box;
}

/** A character drawn somewhere else (Suomu): its picture, same-site only. */
function characterPicture(i: LibItem, big: boolean): HTMLElement {
  const src = ownSrc(param(i, "src"));
  const box = h("div", `lp lp-character${big ? " lp-character--big" : ""}`);
  if (src) box.append(img(src, "lp-character__img", ""));
  return box;
}

/** A sound: who makes it (their face), and the sound's own shape, drawn from its samples. Play is in the panel. */
function soundPreview(i: LibItem, big: boolean): HTMLElement {
  const who = param(i, "who");
  const box = h("div", `lp lp-sound${big ? " lp-sound--big" : ""}`);
  if (who) box.append(creature(who, big ? 72 : 48, "idle"));
  const bars = h("span", "lp-sound__bars");
  for (const v of soundBars(i.preview ?? { kind: "sound" }, big ? 36 : 28)) {
    const b = h("span", "lp-sound__bar");
    b.style.height = `${Math.round(8 + v * 92)}%`;
    bars.append(b);
  }
  box.append(bars);
  return box;
}

/** A few lines of text, as a spec card (Space and motion, the logo's numbers and don'ts). */
function specPreview(i: LibItem): HTMLElement {
  const lines = Array.isArray(i.preview?.lines) ? (i.preview.lines as unknown[]).filter((l): l is string => typeof l === "string").slice(0, 6) : [];
  return h("div", "lp lp-spec", lines.map((l) => h("span", "mono lp-spec__line", [l])));
}

const LOCKUPS = ["horizontal", "stacked", "word", "domain", "rule", "clear", "minimum", "colours"] as const;
type Lockup = (typeof LOCKUPS)[number];

/**
 * Weemuu's own logo, drawn as the app draws it: the mark (the creature's PNG) and the wordmark's
 * outlines (brand.ts), placed by the lockup rule in library-preview.css (.lp-lu, sized by --x).
 */
function lockup(variant: "horizontal" | "stacked" | "word" | "domain", cls = ""): HTMLElement {
  const box = h("span", `lp-lu lp-lu--${variant}${cls ? ` ${cls}` : ""}`);
  if (variant === "horizontal" || variant === "stacked") box.append(img("/mark@2x.png", "lp-lu__mark", ""));
  box.append(wordmarkSvg("lp-lu__word", variant === "domain" ? "domain" : "word"));
  return box;
}

function lockupPreview(i: LibItem, big: boolean): HTMLElement {
  const v = (LOCKUPS as readonly string[]).includes(param(i, "lockup") ?? "") ? (param(i, "lockup") as Lockup) : "horizontal";
  const box = h("div", `lp lp-logo lp-logo--lockup lp-logo--${v}${big ? " lp-logo--big" : ""}`);
  if (v === "rule") box.append(stateCol(lockup("horizontal"), "creature 1.75 x · gap 0.45 x · feet 0.03 x below"));
  else if (v === "clear") box.append(stateCol(h("span", "lp-lu-clear", [lockup("horizontal")]), "1 x clear on every side"));
  else if (v === "minimum") box.append(stateCol(lockup("horizontal", "lp-lu--min"), "14 px word, 24 px creature"), stateCol(lockup("word", "lp-lu--min-word"), "12 px alone"));
  else if (v === "colours") box.append(h("span", "lp-lu-tile lp-lu-tile--pale", [lockup("horizontal")]), h("span", "lp-lu-tile lp-lu-tile--ink", [lockup("horizontal")]));
  else box.append(lockup(v));
  return box;
}

function logoPreview(lib: Library, i: LibItem, kind: string, big: boolean, picture: string | null): HTMLElement {
  if (kind === "lockup") return lockupPreview(i, big);
  if (kind === "spec") return specPreview(i);
  const box = h("div", `lp lp-logo lp-logo--${kind}${big ? " lp-logo--big" : ""}`);
  const theme = themeOf(lib);
  if (kind === "logo-reversed") box.style.background = theme.primary;
  if (i.preview?.wordmark === true && param(i, "word")) return wordmarkPreview(i, box, big);
  const src = picture ?? ownSrc(param(i, "src"));
  const who = param(i, "creature") ?? (i.preview?.kind === "creature" ? (param(i, "who") ?? "weemuu") : null);
  if (src) box.append(img(src, "lp-logo__img", ""));
  else if (who) box.append(creature(who, big ? 96 : 56, "idle"));
  else {
    // Nothing to show yet: the mark's place and the name, never a made-up logo.
    const m = h("span", "lp-logo__mark", [lib.name.charAt(0).toUpperCase()]);
    m.setAttribute("aria-hidden", "true");
    box.append(m);
  }
  const word = param(i, "word") ?? (src || who || kind === "mark" || kind === "favicon" ? null : lib.name);
  if (word && kind !== "mark" && kind !== "favicon") {
    const w = h("span", "lp-logo__word", [word]);
    if (kind === "logo-reversed") w.style.color = onSwatch(theme.primary);
    box.append(w);
  }
  return box;
}

/** A six-digit colour from a preview parameter, or null. */
const hexParam = (i: LibItem, k: string): string | null => (/^#[0-9A-Fa-f]{6}$/.test(param(i, k) ?? "") ? param(i, k) : null);

/**
 * A site's name set as its header sets it (read from the repo when it has no logo file): its
 * text in its font, colour and letter-spacing, on the page's own background.
 */
function wordmarkPreview(i: LibItem, box: HTMLElement, big: boolean): HTMLElement {
  box.classList.add("lp-logo--wordmark");
  const bg = hexParam(i, "background");
  const ink = hexParam(i, "color");
  if (bg) box.style.background = bg;
  const w = h("span", "lp-logo__word lp-logo__word--read", [param(i, "word")!.slice(0, 40)]);
  if (ink) w.style.color = ink;
  else if (bg) w.style.color = onSwatch(bg);
  const tracking = param(i, "tracking");
  if (tracking && /^-?\d*\.?\d+(em|px|rem)$/.test(tracking) && parseFloat(tracking) <= 2) w.style.letterSpacing = tracking;
  const weight = weightOf(i);
  w.style.fontWeight = weight ?? "400";
  if (i.preview?.italic === true) w.style.fontStyle = "italic";
  const note = standInNote();
  if (bg) note.style.color = onSwatch(bg);
  const font = param(i, "font");
  if (font) wearFont(w, note, { family: font, google: param(i, "google"), weight, italic: i.preview?.italic === true });
  box.append(h("span", "lp-st lp-wordmark", [w, note]));
  if (big) box.classList.add("lp-logo--big");
  return box;
}

function typePreview(i: LibItem, picture: string | null): HTMLElement {
  const sample = param(i, "sample") ?? (i.preview?.mono || /mono|code/i.test(fact(i, "Font") ?? "") ? "0123456789  08:30  12.5 °C" : "The quick brown fox jumps over the lazy dog.");
  const text = h("span", "lp-type__sample", [sample]);
  const note = standInNote();
  const s = h("div", "lp lp-type", [h("span", "lp-st", [text, note])]);
  const w = weightOf(i);
  if (w) text.style.fontWeight = w;
  const size = Number(param(i, "size") ?? 0);
  if (size >= 12 && size <= 40) text.style.fontSize = `${size}px`;
  const font = param(i, "font") ?? fact(i, "Font", "Typeface", "Family");
  // The repo's own font when it ships one or links Google Fonts; else the family by name.
  const google = param(i, "google");
  const file = i.preview?.file === true ? picture : null;
  if (font && (google || file)) wearFont(text, note, { family: font, google, fileHref: file, weight: w });
  else {
    const fam = i.preview?.mono ? "var(--font-mono)" : family(font);
    if (fam) text.style.fontFamily = fam;
  }
  return s;
}

function iconPreview(i: LibItem, big: boolean, picture: string | null): HTMLElement {
  const box = h("div", `lp lp-icon${big ? " lp-icon--big" : ""}`);
  const name = param(i, "icon");
  if (picture) box.append(img(picture, "lp-icon__img", ""));
  else if (name && isLineIcon(name)) box.append(lineIcon(LINE_ICONS[name], big ? 56 : 28));
  else box.append(cap(param(i, "mark")?.slice(0, 12) ?? "24 px"));
  return box;
}

/** Say and Not; a rule's Do and Never. */
function voicePreview(i: LibItem, rule = false): HTMLElement {
  const v = voiceOf(i);
  const [yes, no] = rule ? ["✓ Do", "✕ Never"] : ["✓ Say", "✕ Not"];
  return h("div", `lp lp-voice${rule ? " lp-voice--rule" : ""}`, [h("span", "lp-voice__line", [h("b", "lp-voice__say", [yes]), h("span", "", [v.say ?? "—"])]), h("span", "lp-voice__line", [h("b", "lp-voice__not", [no]), h("span", "lp-voice__dont", [v.not ?? "—"])])]);
}

/** Numbers from a preview parameter ("4,8,12"), each within 0 to 999. */
const numbers = (i: LibItem, k: string): number[] =>
  (param(i, k) ?? "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isFinite(n) && n >= 0 && n <= 999)
    .slice(0, 10);

/** Space and motion: the spacing scale, the corners, a touch target, the focus ring, a few lines. */
function spacePreview(i: LibItem): HTMLElement | null {
  const kind = i.preview?.kind;
  if (kind === "scale")
    return h(
      "div",
      "lp lp-scale",
      numbers(i, "values").map((n) => {
        const bar = h("span", "lp-scale__bar");
        bar.style.width = `${n}px`;
        return h("span", "lp-scale__row", [bar, cap(String(n))]);
      }),
    );
  if (kind === "radius")
    return h(
      "div",
      "lp lp-row lp-radius",
      numbers(i, "values").map((n) => {
        const box = h("span", "lp-radius__box");
        box.style.borderRadius = `${n}px`;
        return stateCol(box, String(n));
      }),
    );
  if (kind === "target") return h("div", "lp lp-row lp-target", [stateCol(h("span", "lp-target__area", [h("span", "lp-target__pill", ["Save"])]), "32 px pill · 48 px target")]);
  if (kind === "focus") return h("div", "lp lp-row lp-focus", [stateCol(h("span", "lp-focus__pill", ["Not now"]), "2 px ring · 2 px offset")]);
  if (kind === "spec") return specPreview(i);
  return null;
}

function screenPreview(picture: string | null): HTMLElement {
  const box = h("div", "lp lp-screen");
  if (picture) box.append(img(picture, "lp-screen__img", ""));
  else box.append(h("span", "lp-screen__bar"), h("span", "lp-screen__line"), h("span", "lp-screen__body"));
  return box;
}

/** Weemuu's own components, drawn live from @workforce/ui. */
function liveComponent(name: string): HTMLElement | null {
  const row = h("div", "lp lp-live");
  const quiet = (n: Node) => {
    if (n instanceof HTMLElement) {
      n.tabIndex = -1;
      n.setAttribute("aria-hidden", "true");
    }
    return n;
  };
  if (name === "actionPill") row.append(stateCol(quiet(actionPill({ label: "Approve the plan", kind: "primary" })), "Primary"), stateCol(quiet(actionPill({ label: "Not now", kind: "secondary" })), "Secondary"), stateCol(quiet(actionPill({ label: "Approve", kind: "your-turn" })), "Your turn"));
  else if (name === "button") row.append(stateCol(quiet(button({ label: "Read the repo again", variant: "quiet" })), "Quiet"), stateCol(quiet(button({ label: "Save", variant: "primary" })), "Primary"));
  else if (name === "iconButton") {
    const b = h("span", "ib lp-live__ib", [lineIcon(LINE_ICONS.find, 16)]);
    row.append(stateCol(b, "Find"));
  } else if (name === "pill") row.append(...(["waiting", "working", "asleep"] as const).map((s) => quiet(pill(s))));
  else if (name === "kbd") row.append(kbd("C"), kbd("N"), kbd("⌘K"));
  else if (name === "avatar") row.append(...["Duuni", "Feeni", "Kooti"].map((n, k) => avatar({ name: n, size: [24, 32, 40][k]!, decorative: true })));
  else if (name === "card") row.append(uiCard({ children: [h("b", "", ["Upload health per photo kiosk"]), h("span", "lp-cap", ["Duuni · working since 09:10"])] }));
  else return null;
  return row;
}

/** The four generic component kinds, in the library's own colours. */
function genericComponent(lib: Library, i: LibItem, kind: string): HTMLElement | null {
  const t = themeOf(lib);
  const chip = (cls: string, text: string) => h("span", cls, [text]);
  if (kind === "button") {
    const b = (label: string, cls: string, style: (e: HTMLElement) => void) => {
      const e = chip(`lp-btn ${cls}`, label);
      style(e);
      return e;
    };
    const filled = (e: HTMLElement) => {
      e.style.background = t.primary;
      e.style.color = onSwatch(t.primary);
    };
    return h("div", "lp lp-buttons", [
      h("div", "lp-row", [stateCol(b("Save", "", filled), "Default"), stateCol(b("Save", "lp-btn--hover", filled), "Hover"), stateCol(b("Save", "lp-btn--focus", (e) => (filled(e), (e.style.outlineColor = t.accent))), "Focus"), stateCol(b("Save", "lp-btn--off", () => undefined), "Disabled")]),
      h("div", "lp-row", [stateCol(b("Cancel", "lp-btn--secondary", (e) => ((e.style.color = t.primary), (e.style.borderColor = t.primary))), "Secondary"), stateCol(b("Show all", "lp-btn--quiet", (e) => (e.style.color = t.accent)), "Quiet")]),
    ]);
  }
  if (kind === "input") {
    const f = (text: string, cls: string) => chip(`lp-input ${cls}`, text);
    const focus = f("Filled", "lp-input--focus");
    focus.style.borderColor = t.accent;
    const err = f("", "lp-input--error");
    err.style.borderColor = t.danger;
    const errCap = cap("! Give it a name");
    errCap.style.color = t.danger;
    return h("div", "lp lp-inputs", [stateCol(f("Name", "lp-input--empty"), "Empty"), stateCol(focus, "Filled, focused"), h("span", "lp-st", [err, errCap]), stateCol(f("Filled", "lp-input--off"), "Disabled")]);
  }
  if (kind === "card") {
    const c = (sel: boolean) => {
      const e = h("span", `lp-card${sel ? " lp-card--on" : ""}`, [h("b", "", [i.title]), h("span", "lp-cap", [statesOf(i).join(" · ") || "One line about it"])]);
      if (sel) e.style.borderColor = t.accent;
      return e;
    };
    return h("div", "lp lp-row lp-cards", [stateCol(c(false), "Default"), stateCol(c(true), "Selected")]);
  }
  if (kind === "chip") {
    const states = statesOf(i).length ? statesOf(i) : ["OK", "Watch", "Alert"];
    const marks = ["●", "◐", "!", "○", "◆", "▲"];
    return h("div", "lp lp-row lp-chips", [...states.slice(0, 4).map((s, n) => chip(`lp-chip lp-chip--${n}`, `${marks[n] ?? "●"} ${s.charAt(0).toUpperCase()}${s.slice(1)}`)), cap("A word and a mark, never colour alone")]);
  }
  return null;
}

function statesStrip(i: LibItem): HTMLElement {
  const st = statesOf(i);
  return h("div", "lp lp-states", st.length ? st.map((s) => h("span", "lp-state", [s])) : [cap("States come with Weemuu's render of it.")]);
}

/**
 * The preview of one item: `big` in the panel, else on a card. `picture` is the item's own
 * picture (pasted, read from the repo or a hand-in's render), served by the project's route.
 */
export function preview(lib: Library, i: LibItem, opts: { big?: boolean; picture: string | null }): HTMLElement {
  const big = !!opts.big;
  const s = sectionOf(i);
  const kind = i.preview?.kind ?? null;
  let out: HTMLElement | null = null;
  const hex = s === "colour" ? hexOf(i) : null;
  if (kind === "creature" && s !== "logo") out = creaturePreview(i, big);
  else if (kind === "picture" && s === "creatures") out = characterPicture(i, big);
  else if (s === "sound") out = kind === "sound" ? soundPreview(i, big) : spacePreview(i);
  else if (s === "logo" || kind === "logo" || kind === "logo-reversed" || kind === "mark" || kind === "favicon") out = logoPreview(lib, i, kind === "creature" ? "logo" : (kind ?? "logo"), big, opts.picture);
  else if (hex && kind === "ramp") {
    out = h("div", `lp lp-ramp${big ? " lp-ramp--big" : ""}`, [h("span", "lp-ramp__bar"), h("span", "lp-ramp__caps", [cap("now · 100 %"), cap("24 h · 10 %")])]);
    (out.firstChild as HTMLElement).style.background = `linear-gradient(90deg, ${hex} 0%, ${hex}8C 30%, ${hex}1A 100%)`;
  } else if (hex) {
    // A see-through colour (a 10 % line) on the page it sits on, as the site shows it.
    const alpha = typeof i.preview?.alpha === "number" && i.preview.alpha > 0 && i.preview.alpha < 1 ? i.preview.alpha : null;
    const on = hexParam(i, "on") ?? "#FFFFFF";
    out = h("div", `lp lp-swatch${big ? " lp-swatch--big" : ""}`, [h("span", "lp-swatch__hex mono", [alpha ? `${hex} · ${Math.round(alpha * 100)} %` : hex])]);
    if (alpha) {
      const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
      out.style.background = `linear-gradient(rgb(${r} ${g} ${b} / ${alpha}), rgb(${r} ${g} ${b} / ${alpha})), ${on}`;
      (out.firstChild as HTMLElement).style.color = onSwatch(on);
    } else {
      out.style.background = hex;
      (out.firstChild as HTMLElement).style.color = onSwatch(hex);
    }
  } else if (s === "type") out = typePreview(i, opts.picture);
  else if (s === "icons") out = iconPreview(i, big, opts.picture);
  else if (s === "voice") out = voicePreview(i);
  else if (s === "rules") out = voicePreview(i, true);
  else if (s === "space") out = spacePreview(i);
  else if (s === "screens") out = screenPreview(opts.picture);
  else if (s === "components") {
    const live = param(i, "live");
    out = (opts.picture ? screenPreview(opts.picture) : null) ?? (live ? liveComponent(live) : null) ?? (kind ? genericComponent(lib, i, kind) : null) ?? statesStrip(i);
  }
  out ??= h("div", "lp lp-word", [i.title]);
  if (big) out.classList.add("lp--big");
  out.setAttribute("aria-hidden", "true");
  return out;
}

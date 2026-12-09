// The release party (party.html?task=EAR-1): when a task goes live, about thirty seconds of the
// team that made it. The owner's Ship yes, the way to live (merged, built, the web; the App Store
// and Google Play say Not yet), the app on a screen, the party, the credits with the owner's
// touches and the parts, and an end card that stays. Every frame is drawn from the time alone
// (party-view.ts holds the score and the maths), so Replay, Skip and ?t=<seconds> (a still frame,
// for screenshots) all land on the same picture. Sound is off until asked for; with reduced motion
// the page opens on the still end card, and Play the party plays it. The stage is decoration
// (aria-hidden): the whole party is said in words beside it, and the end card's actions are real.
// Faces are @workforce/ui's face(), each in its saved colour and ears, never a drawing of one.
import "@workforce/ui/styles.css";
import "./base.css";
import "./party.css";
import { actionPill, babble, dark, face, palette, setLiveMax, voiceClip, voiceFor, wordmarkSvg, type FaceElement } from "@workforce/ui";
import { fileHref } from "./board-view.ts";
import { signInHref } from "./home-view.ts";
import {
  bell,
  buildProgress,
  castOf,
  clamp,
  cuesBetween,
  cuesFor,
  dayWords,
  END,
  FIVES,
  hop,
  hostOf,
  inBack,
  inCubic,
  ioCubic,
  JUMPS,
  lerp,
  madeBy,
  numbersOf,
  outBack,
  outCubic,
  partyOf,
  prog,
  refOf,
  rng,
  rollY,
  stageLayout,
  startsStill,
  stationsOf,
  stationState,
  stationWords,
  summary,
  T,
  TICKS,
  TWIRLS,
  webOf,
  WORDS,
  WORDS_AT,
  type Cue,
  type PartyView,
  type StageLayout,
} from "./party-view.ts";
import { recordHref } from "./record-view.ts";
import { request } from "./request.ts";
import { screensOf } from "./task-page-view.ts";
import { h } from "./work-parts.ts";

const root = document.getElementById("party")!;
const params = new URLSearchParams(location.search);
const ref = refOf(location.search);
const holdAt = params.has("t") ? Number(params.get("t")) : null;
const reducedQuery = matchMedia("(prefers-reduced-motion: reduce)");

void start();

async function start(): Promise<void> {
  if (!ref) return notice("This page shows a task's release party.", "Open it from a live task's page.", { text: "Go to Work", href: "/work.html" });
  const [res, screens] = await Promise.all([request(`/api/party/${encodeURIComponent(ref)}`), request(`/api/tasks/${encodeURIComponent(ref)}/screens`).catch(() => null)]);
  if (res.status === 401) return notice("Sign in to see the party.", "", { text: "Sign in", href: signInHref(location) });
  if (res.status === 409) return notice(`${ref} isn't live yet.`, "Its party starts when it is live on the web.", { text: `Back to ${ref}`, href: recordHref(ref) });
  if (res.status === 404) return notice(`There is no task ${ref}.`, "", { text: "Go to Work", href: "/work.html" });
  const p = res.status === 200 ? partyOf(res.body) : null;
  if (!p) return notice("The party couldn't load.", "Try again in a moment.", { text: `Back to ${ref}`, href: recordHref(ref) });
  // The newest picture the team took of what they built, for the browser on stage; else a title card.
  const s = screens && screens.status === 200 ? screensOf(screens.body) : null;
  const pic = s?.screens.flatMap((x) => x.built?.versions.filter((v) => v.show === "image") ?? []).sort((a, b) => (a.at < b.at ? 1 : -1))[0] ?? null;
  film(p, pic ? fileHref(pic.ref, pic.v, pic.file) : null);
  // Watched: it leaves Needs you (the first time counts).
  void request(`/api/party/${encodeURIComponent(p.ref)}/seen`, { method: "POST" });
}

/** Instead of the party: one line, why, and the way on. */
function notice(head: string, line: string, link: { text: string; href: string }): void {
  document.body.classList.add("party-page--plain");
  const title = h("h1", "party-notice__head", [head]);
  root.replaceChildren(h("div", "party-notice", [face({ name: "Weemuu", size: 88, decorative: true }), title, ...(line ? [h("p", "party-notice__line", [line])] : []), actionPill({ label: link.text, kind: "secondary", href: link.href })]));
  document.title = "Release party · Weemuu";
}

/** A box for a part of the stage, placed by transform each frame. */
function el(tag: string, cls: string, kids: (Node | string)[] = []): HTMLElement {
  return h(tag as "div", cls, kids);
}
const set = (n: HTMLElement | SVGElement, tr: string, op?: number) => {
  n.style.transform = tr;
  if (op !== undefined) n.style.opacity = op <= 0.001 ? "0" : op >= 0.999 ? "1" : op.toFixed(3);
};
const SVG = "http://www.w3.org/2000/svg";
function svg(tag: string, attrs: Record<string, string | number>, kids: SVGElement[] = []): SVGElement {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  n.append(...kids);
  return n;
}
/** A station's icon, drawn in the 56 × 56 ring (constant shapes only). */
const ICONS: Record<string, () => SVGElement[]> = {
  merge: () => [svg("circle", { cx: 21, cy: 19, r: 2.6 }), svg("circle", { cx: 21, cy: 37, r: 2.6 }), svg("circle", { cx: 35, cy: 24, r: 2.6 }), svg("path", { d: "M21 21.6v12.8M35 26.6c0 6-14 4-14 8" })],
  build: () => [svg("path", { d: "M17 22.5l11-5.5 11 5.5-11 5.5z" }), svg("path", { d: "M17 22.5v11l11 5.5 11-5.5v-11M28 28v11" })],
  web: () => [svg("circle", { cx: 28, cy: 28, r: 10 }), svg("path", { d: "M18 28h20M28 18c3.4 3.6 3.4 16.4 0 20M28 18c-3.4 3.6-3.4 16.4 0 20" })],
  app_store: () => [svg("rect", { x: 21, y: 17, width: 14, height: 22, rx: 3 }), svg("path", { d: "M26 35h4" })],
  google_play: () => [svg("path", { d: "M19 23h18l-1.5 15h-15z" }), svg("path", { d: "M24 23v-1.5a4 4 0 0 1 8 0V23" })],
};

function film(p: PartyView, picture: string | null): void {
  document.title = `${p.ref} is live · Release party · Weemuu`;
  const cast = castOf(p.team);
  const cues = cuesFor(cast, p.askedBy);
  const stations = stationsOf(p);
  const web = webOf(p);
  const host = web?.url ? hostOf(web.url) : null;
  // Up to eight big faces, all live: a page with nothing else on it may draw more than three.
  setLiveMax(Math.max(3, cast.length));

  // ---------- the words, for everyone ----------
  const title = h("h1", "sr-only", [`${p.ref} is live: ${p.title}`]);
  const told = h("p", "sr-only", [summary(p)]);
  told.id = "party-told";

  // ---------- the stage (decoration) ----------
  const stage = el("div", "party__stage");
  stage.setAttribute("aria-hidden", "true");
  root.style.setProperty("--party-night", dark.ground);
  root.style.setProperty("--party-night-ink", dark.ink);
  root.style.setProperty("--party-night-ink2", dark.ink2);
  const day = el("div", "party__bg party__day");
  const night = el("div", "party__bg party__night");
  const beams = [0, 1, 2].map(() => el("div", "party__beam"));
  const floor = el("div", "party__floor");
  stage.append(day, night, ...beams, floor);

  // Scene A: the Ship card, a finger, the yes.
  const asker = cast.find((a) => a.name === p.askedBy) ?? cast[0] ?? null;
  const shipBtn = el("span", "pill pill--your-turn pill--big party__ship", ["Ship"]);
  const ask = el("div", "party__ask", [
    el("div", "party__ask-head", [el("span", "party__dot"), "Needs you"]),
    el("p", "party__ask-who", [asker ? `${asker.name}, ${asker.role}` : "Your team"]),
    el("p", "party__ask-q", [`${p.title} is ready. Ship it?`]),
    el("p", "party__ask-meta", [[p.parts ? `${p.parts} ${p.parts === 1 ? "part" : "parts"}` : null, host ? `goes live at ${host}` : null].filter(Boolean).join(", ")]),
    el("div", "party__ask-btns", [shipBtn, el("span", "pill pill--ghost pill--big", ["Not yet"])]),
  ]);
  const tap = el("div", "party__tap");
  const ripple = el("div", "party__ripple");

  // Scene B: the way to live.
  const dtitle = el("h2", "party__dtitle", [`Shipping ${p.title}`]);
  const dsub = el("p", "party__dsub", [host ? `Merged, built, then live at ${host}. The App Store and Google Play come later.` : "Merged, built, then live on the web."]);
  const pathEl = el("div", "party__path");
  const segs = stations.slice(1).map((s) => {
    const fill = el("i", "");
    const g = el("div", `party__seg${s.later ? " party__seg--later" : ""}`, [fill]);
    pathEl.append(g);
    return { g, fill };
  });
  const stns = stations.map((s) => {
    const ring = svg("circle", { class: "party__ring", cx: 28, cy: 28, r: 26 });
    const arc = svg("circle", { class: "party__arc", cx: 28, cy: 28, r: 26, pathLength: 100, "stroke-dasharray": "22 78" });
    const spin = svg("g", { class: "party__spin" }, [arc]);
    const bp = svg("circle", { class: "party__arc", cx: 28, cy: 28, r: 26, pathLength: 100, "stroke-dasharray": "100 100", "stroke-dashoffset": 100, transform: "rotate(-90 28 28)" });
    const pulse = svg("circle", { class: "party__pulse", cx: 28, cy: 28, r: 26 });
    const ico = svg("g", { class: "party__ico" }, ICONS[s.id]!());
    const disc = svg("circle", { class: "party__disc", cx: 28, cy: 28, r: 27 });
    const chk = svg("path", { class: "party__chk", d: "M19 28.5l6 5.6 12-12.2" });
    const words = el("span", "", ["Waiting"]);
    const box = el("div", `party__stn${s.later ? " party__stn--later" : ""}`, [svg("svg", { viewBox: "0 0 56 56" }, [pulse, ring, spin, bp, ico, disc, chk]), el("div", "party__lab", [el("b", "", [s.name]), words])]);
    pathEl.append(box);
    return { s, box, ring, spin, bp, pulse, disc, chk, words, txt: "Waiting" };
  });

  // Scene C: live. The browser at its real address, the team's own picture of it; a phone beside.
  const shot = (cls: string) => {
    if (picture) {
      const img = document.createElement("img");
      img.className = `party__shot ${cls}`;
      img.src = picture;
      img.alt = "";
      img.decoding = "async";
      return img;
    }
    return el("div", `party__card ${cls}`, [el("small", "", [p.project?.name ?? "Live"]), el("strong", "", [p.title]), el("em", "", [host ?? ""])]);
  };
  const browser = el("div", "party__dev party__browser", [el("div", "party__bar", [el("i", ""), el("i", ""), el("i", ""), el("div", "party__url", [host ?? p.title])]), el("div", "party__screen", [shot("")])]);
  const phone = el("div", "party__dev party__phone", [el("div", "party__phone-scr", [shot("party__shot--phone")])]);
  const badges = el(
    "div",
    "party__badges",
    p.places.map((x) => el("span", `party__badge${x.state === "live" ? "" : " party__badge--later"}`, [el("small", "", [x.state === "live" ? "Live on" : "Not yet"]), el("b", "", [x.id === "web" ? "the web" : x.name])])),
  );

  // Scene D: the party.
  const confetti = document.createElement("canvas");
  confetti.className = "party__confetti";
  const ptitle = el("p", "party__ptitle", [`${p.title} is live`]);
  const psub = el("p", "party__psub", [host ? `On the web at ${host}. Party time.` : "On the web. Party time."]);
  const wordsBox = el("div", "party__words");
  const wordEls = WORDS.map((w) => {
    const n = el("span", "party__word", [w]);
    wordsBox.append(n);
    return n;
  });
  const fanSvg = svg("svg", { viewBox: "0 0 120 120" });
  const fan = el("div", "party__fan", [fanSvg as unknown as HTMLElement]);
  const listRows = [
    { text: "Web", later: false },
    { text: "App Store", later: true },
    { text: "Google Play", later: true },
    { text: "Party", later: false },
  ].map((r) => el("li", r.later ? "party__later" : "", [el("i", ""), r.text, ...(r.later ? [el("span", "", ["later"])] : [])]));
  const listOwner = cast.find((a) => a.act === "list");
  const check = el("div", "party__check", [el("p", "party__check-h", [listOwner ? `${listOwner.name}'s list` : "The list"]), el("ul", "", listRows)]);
  const burstG = svg("g", { class: "party__burst-g" });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    burstG.append(svg("line", { x1: (Math.cos(a) * 22).toFixed(1), y1: (Math.sin(a) * 22).toFixed(1), x2: (Math.cos(a) * 46).toFixed(1), y2: (Math.sin(a) * 46).toFixed(1), class: i % 2 ? "party__burst-w" : "" }));
  }
  const burst = el("div", "party__burst", [svg("svg", { viewBox: "-60 -60 120 120" }, [burstG]) as unknown as HTMLElement]);

  // Scene E: the credits.
  const ownerRow = el("div", "party__row", [el("span", "party__r", ["Owner"]), el("span", "party__you"), el("span", "party__n", ["You"])]);
  const slots = new Map<string, HTMLElement>();
  const castRows = cast.map((a) => {
    const slot = el("span", "party__slot");
    slots.set(a.id, slot);
    return el("div", "party__row", [el("span", "party__r", [a.role]), slot, el("span", "party__n", [a.name])]);
  });
  const offStage = p.team.slice(cast.length).map((w) => el("div", "party__row", [el("span", "party__r", [w.role]), el("span", "party__slot party__slot--dot"), el("span", "party__n", [w.name])]));
  const more = p.more ? [el("p", "party__note", [`and ${p.more} more`])] : [];
  const credits = el("div", "party__credits", [
    el("p", "party__ctitle", [p.title]),
    el("p", "party__lede", [`Live since ${dayWords(p.liveAt)}${p.project ? ` · ${p.project.name}` : ""}`]),
    el("p", "party__made", ["Made by"]),
    ownerRow,
    ...castRows,
    ...offStage,
    ...more,
    el(
      "div",
      "party__nums",
      numbersOf(p).map((x) => el("div", "", [el("b", "", [String(x.n)]), el("span", "", [x.label])])),
    ),
    el("p", "party__fin", ["Thank you for the yes."]),
  ]);

  // The faces, and their names.
  const actors = cast.map((a) => ({ a, box: el("div", "party__actor"), name: el("div", "party__name", [a.name, el("span", "", [a.role])]), f: null as FaceElement | null, x: 0, y: 0, s: 1, visible: true }));

  stage.append(dtitle, dsub, pathEl, browser, phone, badges, confetti, ptitle, psub, wordsBox, fan, check, burst, ...actors.flatMap((x) => [x.box, x.name]), ask, ripple, tap, credits);

  // ---------- the end card: real words and actions ----------
  const endSlots = new Map<string, HTMLElement>();
  const endRow = el(
    "div",
    "party__erow",
    cast.map((a) => {
      const s = el("span", "party__eslot");
      endSlots.set(a.id, s);
      return s;
    }),
  );
  endRow.setAttribute("aria-hidden", "true");
  const playBtn = actionPill({ label: "Replay the party", kind: "your-turn", big: true, onClick: () => play() });
  const endPlaces = el(
    "ul",
    "party__places",
    p.places.map((x) => {
      const li = el("li", x.state === "live" ? "party__place" : "party__place party__place--later", []);
      if (x.state === "live" && x.url) {
        const a = h("a", "", [x.name, el("span", "party__place-at", [`\u00a0· ${hostOf(x.url)}`])]) as HTMLAnchorElement;
        a.href = x.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        li.append(a);
      } else li.append(x.name, el("span", "party__place-at", [x.state === "live" ? "\u00a0· live" : "\u00a0· not yet"]));
      return li;
    }),
  );
  endPlaces.setAttribute("aria-label", "Where it lives");
  const endTitle = el("p", "party__etitle", [`${p.title} is live`]);
  endTitle.setAttribute("aria-hidden", "true");
  const by = el("p", "party__by", [madeBy(p)]);
  by.setAttribute("aria-hidden", "true");
  const word = wordmarkSvg("party__wm");
  word.setAttribute("aria-hidden", "true");
  const back = actionPill({ label: `Back to ${p.ref}`, kind: "secondary", href: recordHref(p.ref) });
  const end = el("section", "party__end", [word, endTitle, endPlaces, endRow, by, el("div", "party__eacts", [playBtn, back])]);
  end.setAttribute("aria-label", "The end card");

  // ---------- the controls ----------
  const soundBtn = h("button", "party__btn", [el("span", "party__btn-ico party__btn-ico--off"), el("span", "party__btn-l", ["Sound"])]) as HTMLButtonElement;
  soundBtn.type = "button";
  soundBtn.setAttribute("aria-pressed", "false");
  const skipBtn = h("button", "party__btn", [el("span", "party__btn-l", ["Skip"])]) as HTMLButtonElement;
  skipBtn.type = "button";
  skipBtn.setAttribute("aria-label", "Skip to the end");
  const closeA = h("a", "party__btn party__close", [el("span", "party__btn-l", [`Back to ${p.ref}`])]) as HTMLAnchorElement;
  closeA.href = recordHref(p.ref);
  const ctl = el("div", "party__ctl", [closeA, el("span", "party__ctl-gap"), soundBtn, skipBtn]);
  const bar = el("div", "party__progress");
  bar.setAttribute("aria-hidden", "true");

  root.replaceChildren(h("div", "party", [title, told, stage, end, ctl, bar]));

  // ---------- layout ----------
  let L: StageLayout & { Fd: number; shipX: number; shipY: number; crY0: number; crY1: number; slot: Map<string, [number, number]>; eslot: Map<string, [number, number]>; Fe: number; chk: [number, number]; fanS: number; d: number } = null as never;
  const dpr = () => Math.min(devicePixelRatio || 1, 2);
  function layout(): void {
    const W = stage.clientWidth;
    const H = stage.clientHeight;
    const top = (W < 700 ? 72 : 76) + 0;
    dtitle.style.left = dsub.style.left = `${W < 700 ? 16 : Math.max(24, W / 2 - Math.min(980, W - 96) / 2)}px`;
    dtitle.style.top = `${top}px`;
    dtitle.style.width = dsub.style.width = `${W - parseFloat(dtitle.style.left) - 16}px`;
    dsub.style.top = `${top + dtitle.offsetHeight + 6}px`;
    const pathTop = top + dtitle.offsetHeight + dsub.offsetHeight + 40;
    const l = stageLayout(W, H, cast.length, pathTop, cast.findIndex((a) => a.act === "five") >= 0 ? cast.findIndex((a) => a.act === "five") : null);
    // The faces are drawn once, at the size the first layout asks; later layouts scale them.
    if (!actors[0]?.f) {
      for (const x of actors) {
        x.f = face({ name: x.a.name, id: x.a.id, role: x.a.role, size: l.F, decorative: true, ...(x.a.face ? { colour: x.a.face.colour, look: { ears: x.a.face.ears as "tuft" } } : {}) });
        x.box.append(x.f);
      }
    }
    const Fd = Number(actors[0]?.f?.dataset.size ?? l.F);
    for (const x of actors) x.box.style.width = x.box.style.height = `${Fd}px`;
    // The stations.
    pathEl.classList.toggle("party__path--down", l.portrait);
    stns.forEach((s, i) => {
      s.box.style.left = `${l.st[i]![0]}px`;
      s.box.style.top = `${l.st[i]![1]}px`;
    });
    segs.forEach(({ g }, i) => {
      const [ax, ay] = l.st[i]!;
      const [bx, by] = l.st[i + 1]!;
      if (!l.portrait) Object.assign(g.style, { left: `${ax + 34}px`, top: `${ay - 1.5}px`, width: `${bx - ax - 68}px`, height: "3px" });
      else Object.assign(g.style, { left: `${ax - 1.5}px`, top: `${ay + 34}px`, height: `${by - ay - 68}px`, width: "3px" });
    });
    // The ask card, between the title space and the row.
    ask.style.left = `${(W - ask.offsetWidth) / 2}px`;
    ask.style.top = `${Math.max(84, (150 + l.rowY - l.row - 34) / 2 - ask.offsetHeight / 2 - 10)}px`;
    const shipX = ask.offsetLeft + shipBtn.offsetLeft + shipBtn.offsetWidth / 2;
    const shipY = ask.offsetTop + shipBtn.offsetTop + shipBtn.offsetHeight / 2;
    // The devices and the places.
    const devTop = top + 8;
    const devBot = l.rowY - l.row - 36 - badges.offsetHeight - 18;
    const avail = Math.max(160, devBot - devTop);
    let bw = Math.min(l.portrait ? W - 64 : 620, (avail - 10) / 0.66, W * (l.portrait ? 1 : 0.6));
    let bh = bw * 0.62;
    if (l.portrait) {
      bw = W - 64;
      bh = Math.min(bw * 0.62, avail * 0.62);
    }
    const ph = l.portrait ? Math.min(avail * 0.62, 440) : Math.min(avail, bh * 1.18);
    const pw = ph / 2.05;
    Object.assign(browser.style, { width: `${bw}px`, height: `${bh}px`, fontSize: `${bw / 36}px` });
    Object.assign(phone.style, { width: `${pw}px`, height: `${ph}px`, fontSize: `${pw / 14}px` });
    if (!l.portrait) {
      const gx = (W - (bw + pw * 0.6)) / 2;
      Object.assign(browser.style, { left: `${gx}px`, top: `${devTop + (avail - bh) / 2 + 12}px` });
      Object.assign(phone.style, { left: `${gx + bw - pw * 0.4}px`, top: `${devTop + (avail - ph) / 2}px` });
    } else {
      Object.assign(browser.style, { left: "16px", top: `${devTop}px` });
      Object.assign(phone.style, { left: `${W - pw - 20}px`, top: `${devTop + avail - ph}px` });
    }
    badges.style.left = `${(W - badges.offsetWidth) / 2}px`;
    badges.style.top = `${devBot + 16}px`;
    // The party.
    ptitle.style.left = `${(W - ptitle.offsetWidth) / 2}px`;
    ptitle.style.top = `${l.portrait ? 74 : Math.max(70, H * 0.1)}px`;
    psub.style.left = `${(W - psub.offsetWidth) / 2}px`;
    psub.style.top = `${ptitle.offsetTop + ptitle.offsetHeight + 12}px`;
    floor.style.left = `${W / 2}px`;
    floor.style.top = `${l.portrait ? H * 0.8 : H * 0.84}px`;
    const fanS = clamp(l.party * 0.62, 56, 110);
    fan.style.width = fan.style.height = `${fanS}px`;
    const li = cast.findIndex((a) => a.act === "list");
    let chk: [number, number] = [W - check.offsetWidth - 14, 0];
    if (li >= 0) {
      chk = l.portrait
        ? [clamp(l.px[li]! - check.offsetWidth / 2, 12, W - check.offsetWidth - 12), Math.min(...l.py) - l.party * 1.45 - check.offsetHeight - 10]
        : [clamp(l.px[li]! - check.offsetWidth / 2, 12, W - check.offsetWidth - 12), l.py[li]! - l.party * 0.98 - check.offsetHeight - 14];
      chk[1] = Math.max(psub.offsetTop + psub.offsetHeight + 8, chk[1]);
    }
    check.style.left = `${chk[0]}px`;
    check.style.top = `${chk[1]}px`;
    // The credits: measured where they stand, then rolled.
    for (const s of slots.values()) s.style.width = s.style.height = `${l.credit}px`;
    credits.style.transform = "none";
    credits.style.left = `${(W - credits.offsetWidth) / 2}px`;
    credits.style.top = "0px";
    const sr = stage.getBoundingClientRect();
    const cr = credits.getBoundingClientRect();
    const slot = new Map<string, [number, number]>();
    for (const [id, s] of slots) {
      const r = s.getBoundingClientRect();
      slot.set(id, [r.left + r.width / 2 - sr.left, r.bottom - cr.top - r.height * 0.06]);
    }
    // The end card's faces.
    end.style.transform = "none";
    const Fe = clamp((Math.min(W, 980) - 32) / (Math.max(cast.length, 4) + 0.6), 44, 112);
    for (const s of endSlots.values()) {
      s.style.width = `${Fe * 1.02}px`;
      s.style.height = `${Fe}px`;
    }
    const eslot = new Map<string, [number, number]>();
    for (const [id, s] of endSlots) {
      const r = s.getBoundingClientRect();
      eslot.set(id, [r.left + r.width / 2 - sr.left, r.bottom - sr.top - Fe * 0.04]);
    }
    const d = dpr();
    confetti.width = W * d;
    confetti.height = H * d;
    confetti.style.width = `${W}px`;
    confetti.style.height = `${H}px`;
    L = { ...l, Fd, shipX, shipY, crY0: H * 0.7, crY1: H * 0.28 - credits.offsetHeight, slot, eslot, Fe, chk, fanS, d };
    buildBursts();
  }

  // ---------- confetti: analytic, so any moment can be drawn as it is ----------
  const colours = () => actors.map((x) => x.f?.dataset.colour ?? palette.yourTurn);
  const hexMix = (hex: string, t: number) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgb(${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (255 - v) * t)).join(",")})`;
  };
  let CONF: string[] = [];
  type Bit = { t0: number; x0: number; y0: number; vx: number; vy: number; k: number; g: number; spin: number; flip: number; ph: number; sway: number; sw: number; w: number; h: number; c: string; round: boolean };
  const BITS: Bit[] = [];
  function burstAt(t0: number, x0: number, y0: number, n: number, seed: string, o: { ang: number; spread: number; speed: number; stagger?: number; w?: number }) {
    const r = rng(seed);
    for (let i = 0; i < n; i++) {
      const ang = o.ang + (r() - 0.5) * o.spread;
      const sp = o.speed * (0.55 + r() * 0.6);
      BITS.push({ t0: t0 + r() * (o.stagger ?? 0), x0: x0 + (r() - 0.5) * (o.w ?? 0), y0, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, k: 1.6 + r() * 1.4, g: 900 + r() * 300, spin: (r() - 0.5) * 14, flip: 5 + r() * 9, ph: r() * 6.28, sway: 10 + r() * 26, sw: 1.5 + r() * 2.5, w: 6 + r() * 6, h: 9 + r() * 8, c: CONF[Math.floor(r() * CONF.length)]!, round: r() < 0.22 });
    }
  }
  function buildBursts(): void {
    const c = colours();
    CONF = [...c.map((x) => hexMix(x, 0.18)), ...c.map((x) => hexMix(x, 0.5)), palette.yourTurn, palette.yourTurn, palette.yourTurn, palette.white];
    BITS.length = 0;
    const { W, H } = L;
    const s = Math.max(clamp(W / 1200, 0.55, 1.3), 0.75) * (L.portrait ? 0.8 : 1);
    burstAt(T.party, -10, H * 0.98, 150, "c1", { ang: -1.05, spread: 0.6, speed: 1500 * s, stagger: 0.25 });
    burstAt(T.party + 0.08, W + 10, H * 0.98, 150, "c2", { ang: -Math.PI + 1.05, spread: 0.6, speed: 1500 * s, stagger: 0.25 });
    burstAt(T.party + 4.65, W / 2, -30, 120, "c3", { ang: Math.PI / 2, spread: 0.5, speed: 120, w: W * 1.1, stagger: 0.8 });
    burstAt(T.end + 0.1, W / 2, -30, 70, "c4", { ang: Math.PI / 2, spread: 0.5, speed: 80, w: W * 1.1, stagger: 1.6 });
  }
  const five = cast.map((a, i) => (a.act === "five" ? i : -1)).filter((i) => i >= 0);
  const fivePoint = (): [number, number] => (five.length === 2 ? [(L.px[five[0]!]! + L.px[five[1]!]!) / 2, Math.min(L.py[five[0]!]!, L.py[five[1]!]!) - L.party * 0.78] : [L.W / 2, L.H / 2]);
  function drawConfetti(t: number): void {
    const ctx = confetti.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(L.d, 0, 0, L.d, 0, 0);
    ctx.clearRect(0, 0, L.W, L.H);
    const fade = 1 - prog(t, T.partyOut - 0.1, T.partyOut + 0.7);
    for (const b of BITS) {
      const tau = t - b.t0;
      if (tau < 0 || tau > 7) continue;
      const e = 1 - Math.exp(-b.k * tau);
      const x = b.x0 + (b.vx * e) / b.k + Math.sin(tau * b.sw + b.ph) * b.sway * Math.min(1, tau);
      const y = b.y0 + ((b.vy - b.g / b.k) * e) / b.k + (b.g / b.k) * tau * 0.45;
      if (y > L.H + 30 || x < -40 || x > L.W + 40) continue;
      const a = b.t0 >= T.end - 1 ? 1 - prog(tau, 4.2, 6.5) : fade;
      if (a <= 0) continue;
      ctx.globalAlpha = a;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(b.ph + b.spin * tau);
      ctx.scale(1, Math.cos(b.ph + b.flip * tau));
      ctx.fillStyle = b.c;
      if (b.round) {
        ctx.beginPath();
        ctx.arc(0, 0, b.w * 0.55, 0, 6.3);
        ctx.fill();
      } else ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      ctx.restore();
    }
    // The high fives: a pop where the hands meet.
    if (five.length === 2)
      for (const f of FIVES) {
        const tau = t - (T.party + f);
        if (tau < 0 || tau > 1.4) continue;
        const [cx, cy] = fivePoint();
        const r = rng(`hf${f}`);
        for (let i = 0; i < 26; i++) {
          const ang = r() * 6.283;
          const sp = 260 + r() * 360;
          const e = 1 - Math.exp(-3 * tau);
          ctx.globalAlpha = 1 - prog(tau, 0.7, 1.4);
          ctx.fillStyle = CONF[Math.floor(r() * CONF.length)]!;
          ctx.save();
          ctx.translate(cx + (Math.cos(ang) * sp * e) / 3, cy + (Math.sin(ang) * sp * e) / 3 + 160 * tau * tau);
          ctx.rotate(ang + tau * 8);
          ctx.fillRect(-4, -6, 8, 12);
          ctx.restore();
        }
      }
    // The calm after: a few pieces drifting down behind the end card.
    if (t > END + 0.9) {
      const r = rng("drift");
      const a = prog(t, END + 0.9, END + 2.9);
      for (let i = 0; i < 26; i++) {
        const x0 = r() * L.W;
        const sp = 22 + r() * 30;
        const off = r() * (L.H + 60);
        const ph = r() * 6.28;
        const y = ((t * sp + off) % (L.H + 60)) - 30;
        ctx.globalAlpha = a * 0.55;
        ctx.fillStyle = CONF[i % CONF.length]!;
        ctx.save();
        ctx.translate(x0 + Math.sin(t * 0.8 + ph) * 18, y);
        ctx.rotate(t * 0.9 + ph);
        ctx.scale(1, Math.cos(t * 2.2 + ph));
        ctx.fillRect(-4, -6, 8, 12);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }
  // The swatch fan: the team's own colours, with the owner's yellow first.
  function paintFan(): void {
    const c = [palette.yourTurn, ...colours()].slice(0, 5);
    while (c.length < 5) c.push(c[c.length % Math.max(1, c.length)]!);
    fanSvg.replaceChildren(...c.map((col) => svg("g", { class: "party__sw" }, [svg("rect", { x: 48, y: 14, width: 24, height: 98, rx: 6, fill: col, class: "party__sw-card" }), svg("circle", { cx: 60, cy: 102, r: 3, class: "party__sw-pin" })])));
  }
  const swatches = () => [...fanSvg.querySelectorAll<SVGGElement>(".party__sw")];

  // ---------- one frame, from the time alone ----------
  const P = T.party;
  const at = (i: number) => cast[i]!;
  function actorPos(i: number, t: number): { x: number; y: number; s: number } {
    const a = at(i);
    const Fd = L.Fd;
    const pin = outBack(prog(t, 0.05 + i * 0.06, 0.65 + i * 0.06), 1.4);
    let x = L.rowX[i]!;
    let y = L.rowY + (1 - pin) * (L.row * 1.6);
    let s = L.row / Fd;
    const k1 = prog(t, P - 0.45 + i * 0.06, P + 0.45 + i * 0.06);
    if (k1 > 0) {
      const e = ioCubic(k1);
      x = lerp(x, L.px[i]!, e);
      y = lerp(y, L.py[i]!, e) - bell(k1) * Math.min(L.H * 0.22, 170);
      s = lerp(s, L.party / Fd, outBack(k1, 1.3));
    }
    const k2 = prog(t, T.credits - 0.2 + i * 0.05, T.credits + 0.7 + i * 0.05);
    if (k2 > 0) {
      const [sx0, sy0] = L.slot.get(a.id)!;
      const e = ioCubic(k2);
      x = lerp(x, sx0, e);
      y = lerp(y, rollY(t, L.crY0, L.crY1) + sy0, e) - bell(k2) * 90;
      s = lerp(s, L.credit / Fd, e);
    }
    const k3 = prog(t, T.end - 0.4 + i * 0.07, T.end + 0.2 + i * 0.07);
    if (k3 > 0) {
      const [ex, ey] = L.eslot.get(a.id)!;
      x = ex;
      y = lerp(-L.Fe * 0.3, ey, k3 * k3);
      s = L.Fe / Fd;
    }
    return { x, y, s };
  }

  const wordsBy = cast.findIndex((a) => a.act === "words") >= 0 ? cast.findIndex((a) => a.act === "words") : cast.length >= 3 ? cast.findIndex((a) => a.act === "jump" || a.act === "sway") : -1;
  function render(t: number): void {
    const { W, H } = L;
    set(night, "none", outCubic(prog(t, T.night - 0.3, T.night + 0.7)));
    const party = prog(t, P - 0.3, P + 0.7) * (1 - prog(t, T.partyOut - 0.1, T.partyOut + 0.9) * 0.6);
    beams.forEach((b, k) => {
      const sw = Math.sin(t * (0.55 + k * 0.17) + k * 2.1) * (18 + k * 6) + (k - 1) * 22;
      set(b, `translateX(${(k - 1) * W * 0.28}px) rotate(${sw}deg)`, party * (0.75 - k * 0.12));
    });
    set(floor, "translate(-50%, -50%)", party);
    // A: the ask and the yes.
    const ain = outBack(prog(t, T.askIn, T.askIn + 0.65));
    const aout = prog(t, T.askOut, T.askOut + 0.5);
    set(ask, `translateY(${(1 - ain) * 34 - inBack(aout) * 70}px) scale(${lerp(0.96, 1, ain)})`, prog(t, T.askIn, T.askIn + 0.3) * (1 - prog(t, T.askOut + 0.1, T.askOut + 0.45)));
    const press = t < T.yes ? 1 - 0.06 * bell(prog(t, T.yes - 0.12, T.yes) * 0.5) : 1 - 0.06 * (1 - outBack(prog(t, T.yes, T.yes + 0.3), 3));
    set(shipBtn, `scale(${press})`);
    shipBtn.classList.toggle("party__ship--done", t >= T.yes + 0.18);
    const tp = outCubic(prog(t, T.tap, T.tap + 0.7));
    set(tap, `translate(${lerp(L.shipX + 120, L.shipX, tp)}px,${lerp(L.shipY + 140, L.shipY, tp)}px) scale(${t < T.yes - 0.1 ? 1 : 1 - 0.25 * bell(prog(t, T.yes - 0.1, T.yes + 0.15))})`, prog(t, T.tap, T.tap + 0.25) * (1 - prog(t, T.yes + 0.2, T.yes + 0.45)));
    const rp = prog(t, T.yes, T.yes + 0.55);
    set(ripple, `translate(${L.shipX}px,${L.shipY}px) scale(${1 + outCubic(rp) * 2.6})`, rp > 0 ? 0.6 * (1 - rp) : 0);
    // B: the way to live.
    const dIn = prog(t, T.pathIn, T.pathIn + 0.5);
    const dOut = prog(t, T.pathOut, T.pathOut + 0.6);
    set(dtitle, `translateY(${(1 - outCubic(dIn)) * 16 - inCubic(dOut) * 24}px)`, dIn * (1 - dOut));
    const sIn = prog(t, T.pathIn + 0.1, T.pathIn + 0.6);
    set(dsub, `translateY(${(1 - outCubic(sIn)) * 16 - inCubic(dOut) * 24}px)`, sIn * (1 - dOut));
    stns.forEach((s, i) => {
      const pi = prog(t, T.pathIn + 0.15 + i * 0.09, T.pathIn + 0.7 + i * 0.09);
      const out = prog(t, T.pathOut - 0.05 + i * 0.04, T.pathOut + 0.5 + i * 0.04);
      set(s.box, `translateY(${-inBack(out) * 40}px) scale(${lerp(0.5, 1, outBack(pi, 2.2)) * (1 - out * 0.2)})`, Math.min(1, pi * 2) * (1 - out));
      const st = stationState(s.s, t);
      s.box.classList.toggle("is-on", (st === 1 && s.s.id !== "build") || st === 2);
      s.box.classList.toggle("is-later", st === 3);
      s.spin.style.opacity = st === 1 && s.s.id !== "build" ? "1" : "0";
      s.spin.style.transform = `rotate(${t * 300}deg)`;
      s.bp.style.opacity = st === 1 && s.s.id === "build" ? "1" : "0";
      if (s.s.id === "build") s.bp.setAttribute("stroke-dashoffset", (100 - buildProgress(t) * 100).toFixed(1));
      s.disc.style.transform = `scale(${st === 2 ? outBack(prog(t, s.s.done, s.s.done + 0.45), 2.4) : 0})`;
      s.chk.style.transform = `scale(${st === 2 ? outBack(prog(t, s.s.done + 0.08, s.s.done + 0.5), 3) : 0})`;
      const pp = prog(t, s.s.done, s.s.done + 0.7);
      s.pulse.style.transform = `scale(${1 + outCubic(pp) * 0.9})`;
      s.pulse.style.opacity = st === 2 && pp > 0 && pp < 1 ? (0.55 * (1 - pp)).toFixed(3) : "0";
      // A store: a small shrug as it says Not yet.
      if (st === 3) {
        const q = prog(t, s.s.on, s.s.on + 0.5);
        s.box.querySelector("svg")!.style.transform = `rotate(${Math.sin(q * Math.PI * 3) * 6 * (1 - q)}deg)`;
      }
      const txt = stationWords(s.s, t);
      if (txt !== s.txt) {
        s.txt = txt;
        s.words.textContent = txt;
      }
      if (i > 0) {
        const g = segs[i - 1]!;
        const prev = stations[i - 1]!;
        const f = s.s.later ? prog(t, prev.done, s.s.on) : ioCubic(prog(t, prev.done + 0.05, s.s.on));
        g.fill.style.transform = L.portrait ? `scaleY(${f})` : `scaleX(${f})`;
        set(g.g, "none", prog(t, T.pathIn + 0.3 + i * 0.09, T.pathIn + 0.7 + i * 0.09) * (1 - out));
      }
    });
    // C: live.
    const L0 = T.live;
    const bIn = prog(t, L0 + 0.2, L0 + 1.1);
    const pIn = prog(t, L0 + 0.45, L0 + 1.35);
    const dvOut = prog(t, T.night - 0.4, T.night + 0.2);
    set(browser, `translateY(${(1 - outBack(bIn, 1.2)) * H * 0.32 + inBack(dvOut) * H * 0.4}px) rotate(${(1 - outCubic(bIn)) * -4}deg) scale(${lerp(0.92, 1, outCubic(bIn))})`, Math.min(1, bIn * 3) * (1 - prog(t, T.night - 0.2, T.night + 0.2)));
    set(phone, `translateY(${(1 - outBack(pIn, 1.5)) * H * 0.36 + inBack(dvOut) * H * 0.45}px) rotate(${(1 - outBack(pIn, 1.8)) * 10}deg)`, Math.min(1, pIn * 3) * (1 - prog(t, T.night - 0.15, T.night + 0.25)));
    [...badges.children].forEach((b, i) => {
      const q = prog(t, L0 + 1.1 + i * 0.16, L0 + 1.6 + i * 0.16);
      const o = prog(t, T.night - 0.35, T.night + 0.05);
      set(b as HTMLElement, `translateY(${(1 - outBack(q, 2.2)) * 18 + o * 20}px) scale(${lerp(0.8, 1, outBack(q, 2.2))})`, Math.min(1, q * 2) * (1 - o));
    });
    // D: the party.
    const ptIn = prog(t, P + 0.35, P + 1.1);
    const ptOut = prog(t, T.partyOut - 0.3, T.partyOut + 0.15);
    set(ptitle, `translateY(${(1 - outBack(ptIn, 1.6)) * 40 - inBack(ptOut) * 40}px) scale(${lerp(0.9, 1, outBack(ptIn, 1.6))})`, Math.min(1, ptIn * 2) * (1 - ptOut));
    set(psub, `translateY(${(1 - outCubic(prog(t, P + 0.7, P + 1.3))) * 16}px)`, prog(t, P + 0.7, P + 1.3) * (1 - ptOut));
    const inParty = t > P + 0.6 && t < T.partyOut + 0.1;
    const F = L.party;
    actors.forEach((x, i) => {
      const a = at(i);
      const pos = actorPos(i, t);
      let dx = 0;
      let dy = 0;
      let rot = 0;
      let sx = 1;
      let sy = 1;
      if (inParty) {
        if (a.act === "jump" || (a.act === "list" && cast.length === 1)) {
          for (const j of JUMPS) {
            const r = hop(t, P + j + (i % 2) * 0.2, F * 0.42);
            dy += r.y;
            sx *= r.sx;
            sy *= r.sy;
          }
        }
        if (a.act === "sway") {
          const env = prog(t, P + 0.8, P + 1.3) * (1 - prog(t, T.partyOut - 0.5, T.partyOut));
          rot += Math.sin((t - P - 0.8) * Math.PI * 1.8) * 9 * env;
          dy -= Math.abs(Math.sin((t - P - 0.8) * Math.PI * 1.8)) * F * 0.06 * env;
        }
        if (a.act === "fan")
          for (const w of TWIRLS) {
            const q = prog(t, P + w, P + w + 0.95);
            if (q > 0 && q < 1) {
              const c = Math.cos(ioCubic(q) * Math.PI * 2);
              sx *= c >= 0 ? Math.max(0.12, c) : Math.min(-0.12, c);
              dy -= bell(q) * F * 0.22;
            }
          }
        if (i === wordsBy)
          for (const w of WORDS_AT) {
            const q = prog(t, P + w - 0.2, P + w + 0.25);
            if (q > 0 && q < 1) rot += (q < 0.45 ? -10 * ioCubic(q / 0.45) : -10 + 16 * outBack((q - 0.45) / 0.55)) * (1 - q) * 1.6;
          }
        if (a.act === "list")
          for (const k of TICKS) {
            const q = prog(t, P + k - 0.05, P + k + 0.3);
            dy += bell(q) * F * 0.05;
            rot += bell(q) * 3;
          }
        if (a.act === "five" && five.length === 2) {
          const dir = i === five[0] ? 1 : -1;
          const gap = Math.abs(L.px[five[1]!]! - L.px[five[0]!]!) / 2 - F * 0.36;
          for (const f of FIVES) {
            const q = prog(t, P + f - 0.5, P + f);
            const r = prog(t, P + f, P + f + 0.55);
            if (q > 0 && r < 1) {
              const go = q < 1 ? (q < 0.3 ? -0.15 * ioCubic(q / 0.3) : -0.15 + 1.15 * outCubic((q - 0.3) / 0.7)) : 1 - outBack(r, 1.6);
              dx += dir * gap * go;
              dy -= (q < 1 ? bell(q * 0.9) * 0.4 + outCubic(q) * 0.1 : (1 - r) * 0.5 * (1 - r)) * F * 0.4;
              rot += dir * 9 * (q < 1 ? outCubic(q) : 1 - outCubic(r));
            }
          }
        }
      }
      // The one who asked pushes the merge.
      if (a.name === p.askedBy && t > T.merge[0] - 0.1 && t < T.merge[1] + 0.2) {
        const q = prog(t, T.merge[0] - 0.1, T.merge[1] + 0.2);
        rot += Math.sin(q * Math.PI * 4) * 4 * bell(q) - 5 * bell(q);
        dx -= bell(q) * 4;
      }
      // At the stores' Not yet: a little shrug, all together.
      if (t > T.appStore[0] && t < T.googlePlay[0] + 0.6) {
        const q = prog(t, T.appStore[0] + i * 0.03, T.googlePlay[0] + 0.6);
        dy += bell(q) * L.row * 0.05;
      }
      const k3 = prog(t, T.end + 0.2 + i * 0.07, T.end + 0.52 + i * 0.07);
      if (k3 > 0 && k3 < 1) {
        const q = Math.sin(Math.PI * k3) * (1 - k3);
        sy *= 1 - 0.3 * q;
        sx *= 1 + 0.25 * q;
      }
      x.x = pos.x + dx;
      x.y = pos.y + dy;
      x.s = pos.s;
      x.visible = pos.y > -L.Fd && pos.y < H + L.Fd * 1.2;
      set(x.box, `translate3d(${(x.x - L.Fd / 2).toFixed(1)}px,${(x.y - L.Fd * 0.915).toFixed(1)}px,0) rotate(${rot.toFixed(2)}deg) scale(${(pos.s * sx).toFixed(4)},${(pos.s * sy).toFixed(4)})`, x.visible ? 1 : 0);
      x.box.style.zIndex = String(Math.round(x.y));
      const nmo = prog(t, 0.4 + i * 0.06, 0.9 + i * 0.06) * (1 - prog(t, T.night - 0.2, T.night + 0.1)) + prog(t, P + 0.7, P + 1.3) * (1 - prog(t, T.partyOut - 0.3, T.partyOut));
      x.name.classList.toggle("party__name--night", t > T.night);
      x.name.style.display = L.portrait && t < T.night ? "none" : "";
      set(x.name, `translate(${(pos.x - 60).toFixed(1)}px,${(pos.y + 4).toFixed(1)}px) scale(${t > T.night ? 1 : clamp(L.row / 80, 0.85, 1)})`, nmo);
    });
    // The props: the fan, the list, the words, the high five.
    const fi = cast.findIndex((a) => a.act === "fan");
    if (fi >= 0) {
      const nv = actors[fi]!;
      const fanIn = prog(t, P + 0.6, P + 1.1);
      const fanOut = prog(t, T.partyOut - 0.3, T.partyOut);
      let fanR = Math.sin(t * 3) * 6;
      for (const w of TWIRLS) fanR += ioCubic(prog(t, P + w, P + w + 0.95)) * 360;
      set(fan, `translate(${nv.x + F * 0.3 - L.fanS / 2}px,${nv.y - F * 0.42 - L.fanS}px) rotate(${fanR + 18}deg) scale(${outBack(fanIn, 2)})`, Math.min(1, fanIn * 3) * (1 - fanOut));
      swatches().forEach((g, k) => (g.style.transform = `rotate(${(k - 2) * 17 * outBack(prog(t, P + 0.7 + k * 0.05, P + 1.2 + k * 0.05), 2.2)}deg)`));
    } else fan.style.opacity = "0";
    if (cast.some((a) => a.act === "list")) {
      const cIn = prog(t, P + 0.75, P + 1.25);
      const cOut = prog(t, T.partyOut - 0.4, T.partyOut - 0.05);
      set(check, `translateY(${(1 - outBack(cIn, 1.8)) * 30 - inBack(cOut) * 20}px) rotate(${-3 + Math.sin(t * 2) * 1.2}deg) scale(${lerp(0.6, 1, outBack(cIn, 1.8))})`, Math.min(1, cIn * 2) * (1 - cOut));
      listRows.forEach((li, k) => li.style.setProperty("--k", outBack(prog(t, P + TICKS[k]!, P + TICKS[k]! + 0.32), 3).toFixed(3)));
    } else check.style.opacity = "0";
    wordEls.forEach((n, k) => {
      const q = prog(t, P + WORDS_AT[k]!, P + WORDS_AT[k]! + 1.7);
      if (wordsBy < 0 || q <= 0 || q >= 1 || t > T.partyOut + 0.2) return void (n.style.opacity = "0");
      const rl = actors[wordsBy]!;
      const r = rng(`w${k}`);
      const x0 = rl.x;
      const y0 = rl.y - F * 0.9;
      const side = k % 2 ? 1 : -1;
      const x1 = W / 2 + side * W * (L.portrait ? 0.12 + r() * 0.2 : 0.24 + r() * 0.2);
      const y1 = H * (L.portrait ? 0.3 + ((k * 0.37) % 1) * 0.2 : 0.34 + ((k * 0.37) % 1) * 0.2);
      const e = outCubic(q);
      const cx = (x0 + x1) / 2;
      const cy = Math.max(60, Math.min(y0, y1) - H * 0.14);
      const x = (1 - e) ** 2 * x0 + 2 * (1 - e) * e * cx + e * e * x1;
      const y = (1 - e) ** 2 * y0 + 2 * (1 - e) * e * cy + e * e * y1 + prog(q, 0.6, 1) * 30;
      n.style.color = CONF[(k * 3) % CONF.length] ?? palette.white;
      set(n, `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) rotate(${lerp(-30, (r() - 0.5) * 24, e).toFixed(1)}deg) scale(${lerp(0.3, 1, outBack(prog(q, 0, 0.35), 2))})`, Math.min(1, q * 8) * (1 - prog(q, 0.72, 1)));
    });
    let bo = 0;
    let bs = 0;
    if (five.length === 2)
      for (const f of FIVES) {
        const q = prog(t, P + f, P + f + 0.45);
        if (q > 0 && q < 1) {
          bo = 1 - q;
          bs = outCubic(q);
        }
      }
    const [hx, hy] = fivePoint();
    set(burst, `translate(${hx}px,${hy}px) scale(${0.5 + bs * 0.9})`, bo);
    // E: the credits roll.
    set(credits, `translateY(${rollY(t, L.crY0, L.crY1).toFixed(1)}px)`, prog(t, T.credits, T.credits + 0.7) * (1 - prog(t, T.rollEnd - 0.4, T.rollEnd + 0.05)));
    // The end card.
    const eIn = prog(t, T.end + 0.2, T.end + 1.0);
    set(end, `translateY(${(1 - outCubic(eIn)) * 24}px)`, eIn);
    end.style.visibility = eIn > 0 ? "visible" : "hidden";
    if (!seeking) drawConfetti(t);
    bar.style.transform = `scaleX(${clamp(t / END, 0, 1)})`;
    bar.style.opacity = t < END ? "1" : "0";
    skipBtn.hidden = t >= T.end;
  }

  // Where each face looks: what matters now.
  const lookTarget = (i: number, t: number): Element | null => {
    if (t < T.askOut) return shipBtn;
    if (t < T.pathOut) {
      let k = 0;
      stations.forEach((s, j) => t >= s.on - 0.15 && (k = j));
      return stns[k]!.box;
    }
    if (t < T.night - 0.3) return i % 2 ? phone : browser;
    if (t > P && t < T.partyOut && five.includes(i)) return burst;
    if (t > P && t < T.partyOut && cast[i]!.act === "list") return check;
    return null;
  };
  const looks = new Map<number, Element | null>();
  function aim(t: number): void {
    actors.forEach((x, i) => {
      const tg = lookTarget(i, t);
      if (looks.get(i) !== tg) {
        looks.set(i, tg);
        x.f?.lookAt(tg);
      }
    });
  }

  // ---------- sound: off until asked for; the app's own babble and motifs ----------
  let ac: AudioContext | null = null;
  let soundOn = false;
  const clips = new Map<string, Float32Array<ArrayBuffer>>();
  const clip = (key: string, make: () => Float32Array<ArrayBuffer>) => {
    if (!clips.has(key)) clips.set(key, make());
    return clips.get(key)!;
  };
  function playBuf(samples: Float32Array<ArrayBuffer>, gain = 0.8): void {
    if (!ac || !soundOn || !samples.length) return;
    const b = ac.createBuffer(1, samples.length, ac.sampleRate);
    b.copyToChannel(samples, 0);
    const src = ac.createBufferSource();
    const g = ac.createGain();
    g.gain.value = gain;
    src.buffer = b;
    src.connect(g).connect(ac.destination);
    src.start();
  }
  const say = (i: number, text: string, mood = "happy") => {
    const a = cast[i];
    if (!a || !ac) return;
    const sr = ac.sampleRate;
    playBuf(clip(`${a.id}:${text}:${mood}`, () => babble([{ text, mood, stress: [text.split(" ")[0]!] }], voiceFor({ name: a.name, id: a.id }), sr, 1.6)), 0.7);
  };
  function ping(k: number): void {
    if (!ac || !soundOn) return;
    const o = ac.createOscillator();
    const g = ac.createGain();
    const now = ac.currentTime;
    o.type = "sine";
    o.frequency.value = [523.25, 659.25, 783.99, 1046.5, 1318.5][k] ?? 523.25;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.18, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
    o.connect(g).connect(ac.destination);
    o.start(now);
    o.stop(now + 1);
  }
  function clap(): void {
    if (!ac || !soundOn) return;
    const n = Math.floor(ac.sampleRate * 0.12);
    const b = ac.createBuffer(1, n, ac.sampleRate);
    const d = b.getChannelData(0);
    const r = rng("clap");
    for (let i = 0; i < n; i++) d[i] = (r() * 2 - 1) * Math.exp(-i / (n * 0.18));
    const src = ac.createBufferSource();
    const f = ac.createBiquadFilter();
    const g = ac.createGain();
    f.type = "bandpass";
    f.frequency.value = 1500;
    g.gain.value = 0.5;
    src.buffer = b;
    src.connect(f).connect(g).connect(ac.destination);
    src.start();
  }
  const asked = Math.max(0, cast.findIndex((a) => a.name === p.askedBy));
  const lead = Math.max(0, cast.findIndex((a) => a.act === "five"));
  const tester = cast.findIndex((a) => a.act === "list");
  const motif = (mood: "yes" | "team") => ac && playBuf(clip(`motif:${mood}`, () => voiceClip({ clip: "motif", mood }, ac!.sampleRate)), 0.85);
  const SOUNDS: [number, () => void][] = [
    [T.yes, clap],
    [T.yes + 0.15, () => say(asked, "Shipping it!")],
    [T.merge[1], () => ping(0)],
    [T.build[1], () => ping(1)],
    [T.build[1] + 0.1, () => say(tester >= 0 ? tester : 0, "Green!")],
    [T.web[1], () => ping(2)],
    [T.web[1] + 0.1, () => say(lead, "It's live!")],
    [T.appStore[0] + 0.1, () => say(asked, "Later!", "think")],
    [P - 0.1, () => motif("yes")],
    [P + 0.2, () => say(lead, "Well done, team!")],
    ...FIVES.map((f): [number, () => void] => [P + f, clap]),
    [P + 2.0, () => say(Math.max(0, wordsBy), "Hooray, shipped!")],
    [P + 2.55, () => tester >= 0 && say(tester, "All ticked!")],
    [T.end + 0.1, () => motif("team")],
  ];
  function setSound(on: boolean): void {
    soundOn = on;
    try {
      if (on && !ac) ac = new AudioContext();
      if (ac?.state === "suspended") void ac.resume();
    } catch {
      soundOn = false;
    }
    soundBtn.setAttribute("aria-pressed", String(soundOn));
    soundBtn.querySelector(".party__btn-ico")!.className = `party__btn-ico party__btn-ico--${soundOn ? "on" : "off"}`;
  }
  soundBtn.addEventListener("click", () => setSound(!soundOn));

  // ---------- the clock ----------
  let t = 0;
  let last = 0;
  let raf = 0;
  let prev = -1;
  let playing = false;
  let seeking = false;
  let loopN = -1;
  const apply = (c: Cue, live: boolean) => {
    const who = c.who === "all" ? actors : [actors[c.who]!];
    for (const x of who) {
      if (c.state) x.f?.setState(c.state);
      if (live && c.gesture) x.f?.gesture(c.gesture);
      if (live && c.laugh) x.f?.laugh();
    }
  };
  function fire(t0: number, t1: number, live: boolean): void {
    for (const c of cuesBetween(cues, t0, t1)) apply(c, live);
    if (live && soundOn) for (const [at, fn] of SOUNDS) if ((t0 < 0 ? at >= 0 : at > t0) && at <= t1) fn();
  }
  /** Straight to a moment: every state as it would be, no laughs, no sounds. */
  function seek(to: number): void {
    seeking = true;
    for (const x of actors) x.f?.setState("idle");
    fire(-1, to, false);
    seeking = false;
    t = to;
    prev = to;
    render(t);
    aim(t);
    drawConfetti(t);
  }
  function frame(now: number): void {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 1 / 60);
    last = now;
    if (playing) {
      t += dt;
      fire(prev, t, true);
      prev = t;
      // The calm after: now and then one of them laughs.
      if (t > END + 1) {
        const n = Math.floor((t - END - 1) / 3.2);
        if (n !== loopN && actors.length) {
          loopN = n;
          actors[(n * 3 + 1) % actors.length]!.f?.laugh();
        }
      }
      // A long while after, the page rests: the end card stays, the clock stops.
      if (t > END + 40) {
        playing = false;
        cancelAnimationFrame(raf);
        raf = 0;
      }
    }
    render(t);
    aim(t);
  }
  function play(): void {
    t = 0;
    prev = -1;
    last = 0;
    loopN = -1;
    playing = true;
    for (const x of actors) x.f?.setState("idle");
    if (soundOn && ac?.state === "suspended") void ac.resume();
    playBtn.textContent = "Replay the party";
    if (!raf) raf = requestAnimationFrame(frame);
  }
  function still(): void {
    playing = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    seek(END + 0.5);
    for (const x of actors) x.f?.setState("happy");
  }
  skipBtn.addEventListener("click", () => {
    seek(END);
    playBtn.focus({ preventScroll: true });
    if (!raf) {
      playing = true;
      raf = requestAnimationFrame(frame);
    }
  });

  layout();
  paintFan();
  stage.style.setProperty("--party-tint", colours()[0] ?? palette.yourTurn);
  addEventListener("resize", () => {
    layout();
    if (!raf) {
      render(t);
      drawConfetti(t);
    }
  });
  if (startsStill({ reduced: reducedQuery.matches, at: holdAt !== null && Number.isFinite(holdAt) ? holdAt : null })) {
    if (holdAt !== null && Number.isFinite(holdAt)) seek(clamp(holdAt, 0, END + 6));
    else {
      // Reduced motion: the still, glad end card; the film plays only when asked.
      still();
      playBtn.textContent = "Play the party";
    }
    document.documentElement.dataset.ready = "1";
    return;
  }
  play();
  document.documentElement.dataset.ready = "1";
}

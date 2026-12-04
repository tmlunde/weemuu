// Meet <name> (H2; the design canvas's Meet-Isa and Meet-Kooti boards): ONE hero (the face and
// name, "Role · Way" under it), ONE sample reply in their voice as a chat bubble, one field to
// change something, and Back / Hire in the bar. Try <name> first (H4, hire-try.ts) is a quiet row
// under the reply. The way of thinking and About <name> (how they
// work, what they care about, who inspired them) are one tap deeper, editable as text. crew-server
// drafts (POST /api/hires/draft) and writes the reply (POST /api/hires/sample); a draft that fails
// leaves the role's defaults, with Hire still there. Server text is written as text only.
import { avatar, button } from "@workforce/ui";
import { WAY_NAMES, WAY_ORDER, drawnFace, isHire, hireFailedText, hireUnsure, hireError, type Hire, type RoleChoice, type Way } from "./hire-view.ts";
import {
  draftBody,
  draftError,
  fallbackText,
  hireBody,
  inspiredText,
  isDrafted,
  isSampled,
  localDefaults,
  MAX_CARES,
  MAX_CHANGE,
  MAX_DRAFT_PERSONALITY,
  roleWay,
  type MeetFrom,
  type Profile,
  BOB_NOTE,
  isBob,
} from "./hire-meet-view.ts";
import { tryBox } from "./hire-try.ts";
import { claudeNeedWords, type ClaudeNeed } from "./trial-view.ts";
import { voicePicker } from "./voice-picker.ts";
import { h } from "./work-parts.ts";

type Request = (path: string, body?: unknown) => Promise<{ status: number; body: unknown }>;

export interface MeetDeps {
  main: HTMLElement;
  request: Request;
  from: MeetFrom;
  /** The roles open now, for the role's label and its defaults. */
  choices: RoleChoice[];
  /** The face colour Who's next? drew (a name outside the cast), kept with the hire. */
  colour: string | null;
  need: ClaudeNeed | null;
  /** The face it grows from (Who's next?'s hero), for the one motion that explains the step. */
  grewFrom: DOMRect | null;
  setTitle: (name: string) => void;
  back: () => void;
  hired: (hire: Hire, face: { colour: string; ears: string } | null) => void;
  /** Crew can't tell whether the hire happened: reload what crew-server has. */
  reload: (notice: string) => void;
}

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const narrow = () => matchMedia("(max-width: 599px)").matches;

export function openMeet(d: MeetDeps): void {
  const choiceOf = (id: string) => d.choices.find((c) => c.id === id) ?? null;
  const first = d.from.kind === "role" ? choiceOf(d.from.role) : null;
  /** The profile shown; null while the first draft from a sentence is on its way. */
  let p: Profile | null = first && d.from.kind === "role" ? localDefaults(first, d.from.name, d.from.way) : null;
  let busy = false;
  /** A try is running: the change field waits; Hire doesn't. */
  let trying = false;
  let wayOpen = false;

  const faceBox = h("div", "meet__face");
  const nameH = h("h1", "meet__name");
  nameH.id = "meet-name";
  nameH.tabIndex = -1;
  const wayButton = h("button", "meet__way") as HTMLButtonElement;
  wayButton.type = "button";
  wayButton.setAttribute("aria-expanded", "false");
  wayButton.setAttribute("aria-controls", "meet-ways");
  const ways = h("div", "meet__ways");
  ways.id = "meet-ways";
  ways.hidden = true;
  const fromWords = h("p", "meet__from");
  // How they sound in chat (voice-picker.ts): the one shown is saved with the hire.
  const voice = voicePicker({ name: "Someone new", way: null });
  voice.el.hidden = true;
  const hero = h("section", "meet__hero", [faceBox, nameH, wayButton, ways, voice.el, fromWords]);
  hero.setAttribute("aria-labelledby", nameH.id);

  const chat = h("section", "meet__chat");
  const tries = tryBox({
    request: d.request,
    profile: () => p,
    colour: d.colour,
    brief: (role) => choiceOf(role)?.brief ?? null,
    busy: (on) => {
      trying = on;
      show();
    },
  });
  const status = h("p", "meet__status");
  status.setAttribute("role", "status");
  const notice = h("div", "meet__notice");
  const bobNote = h("p", "meet__notice-text meet__bob");

  // About <name>: one tap deeper, editable as text.
  const nameInput = Object.assign(h("input"), { id: "meet-name-input", maxLength: 40, autocomplete: "off" });
  const persona = Object.assign(h("textarea"), { id: "meet-personality", rows: 6, maxLength: MAX_DRAFT_PERSONALITY });
  const cares = Object.assign(h("textarea"), { id: "meet-cares", rows: 2, maxLength: MAX_CARES });
  const inspired = h("p", "meet__inspired");
  const field = (label: string, control: HTMLElement & { id: string }) => {
    const l = h("label", "", [label]);
    l.htmlFor = control.id;
    return h("div", "field", [l, control]);
  };
  const aboutTitle = h("summary", "meet__fold");
  const about = h("details", "meet__about", [aboutTitle, h("div", "meet__about-body", [field("Name", nameInput), field("How they work", persona), field("What they care about", cares), inspired])]);

  // Change something: one field, redrafts, then a new reply.
  const change = Object.assign(h("input"), { id: "meet-change", maxLength: MAX_CHANGE, autocomplete: "off", placeholder: "Change something: a bit more playful" });
  const changeLabel = h("label", "sr-only", []);
  changeLabel.htmlFor = change.id;
  const redraft = h("button", "meet__send") as HTMLButtonElement;
  redraft.type = "submit";
  redraft.append(arrow());
  const changeForm = h("form", "meet__change", [changeLabel, change, redraft]);
  changeForm.noValidate = true;

  const error = h("section", "wn-failed");
  error.setAttribute("role", "alert");
  error.tabIndex = -1;
  const backButton = button({ label: "Back", variant: "quiet", onClick: () => d.back() }) as HTMLButtonElement;
  const hireButton = button({ label: "Hire", type: "button" }) as HTMLButtonElement;
  const bar = h("div", "wn-bar meet__bar", [backButton, hireButton]);

  const page = h("div", "meet", [hero, bobNote, chat, tries.el, status, notice, about, changeForm, error, bar]);
  d.main.replaceChildren(page);
  d.main.classList.add("wn");

  /** Everything that follows the profile: the face, name, role · way, About, the labels. */
  function show(): void {
    const name = p?.name ?? "someone new";
    const role = p ? choiceOf(p.role) : first;
    // One face, drawn again only when the role changes; drafting makes it think, calmly.
    const faceKey = p?.role ?? first?.id ?? "designer";
    if (faceBox.dataset.key !== faceKey) {
      faceBox.dataset.key = faceKey;
      faceBox.replaceChildren(avatar({ name: d.from.kind === "role" ? d.from.name : "new", role: faceKey, id: `meet-${faceKey}`, decorative: true, size: narrow() ? 128 : 160, colour: d.colour ?? undefined }));
    }
    (faceBox.firstElementChild as (Element & { setState?: (s: "think" | "idle") => void }) | null)?.setState?.(busy ? "think" : "idle");
    nameH.textContent = p ? p.name : "Someone new";
    wayButton.replaceChildren(...(p && role ? [roleWay(role.label, p.way), chevron()] : ["Drafting…"]));
    wayButton.disabled = !p;
    wayButton.setAttribute("aria-label", p && role ? `${roleWay(role.label, p.way)}. Change how ${p.name} thinks` : "Drafting");
    ways.replaceChildren(
      ...WAY_ORDER.map((w) => {
        const b = h("button", `wn-chip${p?.way === w ? " wn-chip--on" : ""}`, [WAY_NAMES[w]]) as HTMLButtonElement;
        b.type = "button";
        b.setAttribute("aria-pressed", String(p?.way === w));
        b.addEventListener("click", () => {
          if (!p) return;
          p = { ...p, way: w as Way };
          show();
          ways.querySelector<HTMLButtonElement>(`[aria-pressed="true"]`)?.focus();
        });
        return b;
      }),
    );
    ways.setAttribute("role", "group");
    ways.setAttribute("aria-label", `How ${name} thinks`);
    if (p) voice.set({ name: p.name.trim() || "them", way: p.way });
    voice.el.hidden = !p;
    fromWords.textContent = d.from.kind === "describe" ? `From your words: “${d.from.sentence}”` : "";
    fromWords.hidden = d.from.kind !== "describe";
    aboutTitle.textContent = `About ${p?.name ?? "them"}`;
    about.hidden = !p;
    if (p) {
      if (document.activeElement !== nameInput) nameInput.value = p.name;
      if (document.activeElement !== persona) persona.value = p.personality;
      if (document.activeElement !== cares) cares.value = p.cares;
      inspired.textContent = inspiredText(p) ?? "";
      inspired.hidden = !p.inspiredBy;
    }
    changeLabel.textContent = `Change something about ${name}`;
    redraft.setAttribute("aria-label", `Redraft ${name}`);
    const off = busy || !p || !!d.need;
    change.disabled = off || trying;
    redraft.disabled = off || trying;
    tries.sync(off);
    tries.el.hidden = !p || !!d.need;
    hireButton.textContent = p ? `Hire ${p.name.trim() || "them"}` : "Hire";
    bobNote.textContent = p && isBob(p.name) ? BOB_NOTE : "";
    bobNote.hidden = !(p && isBob(p.name));
    hireButton.disabled = busy || !p;
    d.setTitle(p ? `Meet ${p.name}` : "Meet someone new");
  }

  function say(text: string | null, connect = false): void {
    notice.replaceChildren();
    if (!text) return;
    const line = h("p", "meet__notice-text", [text]);
    notice.append(line);
    if (connect && d.need) notice.append(button({ label: claudeNeedWords(d.need).label, variant: "quiet", href: claudeNeedWords(d.need).href }));
  }

  function bubble(question: string, reply: string | null): void {
    chat.replaceChildren();
    chat.setAttribute("aria-label", `How ${p?.name ?? "they"} sound${p ? "s" : ""}`);
    const q = h("p", "meet__q", [question]);
    const row = h("div", "meet__reply");
    const a = avatar({ name: p?.name ?? "new", role: p?.role ?? "designer", id: `meet-${p?.role ?? "new"}-small`, decorative: true, size: 32, colour: d.colour ?? undefined });
    const text = h("p", `meet__a${reply === null ? " meet__a--wait" : ""}`, [reply ?? "…"]);
    if (reply === null) text.setAttribute("aria-hidden", "true");
    row.append(a, text);
    chat.append(q, row);
  }

  async function sample(): Promise<void> {
    if (!p) return;
    busy = true;
    show();
    status.textContent = `${p.name} is writing a reply…`;
    const { status: st, body } = await d.request("/api/hires/sample", { profile: p });
    busy = false;
    status.textContent = "";
    if (st === 200 && isSampled(body) && body.reply) {
      bubble(body.question, body.reply);
    } else chat.replaceChildren();
    show();
  }

  async function firstDraft(): Promise<void> {
    if (d.need && d.from.kind === "role") {
      // Claude isn't connected: the role's defaults from crew-server, no run.
      const { status: st, body } = await d.request("/api/hires/draft", draftBody(d.from, false));
      if (st === 200 && isDrafted(body)) p = body.profile;
      show();
      say(fallbackText("signed_out"), true);
      return;
    }
    busy = true;
    show();
    status.textContent = p ? `Weemuu is drafting ${p.name}…` : "Weemuu is drafting them…";
    const { status: st, body } = await d.request("/api/hires/draft", draftBody(d.from));
    busy = false;
    status.textContent = "";
    if (st === 200 && isDrafted(body)) {
      p = body.profile;
      show();
      say(fallbackText(body.fallback), body.fallback === "signed_out");
      if (!body.fallback) await sample();
    } else {
      // Never fail the page: the role's defaults, or the suggestion's, with Hire still there.
      p ??= localDefaults(first ?? d.choices[0]!, first ? (d.from.kind === "role" ? d.from.name : first.name) : d.choices[0]!.name, null);
      show();
      say(draftError(st, body));
    }
  }

  wayButton.addEventListener("click", () => {
    wayOpen = !wayOpen;
    ways.hidden = !wayOpen;
    wayButton.setAttribute("aria-expanded", String(wayOpen));
  });
  nameInput.addEventListener("input", () => {
    if (!p) return;
    p = { ...p, name: nameInput.value };
    show();
  });
  persona.addEventListener("input", () => p && (p = { ...p, personality: persona.value }));
  cares.addEventListener("input", () => p && (p = { ...p, cares: cares.value }));

  changeForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const words = change.value.trim();
    if (!p || busy || !words) return;
    const from = p;
    busy = true;
    show();
    status.textContent = `Weemuu is redrafting ${from.name}…`;
    void d.request("/api/hires/draft", { from, change: words }).then(async ({ status: st, body }) => {
      busy = false;
      status.textContent = "";
      if (st === 200 && isDrafted(body) && !body.fallback) {
        p = body.profile;
        change.value = "";
        say(null);
        tries.reset();
        show();
        await sample();
        return;
      }
      show();
      say(st === 200 && isDrafted(body) ? fallbackText(body.fallback, { change: true }) : draftError(st, body, true));
    });
  });

  hireButton.addEventListener("click", () => {
    if (!p || hireButton.disabled) return;
    const name = p.name.trim();
    if (!name || !p.personality.trim()) {
      about.open = true;
      error.replaceChildren(h("p", "", [!name ? "Give them a name of 1 to 40 characters." : "Write how they work in a few words."]));
      (!name ? nameInput : persona).focus();
      return;
    }
    error.classList.remove("wn-failed--on");
    error.replaceChildren();
    hireButton.disabled = true;
    hireButton.textContent = `Hiring ${name}…`;
    // The face Meet shows is the face they keep, saved with the hire (H3).
    const face = drawnFace(faceBox.firstElementChild);
    void d.request("/api/hires", hireBody(p, face, voice.voice())).then(({ status: st, body }) => {
      const hire = (body as { hire?: unknown } | null)?.hire;
      if (st === 201 && isHire(hire)) return d.hired(hire, face);
      if (hireUnsure(st, body)) return d.reload(hireError(st, body));
      hireButton.disabled = false;
      hireButton.textContent = `Hire ${name}`;
      error.replaceChildren(h("h2", "wn-failed__title", [h("span", "wn-failed__dot", []), `${name} wasn't hired`]), h("p", "", [hireFailedText(st, body)]));
      error.classList.add("wn-failed--on");
      error.focus({ preventScroll: true });
    });
  });

  show();
  grow(faceBox, d.grewFrom);
  nameH.focus({ preventScroll: true });
  void firstDraft();
}

/** The picked face grows into Meet: from where it was on Who's next?, 0.6 s; none when reduced. */
function grow(to: HTMLElement, from: DOMRect | null): void {
  if (!from || calm() || typeof to.animate !== "function") return;
  const r = to.getBoundingClientRect();
  if (!r.width) return;
  const s = from.width / r.width;
  const dx = from.left + from.width / 2 - (r.left + r.width / 2);
  const dy = from.top + from.height / 2 - (r.top + r.height / 2);
  to.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${s})` }, { transform: "none" }], { duration: 600, easing: "cubic-bezier(.16,1,.3,1)" });
}

const SVG = "http://www.w3.org/2000/svg";
function icon(d: string, size: number): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}
const arrow = () => icon("M5 12h14M13 6l6 6-6 6", 18);
const chevron = () => icon("M6 9l6 6 6-6", 14);

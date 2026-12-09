// A Weemuu's own page (review 2, "profile" and "profile-cut"; part 4 of the lean rebuild): one
// hero (the 96 px face, the name at 28, the role and the model it runs on, what
// it does now; the face is its editor: colour and ears), then Now and lately, its personality
// (Edit, with Undo), how it works (its mode, its skills, its values), its hand (the sliders
// behind Adjust, with Undo), what it remembers, and Tools and budget (the model switch, its
// tools, what it spent this month (no cap: ), and the house rules behind one link). Let go sits at the end,
// behind a confirm. The page reads GET /api/agents/<id> once; every setting is one PATCH to the
// same address, which answers the page again. The hero and Now and lately read the same Now
// answer, so they never disagree. Text with textContent only.
import "@workforce/ui/styles.css";
import "./knows.css";
import "./weemuu.css";
import "./company.css";
import { applyHand, button, castFace, castHand, face, isWay, LINE_ICONS, lineIcon, setFaceWay, setVoice, weemuu as FACE_COLOURS, type Hand, type SavedFace } from "@workforce/ui";
import { mountNav } from "./nav.ts";
import { nowPanel } from "./now-panel.ts";
import { toast } from "./shell-parts.ts";
import { teamError, type AgentMode, type Member, type ModelRef } from "./team-view.ts";
import { backCloses } from "./history.ts";
import { isNowView } from "./now-view.ts";
import { request } from "./request.ts";
import { aboutValue, heroLine, skillsValue, agentIdFrom, EAR_WORDS, spentText, handText, houseRulesOf, isAgentPage, MODE_CHOICES, modeLabel, modeLine, SANDBOX_CHOICES, sandboxLine, sandboxSwitchNote, pageError, programsValue, ruleGroups, sameHand, statusLine, withNow, wayLine, type AgentPage, type NoteView, type WayChoice } from "./weemuu-view.ts";
import { floorNow } from "./alive.ts";
import { voicePicker } from "./voice-picker.ts";
import { h } from "./work-parts.ts";
import { barChart, countedHeading } from "./numbers-parts.ts";
import { agentWords, isAgentNumbers, type AgentNumbers } from "./numbers-view.ts";
import { knowsCard, notesCard, readKnows } from "./knows.ts";
import { signInHref } from "./home-view.ts";
import { givePart } from "./keeps-picker.ts";
import { keepsValue, letGoKeeps, type Kept } from "./keeps-view.ts";

const nav = mountNav("team");
nav.plainHead();
const main = document.getElementById("weemuu")!;
const id = agentIdFrom(location.search);

const getJson = (path: string) => request(path);
const send = (path: string, method: "POST", body: unknown) => request(path, { method, body });
/** One setting (or several) through the one PATCH; the answer is the page again, checked. */
async function patch(agentId: string, body: Record<string, unknown>): Promise<{ status: number; page: AgentPage | null; message: string | null }> {
  const r = await request(`/api/agents/${encodeURIComponent(agentId)}`, { method: "PATCH", body });
  const m = (r.body as { message?: unknown } | null)?.message;
  return { status: r.status, page: r.status === 200 && isAgentPage(r.body) ? r.body : null, message: typeof m === "string" ? m : null };
}
const failedWords = (status: number, message: string | null, what: string) => message ?? (status === 401 ? "You're signed out. Sign in again." : `Weemuu couldn't save ${what}. Try again.`);

const section = (title: string, ...children: (Node | string)[]) => {
  const head = h("h2", "wm-sec", [title]);
  head.id = `wm-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  const s = h("section", "wm-part", [head, ...children]);
  s.setAttribute("aria-labelledby", head.id);
  return s;
};

/** The face editor (review 2, profile): the hero face is a button; it opens the colours and the
 *  ears, with the face itself as the preview. Save keeps it, with Undo; Cancel leaves it. */
function facePart(m: Member, own: SavedFace | null, heroFace: HTMLElement, reload: () => void): { button: HTMLButtonElement; sheet: HTMLElement } {
  const cast = castFace({ name: m.name, role: m.role, id: m.id });
  let saved: SavedFace = own ?? cast;
  let draft: SavedFace = saved;
  const btn = h("button", "wm-facebtn", [heroFace]);
  btn.type = "button";
  btn.setAttribute("aria-label", `Change ${m.name}'s face`);
  btn.setAttribute("aria-expanded", "false");
  const preview = h("span", "wm-face-preview");
  const swatches = h("div", "wm-swatches");
  swatches.setAttribute("role", "group");
  swatches.setAttribute("aria-label", "Colour");
  const ears = h("div", "wm-ears");
  ears.setAttribute("role", "group");
  ears.setAttribute("aria-label", "Ears");
  const draw = () => {
    preview.replaceChildren(face({ name: m.name, role: m.role, id: m.id, size: 96, decorative: true, colour: draft.colour, look: { ears: draft.ears } }));
    swatches.replaceChildren(
      ...FACE_COLOURS.map((c, i) => {
        const b = h("button", "wm-swatch");
        b.type = "button";
        b.style.background = c;
        b.setAttribute("aria-label", `Colour ${i + 1} of ${FACE_COLOURS.length}`);
        b.setAttribute("aria-pressed", String(c === draft.colour));
        b.addEventListener("click", () => {
          draft = { ...draft, colour: c };
          draw();
          swatches.querySelectorAll("button")[i]?.focus();
        });
        return b;
      }),
    );
    ears.replaceChildren(
      ...EAR_WORDS.map(([id, word], i) => {
        const b = h("button", "wm-seg", [word]);
        b.type = "button";
        b.setAttribute("aria-pressed", String(id === draft.ears));
        b.addEventListener("click", () => {
          draft = { ...draft, ears: id };
          draw();
          ears.querySelectorAll("button")[i]?.focus();
        });
        return b;
      }),
    );
  };
  const title = h("p", "t17", [`${m.name}'s face`]);
  title.id = "wm-face-title";
  const close = () => {
    sheet.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    btn.focus();
  };
  const put = async (look: SavedFace | null, said: string, undo?: SavedFace | null) => {
    const r = await patch(m.id, { face: look });
    if (!r.page) return toast(failedWords(r.status, r.message, "the face"));
    saved = r.page.face ?? cast;
    toast(said, undo === undefined ? undefined : () => void put(undo, `${m.name}'s face is back.`));
    reload();
  };
  const save = button({
    label: "Save",
    onClick: () => {
      const before = own;
      close();
      void put(draft, `${m.name}'s face is saved.`, before);
    },
  });
  const cancel = button({ label: "Cancel", variant: "quiet", onClick: () => close() });
  const castBtn = button({ label: "Use the cast's face", variant: "quiet", onClick: () => ((draft = cast), draw()) });
  const sheet = h("div", "wm-sheet", [title, preview, h("p", "t13", ["Colour"]), swatches, h("p", "t13", ["Ears"]), ears, h("div", "wm-acts", [save, cancel, castBtn])]);
  sheet.setAttribute("role", "region");
  sheet.setAttribute("aria-labelledby", title.id);
  sheet.hidden = true;
  btn.addEventListener("click", () => {
    if (!sheet.hidden) return close();
    draft = saved;
    draw();
    sheet.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    swatches.querySelector<HTMLButtonElement>("[aria-pressed=true]")?.focus();
  });
  sheet.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
  });
  return { button: btn, sheet };
}

/** Personality or values, in the owner's words: Edit opens it in place; Save writes it (the
 *  personality with the text it was edited from, so a newer one is never overwritten), with Undo. */
function textPart(m: Member, o: { field: "personality" | "values"; title: string; text: string; empty: string; max: number; saved: string }): HTMLElement {
  let shown = o.text;
  const body = h("p", "t15 wm-persona", [o.text || o.empty]);
  const edit = button({ label: "Edit", variant: "quiet" }) as HTMLButtonElement;
  const label = h("label", "crew-sr", [`${m.name}'s ${o.field}`]);
  label.htmlFor = `wm-${o.field}-text`;
  const area = h("textarea", "wm-persona__text");
  area.id = `wm-${o.field}-text`;
  area.rows = 5;
  area.maxLength = o.max;
  const error = h("p", "wm-alert");
  error.setAttribute("role", "alert");
  const put = async (next: string, before: string, said: string, undo: boolean) => {
    const r = await patch(m.id, o.field === "personality" ? { personality: next, before } : { values: next });
    if (!r.page) return toast(failedWords(r.status, r.message, `the ${o.field}`));
    const was = shown;
    shown = r.page[o.field];
    body.textContent = shown || o.empty;
    toast(said, undo ? () => void put(was, shown, `${m.name}'s ${o.field} ${o.field === "values" ? "are" : "is"} back.`, false) : undefined);
  };
  const save = button({
    label: "Save",
    onClick: () => {
      const next = area.value.trim();
      if (!next && o.field === "personality") {
        error.textContent = `Write ${m.name}'s personality first.`;
        return;
      }
      close();
      if (next !== shown) void put(next, shown, o.saved, true);
    },
  });
  const cancel = button({ label: "Cancel", variant: "quiet", onClick: () => close() });
  const form = h("div", "wm-persona__form", [label, area, error, h("div", "wm-acts", [save, cancel])]);
  form.hidden = true;
  const close = () => {
    form.hidden = true;
    body.hidden = false;
    edit.hidden = false;
    error.textContent = "";
    edit.focus();
  };
  edit.addEventListener("click", () => {
    area.value = shown;
    form.hidden = false;
    body.hidden = true;
    edit.hidden = true;
    area.focus();
  });
  const head = h("h2", "wm-sec", [o.title]);
  head.id = `wm-${o.field}`;
  const s = h("section", "wm-part", [h("div", "wm-sec__row", [head, edit]), body, form]);
  s.setAttribute("aria-labelledby", head.id);
  return s;
}

/** How it works (plan "How a Weemuu works": like Claude Code): its mode, one line each, its
 *  sandbox switch (off by default: ), and its skills from the library. Each change
 *  is saved at once through PATCH /api/agents/:id, logged, with Undo. */
function howPart(m: Member, page: AgentPage, tell: { way(name: string | null): void; mode(label: string): void; skills(list: string[]): void }): { way: HTMLElement | null; mode: HTMLElement; skills: HTMLElement } {
  let mode: AgentMode = page.member.mode;
  let boxed = page.member.sandbox === true;
  const box = h("div", "wm-models");
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", `${m.name}'s sandbox`);
  const boxLine = h("p", "t13");
  // Switching asks once, in one line: Claude keeps sessions per OS user, so open conversations start fresh.
  const boxAsk = h("p", "t13");
  const boxYes = button({ label: "Switch" }) as HTMLButtonElement;
  const boxKeep = button({ label: "Keep it", variant: "quiet" }) as HTMLButtonElement;
  const boxConfirm = h("div", "wm-boxconfirm", [boxAsk, h("div", "wm-acts", [boxYes, boxKeep])]);
  boxConfirm.setAttribute("role", "group");
  boxConfirm.setAttribute("aria-label", `Switch ${m.name}'s sandbox?`);
  boxConfirm.hidden = true;
  let boxTo: boolean | null = null;
  const askSandbox = (to: boolean) => {
    boxTo = to;
    boxAsk.textContent = sandboxSwitchNote(m.name);
    boxYes.textContent = `Turn it ${to ? "on" : "off"}`;
    boxConfirm.hidden = false;
    boxYes.focus();
  };
  boxKeep.addEventListener("click", () => {
    boxConfirm.hidden = true;
    boxTo = null;
    box.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
  });
  boxYes.addEventListener("click", () => {
    if (boxTo === null) return;
    boxConfirm.hidden = true;
    void putSandbox(boxTo, boxed);
    boxTo = null;
  });
  let skills = [...page.skills];
  // How it thinks: one of four, in every run's system prompt.
  const ways = page.ways ?? [];
  let way = page.member.way ?? null;
  const wayBox = h("div", "wm-models");
  wayBox.setAttribute("role", "group");
  wayBox.setAttribute("aria-label", `How ${m.name} thinks`);
  const wayText = h("p", "t13");
  const modes = h("div", "wm-models");
  modes.setAttribute("role", "group");
  modes.setAttribute("aria-label", `How ${m.name} works`);
  const line = h("p", "t13");
  const list = h("ul", "wm-skills");
  list.setAttribute("aria-label", `${m.name}'s skills`);
  const draw = () => {
    wayBox.replaceChildren(
      ...ways.map((x) => {
        const b = h("button", "wm-seg wm-seg--sm", [x.name]);
        b.type = "button";
        b.setAttribute("aria-pressed", String(way === x.id));
        b.addEventListener("click", () => {
          if (way !== x.id) void putWay(x.id, way);
        });
        return b;
      }),
    );
    wayText.textContent = wayLine(m.name, way, ways);
    modes.replaceChildren(
      ...MODE_CHOICES.map((x) => {
        const b = h("button", "wm-seg wm-seg--sm", [x.label]);
        b.type = "button";
        b.setAttribute("aria-pressed", String(mode === x.id));
        b.addEventListener("click", () => {
          if (mode !== x.id) void putMode(x.id, mode);
        });
        return b;
      }),
    );
    line.textContent = modeLine(mode);
    box.replaceChildren(
      ...SANDBOX_CHOICES.map((x) => {
        const b = h("button", "wm-seg wm-seg--sm", [x.label]);
        b.type = "button";
        b.setAttribute("aria-pressed", String(boxed === x.on));
        b.addEventListener("click", () => {
          if (boxed !== x.on) askSandbox(x.on);
        });
        return b;
      }),
    );
    boxLine.textContent = sandboxLine(boxed);
    list.replaceChildren(
      ...page.library.map((k) => {
        const on = skills.includes(k.id);
        const b = h("button", "wm-seg wm-seg--sm", [k.id[0]!.toUpperCase() + k.id.slice(1)]);
        b.type = "button";
        b.setAttribute("aria-pressed", String(on));
        b.addEventListener("click", () => void putSkills(on ? skills.filter((x) => x !== k.id) : [...skills, k.id], skills, `${m.name} ${on ? "no longer has" : "has"} the ${k.id} skill from its next start. It's logged.`));
        return h("li", "wm-skill", [b, h("span", "t13", [k.words])]);
      }),
    );
  };
  const putWay = async (to: WayChoice["id"] | null, undo: WayChoice["id"] | null | undefined) => {
    const r = await patch(m.id, { way: to });
    if (!r.page) return toast(failedWords(r.status, r.message, `how ${m.name} thinks`));
    way = r.page.member.way ?? null;
    draw();
    tell.way(ways.find((x) => x.id === way)?.name ?? null);
    const name = ways.find((x) => x.id === way)?.name;
    toast(name ? `${m.name} thinks like ${/^[AEIOU]/.test(name) ? "an" : "a"} ${name} from its next start. It's logged.` : `${m.name} has no way of thinking set now. It's logged.`, undo !== undefined ? () => void putWay(undo, undefined) : undefined);
  };
  const putMode = async (to: AgentMode, undo: AgentMode | null) => {
    const r = await patch(m.id, { mode: to });
    if (!r.page) return toast(failedWords(r.status, r.message, `${m.name}'s mode`));
    mode = r.page.member.mode;
    draw();
    tell.mode(modeLabel(mode));
    toast(`${m.name} works in ${modeLabel(mode)} mode from its next start. It's logged.`, undo ? () => void putMode(undo, null) : undefined);
  };
  const putSandbox = async (to: boolean, undo: boolean | null) => {
    const r = await patch(m.id, { sandbox: to });
    if (!r.page) return toast(failedWords(r.status, r.message, `${m.name}'s sandbox`));
    boxed = r.page.member.sandbox === true;
    draw();
    toast(`${m.name}'s sandbox is ${boxed ? "on" : "off"} from its next start. It's logged.`, undo !== null ? () => void putSandbox(undo, null) : undefined);
  };
  const putSkills = async (to: string[], undo: string[] | null, said: string) => {
    const r = await patch(m.id, { skills: to });
    if (!r.page) return toast(failedWords(r.status, r.message, `${m.name}'s skills`));
    skills = r.page.skills;
    draw();
    tell.skills(skills);
    toast(said, undo ? () => void putSkills(undo, null, `${m.name}'s skills are back.`) : undefined);
  };
  draw();
  const row = (label: string, ...value: (Node | string)[]) => [h("dt", "t15", [label]), h("dd", "", value)];
  return {
    way: ways.length ? h("div", "wm-kv__val", [wayBox, wayText]) : null,
    mode: h("dl", "wm-kv", [...row("Mode", h("div", "wm-kv__val", [modes, line])), ...row("Sandbox", h("div", "wm-kv__val", [box, boxLine, boxConfirm]))]),
    skills: h("div", "wm-kv__val", [list, h("p", "t13", ["Skills come from Weemuu's library; a run gets them as Claude Code skills."])]),
  };
}

/** The end of the page: Let go, behind a confirm. Its records and memory stay. */
function letGoPart(m: Member, kept: readonly Kept[] = []): HTMLElement {
  const ask = button({ label: `Let ${m.name} go…`, variant: "quiet" });
  const q = h("p", "t15", [h("b", "", [`Let ${m.name} go?`]), ` ${m.name} stops now and leaves the team. Its records and memory stay.${letGoKeeps(m.name, kept)}`]);
  const yes = button({ label: `Let ${m.name} go` }) as HTMLButtonElement;
  const keep = button({ label: `Keep ${m.name}`, variant: "quiet" });
  const confirm = h("div", "wm-letgo", [q, h("div", "wm-acts", [yes, keep])]);
  confirm.setAttribute("role", "region");
  confirm.setAttribute("aria-label", `Let ${m.name} go`);
  confirm.hidden = true;
  ask.addEventListener("click", () => {
    confirm.hidden = false;
    ask.hidden = true;
    keep.focus();
  });
  keep.addEventListener("click", () => {
    confirm.hidden = true;
    ask.hidden = false;
    ask.focus();
  });
  yes.addEventListener("click", () => {
    yes.disabled = true;
    void send(`/api/agents/${encodeURIComponent(m.id)}/let-go`, "POST", {}).then((r) => {
      yes.disabled = false;
      const b = r.body as { message?: unknown; cleared?: unknown } | null;
      if (r.status !== 200) return toast(typeof b?.message === "string" ? b.message : `Weemuu couldn't let ${m.name} go. Try again.`);
      const cleared = Array.isArray(b?.cleared) ? b.cleared.filter((x): x is string => typeof x === "string") : [];
      toast(`${m.name} has left the team.${cleared.length ? ` No one keeps ${cleared.join(" or ")} now.` : ""}`);
      location.assign("/team.html");
    });
  });
  return h("div", "wm-end", [ask, confirm]);
}

/** Hand: a pencil line and an ink line in the Weemuu's hand, two sliders, Save with Undo. */
function handPart(m: Member, own: Hand | null): HTMLElement {
  const cast = castHand({ name: m.name, role: m.role, id: m.id });
  let saved = own ?? cast;
  const box = h("div", "wm-handbox", [
    h("p", "crew-hand crew-hand--pencil", ["Let me check deploy/compose.yml first."]),
    h("p", "crew-hand crew-hand--ink", ["The 502s come from Caddy; the fix is in the plan."]),
  ]);
  const slider = (label: string, key: keyof Hand) => {
    const input = h("input", "wm-range");
    input.type = "range";
    input.min = "0";
    input.max = "100";
    input.step = "5";
    input.id = `wm-hand-${key}`;
    input.value = String(saved[key]);
    const out = h("output", "t13 mono", [String(saved[key])]);
    out.htmlFor.add(input.id);
    const l = h("label", "t15", [label]);
    l.htmlFor = input.id;
    input.addEventListener("input", () => {
      out.textContent = input.value;
      applyHand(box, now());
      saveBtn.disabled = sameHand(now(), saved);
    });
    return { input, row: h("div", "wm-slider", [l, input, out]) };
  };
  const informal = slider("Informal", "informal");
  const bounce = slider("Bounce", "bounce");
  const now = (): Hand => ({ informal: Number(informal.input.value), bounce: Number(bounce.input.value) });
  const show = (hand: Hand) => {
    informal.input.value = String(hand.informal);
    bounce.input.value = String(hand.bounce);
    informal.row.querySelector("output")!.textContent = String(hand.informal);
    bounce.row.querySelector("output")!.textContent = String(hand.bounce);
    applyHand(box, hand);
    saveBtn.disabled = sameHand(hand, saved);
    castBtn.hidden = sameHand(saved, cast);
  };
  const put = async (hand: Hand | null, said: string, undo?: Hand | null) => {
    const r = await patch(m.id, { hand });
    if (!r.page) return toast(failedWords(r.status, r.message, "the hand"));
    saved = r.page.hand ?? cast;
    show(saved);
    toast(said, undo === undefined ? undefined : () => void put(undo, `${m.name}'s hand is back to ${handText(undo ?? cast)}.`));
  };
  const saveBtn = button({ label: "Save", variant: "primary", onClick: () => void put(now(), `${m.name}'s hand is saved. It's logged.`, own === null && sameHand(saved, cast) ? null : saved) }) as HTMLButtonElement;
  const castBtn = button({ label: `Use ${m.name}'s first hand`, variant: "link", onClick: () => void put(null, `${m.name} has its first hand again.`, saved) }) as HTMLButtonElement;
  // profile-cut: the hand box stays; the sliders and Save open with Adjust.
  const tune = h("div", "wm-tune", [informal.row, bounce.row, h("div", "wm-acts", [saveBtn, castBtn])]);
  tune.id = "wm-hand-tune";
  tune.hidden = true;
  const adjust = button({ label: "Adjust", variant: "quiet" }) as HTMLButtonElement;
  adjust.setAttribute("aria-expanded", "false");
  adjust.setAttribute("aria-controls", tune.id);
  adjust.addEventListener("click", () => {
    tune.hidden = !tune.hidden;
    adjust.setAttribute("aria-expanded", String(!tune.hidden));
    adjust.textContent = tune.hidden ? "Adjust" : "Done";
    if (!tune.hidden) informal.input.focus();
    // Done without Save leaves the saved hand as it was.
    else show(saved);
  });
  const head = h("h2", "wm-sec", ["Hand"]);
  head.id = "wm-hand";
  const part = h("section", "wm-part", [h("div", "wm-sec__row", [head, adjust]), box, tune]);
  part.setAttribute("aria-labelledby", head.id);
  show(saved);
  return part;
}

/** What it remembers: notes it reads first, with Remove and Add. */
function notesPart(m: Member, notes: NoteView[] | null, reload: () => void): HTMLElement {
  const list = h("ul", "wm-notes");
  list.setAttribute("aria-label", `What ${m.name} remembers`);
  for (const n of notes ?? []) {
    const rm = button({ label: "Remove", variant: "link", onClick: async () => {
      const r = await send(`/api/memory/${encodeURIComponent(n.id)}/remove`, "POST", {});
      if (r.status !== 200) return toast("Weemuu couldn't remove the note. Try again.");
      toast("Removed a note.");
      reload();
    } });
    rm.setAttribute("aria-label", `Remove: ${n.text}`);
    list.append(h("li", "wm-note", [h("span", "t15", [n.text]), rm]));
  }
  const field = h("input", "wm-input");
  field.type = "text";
  field.maxLength = 500;
  field.id = "wm-note";
  field.placeholder = "Uses pnpm, never npm";
  const label = h("label", "crew-sr", [`A note ${m.name} reads first`]);
  label.htmlFor = field.id;
  const add = h("form", "wm-add", [label, field, button({ label: "+ Add a note", variant: "quiet", type: "submit" })]);
  add.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!field.value.trim()) return field.focus();
    const r = await send("/api/memory", "POST", { scope: "agent", scopeId: m.id, text: field.value.trim() });
    if (r.status !== 200) return toast("Weemuu couldn't keep the note. Try again.");
    toast("Kept a note.");
    reload();
  });
  const parts: (Node | string)[] = [];
  if (notes === null) parts.push(h("p", "t15", ["Weemuu couldn't read the notes right now."]));
  else if (!notes.length) parts.push(h("p", "t15", [`Nothing yet. A note here is read by ${m.name} before every task.`]));
  else parts.push(list);
  parts.push(add);
  return section(`What ${m.name} remembers`, ...parts);
}

/** The house rules, read only, in a dialog: the owner's words for what every Weemuu is told
 *  (GET /api/house-rules, from the same list as the agents' prompts). */
async function openHouseRules(from: HTMLElement): Promise<void> {
  const r = await getJson("/api/house-rules");
  const rules = r.status === 200 ? houseRulesOf(r.body) : null;
  const title = h("h2", "wm-rules__title", ["House rules"]);
  title.id = "wm-rules-title";
  const body: Node[] = rules
    ? ruleGroups(rules).flatMap((g) => [h("h3", "wm-rules__group t15", [g.title]), h("ul", "wm-rules__list", g.rules.map((t) => h("li", "t15", [t])))])
    : [h("p", "wm-alert", [r.status === 401 ? "You're signed out. Sign in again." : "Weemuu couldn't read the house rules right now. Try again."])];
  const close = button({ label: "Close", variant: "quiet" }) as HTMLButtonElement;
  const d = h("dialog", "wm-rules", [title, h("p", "t13", ["The same rules Weemuus are given, read only. You can't change them here."]), ...body, h("div", "wm-acts", [close])]);
  d.setAttribute("aria-labelledby", title.id);
  close.addEventListener("click", () => d.close());
  d.addEventListener("click", (e) => e.target === d && d.close());
  d.addEventListener("close", () => {
    d.remove();
    from.focus();
  });
  document.body.append(d);
  d.showModal();
  backCloses(d);
  close.focus();
}

/** The model chips (profile-cut): what its tasks run on, switched by the owner, logged, with Undo. */
function modelPart(m: Member, models: ModelRef[], onChange: (model: ModelRef) => void): HTMLElement {
  let current = m.model ?? null;
  const chips = h("div", "wm-models");
  chips.setAttribute("role", "group");
  chips.setAttribute("aria-label", `The model ${m.name}'s tasks run on`);
  const draw = () =>
    chips.replaceChildren(
      ...models.map((x) => {
        const b = h("button", "wm-seg wm-seg--sm", [x.name]);
        b.type = "button";
        b.setAttribute("aria-pressed", String(current?.id === x.id));
        b.addEventListener("click", () => {
          if (current?.id === x.id) return;
          void put(x, current);
        });
        return b;
      }),
    );
  const put = async (to: ModelRef, undo: ModelRef | null) => {
    const r = await patch(m.id, { model: to.id });
    if (!r.page?.member.model) return toast(r.message ?? (r.status === 401 ? "You're signed out. Sign in again." : `Weemuu couldn't switch ${m.name}'s model. Try again.`));
    current = r.page.member.model;
    draw();
    onChange(current);
    toast(`${m.name}'s next tasks run on ${current.name}. It's logged.`, undo ? () => void put(undo, null) : undefined);
  };
  draw();
  const note = h("p", "t13", [current ? "Its tasks run on this model. Its chats don't change." : "No model is set for it. Pick one for its tasks."]);
  return h("div", "wm-kv__val", [chips, note]);
}

/** Tools (profile-cut): the model, its tools, what it spent this month (no cap: ),
 *  and the house rules behind one link. */
/** Voice: how it sounds in chat (voice-picker.ts); a pick plays its name and is saved at once. */
function voicePart(m: Member, page: AgentPage): HTMLElement {
  const status = h("p", "wm-saved t13");
  status.setAttribute("role", "status");
  const picker = voicePicker({
    name: m.name,
    way: m.way ?? null,
    id: m.id,
    voice: page.voice,
    inRow: true,
    onPick: (voice) => {
      status.textContent = "Saving…";
      void patch(m.id, { voice }).then(({ status: st, message }) => {
        if (st !== 200) return void (status.textContent = failedWords(st, message, "the voice"));
        setVoice(m.id, voice);
        status.textContent = `${m.name} sounds like this in chat now.`;
      });
    },
  });
  return h("div", "wm-voice", [h("p", "t13", [`How ${m.name} babbles replies when sound is on in a chat. Each plays ${m.name}'s name.`]), picker.el, status]);
}

function toolsPart(m: Member, page: AgentPage, onModel: (model: ModelRef) => void): HTMLElement {
  const month = page.member.month;
  const link = (text: string, href: string) => {
    const a = h("a", "wm-link", [text]);
    a.href = href;
    return a;
  };
  const tools = link(`${m.name}'s tools`, "/tools.html");
  const row = (label: string, ...value: (Node | string)[]) => [h("dt", "t15", [label]), h("dd", "", value)];
  // What its runs cost this month (SUM(run.cost_usd) on the server), read only.
  const spent: (Node | string)[] = [h("b", "t17 mono", [spentText(month)])];
  // Its programs (kits): read from Tools' Programs; an answer it can't read leaves the row out.
  const programs = h("dd", "", ["…"]);
  const programsRow = [h("dt", "t15", ["Programs"]), programs];
  void getJson("/api/kits").then((r) => {
    const v = r.status === 200 ? programsValue(r.body, m.id) : null;
    if (v === null) for (const n of programsRow) n.remove();
    else programs.textContent = v;
  });
  const kv = h("dl", "wm-kv", [
    ...row("Model", modelPart(m, page.models, onModel)),
    ...programsRow,
    ...row("Tools", tools),
    ...row("Spent this month", ...spent),
  ]);
  const rules = h("button", "wm-inline-link", ["house rules"]);
  rules.type = "button";
  rules.setAttribute("aria-haspopup", "dialog");
  rules.addEventListener("click", () => void openHouseRules(rules));
  const part = section("Tools", kv, h("p", "t13 wm-rules-line", [`${m.name} follows the `, rules, ", which you can read but not change."]));
  part.classList.add("wm-part--flat");
  return part;
}

/** The rows open now, kept across the page's redraws. */
const openRows = new Set<string>();

/**
 * One quiet row that opens in place (H3, the design's Weemuu boards): its name, a few words, a
 * chevron. One tap deeper is the part itself; the row's words follow what is saved there.
 */
function fold(id: string, title: string, value: string | null, panel: () => Node[]): { el: HTMLElement; set(value: string | null): void } {
  const v = h("span", "wm-row__value", value ? [value] : []);
  const chev = lineIcon(LINE_ICONS.chev, 16);
  chev.classList.add("wm-row__chev");
  const b = h("button", "wm-row", [h("span", "wm-row__name", [title]), v, chev]) as HTMLButtonElement;
  b.type = "button";
  b.id = `wm-row-${id}`;
  b.dataset.row = id;
  b.setAttribute("aria-expanded", "false");
  b.setAttribute("aria-controls", `wm-fold-${id}`);
  const box = h("div", "wm-fold");
  box.id = `wm-fold-${id}`;
  box.hidden = true;
  let built = false;
  const set = (open: boolean) => {
    if (open && !built) {
      box.replaceChildren(...panel());
      built = true;
    }
    box.hidden = !open;
    b.setAttribute("aria-expanded", String(open));
    if (open) openRows.add(id);
    else openRows.delete(id);
  };
  b.addEventListener("click", () => set(box.hidden === true));
  // A redraw (a note added, a face saved) keeps the rows the owner had open.
  if (openRows.has(id)) set(true);
  return { el: h("li", "wm-rows__item", [b, box]), set: (x) => (v.textContent = x ?? "") };
}

/** The numbers panel: one sentence counting from the four weeks before, four bars, more numbers, where it acts. */
function numbersPart(m: Member, n: AgentNumbers): Node[] {
  const w = agentWords(n);
  const last = n.periods[3]!.value;
  const before = n.periods[2]!.value;
  const parts: Node[] = [h("div", "cx-say wm-nums__say", [countedHeading("h2", "wm-nums__h", w.h1, n.measure === "options" || n.measure === "days" ? last : null, before), h("p", "cx-sub", [w.sub])])];
  if (w.heights.length) parts.push(barChart(w.heights, { aria: w.aria, cls: "wm-nums__bars" }));
  parts.push(h("ul", "cu-list wm-nums__more", w.more.map((x) => h("li", "", [x]))));
  const where = h("a", "cx-row", [h("span", "cx-row__name", [`Where ${m.name} acts`]), h("span", "cx-row__value", ["Culture"]), lineIcon(["M9 6l6 6-6 6"], 16)]);
  where.href = "/company.html#culture";
  parts.push(where);
  return [h("div", "wm-nums", parts)];
}

function show(m: Member, page: AgentPage, nums: AgentNumbers | null = null): void {
  const own: Hand | null = page.hand;
  const ownFace: SavedFace | null = page.face;
  const ways = page.ways ?? [];
  // The tab's name is the Weemuu's, so a back link from their chat says "‹ Formi".
  document.title = `${m.name} · Weemuu`;
  nav.setTitle(m.name, { text: "Team", href: "/team.html" });
  const s = statusLine(m);
  const big = matchMedia("(min-width: 900px)").matches ? 176 : 144;
  const heroFace = face({ name: m.name, role: m.role, id: m.id, way: m.way ?? null, size: big, decorative: true, state: m.paused ? "asleep" : m.status === "working" ? "think" : m.status === "waiting" ? "needs" : "idle", ...(ownFace ? { colour: ownFace.colour, look: { ears: ownFace.ears } } : {}) });
  // What it does now, by the same mapping as Work's floor (alive-view.ts): reading, writing, tests, stopped…
  if (!m.paused)
    void floorNow().then((f) => {
      const v = f?.get(m.id);
      if (v && v.state !== "free" && heroFace.isConnected) heroFace.setState(v.face);
    });
  const editor = facePart(m, ownFace, heroFace, () => void load());
  const word = h("span", `wm-status wm-status--${s.tone}`, [s.word]);
  const doing = h("span", "", [s.doing]);
  const role = h("p", "wm-hero__role", [heroLine(m, ways)]);
  const talk = button({ label: `Talk to ${m.name}`, href: `/chat.html?agent=${encodeURIComponent(m.id)}` });
  const hero = h("section", "wm-hero", [editor.button, h("h1", "wm-hero__name", [m.name]), role, h("p", "wm-now", [word, doing]), talk]);
  hero.setAttribute("aria-label", m.name);
  applyHand(main, own ?? castHand({ name: m.name, role: m.role, id: m.id }));
  // Each Now answer redraws the hero's status, so the two never disagree.
  const now = nowPanel(m.id, m.name, {
    onView: (v) => {
      const next = statusLine(withNow(m, v));
      word.className = `wm-status wm-status--${next.tone}`;
      word.textContent = next.word;
      doing.textContent = next.doing;
    },
  });
  now.setVisible(true);
  const work = h("a", "wm-link", [`All of ${m.name}'s work`]);
  work.href = `/work.html?agent=${encodeURIComponent(m.id)}`;
  // The folded rows: About, How they think, Mode, Skills, What they always know, Now, Model and tools.
  const rows: { el: HTMLElement; set(v: string | null): void }[] = [];
  const about = fold("about", "About", aboutValue(page.personality), () => [
    textPart(m, { field: "personality", title: "Personality", text: page.personality, empty: "No personality yet.", max: 4000, saved: `${m.name}'s personality is saved. ${m.name} works this way from the next task.` }),
    textPart(m, { field: "values", title: "Values", text: page.values, empty: `Nothing yet. What ${m.name} should hold to goes into every run, next to its personality.`, max: 2000, saved: `${m.name}'s values are saved. They go into its next run.` }),
    handPart(m, own),
    notesPart(m, page.notes, () => void load()),
  ]);
  let how: ReturnType<typeof howPart> | null = null;
  const howOf = () =>
    (how ??= howPart(m, page, {
      way: (name) => {
        thinks?.set(name ?? "None");
        const id = ways.find((x) => x.name === name)?.id ?? null;
        role.textContent = heroLine({ ...m, way: id }, ways);
        // The face moves the new way at once, and so does every face of it drawn after.
        const way = isWay(id) ? id : null;
        heroFace.setWay(way);
        setFaceWay(m.id, way);
      },
      mode: (label) => mode.set(label),
      skills: (list) => skills.set(skillsValue(list)),
    }));
  const wayName = ways.find((x) => x.id === m.way)?.name ?? "None";
  const thinks = ways.length ? fold("way", `How ${m.name} thinks`, wayName, () => [howOf().way!]) : null;
  const mode = fold("mode", "Mode", modeLabel(page.member.mode), () => [howOf().mode]);
  const skills = fold("skills", "Skills", skillsValue(page.skills), () => [howOf().skills]);
  const knows = fold("knows", `What ${m.name} always knows`, "5 things", () => {
    const box = h("div", "wm-knows", [h("p", "t13", ["Reading…"])]);
    void Promise.all([readKnows(m.id), notesCard({ id: m.id, name: m.name })]).then(([k, notes]) =>
      box.replaceChildren(k ? knowsCard(k, { headingId: "wm-knows", level: "h2", titleShown: false }) : h("p", "wm-alert", ["Weemuu couldn't read this right now. Try again."]), ...(notes ? [notes] : [])),
    );
    return [box];
  });
  const lately = fold("now", "Now and lately", null, () => [now.el, work]);
  const tools = fold("tools", "Model and tools", m.model?.name ?? null, () => [toolsPart(m, page, (model) => tools.set(model.name))]);
  const voiceRow = fold("voice", "Voice", null, () => [voicePart(m, page)]);
  // Keeps (docs/plans/keepers.md): the design systems and codebases it keeps, and Give <name> ….
  let kept: Kept[] = page.keeps ?? [];
  const keepsRow = page.keeps ? fold("keeps", "Keeps", keepsValue(kept), () => [givePart(m, kept, (next) => ((kept = next), keepsRow?.set(keepsValue(next))))]) : null;
  rows.push(about, ...(thinks ? [thinks] : []), voiceRow, mode, skills, ...(keepsRow ? [keepsRow] : []), knows, lately, tools);
  // <name>'s numbers (C3; the canvas board SNumbers): its way's own number over four 4-week periods,
  // one tap deeper; only the owner gets them (GET /api/company/weemuus/:id), so a member sees no row.
  const numbers = nums ? fold("numbers", `${m.name}'s numbers`, agentWords(nums).value, () => numbersPart(m, nums)) : null;
  const list = h("ul", "wm-rows", [...rows.map((r) => r.el), ...(numbers ? [numbers.el] : [])]);
  list.setAttribute("aria-label", `About ${m.name}`);
  const loaded = h("p", "crew-sr", [`${m.name}'s page loaded.`]);
  loaded.setAttribute("role", "status");
  main.replaceChildren(h("div", "page-col wm", [h("div", "wm-side", [hero, editor.sheet]), h("div", "wm-main", [list, letGoPart(m, page.keeps)]), loaded]));
}

function failed(text: string, signIn = false): void {
  const p = h("p", "wm-alert", [text]);
  p.setAttribute("role", "alert");
  main.replaceChildren(
    h("div", "page-col wm", [h("h1", "t28", ["A Weemuu"]), p, h("div", "wm-acts", [signIn ? button({ label: "Sign in", href: signInHref(location) }) : button({ label: "Back to Team", variant: "quiet", href: "/team.html" })])]),
  );
}

async function load(): Promise<void> {
  if (!id) return failed("This page needs a Weemuu. Open one from Team.");
  // nav.ready: the saved faces, before any face is drawn (H3).
  // The waiting count comes with the nav's shell (GET /api/shell), so no ask list is read here.
  const [agent, nowRes, numbersRes] = await Promise.all([
    getJson(`/api/agents/${encodeURIComponent(id)}`),
    getJson(`/api/agents/${encodeURIComponent(id)}/now`),
    getJson(`/api/company/weemuus/${encodeURIComponent(id)}`),
    nav.ready().catch(() => undefined),
  ]);
  if (agent.status !== 200 || !isAgentPage(agent.body)) {
    const e = pageError(agent.status) ?? teamError(agent.status === 200 ? 502 : agent.status);
    return failed(e.text, e.signIn);
  }
  const found = agent.body.member;
  // The hero starts from the same Now answer as Now and lately.
  const m = nowRes.status === 200 && isNowView(nowRes.body) ? withNow(found, nowRes.body) : found;
  show(m, agent.body, numbersRes.status === 200 && isAgentNumbers(numbersRes.body) ? numbersRes.body : null);
}

void load();

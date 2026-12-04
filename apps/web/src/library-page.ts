// The design library on the page (docs/plans/design-library.md, section 1: the prototype's
// upper-left artboard), for a brand (library.html?brand=) and for a project (Made of › Design
// library). The head (title, line, keeper line, Download all), the scope on a project, the
// section tabs with counts, then the overview card or a section's grid; a picked card opens the
// 320 px panel. Present (the header's action) leaves only the overview card. Every Weemuu is the
// creature from face(). Items are addressed by id alone (/api/design-items/:id/…); Read the repo
// again and Start from Weemuu's library go to the brand (/api/brands/:id/library/…); Weemuu's own
// library is read only. Every call goes through request(). Text with textContent only.
import "./library.css";
import { actionPill, face, FACE_STATES, lineIcon, type FaceElement, type FaceState } from "@workforce/ui";
import { TEMPLATE_CAST, TEMPLATE_STATES } from "@workforce/shared/template-library";
import { whoKeeps } from "./keeps-picker.ts";
import { keptSaid } from "./keeps-view.ts";
import { creature, creatureName, preview, stateWord } from "./library-preview.ts";
import { playSound } from "./library-sound.ts";
import { trySentence } from "./library-try.ts";
import {
  cardOf,
  changeAsk,
  COLUMNS,
  commentActions,
  commentDoneLine,
  downloadAll,
  emptyOf,
  headOf,
  isItemThread,
  libraryAsk,
  ordered,
  overview,
  panelOf,
  pictureHref as itemPicture,
  projectMark,
  SECTION_NAMES,
  sectionEmpty,
  sectionOf,
  tabs,
  zip,
  zipName,
  type ChipTone,
  type InFlight,
  type ItemThread,
  type LibItem,
  type LibTab,
  type Library,
  type PanelAction,
  type Section,
} from "./library-view.ts";
import { attachNames } from "./names-composer.ts";
import { request } from "./request.ts";
import { askPageHref } from "./queue-view.ts";
import { emptyState, tabRow, toast } from "./shell-parts.ts";
import { taskHref } from "./work-view.ts";
import { h } from "./work-parts.ts";
import { backCloses, select as selectUrl } from "./history.ts";

export interface LibraryState {
  tab: LibTab;
  own: boolean;
  picked: string | null;
  presenting: boolean;
}

export interface LibraryContext {
  /** Draw again after a pick. */
  redraw: () => void;
  /** Read the library again after a change. */
  reload: () => Promise<void>;
  /** Open Ask, prefilled (the shell's Tell). */
  ask: (text: string) => void;
  /** The owner sees "Change" on Who keeps it (docs/plans/keepers.md); a member only reads it. */
  owner?: boolean;
}

/** An unknown value links to its own ask in Needs you, from the asks the library came with. */
function libraryAskHref(lib: Library, itemId: string, label: string): string | null {
  const item = lib.items.find((i) => i.id === itemId);
  const a = item ? libraryAsk(lib.asks, item, label) : null;
  return a ? askPageHref(a.id) : null;
}

/** A refusal's own words, else ours. */
const said = (body: unknown, fallback: string): string => {
  const m = (body as { message?: unknown } | null)?.message;
  return typeof m === "string" && m.trim() ? m.trim() : fallback;
};

// A design has its own address: #item=<id> picks it, by replaceState, so a link to one opens it.
const ITEM_HASH = /^#item=([0-9a-f-]{36})$/;
export const newLibraryState = (): LibraryState => ({ tab: "overview", own: false, picked: ITEM_HASH.exec(location.hash)?.[1] ?? null, presenting: false });
const keepPick = (id: string | null) => selectUrl(`${location.pathname}${location.search}${id ? `#item=${id}` : ""}`);

/** Matches library.css: under this width the panel sits under the cards. */
const STACKED = "(max-width: 899px)";

const pictureHref = (_lib: Library, i: LibItem): string | null => itemPicture(i);
const previewOf = (lib: Library, i: LibItem, big = false) => preview(lib, i, { big, picture: pictureHref(lib, i) });

async function copy(text: string, what?: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(`Copied ${what ?? (text.length > 40 ? `${text.slice(0, 39)}…` : text)}`);
  } catch {
    toast("Couldn't copy here. Select the text and copy it instead.");
  }
}

function save(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = h("a", "", []);
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Download all: one zip of the library's pictures and a JSON of every item. */
async function downloadZip(lib: Library): Promise<void> {
  const d = downloadAll(lib);
  const files: { name: string; bytes: Uint8Array }[] = [{ name: "library.json", bytes: new TextEncoder().encode(d.json) }];
  const taken = new Set<string>(["library.json"]);
  for (const i of ordered(lib, { tab: "overview", own: false })) {
    const href = pictureHref(lib, i);
    if (!href) continue;
    const r = await fetch(href).catch(() => null);
    if (!r?.ok) continue;
    const type = r.headers.get("content-type") ?? "";
    const ext = type.includes("svg") ? "svg" : type.includes("jpeg") ? "jpg" : type.includes("webp") ? "webp" : type.includes("gif") ? "gif" : "png";
    files.push({ name: zipName(i, taken, ext), bytes: new Uint8Array(await r.arrayBuffer()) });
  }
  const bytes = zip(files);
  save(d.name, new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: "application/zip" }));
  toast(`Saved ${d.name}`);
}

function chip(c: { text: string; tone: ChipTone } | null, cls = ""): HTMLElement[] {
  return c ? [h("span", `lchip lchip--${c.tone}${cls ? ` ${cls}` : ""}`, [c.text])] : [];
}
const dot = () => {
  const d = h("span", "lib-dot");
  d.setAttribute("aria-hidden", "true");
  return d;
};

async function makeReal(lib: Library, i: LibItem, ctx: LibraryContext): Promise<void> {
  if (lib.readOnly) return;
  const res = await request(`/api/design-items/${encodeURIComponent(i.id)}/real`, { method: "POST" });
  const state = (res.body as { state?: unknown } | null)?.state;
  if (res.status === 200 && state === "real") toast(`Approved "${i.title}". Later work is checked against it.`);
  else toast(said(res.body, "Couldn't approve it. Try again in a moment."));
  await ctx.reload();
}

// ---- the head ------------------------------------------------------------------------------

function head(lib: Library, st: LibraryState, ctx: LibraryContext): HTMLElement[] {
  const hd = headOf(lib);
  const kept = h("p", "lib-kept", [face({ name: hd.keeper, id: lib.keeper?.id, size: 16, decorative: true }), h("span", "", [hd.kept])]);
  // The owner reads the repos again, free (plan section 4): the brand's (each of its projects), or a
  // project's own when it has no brand; not Weemuu's own library.
  if (!lib.readOnly && ((lib.synced && lib.brandOf) || (lib.scope === "project" && lib.project))) {
    const again = h("button", "lib-kept__again", ["Read the repo again"]);
    again.type = "button";
    again.addEventListener("click", () => void readAgain(lib, ctx, again));
    kept.append(again);
  }
  // Who keeps this design system (brand.keeper_id): set or change it here, the owner only.
  const who =
    lib.scope === "brand"
      ? [
          h("div", "lib-who", [
            h("h2", "lib-who__h", ["Who keeps it"]),
            whoKeeps({ keeper: lib.keeper ? { id: lib.keeper.id, name: lib.keeper.name } : null, what: `the ${lib.name} design system`, path: `/api/brands/${encodeURIComponent(lib.id)}/keeper`, owner: !!ctx.owner, onSaved: (k) => void ctx.reload().then(() => toast(keptSaid(`the ${lib.name} design system`, k))) }),
          ]),
        ]
      : [];
  const words = h("div", "lib-head__words", [h("h1", "lib-title", [hd.title]), h("p", "lib-line", [hd.line]), kept, ...who]);
  const dl = actionPill({ label: "Download all", kind: "secondary", onClick: () => void downloadZip(lib) });
  dl.classList.add("lib-dl");
  const out: HTMLElement[] = [h("div", "lib-head", [words, dl])];
  if (lib.scope === "project" && lib.brand) out.push(scopeRow(lib, st, ctx));
  const row = tabRow(
    "Library sections",
    tabs(lib, st.own).map((t) => ({ id: t.id, label: t.label, count: t.count })),
    st.tab,
    (id) => {
      st.tab = id;
      st.picked = null;
      keepPick(null);
      ctx.redraw();
      document.querySelector<HTMLElement>(`.lib-tabs [data-tab="${id}"]`)?.focus();
    },
    [],
    true,
    true,
  );
  row.classList.add("lib-tabs");
  out.push(row);
  return out;
}

async function readAgain(lib: Library, ctx: LibraryContext, b: HTMLButtonElement): Promise<void> {
  b.disabled = true;
  b.textContent = "Reading the repo…";
  const path = lib.brandOf ? `/api/brands/${encodeURIComponent(lib.brandOf)}/library/read` : lib.project ? `/api/projects/${encodeURIComponent(lib.project.id)}/library/read` : null;
  if (!path) return;
  const r = await request(path, { method: "POST" });
  const body = r.body as { items?: unknown; skipped?: unknown } | null;
  const skipped = Array.isArray(body?.skipped) ? body.skipped.filter((x): x is string => typeof x === "string") : [];
  if (r.status === 200) toast(`Read the repo: ${typeof body?.items === "number" ? body.items : 0} items.${skipped.length ? ` Not read: ${skipped.join(", ")} (Off, or no copy yet).` : ""}`);
  else toast(said(r.body, "Couldn't read the repo. Try again in a moment."));
  await ctx.reload();
}

function scopeRow(lib: Library, st: LibraryState, ctx: LibraryContext): HTMLElement {
  const mark = projectMark(lib);
  const group = h("div", "lib-scope");
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", "Show");
  const opts: [boolean, string][] = [
    [false, "Everything"],
    [true, `Only ${mark}'s own`],
  ];
  const radios = opts.map(([own, label]) => {
    const b = h("button", "lib-scope__opt", [label]);
    b.type = "button";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(st.own === own));
    b.tabIndex = st.own === own ? 0 : -1;
    b.addEventListener("click", () => {
      st.own = own;
      st.picked = null;
      keepPick(null);
      ctx.redraw();
      document.querySelector<HTMLElement>('.lib-scope [aria-checked="true"]')?.focus();
    });
    return b;
  });
  group.addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    radios[st.own ? 0 : 1]!.click();
  });
  group.append(...radios);
  const legend = h("p", "lib-legend", [
    h("span", "lchip lchip--brand", [`from ${lib.brand!.name}`]),
    h("span", "lib-legend__words", ["inherited, as it is"]),
    h("span", "lchip lchip--own", [`${mark} only`]),
    h("span", "lib-legend__words", ["added here"]),
    h("span", "lchip lchip--over", [`${mark} overrides`]),
    h("span", "lib-legend__words", [`replaces a ${lib.brand!.name} item here`]),
  ]);
  return h("div", "lib-scope-row", [group, legend]);
}

// ---- the overview ------------------------------------------------------------------------------

function inFlightLine(f: InFlight): HTMLElement {
  const a = h("a", "lib-flight", [dot(), h("span", "mono lib-flight__id", [f.label]), h("span", "", [f.title]), h("span", "lib-flight__state", [`· ${f.state}`])]);
  a.href = taskHref(f.id);
  return a;
}

const NO_LOGO = (lib: Library): LibItem => ({ id: "", state: "real", kind: "logo", title: lib.name, about: null, from: "brand", by: null, createdAt: "", updatedAt: "", approvedAt: null, url: null, tasks: [], replaces: null, replacedBy: null, waitingForYou: false, facts: [], versions: [], section: "logo" });

function overviewCard(lib: Library, presenting: boolean): HTMLElement {
  const o = overview(lib);
  const logo = o.logo ? previewOf(lib, o.logo) : preview(lib, NO_LOGO(lib), { picture: null });
  logo.classList.add("lib-ov__logo");
  const card = h("section", "lib-ov", [h("div", "lib-ov__top", [logo, h("div", "lib-ov__words", [h("p", "mono lib-ov__kicker", [o.kicker]), h("h2", "lib-ov__title", [o.title]), h("p", "lib-ov__lead", [o.lead])])])]);
  card.setAttribute("aria-label", "Overview");
  const block = (title: string, ...kids: HTMLElement[]) => h("div", "lib-ov__block", [h("h3", "lib-h3", [title]), ...kids]);
  if (o.palette.length) {
    const sw = o.palette.map((i) => {
      const c = cardOf(lib, i, null);
      const onWhite = /^On white ([0-9.]+:1)/.exec(c.contrast ?? "")?.[1];
      return h("li", "lib-ov__sw", [previewOf(lib, i), h("b", "lib-ov__swname", [i.title]), h("span", "lib-ov__swratio", [onWhite ? `${onWhite} on white` : c.value]), ...chip(c.chip, "lib-ov__chip")]);
    });
    card.append(block("Colour", h("ul", "lib-ov__palette", sw)));
  }
  const pair: HTMLElement[] = [];
  const sample = (i: LibItem, line: string) => h("div", "lib-ov__sample", [previewOf(lib, i), h("span", "lib-ov__cap", [line])]);
  if (o.type.length) pair.push(block("Type", ...o.type.map((i) => sample(i, [i.title, cardOf(lib, i, null).value].filter(Boolean).join(" · ")))));
  if (o.components.length) pair.push(block("Components", ...o.components.map((i) => sample(i, [i.title, cardOf(lib, i, null).chip?.text].filter(Boolean).join(" · ")))));
  if (pair.length) card.append(h("div", "lib-ov__pair", pair));
  card.append(h("dl", "lib-ov__facts", o.facts.map((f) => h("div", "lib-ov__fact", [h("dt", "", [f.k]), h("dd", "", [f.v])]))));
  if (o.usedBy.length) {
    const rows = o.usedBy.map((u) => {
      const a = h("a", "lib-ov__usedrow", [h("b", "", [u.name]), h("span", "lib-ov__usedline", [u.line]), h("span", "lib-ov__open", ["Open ›"])]);
      a.href = `/project.html?id=${encodeURIComponent(u.id)}&view=designs`;
      return h("li", "", [a]);
    });
    card.append(h("div", "lib-ov__block lib-ov__used", [h("h3", "lib-h3", ["Projects that build on it"]), h("ul", "lib-ov__usedlist", rows)]));
  }
  if (o.inFlight.length) card.append(block("Changes in flight", h("ul", "lib-ov__flight", o.inFlight.map((f) => h("li", "", [inFlightLine(f)])))));
  if (presenting) card.classList.add("lib-ov--present");
  return card;
}

// ---- a section ---------------------------------------------------------------------------------

function cardNode(lib: Library, i: LibItem, st: LibraryState, ctx: LibraryContext): HTMLElement {
  const c = cardOf(lib, i, st.picked);
  const pick = h("button", "lib-card__pick", [c.name]);
  pick.type = "button";
  pick.setAttribute("aria-pressed", String(c.picked));
  pick.dataset.item = i.id;
  pick.addEventListener("click", () => {
    st.picked = c.picked ? null : i.id;
    keepPick(st.picked);
    ctx.redraw();
    if (st.picked && matchMedia(STACKED).matches) document.getElementById("lib-panel-title")?.focus();
    else document.querySelector<HTMLElement>(`.lib-card__pick[data-item="${i.id}"]`)?.focus();
  });
  const parts: HTMLElement[] = [previewOf(lib, i), h("span", "lib-card__name", [pick, ...(c.value ? [h("span", "mono lib-card__value", [c.value])] : [])])];
  if (c.note) parts.push(h("span", "lib-card__note", [c.note]));
  if (c.contrast) parts.push(h("span", "lib-card__note", [c.contrast]));
  const marks = [...chip(c.chip), ...(c.inFlight ? [h("span", "lib-card__flight", [dot(), h("span", "mono", [c.inFlight.label]), " in flight"])] : []), ...(c.draft ? [h("span", "lchip lchip--draft", [i.waitingForYou ? "Waiting for your yes" : "Draft"])] : [])];
  if (marks.length) parts.push(h("span", "lib-card__marks", marks));
  if (c.path) parts.push(h("span", "mono lib-card__path", [c.path]));
  return h("li", `lib-card${c.picked ? " is-picked" : ""}`, parts);
}

function grid(lib: Library, tab: Section, st: LibraryState, ctx: LibraryContext): HTMLElement[] {
  const items = ordered(lib, { tab, own: st.own });
  const out: HTMLElement[] = [];
  if (tab === "creatures") out.push(creaturesHero());
  if (!items.length) {
    out.push(h("p", "lib-none", [sectionEmpty(lib, tab, st.own)]));
    if (!(lib.scope === "project" && lib.brand && st.own)) {
      const ask = actionPill({ label: "Ask for a change", kind: "secondary", onClick: () => ctx.ask(changeAsk(lib, tab)) });
      out.push(h("div", "lib-none__ways", [ask]));
    }
    return out;
  }
  const list = h("ul", "lib-grid", items.map((i) => cardNode(lib, i, st, ctx)));
  list.dataset.cols = String(COLUMNS[tab]);
  list.setAttribute("aria-label", SECTION_NAMES[tab]);
  out.push(list);
  return out;
}

/** Weemuu's Creatures: the brand Weemuu live and big, a pick of who, and its states on one face. */
function creaturesHero(): HTMLElement {
  const stage = h("div", "lib-cr__stage");
  const name = h("p", "lib-cr__name", ["Weemuu"]);
  const role = h("p", "lib-cr__role", ["The brand Weemuu"]);
  let who = "weemuu";
  let state: FaceState = "idle";
  let live: FaceElement = creature(who, 200, state, false);
  stage.append(live);
  const redraw = () => {
    live = creature(who, 200, state, false);
    stage.replaceChildren(live);
    name.textContent = creatureName(who);
    role.textContent = who === "weemuu" ? "The brand Weemuu" : (TEMPLATE_CAST.find((c) => c.id === who)?.role ?? "");
  };
  const chips = <T extends string>(legend: string, list: { id: T; label: string; swatch?: string }[], cur: () => T, set: (v: T) => void) => {
    const buttons = list.map((x) => {
      const b = h("button", "lib-cr__chip", [...(x.swatch ? [h("span", "lib-cr__sw")] : []), x.label]);
      if (x.swatch) (b.firstChild as HTMLElement).style.background = x.swatch;
      b.type = "button";
      b.setAttribute("aria-pressed", String(cur() === x.id));
      b.addEventListener("click", () => {
        set(x.id);
        for (const o of buttons) o.setAttribute("aria-pressed", String(o === b));
      });
      return b;
    });
    return h("fieldset", "lib-cr__set", [h("legend", "lib-h3", [legend]), h("div", "lib-cr__chips", buttons)]);
  };
  const whoSet = chips(
    "Weemuu",
    [{ id: "weemuu", label: "Weemuu", swatch: "#FFD60A" }, ...TEMPLATE_CAST.map((c) => ({ id: c.id as string, label: c.name, swatch: c.colour }))],
    () => who,
    (v) => {
      who = v;
      redraw();
    },
  );
  const states = TEMPLATE_STATES.filter((s) => (FACE_STATES as readonly string[]).includes(s)) as FaceState[];
  const stateSet = chips(
    "State",
    states.map((s) => ({ id: s, label: stateWord(s) })),
    () => state,
    (v) => {
      state = v;
      live.setState(v);
    },
  );
  const hint = h("p", "lib-cr__hint", ["Move the pointer and it looks at it; tap to poke. With reduced motion each state is a still pose."]);
  const sec = h("section", "lib-cr", [h("div", "lib-cr__hero", [stage, name, role]), h("div", "lib-cr__controls", [whoSet, stateSet, hint])]);
  sec.setAttribute("aria-label", "The brand Weemuu, live");
  return sec;
}

// ---- the panel ---------------------------------------------------------------------------------

function actionNode(a: PanelAction): HTMLElement {
  if (a.play) {
    const what = a.play;
    return actionPill({ label: a.label, kind: "primary", onClick: () => void playSound(what) });
  }
  if (a.href && a.download) {
    const l = h("a", "pill pill--secondary", [a.label]);
    l.href = a.href;
    l.download = a.download.name;
    return l;
  }
  if (a.href) {
    const l = actionPill({ label: a.label, kind: "secondary", href: a.href });
    if (/^https:/.test(a.href)) Object.assign(l, { target: "_blank", rel: "noopener noreferrer" });
    return l;
  }
  return actionPill({ label: a.label, kind: a.primary ? "primary" : "secondary", onClick: () => void (a.copy ? copy(a.copy, a.label === "Copy the import" ? "the import" : undefined) : undefined) });
}

function panel(lib: Library, i: LibItem, st: LibraryState, ctx: LibraryContext): HTMLElement {
  const p = panelOf(lib, i, { pictureHref: pictureHref(lib, i), askHref: (itemId, label) => libraryAskHref(lib, itemId, label) });
  const aside = h("aside", "lib-panel");
  aside.setAttribute("aria-labelledby", "lib-panel-title");
  const title = h("h2", "lib-panel__title", [p.name]);
  title.id = "lib-panel-title";
  title.tabIndex = -1;
  const close = h("button", "ib lib-panel__close", [lineIcon(["M6 6l12 12M18 6 6 18"], 16)]);
  close.type = "button";
  close.setAttribute("aria-label", `Close ${p.name}`);
  close.addEventListener("click", () => {
    st.picked = null;
    keepPick(null);
    ctx.redraw();
    document.querySelector<HTMLElement>(`.lib-card__pick[data-item="${i.id}"]`)?.focus();
  });
  const big = previewOf(lib, i, true);
  const pic = big.querySelector("img");
  let shown: HTMLElement = big;
  if (pic && pictureHref(lib, i)) {
    // The picture opens full size, in the page; Esc, the × or Back closes it.
    const open = h("button", "lib-full__open", [big]);
    open.type = "button";
    open.setAttribute("aria-label", `${p.name}, full size`);
    open.addEventListener("click", () => fullSize(pic.src, p.name, open));
    shown = open;
  }
  const parts: HTMLElement[] = [h("div", "lib-panel__head", [title, close]), shown, ...chip(p.chip, "lib-panel__chip")];
  if (p.why) parts.push(h("p", "lib-panel__why", [p.why]));
  const row = (label: string, ...kids: HTMLElement[]) => h("div", "lib-panel__row", [h("span", "lib-panel__label", [label]), ...kids]);
  parts.push(row("Value", h("span", "mono lib-panel__value", [p.value]), ...(p.contrast ? [h("span", "lib-panel__note", [p.contrast])] : []), ...(p.states ? [h("span", "lib-panel__note", [`States: ${p.states}`])] : [])));
  if (p.path) {
    const cp = actionPill({ label: "Copy path", kind: "ghost", onClick: () => void copy(p.path!, "the path") });
    cp.classList.add("lib-panel__copy");
    parts.push(row("Where it lives", h("span", "mono lib-panel__path", [p.path]), cp));
  }
  for (const m of p.more) parts.push(row(m.label, m.href ? Object.assign(h("a", "", [m.value]), { href: m.href }) : h("span", "", [m.value])));
  parts.push(row("Who keeps it", h("span", "lib-panel__keeper", [face({ name: p.keeper, id: lib.keeper?.id, size: 24, decorative: true }), `${p.keeper}, after each merge that touches it`])));
  const record: HTMLElement[] = [];
  if (p.inFlight) {
    const open = actionPill({ label: `Open ${p.inFlight.label === "A change" ? "it" : p.inFlight.label}`, kind: "secondary", href: taskHref(p.inFlight.id) });
    record.push(h("div", "lib-panel__rec", [h("span", "lib-panel__recline", [dot(), h("span", "mono", [p.inFlight.label]), h("span", "", [p.inFlight.title])]), h("span", "lib-panel__note", [p.inFlight.state]), open]));
  } else {
    record.push(h("span", "", ["No change in flight."]), actionPill({ label: "Ask for a change", kind: "secondary", onClick: () => ctx.ask(p.ask) }));
  }
  // Decision 1: Approve stays, inside Record, for a draft.
  if (p.draftNote) record.push(h("span", "lib-panel__note", [p.draftNote]));
  if (p.approve) record.push(actionPill({ label: "Approve", kind: "secondary", onClick: () => void makeReal(lib, i, ctx) }));
  parts.push(row("Record", ...record));
  if (p.actions.length) parts.push(h("div", "lib-panel__acts", p.actions.map(actionNode)));
  // How a reply is said: try one, as the Sound design does.
  if (i.preview?.tryIt === true) parts.push(trySentence());
  // Weemuu's own library takes no comments: nothing in it changes.
  if (!lib.readOnly) parts.push(commentsBlock(i));
  aside.append(...parts);
  return aside;
}

/** A picture full size, over the page. */
function fullSize(src: string, title: string, from: HTMLElement): void {
  const img = h("img", "lib-full__img") as HTMLImageElement;
  img.src = src;
  img.alt = title;
  const close = h("button", "ib lib-full__close", [lineIcon(["M6 6l12 12M18 6 6 18"], 16)]);
  close.type = "button";
  close.setAttribute("aria-label", "Close the picture");
  const d = h("dialog", "lib-full", [img, close]) as HTMLDialogElement;
  d.setAttribute("aria-label", `${title}, full size`);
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

/** The comments under an item (decision 1): folded, and shown only when there are some. */
function commentsBlock(i: LibItem): HTMLElement {
  const base = `/api/design-items/${encodeURIComponent(i.id)}/comments`;
  const list = h("ol", "lib-comments__list");
  const summary = h("summary", "lib-comments__sum", ["Comments"]);
  const sec = h("details", "lib-comments", [summary, list]);
  sec.hidden = true;
  const box = h("textarea", "lib-comments__box") as HTMLTextAreaElement;
  box.rows = 2;
  box.maxLength = 2000;
  box.placeholder = "Comment, or @ a Weemuu to have a look";
  box.setAttribute("aria-label", `Comment on ${i.title}`);
  const wrap = h("div", "lib-comments__write", [box]);
  const names = attachNames(box, { host: null, who: false });
  wrap.prepend(names.above);
  const send = actionPill({ label: "Comment", onClick: () => void post() });
  sec.append(wrap, send);
  let thread: ItemThread | null = null;
  const draw = () => {
    if (!thread) return;
    const t = thread;
    sec.hidden = t.comments.length === 0;
    summary.textContent = `Comments · ${t.comments.length}`;
    list.replaceChildren(
      ...t.comments.map((c) => {
        const acts = commentActions(t, c).map((a) => {
          const b = h("button", "tlink", [a.label]);
          b.type = "button";
          b.addEventListener("click", () => void act(c.id, a.action, b));
          return b;
        });
        const line = commentDoneLine(c.done);
        return h("li", "lib-comment", [h("p", "lib-comment__body", [c.body]), h("p", "lib-panel__note", [new Date(c.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }), ...(line ? [` · ${line}`] : [])]), ...(acts.length ? [h("div", "lib-comment__acts", acts)] : [])]);
      }),
    );
  };
  const load = async () => {
    const r = await request(base);
    if (r.status === 200 && isItemThread(r.body)) {
      thread = r.body;
      draw();
    }
  };
  const post = async () => {
    const p = names.payload();
    if (!p.text) return box.focus();
    const mentions = [...new Set(p.names.map((n) => n.id).filter((id) => id.startsWith("weemuu:")).map((id) => id.slice(7)))];
    const r = await request(base, { method: "POST", body: { body: p.text, mentions } });
    const b = r.body as { done?: { told?: string[] } } | null;
    if (r.status !== 201 && r.status !== 200) return toast(said(r.body, "Couldn't save the comment. Try again in a moment."));
    box.value = "";
    names.reset();
    toast(b?.done?.told?.length ? `Commented. ${b.done.told.join(" and ")} got it in chat.` : "Commented.");
    await load();
  };
  const act = async (id: string, action: "send_back" | "task", btn: HTMLButtonElement) => {
    btn.disabled = true;
    const r = await request(`/api/comments/${encodeURIComponent(id)}/${action === "send_back" ? "send-back" : "task"}`, { method: "POST" });
    btn.disabled = false;
    if (r.status !== 200 && r.status !== 201) return toast(said(r.body, "Couldn't do that. Try again in a moment."));
    toast(action === "send_back" ? "Sent back with your comment." : `Sent to ${thread?.lead?.name ?? "the Tech Lead"} to make it a task.`);
    await load();
  };
  void load();
  return sec;
}

// ---- empty -------------------------------------------------------------------------------------

async function copyTemplate(lib: Library, ctx: LibraryContext): Promise<void> {
  if (!lib.brandOf || lib.readOnly) return;
  const r = await request(`/api/brands/${encodeURIComponent(lib.brandOf)}/library/copy-template`, { method: "POST" });
  const copied = (r.body as { copied?: unknown } | null)?.copied;
  if (r.status === 200) toast(`Copied Weemuu's library: ${typeof copied === "number" ? copied : 0} items, now ${lib.brand?.name ?? lib.name}'s own.`);
  else toast(said(r.body, "Couldn't copy Weemuu's library. Try again in a moment."));
  await ctx.reload();
}

function emptyNode(lib: Library, ctx: LibraryContext): HTMLElement | null {
  const e = emptyOf(lib);
  if (!e) return null;
  const node = emptyState({
    state: "idle",
    title: e.title,
    body: e.body,
    primary: e.primaryHref ? { label: e.primary, href: e.primaryHref } : { label: e.primary, run: () => ctx.ask(e.ask) },
    secondary: e.secondary.href ? { label: e.secondary.label, href: e.secondary.href } : { label: e.secondary.label, run: () => void copyTemplate(lib, ctx) },
    keys: ["C"],
  });
  node.classList.add("lib-empty");
  return node;
}

/** Whether the page shows its library (and so the header's Present), or the empty slide. */
export const hasLibrary = (lib: Library): boolean => emptyOf(lib) === null;

/** The header's one action: Present, or Done presenting. */
export function presentButton(st: LibraryState, ctx: LibraryContext): HTMLElement {
  const b = actionPill({
    label: st.presenting ? "Done presenting" : "Present",
    kind: "ghost",
    onClick: () => {
      st.presenting = !st.presenting;
      st.tab = "overview";
      st.picked = null;
      keepPick(null);
      ctx.redraw();
      document.querySelector<HTMLElement>(".lib-present-btn")?.focus();
    },
  });
  b.classList.add("lib-present-btn");
  return b;
}

/** Everything under the page's header row. */
export function libraryNodes(lib: Library, st: LibraryState, ctx: LibraryContext): Node[] {
  const empty = emptyNode(lib, ctx);
  if (empty) {
    st.presenting = false;
    // The page's one h1 says whose library it is; the empty slide's title says what's missing.
    return [h("div", "lib lib--empty", [h("h1", "sr-only", [headOf(lib).title]), empty])];
  }
  // A design picked by its address opens in its own section.
  const fromAddress = st.picked && st.tab === "overview" ? lib.items.find((x) => x.id === st.picked) : null;
  if (fromAddress) st.tab = sectionOf(fromAddress);
  if (lib.scope !== "project" || !lib.brand) st.own = false;
  if (!tabs(lib, st.own).some((t) => t.id === st.tab)) st.tab = "overview";
  const col = h("div", "lib-col");
  if (!st.presenting) col.append(...head(lib, st, ctx));
  else col.append(h("h1", "sr-only", [headOf(lib).title]));
  let picked: LibItem | null = null;
  if (st.tab === "overview" || st.presenting) col.append(overviewCard(lib, st.presenting));
  else {
    col.append(...grid(lib, st.tab, st, ctx));
    picked = ordered(lib, { tab: st.tab, own: st.own }).find((i) => i.id === st.picked) ?? null;
    if (st.picked && !picked) {
      st.picked = null;
      keepPick(null);
    }
  }
  return [h("div", `lib${st.presenting ? " lib--present" : ""}${picked ? " lib--picked" : ""}`, [h("div", "lib-main", [col]), ...(picked ? [panel(lib, picked, st, ctx)] : [])])];
}

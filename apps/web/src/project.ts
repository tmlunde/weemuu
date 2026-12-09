// A project's space, one view at a time (plan, "Project spaces"). Designs: the keeper's
// shelf of real ones, in progress and retired, and the selected item's panel. Architecture:
// what the repo says runs where, read by Crew itself, and what each part connects to: arrows
// on a wide screen, chips in the part's card everywhere. Data & models: what feeds what, and
// how fresh it is. Looking costs nothing; the one action, reading the repo again, wakes no
// agent. Architecture ends with "Where it runs" (#runs, which was map.html). The header holds the
// project's access level (Off, Read, Work, Ship). Reads GET /api/projects/:id/made-of?view=, scans
// with POST /api/projects/:id/scan, sets the level with PUT /api/projects/:id/access, all through
// request(). Agent and repo text goes in with textContent only.
import { howChecked } from "./checks-picker.ts";
import { hostingRow, loadHosting } from "./hosting-picker.ts";
import { boardCard } from "./board-card.ts";
import { isBoard, type Board, type BoardCard } from "./board-view.ts";
import "@workforce/ui/styles.css";
import "./base.css";
import "./setup-steps.css";
import "./first-run.css";
import "./setup-done.css";
import "./projects-list.css";
import "./project-views.css";
import "./architecture.css";
import "./data-models.css";
import "./projects-wide.css";
import "./connections.css";
import "./servers.css";
import { orderPlaces } from "./arch-links-view.ts";
import { actionPill, avatar, button } from "@workforce/ui";
import { checkedText, FIRST_VIEWS, isViewDetail, kindName, viewError, viewName, viewParams, viewTabs, type ViewDetail, type ViewItem } from "./projects-view.ts";
import { fromProject, sectionOf, type LibItem } from "./library-view.ts";
import { hasLibrary, libraryNodes, newLibraryState, presentButton, type LibraryState } from "./library-page.ts";
import { chatHref } from "./chats-view.ts";
import { fact, isScanResult, itemDiffers, itemTitle, pipeRows, places, ROLES, scanError, scanText, sourcesText, statusFor } from "./spaces-views.ts";
import { failure, flag, h, loaded } from "./spaces-parts.ts";
import { request } from "./request.ts";
import { toast } from "./shell-parts.ts";
import { accessError, isAccessState, LEVEL_NAMES, LEVEL_WORDS, LEVELS, lowerQuestion, lowers, type Level } from "./access-view.ts";
import { nextStep, type NextStep } from "./madeof-view.ts";
import { linkServersHref, mapByServer, mapHeadline, partWords, RUNS_EMPTY, RUNS_NOTE, runsChecked, type MapPart, type Runs } from "./map-view.ts";
import { mountNav } from "./nav.ts";
import { arrows, chipGroups, firstPart, lit, NO_LINKS, stubs } from "./arch-links-view.ts";
import { drawArrows } from "./arch-links.ts";
import { whoKeeps } from "./keeps-picker.ts";
import { keptSaid } from "./keeps-view.ts";
import { current, explainer, fallbackWords, fieldOpen, MAX_NOTE, noteError, servicesLine, whereLine, whereWhy } from "./arch-note-view.ts";

const nav = mountNav("projects");
const main = document.getElementById("project")!;
const { id, view: askedRaw } = viewParams(location.search);
/** Made of › Boards (docs/plans/boards.md §6): the header of the project's first view, then its boards. */
const boardsMode = askedRaw === "boards";
const asked = boardsMode ? null : askedRaw;
/** The view on screen: the one the address names, else the first of FIRST_VIEWS the project has. */
let view: string = asked ?? FIRST_VIEWS[0];
/** The project's boards, once read (Boards tab). */
let boardList: BoardCard[] | null = null;
let boardWho: Map<string, string> = new Map();

let detail: ViewDetail | null = null;
let picked: string | null = null;
/** The design library's section, filter and pick (Made of › Design library). */
const lib: LibraryState = newLibraryState();
/** Said after reading the repo again: what it found, or what went wrong. */
let notice: { text: string; alert: boolean } | null = null;
let scanning = false;
/** What was said after a change of access level, and whether one is being saved. */
let accessSaid: { text: string; alert: boolean } | null = null;
let accessBusy = false;
/** The owner changes who keeps a codebase here; a member only reads it. */
let isOwner = false;
/** Tell <keeper> how it runs: the field is open, what's typed in it, a save under way, what a failed save said. */
let noteEditing = false;
let noteDraft: string | null = null;
let noteBusy = false;
let noteSaid: string | null = null;
let notePoll: ReturnType<typeof setTimeout> | null = null;

/** Only where the page can't say which project it is: the way to All projects. */
function back(): HTMLAnchorElement {
  const a = h("a", "spaces-back", ["‹ All projects"]);
  a.href = "/";
  return a;
}

function header(d: ViewDetail): HTMLElement {
  const tabs = h(
    "ul",
    "spaces-tabs",
    viewTabs(d, boardsMode).map((t) => {
      const a = h("a", "spaces-tab", [t.label]);
      a.href = t.href;
      if (t.current) a.setAttribute("aria-current", "page");
      return h("li", "", [a]);
    }),
  );
  const views = h("nav", "spaces-tabs-nav", [tabs]);
  views.setAttribute("aria-label", "Views of this project");
  const access = d.access ? [accessButton(d, d.access)] : [];
  const said = h("p", accessSaid?.alert ? "setup__alert" : "setup__muted spaces-access__said", accessSaid ? [accessSaid.text] : []);
  said.setAttribute("role", accessSaid?.alert ? "alert" : "status");
  // Made of › Design library: the tabs and Access only; the library has its own head (the artboard).
  if (d.kind === "designs") return h("div", "spaces-head spaces-head--tabs", [h("div", "spaces-head__tabsrow", [views, ...access]), said]);
  const title = h("h1", "t28", [`What ${d.project.name} is made of`]);
  const checked = checkedText(d.checkedAt, d.refreshing);
  const meta = d.keeper
    ? h("p", "spaces-meta", [avatar({ name: d.keeper.name, id: d.keeper.id, decorative: true }), h("span", "", [h("strong", "", [d.keeper.name]), ` keeps this view. ${checked}`])])
    : h("p", "spaces-meta", [`No one keeps this view yet. ${checked}`]);
  const top = h("div", "spaces-head__title", [...(d.project.brand ? [h("p", "setup__muted", [`${d.project.brand.name} brand`])] : []), title, meta]);
  return h("div", "spaces-head", [h("div", "spaces-head__row", [top, ...access]), views, said]);
}

/** The project's access level in the header: "Access Ship", which opens the levels for the owner. */
function accessButton(d: ViewDetail, level: Level): HTMLElement {
  const words: Node[] = [h("span", "spaces-access-btn__label", ["Access"]), document.createTextNode(" "), h("b", "", [accessBusy ? "Saving…" : LEVEL_NAMES[level]])];
  if (!isOwner) return h("p", "spaces-access-btn spaces-access-btn--still", words);
  const chev = h("span", "spaces-access-btn__chev", ["▾"]);
  chev.setAttribute("aria-hidden", "true");
  const b = h("button", "spaces-access-btn", [...words, chev]) as HTMLButtonElement;
  b.type = "button";
  b.id = "access-open";
  b.setAttribute("aria-haspopup", "dialog");
  b.disabled = accessBusy;
  b.addEventListener("click", () => openAccess(d, level));
  return b;
}

/** Off · Read · Work · Ship in a small window: pick one, then Set it to …; lowering says what stops. */
function openAccess(d: ViewDetail, level: Level): void {
  const dialog = h("dialog", "spaces-sheet") as HTMLDialogElement;
  const title = h("h2", "spaces-sheet__title", [`What may the team do on ${d.project.name}?`]);
  title.id = "access-title";
  dialog.setAttribute("aria-labelledby", title.id);
  let pick: Level = level;
  const group = h("div", "spaces-levels");
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", "Access level");
  const foot = h("div", "spaces-sheet__foot");
  const drawFoot = () => {
    const parts: Node[] = [];
    if (pick !== level) {
      const q = lowerQuestion(d.project.name, pick);
      if (lowers(level, pick)) parts.push(h("p", "spaces-sheet__warn", [q.note]));
      const yes = actionPill({ label: q.yes, kind: "your-turn", onClick: () => (dialog.close(), void setLevel(d, pick)) });
      parts.push(h("div", "conn-buttons", [yes, button({ label: `Keep ${LEVEL_NAMES[level]}`, variant: "quiet", onClick: () => dialog.close() })]));
    } else parts.push(h("div", "conn-buttons", [button({ label: "Close", variant: "quiet", onClick: () => dialog.close() })]));
    foot.replaceChildren(...parts);
  };
  // Each level is one row, the whole row its hit area (a button with the radio role).
  for (const l of LEVELS) {
    const row = h("button", "spaces-level", [h("span", "spaces-level__dot"), h("span", "spaces-level__text", [h("b", "", [LEVEL_NAMES[l], ...(l === level ? [h("span", "setup__muted", [" · now"])] : [])]), h("span", "", [LEVEL_WORDS[l]])])]) as HTMLButtonElement;
    row.type = "button";
    row.setAttribute("role", "radio");
    row.dataset.level = l;
    row.setAttribute("aria-checked", String(l === level));
    row.addEventListener("click", () => {
      pick = l;
      for (const x of group.querySelectorAll<HTMLElement>(".spaces-level")) x.setAttribute("aria-checked", String(x.dataset.level === l));
      drawFoot();
    });
    group.append(row);
  }
  drawFoot();
  const close = h("button", "spaces-sheet__close", ["×"]) as HTMLButtonElement;
  close.type = "button";
  close.setAttribute("aria-label", "Close");
  close.addEventListener("click", () => dialog.close());
  dialog.append(h("div", "spaces-sheet__head", [title, close]), group, foot);
  dialog.addEventListener("close", () => {
    dialog.remove();
    document.getElementById("access-open")?.focus();
  });
  dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());
  document.body.append(dialog);
  dialog.showModal();
  group.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
}

async function setLevel(d: ViewDetail, to: Level): Promise<void> {
  accessBusy = true;
  accessSaid = null;
  draw();
  const r = await request(`/api/projects/${encodeURIComponent(d.project.id)}/access`, { method: "PUT", body: { level: to } });
  accessBusy = false;
  if (r.status === 200 && isAccessState(r.body)) {
    if (detail) detail = { ...detail, access: r.body.level };
    accessSaid = { text: `${d.project.name} is at ${LEVEL_NAMES[r.body.level]} now. It's logged.`, alert: false };
  } else accessSaid = { text: accessError(r.status, r.body), alert: true };
  draw();
  document.getElementById("access-open")?.focus();
  // Raising it from Off picks the reading up: the view follows.
  if (r.status === 200) void reload();
}

// ---- The one next step (madeof-view.ts) ----

function stepOf(d: ViewDetail): NextStep {
  return nextStep({
    name: d.project.name,
    access: d.access,
    owner: isOwner,
    parts: d.items.filter((i) => i.state !== "retired").length,
    checkedAt: d.checkedAt,
    site: d.site,
    note: d.note,
    servers: d.runs?.servers.length ?? 0,
    who: (d.note?.who ?? d.keeper)?.name ?? null,
  });
}

/** The card at the top: what to do next, with one your-turn button. */
function nextCard(d: ViewDetail, step: NextStep): HTMLElement {
  const title = h("h2", "spaces-next__title", [step.title]);
  title.id = "next-title";
  const kids: Node[] = [h("p", "spaces-next__label", ["Next step"]), title, h("p", "spaces-next__body", [step.body])];
  const name = explainer(d.note, d.keeper);
  if (step.kind === "off") {
    const row = h("div", "spaces-next__actions");
    if (step.button) row.append(actionPill({ label: accessBusy ? "Saving…" : step.button, kind: "your-turn", big: true, onClick: () => void setLevel(d, "read") }));
    if (isOwner && d.access) {
      const levels = h("button", "spaces-next__link", ["What the levels mean"]) as HTMLButtonElement;
      levels.type = "button";
      levels.addEventListener("click", () => openAccess(d, d.access!));
      row.append(levels);
    }
    if (row.childNodes.length) kids.push(row);
  } else if (step.kind === "read") {
    const read = actionPill({ label: scanning ? "Reading the repo…" : step.button, kind: "your-turn", big: true, onClick: () => void scan(d) }) as HTMLButtonElement;
    read.disabled = scanning;
    read.classList.add("spaces-scan__button");
    const row = h("div", "spaces-next__actions", [read]);
    if (isOwner && !noteEditing) {
      const tell = h("button", "spaces-next__link", [`Or tell ${name} how it runs`]) as HTMLButtonElement;
      tell.type = "button";
      tell.addEventListener("click", () => ((noteEditing = true), draw(), document.getElementById("arch-note")?.focus()));
      row.append(tell);
    }
    kids.push(row, noticeLine());
  } else if (step.kind === "tell") {
    kids.push(noteField(d, name, true));
  } else {
    const ask = actionPill({ label: step.button, kind: "your-turn", big: true, href: `/chat.html?project=${encodeURIComponent(d.project.id)}` });
    kids.push(h("div", "spaces-next__actions", [ask]));
  }
  const card = h("section", `spaces-next spaces-next--${step.kind}`, kids);
  card.setAttribute("aria-labelledby", title.id);
  return card;
}

/** What reading the repo found, or why it failed. */
function noticeLine(): HTMLElement {
  const said = h("p", notice?.alert ? "setup__alert" : "setup__muted", notice ? [notice.text] : []);
  said.setAttribute("role", notice?.alert ? "alert" : "status");
  return said;
}

/** Where else to go from here, as one quiet line at the foot of the page. */
function elsewhere(d: ViewDetail): HTMLElement {
  const link = (text: string, href: string) => Object.assign(h("a", "", [text]), { href });
  const items: HTMLElement[] = [];
  // Reading the repo again: here, unless it is the next step's own button.
  const readHere = d.kind === "architecture" && d.access !== "off" && stepOf(d).kind !== "read";
  if (readHere) {
    const again = h("button", "spaces-elsewhere__button spaces-scan__button", [scanning ? "Reading the repo…" : "Read the repo again"]) as HTMLButtonElement;
    again.type = "button";
    again.disabled = scanning;
    again.addEventListener("click", () => void scan(d));
    items.push(again);
  }
  if (d.keeper) items.push(link(`Ask ${d.keeper.name} about it`, chatHref(d.keeper.id)));
  items.push(link("Discuss with the Tech Lead", `/chat.html?project=${encodeURIComponent(d.project.id)}`));
  // A wrapping row with space between, so no "·" is left hanging at a line's end on a phone.
  const list = h("ul", "t13 spaces-elsewhere", items.map((a) => h("li", "", [a])));
  const nav = h("nav", "spaces-foot", [list, ...(readHere ? [noticeLine()] : [])]);
  nav.setAttribute("aria-label", "Elsewhere");
  return nav;
}

/** Where the view and reality disagree, in the keeper's words. */
function differsBox(d: ViewDetail): HTMLElement | null {
  if (!d.differs.length) return null;
  const n = d.differs.length;
  const heading = h("h2", "spaces-differs__title", [n === 1 ? "1 thing differs from the picture." : `${n} things differ from the picture.`]);
  heading.id = "differs-heading";
  const rows = d.differs.map((x) => {
    // One row per difference: its sentence, then its own "Show it" right after it, so on a
    // phone the button never sits between two sentences as if it were the next one's.
    const li = h("li", "spaces-differs__row", [h("span", "spaces-differs__text", [x.sentence])]);
    const target = x.itemId ? d.items.find((i) => i.id === x.itemId) : undefined;
    if (target) {
      const show = h("button", "spaces-differs__show", ["Show it"]);
      show.type = "button";
      show.setAttribute("aria-label", `Show it: ${itemTitle(target, d.items)}`);
      show.addEventListener("click", () => reveal(target.id));
      li.append(" ", show);
    }
    return li;
  });
  const box = h("section", "spaces-differs", [heading, h("ul", "", rows)]);
  box.setAttribute("aria-labelledby", heading.id);
  return box;
}

function refocus(selector: string, itemId: string): void {
  [...main.querySelectorAll<HTMLElement>(selector)].find((x) => x.dataset.item === itemId)?.focus();
}

/** Show one item: select it (or open its row) and take the owner to it. */
function reveal(itemId: string): void {
  picked = itemId;
  const it = detail?.items.find((i) => i.id === itemId);
  if (detail?.kind === "designs" && it) Object.assign(lib, { tab: sectionOf(it as LibItem), own: false, picked: itemId, presenting: false });
  draw();
  if (detail?.kind === "data") [...main.querySelectorAll<HTMLElement>(".spaces-pipe__row")].find((x) => x.dataset.item === itemId)?.focus();
  else focusPanel();
}

function focusPanel(): void {
  // On a phone the panel sits under the list: take the owner there.
  document.getElementById(detail?.kind === "designs" ? "lib-panel-title" : "panel-title")?.focus();
}

// ---- Architecture ----

async function scan(d: ViewDetail): Promise<void> {
  scanning = true;
  notice = null;
  draw();
  refocusScan();
  const res = await request(`/api/projects/${encodeURIComponent(d.project.id)}/scan`, { method: "POST" });
  scanning = false;
  if (res.status === 200 && isScanResult(res.body)) {
    notice = { text: scanText(res.body), alert: false };
    await reload();
  } else {
    notice = { text: scanError(res.status, res.body), alert: true };
    draw();
  }
  refocusScan();
}

function refocusScan(): void {
  main.querySelector<HTMLButtonElement>(".spaces-scan__button")?.focus();
}

/** The parts lit by the owner's click (that part and those its arrows reach), or null when nothing is clicked. */
function litParts(d: ViewDetail): Set<string> | null {
  return picked && d.items.some((i) => i.id === picked) ? (lit(arrows(d.items), picked)?.parts ?? null) : null;
}

function service(i: ViewItem, d: ViewDetail, on: boolean, lighted: Set<string> | null): HTMLElement[] {
  const s = statusFor(d, i);
  const dim = lighted && !lighted.has(i.id) ? " spaces-svc--dim" : "";
  const b = h("button", `spaces-svc spaces-svc--${i.state}${dim}`, [h("span", "spaces-svc__name mono", [itemTitle(i, d.items)]), h("span", "spaces-svc__what", [i.about ?? kindName(i.kind)]), flag(s.tone, s.text)]);
  b.type = "button";
  b.dataset.item = i.id;
  b.dataset.end = i.id;
  b.setAttribute("aria-expanded", String(on));
  b.setAttribute("aria-controls", "part-card");
  b.addEventListener("click", () => {
    picked = i.id;
    draw();
    refocus(".spaces-svc", i.id);
    // The detail sits under the drawing (the design's part card): bring it into view too.
    document.getElementById("part-card")?.scrollIntoView({ block: "nearest" });
  });
  return [h("li", "", [b])];
}

function place(name: string, items: ViewItem[], d: ViewDetail, sel: ViewItem | null, id: string, lighted: Set<string> | null): HTMLElement {
  const heading = h("h2", "spaces-place__name", [name]);
  heading.id = id;
  const box = h("section", "spaces-place", [heading, h("ul", "spaces-place__list", items.flatMap((i) => service(i, d, i.id === sel?.id, lighted)))]);
  box.setAttribute("aria-labelledby", id);
  return box;
}

/** Where arrows end outside the repo: stubs with a name only, not parts, so nothing to click. */
function outsidePlace(d: ViewDetail, lighted: Set<string> | null): HTMLElement | null {
  const ends = stubs(d.items);
  if (!ends.length) return null;
  const heading = h("h2", "spaces-place__name", ["Outside the repo"]);
  heading.id = "place-outside";
  const list = h(
    "ul",
    "spaces-place__list",
    ends.map((e) => {
      const stub = h("div", `spaces-stub${lighted && !lighted.has(e.id) ? " spaces-stub--dim" : ""}`, [h("span", "spaces-svc__name mono", [e.name]), h("span", "spaces-svc__what", ["Not in this repo"])]);
      stub.dataset.end = e.id;
      return h("li", "", [stub]);
    }),
  );
  const box = h("section", "spaces-place spaces-place--outside", [heading, list]);
  box.setAttribute("aria-labelledby", heading.id);
  return box;
}

/** "Sends to api · Needs postgresql": a part's connections in words; a part's chip jumps to it. */
function connections(i: ViewItem, d: ViewDetail): HTMLElement | null {
  const groups = chipGroups(d.items, i.id);
  if (!groups.length) return null;
  const rows = groups.map((g) => {
    const chips = g.ends.map((e) => {
      if (!e.id) {
        const stub = h("span", "spaces-chip spaces-chip--outside", [h("span", "mono", [e.name]), h("span", "spaces-chip__note", [" · outside the repo"])]);
        stub.title = `From ${e.why}`;
        return h("li", "", [stub]);
      }
      const to = e.id;
      const b = h("button", "spaces-chip", [h("span", "mono", [e.name])]);
      b.type = "button";
      b.title = `From ${e.why}`;
      b.setAttribute("aria-label", `${g.label} ${e.name}`);
      b.addEventListener("click", () => {
        picked = to;
        draw();
        const part = [...main.querySelectorAll<HTMLElement>(".spaces-svc")].find((x) => x.dataset.item === to);
        part?.focus();
        part?.scrollIntoView({ block: "nearest" });
      });
      return h("li", "", [b]);
    });
    return h("div", "spaces-links-row", [h("p", "spaces-links-row__label", [g.label]), h("ul", "spaces-links-row__chips", chips)]);
  });
  const box = h("section", "spaces-links-words", rows);
  box.setAttribute("aria-label", `What ${i.title} connects to`);
  return box;
}

function servicePanel(i: ViewItem, d: ViewDetail): HTMLElement {
  const aside = h("section", "spaces-part");
  aside.id = "part-card";
  aside.setAttribute("aria-label", "Selected service");
  const title = h("h3", "spaces-part__title mono", [itemTitle(i, d.items)]);
  title.id = "panel-title";
  title.tabIndex = -1;
  const s = statusFor(d, i);
  const parts: Node[] = [h("div", "", [h("p", "crew-label", [fact(i, "Runs as") ?? kindName(i.kind)]), title]), flag(s.tone === "ok" ? "real" : s.tone === "warn" ? "waiting" : "retired", s.text)];
  if (i.about) parts.push(h("p", "spaces-panel__about", [i.about]));
  for (const f of itemDiffers(d, i.id)) parts.push(h("p", "spaces-panel__differs", [f.sentence]));
  const words = connections(i, d);
  if (words) parts.push(words);
  const facts = i.facts.filter((f) => f.label.toLowerCase() !== "runs as");
  if (facts.length) parts.push(h("dl", "spaces-facts", facts.flatMap((f) => [h("dt", "", [f.label]), h("dd", "", [f.value])])));
  if (d.keeper) parts.push(h("div", "spaces-panel__actions", [button({ label: `Ask ${d.keeper.name}`, variant: "quiet", href: chatHref(d.keeper.id) })]));
  parts.push(h("p", "setup__muted", ["Weemuu reads this from the repo. Where it runs, from the servers' checks, is under Where it runs. Restarting or deploying is a task that needs your yes."]));
  aside.append(...parts);
  return aside;
}

// ---- Where it runs (was map.html) ----

function runPart(p: MapPart): HTMLElement {
  const w = partWords(p);
  return h("li", `srv-svc${p.issue ? " has-issue" : ""}`, [
    h("span", "srv-svc__name", [h("span", "conn-mono", [p.name]), ...(w.runsAs ? [h("span", "setup__muted srv-svc__kind", [` · runs as ${w.runsAs}`])] : []), ...(w.notInRepo ? [h("span", "setup__muted srv-svc__kind", [" · not in the repo"])] : [])]),
    h("span", `conn-pill conn-pill--${w.pill.tone}`, [w.pill.text]),
    ...(w.deploy ? [h("span", "setup__muted srv-svc__detail", [w.deploy])] : []),
    ...(w.declaredIn ? [h("span", "setup__muted srv-svc__detail", ["In the repo: ", h("span", "conn-mono", [w.declaredIn])])] : []),
    ...(w.issue ? [h("span", "conn-row__warn srv-svc__detail", [w.issue])] : []),
  ]);
}

function runsSection(d: ViewDetail, m: Runs): HTMLElement {
  const title = h("h2", "spaces-shelf__title", ["Where it runs"]);
  title.id = "runs-title";
  title.tabIndex = -1;
  // Published from git with no server linked: where, and no server to wait for.
  const host = d.site?.hosting;
  const e = current(d.note);
  if (!m.servers.length && (host || e?.runs)) {
    const services = servicesLine(d.site?.services ?? []);
    const lines = host
      ? [h("p", "spaces-runs__where", [whereLine(host)]), h("p", "t13 setup__muted", [whereWhy(host)])]
      : [h("p", "spaces-runs__where", [e!.runs!.where]), h("p", "t13 setup__muted", [`As ${e!.by?.name ?? "the keeper"} read your note.${e!.runs!.needsServer ? "" : " No server needed."}`])];
    const link = !host && e?.runs?.needsServer ? [button({ label: "Link servers", variant: "quiet", href: linkServersHref(d.project.id) })] : [];
    const box = h("section", "spaces-runs", [title, ...lines, ...(services ? [h("p", "t13 setup__muted", [services])] : []), ...link]);
    box.id = "runs";
    box.setAttribute("aria-labelledby", title.id);
    return box;
  }
  const issues = m.parts.filter((p) => p.issue).length;
  const head = h("p", issues ? "setup__alert" : "setup__lead", [mapHeadline(m)]);
  const groups = mapByServer(m).map((g, i) => {
    const t = h("h3", "srv-h2", [g.server ? g.server.label : "Not running on any checked server"]);
    t.id = `runs-s${i}`;
    const link = g.server ? [button({ label: `See ${g.server.label} in Servers`, variant: "quiet", href: `/servers.html#${encodeURIComponent(g.server.id)}` })] : [];
    const s = h("section", "srv-detail", [t, h("ul", "srv-svcs", g.parts.map(runPart)), ...link]);
    s.setAttribute("aria-labelledby", t.id);
    return s;
  });
  const none = !m.parts.length ? [h("div", "srv-empty", [h("p", "", [RUNS_EMPTY.title]), h("p", "setup__muted", [RUNS_EMPTY.text]), button({ label: "Link servers", href: linkServersHref(d.project.id) })])] : [];
  const box = h("section", "spaces-runs", [title, h("p", "srv-checked", [runsChecked(m)]), head, ...groups, ...none, h("p", "setup__muted", [RUNS_NOTE])]);
  box.id = "runs";
  box.setAttribute("aria-labelledby", title.id);
  return box;
}

/** What it is made of: each codebase and who keeps it (docs/plans/keepers.md), set or changed here. */
function codebases(d: ViewDetail): Node[] {
  if (!d.repos?.length) return [];
  const title = h("h2", "spaces-shelf__title", [d.repos.length === 1 ? "Codebase" : "Codebases"]);
  title.id = "codebases-title";
  // Where each is hosted (AWS Amplify, lean/amplify.ts): read once, for the owner, then filled in.
  const slots = new Map<string, { slot: HTMLElement; name: string }>();
  const rows = d.repos.map((r) => {
    const name = r.fullName.split("/").at(-1) ?? r.fullName;
    const slot = h("div", "hosting-slot");
    slots.set(r.id, { slot, name });
    return h("li", "kp-repos__item", [
      h("span", "kp-repos__name", [name]),
      slot,
      whoKeeps({ keeper: r.keeper, what: `the ${name} codebase`, path: `/api/repos/${encodeURIComponent(r.id)}/keeper`, owner: isOwner, onSaved: (k) => ((r.keeper = k), void reload().then(() => toast(keptSaid(`the ${name} codebase`, k)))) }),
      // How Weemuu checks it before it merges: CI on GitHub, a command on this machine, or none (part 3).
      howChecked({ repoId: r.id, name, checks: { checkBy: r.checkBy ?? "github", checkCmd: r.checkCmd ?? null }, owner: isOwner, onSaved: (c) => ((r.checkBy = c.checkBy), (r.checkCmd = c.checkCmd)) }),
    ]);
  });
  const s = h("section", "spaces-codebases", [title, h("ul", "kp-repos", rows)]);
  s.setAttribute("aria-labelledby", title.id);
  if (isOwner)
    void loadHosting(d.project.id).then((hosting) => {
      for (const repo of hosting?.repos ?? []) {
        const at = slots.get(repo.repoId);
        if (at) at.slot.replaceChildren(hostingRow({ hosting: hosting!, repo, name: at.name, onSaved: () => void reload() }));
      }
    });
  return [s];
}

// ---- How it runs: the owner's words and the keeper's explanation (lean/architecture-note.ts) ----

/** The keeper's explanation with their face (the view's one hero), the owner's note, and the quiet field to say it. */
function howItRuns(d: ViewDetail): HTMLElement | null {
  const n = d.note;
  if (!n) return null;
  const e = current(n);
  const name = explainer(n, d.keeper);
  const who = e?.by ?? n.who ?? d.keeper;
  const kids: Node[] = [];
  const face = (state?: "read") => (who ? [avatar({ name: who.name, id: who.id, decorative: true, size: 48, ...(state ? { state } : {}) })] : []);
  if (n.explaining) {
    const said = h("p", "t15", [`${name} is reading your note…`]);
    said.setAttribute("role", "status");
    kids.push(h("div", "spaces-how__hero", [...face("read"), said]));
  } else if (e?.text) {
    const words = h("div", "spaces-how__words", [h("p", "t15", [h("strong", "", [`${e.by?.name ?? name}: `]), e.text])]);
    if (e.questions.length) words.append(h("ul", "spaces-how__questions t13", e.questions.map((q) => h("li", "", [q]))));
    kids.push(h("div", "spaces-how__hero", [...face(), words]));
  }
  if (n.text && !(isOwner && fieldOpen({ owner: isOwner, editing: noteEditing, parts: d.items.length, site: d.site, note: n }))) {
    kids.push(h("p", "t13 setup__muted spaces-how__said", [`You said: “${n.text}”`]));
    const fb = n.explained && n.explained.note === n.text && !n.explaining ? n.explained.fallback : null;
    if (fb) kids.push(h("p", "t13 setup__muted", [fallbackWords(fb, name)]));
  }
  // The keeper's parts, when the repo gave none of its own.
  if (e?.parts.length && !d.items.some((i) => i.state !== "retired")) {
    kids.push(h("ul", "spaces-how__parts", e.parts.map((p) => h("li", "", [h("span", "spaces-how__part", [p.name]), h("span", "setup__muted", [p.what])]))));
  }
  if (isOwner && (n.text || noteEditing) && stepOf(d).kind !== "tell") kids.push(noteField(d, name));
  if (!kids.length) return null;
  const box = h("div", "spaces-how", kids);
  return box;
}

function noteField(d: ViewDetail, name: string, inCard = false): HTMLElement {
  const n = d.note;
  if (!inCard && !fieldOpen({ owner: isOwner, editing: noteEditing, parts: d.items.length, site: d.site, note: n })) {
    const open = button({ label: n?.text ? `Change what you told ${name}` : `Tell ${name} how it runs`, variant: "quiet", onClick: () => ((noteEditing = true), draw(), document.getElementById("arch-note")?.focus()) });
    open.classList.add("spaces-how__open");
    return h("div", "spaces-how__row", [open]);
  }
  const input = h("input", "") as HTMLInputElement;
  input.id = "arch-note";
  input.type = "text";
  input.maxLength = MAX_NOTE;
  input.autocomplete = "off";
  input.placeholder = "GitHub Pages";
  input.value = noteDraft ?? n?.text ?? "";
  input.setAttribute("aria-describedby", "arch-note-hint arch-note-said");
  input.addEventListener("input", () => (noteDraft = input.value));
  const label = h("label", "", [inCard ? "How it runs" : `Tell ${name} how it runs`]);
  label.setAttribute("for", input.id);
  const hint = h("p", "t13 setup__muted", ["For example GitHub Pages, Vercel from main, or a Raspberry Pi in the office. Your words stay as you wrote them."]);
  hint.id = "arch-note-hint";
  const said = h("p", "field__error", noteSaid ? [noteSaid] : []);
  said.id = "arch-note-said";
  said.setAttribute("role", "alert");
  const save = (inCard ? actionPill({ label: noteBusy ? "Saving…" : `Tell ${name}`, kind: "your-turn", big: true, type: "submit" }) : button({ label: noteBusy ? "Saving…" : "Save", type: "submit" })) as HTMLButtonElement;
  save.disabled = noteBusy;
  const actions = h("div", "conn-buttons", [save]);
  if (!inCard && (n?.text || noteEditing)) actions.append(button({ label: "Cancel", variant: "quiet", onClick: () => ((noteEditing = false), (noteDraft = null), (noteSaid = null), draw()) }));
  const form = h("form", `field spaces-how__field${inCard ? " spaces-how__field--card" : ""}`, [label, input, hint, said, actions]);
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    void saveNote(d, input.value);
  });
  return form;
}

async function saveNote(d: ViewDetail, text: string): Promise<void> {
  noteBusy = true;
  noteSaid = null;
  draw();
  const r = await request(`/api/projects/${encodeURIComponent(d.project.id)}/architecture-note`, { method: "PUT", body: { note: text } });
  noteBusy = false;
  if (r.status === 202) {
    noteEditing = false;
    noteDraft = null;
    await reload();
    main.querySelector<HTMLElement>(".spaces-how")?.scrollIntoView({ block: "nearest" });
  } else {
    noteSaid = noteError(r.status);
    draw();
    document.getElementById("arch-note")?.focus();
  }
}

/** While the keeper reads the note, look again every two seconds. */
function pollNote(d: ViewDetail): void {
  if (notePoll || !d.note?.explaining) return;
  notePoll = setTimeout(() => {
    notePoll = null;
    void reload();
  }, 2000);
}

/** A section of Made of: a 20 px heading, then what it holds. */
function section(id: string, title: string, kids: Node[], cls = ""): HTMLElement {
  const t = h("h2", "spaces-section__title", [title]);
  t.id = id;
  const s = h("section", `spaces-section ${cls}`.trim(), [t, ...kids]);
  s.setAttribute("aria-labelledby", t.id);
  return s;
}

function architecture(d: ViewDetail): Node[] {
  const step = stepOf(d);
  const card = nextCard(d, step);
  const kept = codebases(d);
  const runs = d.runs ? [runsSection(d, d.runs)] : [];
  const how = howItRuns(d);
  pollNote(d);
  const live = d.items.filter((i) => i.state !== "retired");
  // What it is: the keeper's explanation (or the field, when the owner is changing their words).
  const empty = step.kind === "read" || step.kind === "off" ? "Nothing read yet. The next step fills this in." : live.length ? null : "No parts read from the repo.";
  const what = how || empty ? [section("what-title", "What it is", [...(how ? [how] : []), ...(empty && !how ? [h("p", "setup__muted", [empty])] : [])])] : [];
  if (!d.items.length) return [card, ...what, ...runs, ...kept];
  const sel = d.items.find((i) => i.id === picked) ?? firstPart(d.items, (id) => itemDiffers(d, id).length > 0)!;
  // Parts within each place in the order that crosses the fewest arrows (the drawing pass).
  const found = places(d.items);
  const p = { ...found, places: orderPlaces(found.places, arrows(d.items)) };
  const lighted = litParts(d);
  const boxes = h("div", "spaces-places", p.places.map((x, n) => place(x.name, x.items, d, sel, `place-${n}`, lighted)));
  // The stubs go right after the last place with an arrow out of the repo, so those arrows stay short.
  const outside = outsidePlace(d, lighted);
  if (outside) {
    const last = p.places.findLastIndex((x) => x.items.some((i) => i.links?.some((l) => l.outside)));
    boxes.children[last]?.after(outside);
  }
  if (arrows(d.items).length) boxes.classList.add("spaces-places--linked");
  if (p.gone.length) boxes.append(place("Gone from the repo", p.gone, d, sel, "place-gone", lighted));
  const from = sourcesText(d.sources);
  const lines = [h("p", "t15 setup__muted spaces-scan__from", [from ? `${from} Click a part.` : "Weemuu reads this from the project's repo."])];
  // Parts, but nothing that says how they connect.
  if (live.length && !arrows(d.items).length) lines.push(h("p", "t15 setup__muted spaces-scan__links", [NO_LINKS]));
  // The clicked part's detail goes under the whole drawing, as the design's part card does:
  // it never splits a place's parts, and no arrow runs behind it.
  const parts = section("parts-title", "Its parts", [...lines, boxes, servicePanel(sel, d)]);
  return [card, ...what, parts, ...runs, ...kept];
}

// ---- Boards (docs/plans/boards.md §6) ----

/** The project's boards as their cards, newest first; read once. */
function boardsBody(d: ViewDetail): Node[] {
  if (!boardList) {
    void request(`/api/projects/${encodeURIComponent(d.project.id)}/boards`).then((r) => {
      const all = (r.body as { boards?: unknown } | null)?.boards;
      const list = Array.isArray(all) ? all.filter(isBoard) : [];
      boardWho = new Map(list.map((b) => [b.ref, b.by?.name ?? ""]));
      boardList = list.map(cardOf);
      draw();
    });
    return [h("p", "setup__muted", ["Loading the boards…"])];
  }
  if (!boardList.length)
    return [h("p", "setup__lead", [`No boards yet. When a Weemuu draws something for ${d.project.name} (a design library, a prototype, a PDF, a file a tool made), it shows in its conversation as a card and lands here with an ID like ${d.project.name.slice(0, 3).toUpperCase()}-7.`])];
  return [h("p", "setup__muted", ["What the team made for this project. Each opens back into the conversation it came from."]), h("div", "board-list", boardList.map((c) => boardCard(c, boardWho.get(c.ref) || null)))];
}

/** A board as its card, from the board itself (the list has the whole board). */
function cardOf(b: Board): BoardCard {
  const colours = b.frames?.sections.find((x) => x.kind === "colours");
  return {
    ref: b.ref,
    kind: b.kind,
    title: b.title,
    version: b.version,
    colours: colours && colours.kind === "colours" ? colours.items.slice(0, 6).map((x) => ({ name: x.name, value: x.value })) : [],
    files: b.files.slice(0, 8).map((f) => ({ name: f.name, show: f.show, size: f.size })),
    screens: b.flow?.screens.length ?? 0,
    asks: b.asks.length,
    answered: Object.keys(b.answers).length,
  };
}

// ---- Data & models ----

function data(d: ViewDetail): Node[] {
  const parts: Node[] = [];
  if (!d.items.length) {
    parts.push(h("p", "setup__lead", [`Nothing in this view yet. ${d.keeper ? `${d.keeper.name} adds` : "The keeper adds"} what feeds what when checking it.`]));
  } else {
    const head = h("div", "spaces-pipe__head", ["Source", "Becomes", "Used by", "Fresh?"].map((t) => h("span", "", [t])));
    head.setAttribute("aria-hidden", "true");
    const rows = pipeRows(d).map((r) => {
      const open = picked === r.id;
      const detailId = `pipe-${r.id}`;
      const b = h("button", "spaces-pipe__row", [
        h("span", "spaces-pipe__src", [r.src]),
        h("span", "spaces-pipe__cell", [h("span", "spaces-pipe__label", ["Becomes "]), r.out ? `→ ${r.out}` : "—"]),
        h("span", "spaces-pipe__cell", [h("span", "spaces-pipe__label", ["Used by "]), r.used ?? "—"]),
        flag(r.fresh.tone, r.fresh.text),
      ]);
      b.type = "button";
      b.dataset.item = r.id;
      b.setAttribute("aria-expanded", String(open));
      b.setAttribute("aria-controls", detailId);
      b.addEventListener("click", () => {
        picked = open ? null : r.id;
        draw();
        refocus(".spaces-pipe__row", r.id);
      });
      const more = h("div", "spaces-pipe__detail", [...r.notes.map((n) => h("p", "", [n])), ...(r.facts.length ? [h("dl", "spaces-facts", r.facts.flatMap((f) => [h("dt", "", [f.label]), h("dd", "", [f.value])]))] : [])]);
      if (!r.notes.length && !r.facts.length) more.append(h("p", "setup__muted", ["Nothing more to say about this one."]));
      more.id = detailId;
      more.hidden = !open;
      return h("li", "", [b, more]);
    });
    const list = h("ul", "spaces-pipes", rows);
    const section = h("section", "crew-card spaces-pipe", [head, list]);
    section.setAttribute("aria-label", "What feeds what");
    parts.push(section);
  }
  const rolesTitle = h("h2", "spaces-shelf__title", ["Every role keeps one view"]);
  rolesTitle.id = "roles-title";
  const roles = h("section", "spaces-roles", [
    rolesTitle,
    h("p", "setup__lead", ["Same shape for everyone: built from real sources, and it says plainly where the picture and reality disagree."]),
    h(
      "ul",
      "spaces-roles__list",
      ROLES.map((r) =>
        h("li", "crew-card spaces-role", [
          h("p", "crew-label", [r.role]),
          h("p", "spaces-role__view", [r.view]),
          h("p", "", [h("span", "spaces-role__label", ["Built from "]), r.from]),
          h("p", "", [h("span", "spaces-role__label", ["Flags "]), r.flags]),
        ]),
      ),
    ),
  ]);
  roles.setAttribute("aria-labelledby", rolesTitle.id);
  parts.push(roles);
  return parts;
}

function later(d: ViewDetail): Node[] {
  return [h("p", "setup__lead", [`The ${viewName(d.kind)} view isn't in Weemuu's web app yet. It comes in a later step.`])];
}

function draw(): void {
  const d = detail;
  if (!d) return;
  document.title = `${d.project.name} · ${viewName(d.kind)} · Weemuu`;
  // One crumb and one name per place (change 17): the brand › the project, and the Made of tab.
  nav.setProject(d.project.id, "madeof", d.project.name);
  const box = differsBox(d);
  const designs = d.kind === "designs";
  const libCtx = { redraw: draw, reload, ask: (text: string) => nav.tell(text, { project: { id: d.project.id, name: d.project.name } }) };
  const library = designs ? fromProject(d) : null;
  // The library's one header action: Present (the artboard's), only when there is a library.
  // Discuss (part 5): this project's newest conversation, or a new one with its lead.
  const discuss = Object.assign(h("a", "pill pill--ghost", ["Discuss"]), { href: `/chat.html?project=${encodeURIComponent(d.project.id)}` });
  nav.setActions(discuss, ...(library && hasLibrary(library) ? [presentButton(lib, libCtx)] : []));
  main.classList.toggle("is-presenting", designs && lib.presenting);
  main.classList.toggle("spaces--library", designs);
  const body = boardsMode ? boardsBody(d) : library ? libraryNodes(library, lib, libCtx) : d.kind === "architecture" ? architecture(d) : d.kind === "data" ? data(d) : later(d);
  // One hero per page: the view itself. The project's status and the Tech Lead's switches live in its chat.
  main.replaceChildren(...(designs && lib.presenting ? [] : [header(d)]), ...(box && !lib.presenting ? [box] : []), ...body, ...(designs ? [] : [elsewhere(d)]), loaded(`${viewName(d.kind)} loaded: ${d.items.length} ${d.items.length === 1 ? "item" : "items"}.`));
  arrowsNow();
}

/** The arrows, drawn once the parts are on the page, from where they are. */
function arrowsNow(): void {
  const d = detail;
  const box = main.querySelector<HTMLElement>(".spaces-places");
  if (d?.kind === "architecture" && box) drawArrows(box, arrows(d.items), picked && d.items.some((i) => i.id === picked) ? picked : null);
}

async function load(): Promise<void> {
  const title = h("h1", "", ["Project"]);
  if (!id) {
    main.replaceChildren(back(), h("div", "setup__intro", [title]), h("p", "setup__lead", ["No project was named. Pick one on All projects."]));
    return;
  }
  let { status, body } = await request(viewPath(id));
  // No view named: Architecture, else the design library when the project has no architecture view.
  for (const next of asked ? [] : FIRST_VIEWS.slice(1)) {
    if (status !== 404 || (body as { error?: unknown } | null)?.error === "project_not_found") break;
    view = next;
    ({ status, body } = await request(viewPath(id)));
  }
  if (status !== 200 || !isViewDetail(body)) {
    const code = body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string" ? (body as { error: string }).error : null;
    const e = viewError(status === 200 ? 502 : status, code);
    failure(main, title, e.text, e.signIn, () => void load());
    main.prepend(back());
    return;
  }
  detail = body;
  isOwner = (await nav.role().catch(() => "member")) === "owner";
  draw();
  // The arrows follow the parts, which move once the fonts are in.
  void document.fonts?.ready.then(arrowsNow);
  // map.html's old links land here: take the owner to Where it runs.
  if (location.hash === "#runs") {
    const runs = document.getElementById("runs-title");
    runs?.scrollIntoView({ block: "start" });
    runs?.focus({ preventScroll: true });
  }
}

const viewPath = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/made-of?view=${encodeURIComponent(view)}`;

/** Read the view again after a change, keeping what the owner picked. */
async function reload(): Promise<void> {
  if (!id) return;
  const { status, body } = await request(viewPath(id));
  if (status === 200 && isViewDetail(body)) detail = body;
  draw();
}

void load();

// A project's space, one view at a time (plan, "Project spaces"). Designs: the keeper's
// shelf of real ones, in progress and retired, and the selected item's panel. Architecture:
// what the repo says runs where, read by Crew itself, and what each part connects to: arrows
// on a wide screen, chips in the part's card everywhere. Data & models: what feeds what, and
// how fresh it is. Looking costs nothing; the one action, reading the repo again, wakes no
// agent. Architecture ends with "Where it runs" (#runs, which was map.html). The header holds the
// project's access level (Off, Read, Work, Ship). Reads GET /api/projects/:id/made-of?view=, scans
// with POST /api/projects/:id/scan, sets the level with PUT /api/projects/:id/access, all through
// request(). Agent and repo text goes in with textContent only.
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
import { avatar, button } from "@workforce/ui";
import { checkedText, FIRST_VIEWS, isViewDetail, kindName, viewError, viewName, viewParams, viewTabs, type ViewDetail, type ViewItem } from "./projects-view.ts";
import { fromProject, sectionOf, type LibItem } from "./library-view.ts";
import { hasLibrary, libraryNodes, newLibraryState, presentButton, type LibraryState } from "./library-page.ts";
import { chatHref } from "./chats-view.ts";
import { fact, isScanResult, itemDiffers, itemTitle, pipeRows, places, ROLES, scanError, scanText, sourcesText, statusFor } from "./spaces-views.ts";
import { failure, flag, h, loaded } from "./spaces-parts.ts";
import { request } from "./request.ts";
import { toast } from "./shell-parts.ts";
import { accessPicker } from "./access-picker.ts";
import { accessError, isAccessState, LEVEL_NAMES, lowerQuestion, lowers, type Level } from "./access-view.ts";
import { linkServersHref, mapByServer, mapHeadline, partWords, RUNS_EMPTY, RUNS_NOTE, runsChecked, type MapPart, type Runs } from "./map-view.ts";
import { mountNav } from "./nav.ts";
import { arrows, chipGroups, firstPart, lit, NO_LINKS, stubs } from "./arch-links-view.ts";
import { drawArrows } from "./arch-links.ts";
import { whoKeeps } from "./keeps-picker.ts";
import { keptSaid } from "./keeps-view.ts";

const nav = mountNav("projects");
const main = document.getElementById("project")!;
const { id, view: asked } = viewParams(location.search);
/** The view on screen: the one the address names, else the first of FIRST_VIEWS the project has. */
let view: string = asked ?? FIRST_VIEWS[0];

let detail: ViewDetail | null = null;
let picked: string | null = null;
/** The design library's section, filter and pick (Made of › Design library). */
const lib: LibraryState = newLibraryState();
/** Said after reading the repo again: what it found, or what went wrong. */
let notice: { text: string; alert: boolean } | null = null;
let scanning = false;
/** Lowering the level waits for the owner's yes here; what was said after a change. */
let lowering: Level | null = null;
let accessSaid: { text: string; alert: boolean } | null = null;
let accessBusy = false;
/** The owner changes who keeps a codebase here; a member only reads it. */
let isOwner = false;

/** Only where the page can't say which project it is: the way to All projects. */
function back(): HTMLAnchorElement {
  const a = h("a", "spaces-back", ["‹ All projects"]);
  a.href = "/";
  return a;
}

function header(d: ViewDetail): HTMLElement {
  const title = h("h1", "t28", [`What ${d.project.name} is made of`]);
  const top = h("div", "spaces-head__title", [...(d.project.brand ? [h("p", "setup__muted", [`${d.project.brand.name} brand`])] : []), title]);
  const who = d.kind === "designs"
    ? h("span", "")
    : d.keeper
    ? h("p", "spaces-keeper", [avatar({ name: d.keeper.name, id: d.keeper.id, decorative: true }), h("span", "", [h("strong", "", [d.keeper.name]), ` keeps this view. ${checkedText(d.checkedAt, d.refreshing)}`])])
    : h("p", "spaces-keeper", [`No one keeps this view yet. ${checkedText(d.checkedAt, d.refreshing)}`]);
  const tabs = h(
    "ul",
    "spaces-tabs",
    viewTabs(d).map((t) => {
      const a = h("a", "spaces-tab", [t.label]);
      a.href = t.href;
      if (t.current) a.setAttribute("aria-current", "page");
      return h("li", "", [a]);
    }),
  );
  const views = h("nav", "spaces-tabs-nav", [tabs]);
  views.setAttribute("aria-label", "Views of this project");
  const level = d.access ? [accessBox(d, d.access)] : [];
  // Made of › Design library: the tabs only; the library has its own head (the artboard).
  if (d.kind === "designs") return h("div", "spaces-head spaces-head--tabs", [...level, views]);
  return h("div", "spaces-head", [h("div", "spaces-head__row", [top, who]), ...level, views]);
}

/** The project's access level: Off · Read · Work · Ship, its one line, and the owner's yes before lowering it. */
function accessBox(d: ViewDetail, level: Level): HTMLElement {
  const title = h("p", "crew-label", ["Access"]);
  title.id = "access-title";
  const picker = accessPicker({
    label: `Access to ${d.project.name}`,
    level,
    onPick: (to, from) => {
      if (accessBusy) return false;
      accessSaid = null;
      if (lowers(from, to)) {
        lowering = to;
        draw();
        document.getElementById("access-yes")?.focus();
        return false;
      }
      void setLevel(d, to);
      return false;
    },
  });
  const parts: Node[] = [title, picker.el];
  if (lowering) {
    const q = lowerQuestion(d.project.name, lowering);
    const to = lowering;
    const yes = button({ label: q.yes, onClick: () => void setLevel(d, to) });
    yes.id = "access-yes";
    const keep = button({ label: `Keep ${LEVEL_NAMES[level]}`, variant: "quiet", onClick: () => ((lowering = null), draw(), focusLevel(level)) });
    const ask = h("div", "spaces-access__ask", [h("p", "t15", [h("b", "", [q.question])]), h("p", "t13", [q.note]), h("div", "conn-buttons", [yes, keep])]);
    ask.setAttribute("role", "group");
    ask.setAttribute("aria-label", q.question);
    parts.push(ask);
  }
  const said = h("p", accessSaid?.alert ? "setup__alert" : "setup__muted", accessSaid ? [accessSaid.text] : []);
  said.setAttribute("role", accessSaid?.alert ? "alert" : "status");
  parts.push(said);
  const box = h("section", "spaces-access", parts);
  box.setAttribute("aria-labelledby", title.id);
  return box;
}

function focusLevel(level: Level): void {
  main.querySelector<HTMLElement>(`.spaces-access [data-level="${level}"]`)?.focus();
}

async function setLevel(d: ViewDetail, to: Level): Promise<void> {
  accessBusy = true;
  const r = await request(`/api/projects/${encodeURIComponent(d.project.id)}/access`, { method: "PUT", body: { level: to } });
  accessBusy = false;
  lowering = null;
  if (r.status === 200 && isAccessState(r.body)) {
    if (detail) detail = { ...detail, access: r.body.level };
    accessSaid = { text: `${d.project.name} is at ${LEVEL_NAMES[r.body.level]} now. It's logged.`, alert: false };
  } else accessSaid = { text: accessError(r.status, r.body), alert: true };
  draw();
  focusLevel(detail?.access ?? to);
  // Raising it from Off picks the reading up: the view follows.
  if (r.status === 200) void reload();
}

/** Where else to go from here, as one quiet line at the foot of the page. */
function elsewhere(d: ViewDetail): HTMLElement {
  const link = (text: string, href: string) => Object.assign(h("a", "", [text]), { href });
  const links = [link("What runs where", `/project.html?id=${encodeURIComponent(d.project.id)}&view=architecture#runs`), link("Discuss with the Tech Lead", `/chat.html?project=${encodeURIComponent(d.project.id)}`)];
  if (d.keeper) links.push(link(`Chat with ${d.keeper.name} about it`, chatHref(d.keeper.id)));
  // A wrapping row with space between, so no "·" is left hanging at a line's end on a phone.
  const list = h("ul", "t13 spaces-elsewhere", links.map((a) => h("li", "", [a])));
  const nav = h("nav", "", [list]);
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

function scanBar(d: ViewDetail): HTMLElement {
  const read = button({ label: scanning ? "Reading the repo…" : "Read the repo again", variant: "quiet", onClick: () => void scan(d) }) as HTMLButtonElement;
  read.disabled = scanning;
  read.classList.add("spaces-scan__button");
  const said = h("p", notice?.alert ? "setup__alert" : "setup__muted", notice ? [notice.text] : []);
  said.setAttribute("role", notice?.alert ? "alert" : "status");
  const from = sourcesText(d.sources);
  const lines = [h("p", "t15 spaces-scan__from", [from ? `${from}${d.items.length ? " Click a part." : ""}` : "Weemuu reads this from the project's repo. Nothing on the servers is checked yet."])];
  // Parts, but nothing that says how they connect.
  if (d.items.some((i) => i.state !== "retired") && !arrows(d.items).length) lines.push(h("p", "t15 setup__muted spaces-scan__links", [NO_LINKS]));
  return h("div", "spaces-scan", [h("div", "spaces-scan__text", [...lines, said]), read]);
}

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
  const rows = d.repos.map((r) => {
    const name = r.fullName.split("/").at(-1) ?? r.fullName;
    return h("li", "kp-repos__item", [
      h("span", "kp-repos__name", [name]),
      whoKeeps({ keeper: r.keeper, what: `the ${name} codebase`, path: `/api/repos/${encodeURIComponent(r.id)}/keeper`, owner: isOwner, onSaved: (k) => ((r.keeper = k), void reload().then(() => toast(keptSaid(`the ${name} codebase`, k)))) }),
    ]);
  });
  const s = h("section", "spaces-codebases", [title, h("ul", "kp-repos", rows)]);
  s.setAttribute("aria-labelledby", title.id);
  return [s];
}

function architecture(d: ViewDetail): Node[] {
  const bar = scanBar(d);
  const kept = codebases(d);
  const runs = d.runs ? [runsSection(d, d.runs)] : [];
  if (!d.items.length) return [bar, h("p", "setup__lead", ["Nothing here yet. Read the repo to see what it says runs where."]), ...runs, ...kept];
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
  // The clicked part's detail goes under the whole drawing, as the design's part card does:
  // it never splits a place's parts, and no arrow runs behind it.
  return [bar, boxes, servicePanel(sel, d), ...runs, ...kept];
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
  const libCtx = { redraw: draw, reload, ask: (text: string) => nav.tell(text) };
  const library = designs ? fromProject(d) : null;
  // The library's one header action: Present (the artboard's), only when there is a library.
  // Discuss (part 5): this project's newest conversation, or a new one with its lead.
  const discuss = Object.assign(h("a", "pill pill--ghost", ["Discuss"]), { href: `/chat.html?project=${encodeURIComponent(d.project.id)}` });
  nav.setActions(discuss, ...(library && hasLibrary(library) ? [presentButton(lib, libCtx)] : []));
  main.classList.toggle("is-presenting", designs && lib.presenting);
  main.classList.toggle("spaces--library", designs);
  const body = library ? libraryNodes(library, lib, libCtx) : d.kind === "architecture" ? architecture(d) : d.kind === "data" ? data(d) : later(d);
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

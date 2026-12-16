// The app's shell, shared by every signed-in page (design system v1; the WeemuuApp prototype):
// a 260 px sidebar on the left (nav-view.ts says what is in it) and the page in a panel with a
// header row on top. On a phone (under 760 px) a bottom bar (Work · Projects · More) stands in for
// the sidebar, and the header row is a 48 px top line with Find and Tell Duuni. ⌘K finds anything,
// C tells Duuni, G then N opens Work, where the owner's turn is. A page adds it with one line:
//   mountNav("work");
// It drops the page's own <header class="setup-top">. Project pages mark their row from ?id=.
// The nav's data is cached in sessionStorage so it doesn't flash between pages; the fold is
// kept per viewer in localStorage. Both are wrapped in try/catch: the shell works without them.
import { loadNames } from "./names-data.ts";
import { rulesOffText } from "./budgets-view.ts";
import { request } from "./request.ts";
// shell-parts.ts brings shell.css; it loads before nav.css, so nav.css wins where they meet.
import { toast } from "./shell-parts.ts";
import "./nav.css";
import "./palette.css";
import { face, lookFor, savedFace, type FaceElement, LINE_ICONS, setFaceWays, setSavedFaces, setVoices, type SavedFace } from "@workforce/ui";
import {
  PAGE_TITLES,
  PHONE_TABS,
  phoneTabOf,
  projectHref,
  foldStorageKey,
  leadOf,
  tellWho,
  NAV_CACHE_KEY,
  pageHead,
  parseCache,
  parseFold,
  shellKey,
  sideGroups,
  sideModel,
  shellOf,
  badgeText,
  momentsOf,
  type FoldState,
  type Moment,
  type QuietItem,
  type SideProject,
  type IconName,
  type NavCache,
  type NavId,
  type SideBrand,
  type SideModel,
  type SideRow,
} from "./nav-view.ts";
import { openFinder } from "./palette.ts";
import { projectTabs, type ProjectTab } from "./project-tabs.ts";
import { backCloses, startHistory } from "./history.ts";
import { TELL_COMMAND } from "./palette-view.ts";
import { mapLinkText, type MapWaiting } from "./organise-view.ts";
import { h } from "./work-parts.ts";
import { talkWhere, tellBody, toldThread, type TalkTo } from "./talk-view.ts";

export type { NavId } from "./nav-view.ts";

/** One recent thread on the collapsed rail (chat-view.ts railFaces). */
export type RailItem = { id: string; title: string; href: string; line: string; who: { id: string; name: string; role: string }[]; dot: "needs" | "working" | null };

const SVG = "http://www.w3.org/2000/svg";

const ICONS: Record<IconName | "menu" | "find" | "tell" | "chev" | "library" | "plus" | "more" | "pane", readonly string[]> = LINE_ICONS;

export function icon(name: keyof typeof ICONS, size = 16, className = "app-icon"): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  for (const [k, v] of Object.entries({ width: String(size), height: String(size), viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": name === "chev" ? "2.6" : name === "more" ? "3" : "1.6", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", class: className })) {
    svg.setAttribute(k, v);
  }
  for (const d of ICONS[name]) {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

const sr = (text: string) => h("span", "crew-sr", [text]);

function iconButton(name: keyof typeof ICONS, label: string, className = ""): HTMLButtonElement {
  const b = h("button", `ib ${className}`.trim(), [icon(name)]);
  b.type = "button";
  b.setAttribute("aria-label", label);
  return b;
}

export interface Nav {
  /** Shows how many things wait for the owner; null hides the count. */
  setWaiting(n: number | null): void;
  /** Shows or hides the Lessons row's yellow dot (a lesson waits for the owner's yes). */
  setLessonWaits(on: boolean): void;
  /** Reads the projects again, after some were made (Map my servers, New project). */
  refreshProjects(): Promise<void>;
  /** Who is signed in (part 8b): the owner until the shell says otherwise; it resolves once the shell is read. */
  role(): Promise<"owner" | "admin" | "member">;
  /** The menu's button (it opens the drawer on a phone), for a page that keeps its own one-line header. */
  menuButton: HTMLButtonElement;
  /** Names the page in the header row, with its main project before it, and a record's name and state. */
  setTitle(title: string, crumb?: { text: string; href: string } | null, more?: { id?: string | null; status?: { text: string; tone: string } | null }): void;
  /**
   * A project's page (changes 6, 7, 17): the header names the project, with its brand as the
   * crumb (to the brand's library), and the tab row Chat · Work · Made of · Show with this one marked.
   */
  setProject(projectId: string, current: ProjectTab, projectName: string): void;
  /** Marks a project in the sidebar on a page that belongs to it without being one of its tabs (a record). */
  markProject(projectId: string | null): void;
  /** The page's own actions at the right of the header row (Present, + Hire a Weemuu). */
  setActions(...nodes: HTMLElement[]): void;
  /**
   * The page names itself with a 28/700 title (frame-title): on a wide screen the header row keeps
   * only crumbs ("Team › Duuni") and page actions, and is gone when it has neither. The phone keeps its top line.
   */
  plainHead(): void;
  /** Opens Tell Duuni, with words already in it; `to` is the chat it goes to (else the page's, else the 1:1). */
  tell(text?: string, to?: TalkTo): void;
  /**
   * The chat Tell Duuni writes into from this page (step 14: the answer comes back to the chat
   * you are in), and what the page does once it is sent (a chat reads its thread again).
   */
  setTellTo(to: TalkTo | null, onSent?: () => void): void;
  /**
   * Chat's collapsed pane: the sidebar as an icon rail with these recent threads' faces (null:
   * the full sidebar again). `current` is the thread on screen; `onExpand` shows the pane.
   */
  setRail(items: RailItem[] | null, o?: { current?: string | null; onExpand?: () => void }): void;
  /** The Tech Lead's name and id, once the team is read (null before, or with none). */
  lead(): { id: string; name: string; role: string } | null;
  /** Resolves once the team is read (or couldn't be), so lead() and team() are current. */
  ready(): Promise<void>;
  /** The team as the nav read it, for faces by id. */
  team(): { id: string; name: string; role: string; status: string }[];
}

function readStore(store: () => Storage, key: string): string | null {
  try {
    return store().getItem(key);
  } catch {
    return null;
  }
}
function writeStore(store: () => Storage, key: string, value: string): void {
  try {
    store().setItem(key, value);
  } catch {
    // Private windows and blocked storage: the shell works without it.
  }
}

const PHONE = "(max-width: 759px)";
/** How often the nav reads the shell again while the page is in view. */
const SHELL_POLL_MS = 15_000;
let mounted: Nav | null = null;

/** Tells crew-server the browser's time zone, so a chat reply gives times on the owner's clock (chat/times.ts). */
export function shareTimeZone(doc: Pick<Document, "cookie"> = document): void {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone) doc.cookie = `weemuu_tz=${encodeURIComponent(zone)}; path=/; max-age=31536000; samesite=strict`;
  } catch {
    // No zone: the server uses its own.
  }
}

export function mountNav(current: NavId, opts: { fetchWaiting?: boolean; viewer?: string } = {}): Nav {
  if (mounted) return mounted;
  shareTimeZone();
  startHistory();
  const params = new URLSearchParams(location.search);
  // The project this page belongs to, marked in the sidebar: a project page's ?id=, a project's
  // Work tab's ?project=; a record says its own once the server answers (markProject).
  let projectId = current === "projects" ? params.get("id") : current === "work" ? params.get("project") : null;
  const brandId = current === "library" ? params.get("brand") : null;
  const foldKey = foldStorageKey(opts.viewer ?? "owner");
  let fold: FoldState = parseFold(readStore(() => localStorage, foldKey));
  let data: NavCache = parseCache(readStore(() => sessionStorage, NAV_CACHE_KEY));
  const save = () => writeStore(() => sessionStorage, NAV_CACHE_KEY, JSON.stringify(data));
  // The saved faces from the last page, before anything draws one (a hire's colour on every page, H3).
  if (data.faces) setSavedFaces(data.faces as Record<string, SavedFace>);
  if (data.ways) setFaceWays(data.ways);
  if (data.voices) setVoices(data.voices);
  let projectPage: { id: string; name: string } | null = null;
  let titleOverride: { title: string; crumb: { text: string; href: string } | null; id?: string | null; status?: { text: string; tone: string } | null } | null = null;

  // The sidebar ---------------------------------------------------------------------------
  const side = h("nav", "app-side");
  side.id = "app-side";
  side.setAttribute("aria-label", "Weemuu");

  // The workspace: the brand Weemuu and its name; a small menu with home, set up and sign out.
  const wsMenu = h("ul", "app-ws__menu");
  wsMenu.id = "app-ws-menu";
  wsMenu.hidden = true;
  const wsLink = (text: string, href: string) => {
    const a = h("a", "row", [text]);
    a.href = href;
    return h("li", "", [a]);
  };
  const signOut = h("button", "row", ["Sign out"]);
  signOut.type = "button";
  signOut.addEventListener("click", () => void request("/api/session", { method: "DELETE" }).then(() => location.assign("/")));
  const setupItem = wsLink("Set up Weemuu", "/setup.html");
  wsMenu.append(wsLink("All projects", "/"), setupItem, h("li", "", [signOut]));
  const ws = h("button", "row app-ws", [face({ name: "Weemuu", size: 24, decorative: true }), h("span", "app-ws__name", ["Weemuu"]), icon("chev", 12, "app-ws__chev")]);
  ws.type = "button";
  ws.setAttribute("aria-expanded", "false");
  ws.setAttribute("aria-controls", wsMenu.id);
  ws.addEventListener("click", () => {
    wsMenu.hidden = !wsMenu.hidden;
    ws.setAttribute("aria-expanded", String(!wsMenu.hidden));
  });
  wsMenu.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      wsMenu.hidden = true;
      ws.setAttribute("aria-expanded", "false");
      ws.focus();
    }
  });
  const sideFind = iconButton("find", "Find anything, ⌘K");
  // Named once the team is read (drawTell), never a made-up name before.
  const sideTell = iconButton("tell", "Tell the Tech Lead, C");
  const top = h("div", "app-side__top", [ws, sideFind, sideTell, wsMenu]);
  const body = h("div", "app-side__body");
  side.append(top, body);

  const linkRow = (r: SideRow): HTMLLIElement => {
    const a = h("a", "row app-side__row", [icon(r.icon, 18), h("span", "app-side__label", [r.label])]);
    a.href = r.href;
    a.dataset.nav = r.id;
    if (r.current) a.setAttribute("aria-current", "page");
    if (r.badge) {
      const b = h("span", "app-side__count", [r.badge]);
      b.setAttribute("aria-hidden", "true");
      a.append(b, sr(` (${r.badge} waiting)`));
    }
    if (r.dot) {
      const d = h("span", "app-side__dot app-side__dot--row");
      d.setAttribute("aria-hidden", "true");
      a.append(d, sr(` (${r.dot})`));
    }
    if (r.faces.length) {
      const faces = h("span", "app-side__faces", r.faces.map((f) => face({ name: f.name, role: f.role, id: f.id, size: 24, state: f.state, decorative: true })));
      faces.setAttribute("aria-hidden", "true");
      const on = r.faces.filter((f) => f.state === "needs" || f.state === "think");
      if (on.length) a.append(sr(` (${on.length} on: ${on.map((f) => f.name).join(", ")})`));
      a.append(faces);
    }
    return h("li", "", [a]);
  };
  const foldButton = (key: string, label: (Node | string)[], folded: boolean, dot: boolean, controls: string, className: string): HTMLButtonElement => {
    const b = h("button", `row ${className}`, [icon("chev", 12, "app-side__chev"), ...label]);
    b.type = "button";
    b.setAttribute("aria-expanded", String(!folded));
    b.setAttribute("aria-controls", controls);
    b.dataset.fold = key;
    if (dot) {
      const d = h("span", "app-side__dot");
      d.setAttribute("aria-hidden", "true");
      b.append(d, sr(" (something waits for you)"));
    }
    b.addEventListener("click", () => {
      fold = { ...fold, [key]: !folded };
      writeStore(() => localStorage, foldKey, JSON.stringify(fold));
      draw();
      side.querySelector<HTMLElement>(`[data-fold="${CSS.escape(key)}"]`)?.focus();
    });
    return b;
  };
  // What changed since the shell was last read, played once on the next draw (nav-view.ts momentsOf).
  let moments: Record<string, Moment> = {};
  let countHop = false;
  /** One breath for every working face: its phase comes from the clock, so they all breathe together. */
  const BREATH_MS = 3200;
  const faceColour = (id: string) => savedFace(id)?.colour ?? lookFor({ name: data.team.find((m) => m.id === id)?.name ?? "", id }).colour;
  const workingFace = (f: { id: string; name: string; role: string }, size: number): HTMLElement => {
    const el = face({ name: f.name, role: f.role, id: f.id, size, decorative: true });
    el.classList.add("app-side__face");
    el.style.animationDelay = `${-(Date.now() % BREATH_MS)}ms`;
    return el;
  };
  /**
   * A project's row (the nav's activity states): working now is the face of who works there,
   * breathing; waits for you the yellow dot; recent a solid dot; earlier a ring; quiet a dashed
   * ring. The words a screen reader hears say the same, and the time since shows on hover.
   */
  const projectRow = (p: SideProject): HTMLLIElement => {
    const tier = p.tier ?? (p.state === "needs" ? "waits" : null);
    const mark = h("span", "app-side__pmark");
    if (p.tier === "now") {
      mark.classList.add("app-side__pmark--faces");
      mark.append(...p.faces.map((f, n) => workingFace(f, n ? 13 : 16)));
      if (p.alsoWaits) mark.append(h("span", "app-side__pdot app-side__pdot--also"));
    } else {
      // The old state's dot when the shell sent no activity (moving fills it).
      const dot = h("span", `app-side__pdot app-side__pdot--${p.tier ?? p.state}`);
      mark.append(dot);
    }
    mark.setAttribute("aria-hidden", "true");
    const a = h("a", `row app-side__project${tier ? ` is-${tier}` : ""}${p.state === "needs" ? " is-waiting" : ""}`, [mark, h("span", "app-side__label", [p.name])]);
    a.href = p.href;
    // Its name and its state in words, heard as one: "earnest.io web, Duuni working now".
    if (p.said) a.setAttribute("aria-label", `${p.name}, ${p.said}`);
    if (p.current) a.setAttribute("aria-current", "page");
    const li = h("li", "app-side__prow", [a]);
    // The time since, beside the link rather than in it: the link's visible words stay its name's start.
    if (p.ago) {
      const ago = h("span", "app-side__ago", [p.ago]);
      ago.setAttribute("aria-hidden", "true");
      li.classList.add("has-ago");
      li.append(ago);
    }
    const m = moments[p.id];
    if (m) {
      a.classList.add(`fx-${m.kind}`);
      if (m.kind === "settle") a.style.setProperty("--fx-colour", faceColour(m.agentId));
    }
    return li;
  };
  const libraryRow = (b: SideBrand): HTMLLIElement | null => {
    if (!b.library) return null;
    const a = h("a", "row app-side__project app-side__lib", [h("span", "app-side__pmark", [icon("library", 12)]), h("span", "app-side__label", ["Design library"])]);
    a.href = b.library.href;
    a.setAttribute("aria-label", `${b.name} design library`);
    if (b.library.current) a.setAttribute("aria-current", "page");
    return h("li", "", [a]);
  };
  const brandGroup = (b: SideBrand, i: number): HTMLElement => {
    const listId = `app-side-brand-${i}`;
    const list = h("ul", "app-side__list app-side__sub");
    list.id = listId;
    list.hidden = b.folded;
    list.append(...b.projects.map(projectRow));
    // The brand's design library, one row after its projects (change 15).
    const lib = libraryRow(b);
    if (lib) list.append(lib);
    const label: (Node | string)[] = [h("span", "app-side__label", [b.name])];
    // Folded: the faces of whoever works inside, on its head.
    if (b.faces.length) {
      const faces = h("span", "app-side__faces app-side__grp-faces", b.faces.map((f) => workingFace(f, 16)));
      faces.setAttribute("aria-hidden", "true");
      label.push(faces, sr(` (${b.faces.map((f) => f.name).join(", ")} working inside)`));
    }
    return h("div", "app-side__brand", [foldButton(b.foldKey, label, b.folded, b.dot, listId, "app-side__grp"), list]);
  };
  /** Quiet · n: projects untouched for four weeks, out of their brands, folded at the end of Projects. */
  const quietGroup = (q: { folded: boolean; count: number; items: QuietItem[] }): HTMLElement => {
    const list = h("ul", "app-side__list app-side__sub app-side__quiet-list");
    list.id = "app-side-quiet";
    list.hidden = q.folded;
    for (const it of q.items) {
      if (it.kind === "project") list.append(projectRow(it.project));
      else {
        // A brand whose projects are all quiet comes whole: its name, its projects, its library.
        const head = h("li", "app-side__quiet-brand", [it.brand.name]);
        head.setAttribute("aria-hidden", "true");
        list.append(head, ...it.brand.projects.map(projectRow));
        const lib = libraryRow(it.brand);
        if (lib) list.append(lib);
      }
    }
    const label = [h("span", "app-side__label", ["Quiet ", h("span", "app-side__quiet-n", [`· ${q.count}`])]), sr(" (projects untouched for 4 weeks or more)")];
    return h("div", "app-side__brand app-side__quiet", [foldButton("quiet", label, q.folded, false, list.id, "app-side__grp app-side__quiet-head"), list]);
  };

  // Chat's collapsed pane (part 5): the sidebar becomes an icon rail, with the faces of the most
  // recent threads under the top rows. The thread on screen has the active row's soft pill.
  const rail = h("div", "app-rail");
  rail.hidden = true;
  function setRail(items: RailItem[] | null, o: { current?: string | null; onExpand?: () => void } = {}): void {
    document.body.classList.toggle("has-rail", !!items);
    rail.hidden = !items;
    if (!items) return rail.replaceChildren();
    const expand = h("button", "row app-side__row app-rail__expand", [icon("pane", 18), h("span", "app-side__label", ["Show Chats"])]);
    expand.type = "button";
    expand.setAttribute("aria-label", "Show the Chats list, [");
    expand.title = "Show the Chats list  [";
    if (o.onExpand) expand.addEventListener("click", o.onExpand);
    const label = h("p", "app-rail__label", ["Recent"]);
    const list = h(
      "ul",
      "app-side__list app-rail__list",
      items.map((it) => {
        const faces = h("span", "app-rail__faces", it.who.slice(0, 2).map((w) => face({ name: w.name, role: w.role, id: w.id, size: 28, decorative: true })));
        faces.setAttribute("aria-hidden", "true");
        const tip = h("span", "app-rail__tip", [h("strong", "", [it.title]), h("span", "", [it.line])]);
        tip.setAttribute("aria-hidden", "true");
        const a = h("a", "row app-side__row app-rail__face", [faces, tip, sr(`${it.title}${it.line ? `, ${it.line}` : ""}`)]);
        a.href = it.href;
        if (it.dot) {
          const d = h("span", `app-rail__dot app-rail__dot--${it.dot}`);
          d.setAttribute("aria-hidden", "true");
          a.append(d);
        }
        if (it.id === o.current) a.setAttribute("aria-current", "page");
        return h("li", "", [a]);
      }),
    );
    list.setAttribute("aria-label", "Recent conversations");
    rail.replaceChildren(expand, label, list);
  }

  let model: SideModel;
  let rulesOff = 0;
  /** Map my servers' proposal waiting for the owner (GET /api/shell's mapWaiting), or null before it's read. */
  let mapWaiting: MapWaiting | null = null;
  /** The Projects head's menu (Organise projects, Map my servers) is open. */
  let projectsMenu = false;
  const groups = () => (data.projects ? sideGroups(data.projects) : []);
  function draw(): void {
    model = sideModel({ current, projectId, brandId, waiting: data.waiting, lessonWaits: data.lessonWaits, groups: groups(), states: data.states, ...(data.activity ? { activity: data.activity } : {}), now: Date.now(), team: data.team, fold, ...(data.role ? { role: data.role } : {}) });
    const topList = h("ul", "app-side__list", model.top.map(linkRow));
    // The Needs you count hops in once when it grows.
    if (countHop) topList.querySelector(".app-side__count")?.classList.add("is-hop");
    // Projects: a folding section with each brand's group, its projects and its library.
    const projectsBody = h("div", "app-side__group");
    projectsBody.id = "app-side-projects";
    projectsBody.hidden = model.projectsFolded;
    const waits = mapLinkText(mapWaiting);
    // Part 8b: New project, Organise and Map my servers are the owner's.
    const owner = (data.role ?? "owner") === "owner";
    if (data.projects && model.empty && !model.groups.length) {
      const map = h("a", "pill pill--secondary", [waits ?? "Map my servers"]);
      map.href = "/map-servers.html";
      projectsBody.append(h("div", "app-side__empty", [h("span", "", ["No projects yet."]), ...(owner ? [map] : [])]));
    } else {
      projectsBody.append(...model.groups.map(brandGroup));
      if (model.quiet) projectsBody.append(quietGroup(model.quiet));
      // A proposal not created yet stays in reach once there are projects.
      if (waits) {
        const a = h("a", "row app-side__project app-side__map", [h("span", "app-side__pmark", [icon("servers", 12)]), h("span", "app-side__label", [waits])]);
        a.href = "/map-servers.html";
        if (current === "servers" && location.pathname.endsWith("/map-servers.html")) a.setAttribute("aria-current", "page");
        projectsBody.append(a);
      }
    }
    const anyWaiting = model.groups.some((g) => g.waiting);
    // A + at the head's right end opens New project, folded or not: beside the
    // fold button, never inside it, so a tap on it doesn't fold.
    const add = h("a", "app-side__add", [icon("plus", 16)]);
    add.href = "/new-project.html";
    add.setAttribute("aria-label", "New project");
    add.title = "New project";
    // The head's menu: the ways to reorganise, reachable whatever projects there are.
    const menu = h("ul", "app-ws__menu app-side__menu");
    menu.id = "app-side-projects-menu";
    menu.hidden = !projectsMenu;
    const menuLink = (text: string, href: string) => {
      const a = h("a", "row", [text]);
      a.href = href;
      return h("li", "", [a]);
    };
    menu.append(menuLink("Organise projects", "/organise.html"), menuLink(waits ? `Map my servers · ${mapWaiting!.open} waiting` : "Map my servers", "/map-servers.html"));
    const more = h("button", "app-side__add app-side__more", [icon("more", 16)]);
    more.type = "button";
    more.setAttribute("aria-label", "Organise");
    more.title = "Organise projects, Map my servers";
    more.setAttribute("aria-expanded", String(projectsMenu));
    more.setAttribute("aria-controls", menu.id);
    more.addEventListener("click", () => {
      projectsMenu = !projectsMenu;
      draw();
      side.querySelector<HTMLElement>(projectsMenu ? "#app-side-projects-menu a" : ".app-side__more")?.focus();
    });
    menu.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      // Only the menu closes: on a phone the drawer is a modal dialog that Escape would close too.
      e.preventDefault();
      e.stopPropagation();
      projectsMenu = false;
      draw();
      side.querySelector<HTMLElement>(".app-side__more")?.focus();
    });
    const head = h("div", "app-side__sec-row", [foldButton("projects", [h("span", "app-side__label", ["Projects"])], model.projectsFolded, model.projectsFolded && anyWaiting, projectsBody.id, "app-side__sec-head"), ...(owner ? [more, add, menu] : [])]);
    const projects = h("div", "app-side__sec", [head, projectsBody]);
    // Setup: Connections, Servers, Tools and Lessons, folding, right after Projects (no Budgets:
    // the owner dropped budgets, 1 Dec).
    const setupList = h("ul", "app-side__list");
    setupList.id = "app-side-setup";
    setupList.setAttribute("aria-label", "Setup");
    setupList.hidden = model.setup.folded;
    setupList.append(...model.setup.rows.map(linkRow));
    // While any watchdog rule is off: one calm line under Setup (the switches' page goes with
    // the safety cleanup; the line stays, unlinked).
    const offText = rulesOffText(rulesOff);
    if (offText) setupList.append(h("li", "", [h("p", "app-side__note t13", [offText])]));
    const setup = h("div", "app-side__sec", [foldButton("setup", [h("span", "app-side__label", ["Setup"])], model.setup.folded, false, setupList.id, "app-side__sec-head"), setupList]);
    // Team and Company, under Projects.
    const lowerList = h("ul", "app-side__list app-side__lower", model.lower.map(linkRow));
    // Part 8b: a member has no Setup at all; an admin's holds Members only.
    body.replaceChildren(topList, rail, projects, lowerList, ...(model.setup.rows.length ? [setup] : []));
    setupItem.hidden = (data.role ?? "owner") !== "owner";
    drawHead();
    const b = badgeText(data.waiting);
    menuButton.setAttribute("aria-label", b ? `Menu, ${b} waiting for you` : "Menu");
    menuBadge.textContent = b ?? "";
    menuBadge.hidden = !b;
    drawTabbar(b);
    // Each moment plays once: a later draw (a fold, a title) doesn't play it again.
    moments = {};
    countHop = false;
  }

  // The panel and its header row -----------------------------------------------------------
  const menuBadge = h("span", "app-menu-button__badge");
  menuBadge.setAttribute("aria-hidden", "true");
  const menuButton = h("button", "ib app-menu-button", [icon("menu", 20), menuBadge]);
  menuButton.type = "button";
  menuButton.setAttribute("aria-label", "Menu");
  menuButton.setAttribute("aria-controls", side.id);
  menuButton.setAttribute("aria-expanded", "false");
  const crumb = h("span", "app-head__crumb");
  const title = h("p", "app-head__title");
  const headFind = iconButton("find", "Find anything", "app-head__phone");
  const headTell = iconButton("tell", "Tell the Tech Lead", "app-head__phone");
  const actions = h("span", "app-head__actions");
  const idSpan = h("span", "mono app-head__id");
  idSpan.hidden = true;
  const status = h("span", "app-head__status");
  status.hidden = true;
  const tabsSlot = h("span", "app-head__tabs");
  const header = h("header", "app-top app-head", [menuButton, crumb, idSpan, title, status, tabsSlot, h("span", "app-head__space"), actions, headFind, headTell]);
  // On a phone the tab row is its own row under the top line.
  const phoneTabs = h("div", "app-ptabs");
  function drawHead(): void {
    const t = titleOverride ?? (() => {
      const p = pageHead(current, projectPage?.id ?? projectId, groups(), brandId);
      if (projectPage && p.title === PAGE_TITLES[current]) p.title = projectPage.name;
      const g = groups().find((x) => x.name === p.crumb);
      // A project's crumb is its brand, which opens the brand's library (change 6); none without a brand.
      return { title: p.title, crumb: p.crumb && g ? { text: p.crumb, href: g.id ? `/library.html?brand=${encodeURIComponent(g.id)}` : "/" } : null };
    })();
    title.textContent = t.title;
    const o = titleOverride;
    idSpan.textContent = o?.id ?? "";
    idSpan.hidden = !o?.id;
    // A record's header has its name (PHO-12): on a phone that stands in for the title (N2).
    header.classList.toggle("has-id", !!o?.id);
    if (o?.status) {
      const dot = h("span", `app-head__dot app-head__dot--${o.status.tone}`);
      dot.setAttribute("aria-hidden", "true");
      status.replaceChildren(dot, o.status.text);
      status.hidden = false;
    } else status.hidden = true;
    if (t.crumb) {
      // A crumb never links to the page it is on (change 15): then it is its name only.
      const self = new URL(t.crumb.href, location.href);
      const here = self.pathname === location.pathname && self.search === location.search;
      const a = here ? h("span", "app-head__crumb-link app-head__crumb-here", [t.crumb.text]) : h("a", "app-head__crumb-link", [t.crumb.text]);
      if (a instanceof HTMLAnchorElement) a.href = t.crumb.href;
      const sep = h("span", "app-head__sep", ["›"]);
      sep.setAttribute("aria-hidden", "true");
      crumb.replaceChildren(a, sep);
    } else crumb.replaceChildren();
    // frame-title (review 2): the bar keeps crumbs and page actions only. On a page with its own
    // 28 px title (plainHead) the name shows here only as the end of a crumb ("Team › Duuni").
    header.classList.toggle("has-crumb", !!t.crumb);
  }

  // The phone's bottom bar (docs/plans/simple-nav.md): Work with the yellow count, Projects, More.
  const tabbar = h("nav", "app-tabbar");
  tabbar.setAttribute("aria-label", "Main");
  function drawTabbar(badge: string | null): void {
    const on = phoneTabOf(current, projectId);
    const owner = (data.role ?? "owner") === "owner";
    tabbar.replaceChildren(
      ...PHONE_TABS.map((t) => {
        const mark = h("span", "app-tabbar__icon", [icon(t.icon, 22)]);
        const a = h("a", "app-tabbar__tab", [mark, h("span", "app-tabbar__label", [t.label])]);
        a.href = t.href;
        a.dataset.tab = t.id;
        if (t.id === on) a.setAttribute("aria-current", "page");
        if (t.id === "work" && badge && owner) {
          const c = h("span", "app-tabbar__count", [badge]);
          c.setAttribute("aria-hidden", "true");
          mark.append(c);
          a.append(sr(` (${badge} waiting for you)`));
        }
        return a;
      }),
    );
  }

  const panel = h("div", "app-panel");
  document.querySelector("body > header.setup-top")?.remove();
  for (const n of [...document.body.childNodes]) {
    if (n instanceof HTMLScriptElement || n instanceof HTMLDialogElement) continue;
    panel.append(n);
  }
  panel.prepend(header, phoneTabs);
  document.body.prepend(side, panel);
  document.body.append(tabbar);
  document.body.classList.add("has-app-nav");

  // The drawer, on a phone: the same sidebar in a dialog.
  const drawer = h("dialog", "app-drawer");
  drawer.setAttribute("aria-label", "Menu");
  document.body.append(drawer);
  const phone = matchMedia(PHONE);
  const openDrawer = () => {
    if (!phone.matches || drawer.open) return;
    drawer.append(side);
    drawer.showModal();
    // On a phone Back closes the drawer first, and a row opened from it leaves no drawer behind.
    backCloses(drawer);
    menuButton.setAttribute("aria-expanded", "true");
    (side.querySelector<HTMLElement>("[aria-current='page']") ?? side.querySelector<HTMLElement>("a, button"))?.focus();
  };
  drawer.addEventListener("close", () => {
    document.body.insertBefore(side, panel);
    menuButton.setAttribute("aria-expanded", "false");
    if (phone.matches) menuButton.focus();
  });
  drawer.addEventListener("click", (e) => {
    if (e.target === drawer) drawer.close();
  });
  phone.addEventListener?.("change", () => {
    if (!phone.matches && drawer.open) drawer.close();
  });
  menuButton.addEventListener("click", openDrawer);

  // Tell Duuni: a line to the Tech Lead from anywhere ---------------------------------------
  const lead = () => leadOf(data.team);
  let tellTo: TalkTo | null = null;
  let onTold: (() => void) | null = null;
  // A project's own pages write into that project's chat.
  const pageTalk = (): TalkTo | null => {
    if (tellTo) return tellTo;
    if (!projectId) return null;
    const p = groups().flatMap((g) => g.projects).find((x) => x.id === projectId);
    return p ? { project: { id: p.id, name: p.name } } : null;
  };
  const openTell = (text = "", toArg?: TalkTo) => {
    if (drawer.open) drawer.close();
    const who = lead();
    const d = h("dialog", "tell");
    d.setAttribute("aria-label", who ? `Tell ${who.name}` : "Tell the Tech Lead");
    d.addEventListener("close", () => d.remove());
    d.addEventListener("click", (e) => e.target === d && d.close());
    if (!who) {
      const hire = h("a", "pill pill--primary", ["Hire a Tech Lead"]);
      hire.href = "/hire.html";
      const close = h("button", "pill pill--ghost", ["Not now"]);
      close.type = "button";
      close.addEventListener("click", () => d.close());
      d.append(h("p", "tell__to", ["There is no Tech Lead on the team yet, so there is no one to tell."]), h("div", "tell__foot", [h("span", "tell__space"), close, hire]));
    } else {
      const faceEl: FaceElement = face({ name: who.name, role: who.role, id: who.id, size: 24, decorative: true });
      const input = h("input", "tell__input");
      input.id = "tell-say";
      input.type = "text";
      input.autocomplete = "off";
      input.placeholder = `Tell ${who.name}…`;
      input.value = text;
      const label = h("label", "crew-sr", [`Tell ${who.name}`]);
      label.htmlFor = input.id;
      const to: TalkTo = toArg ?? pageTalk() ?? { agent: { id: who.id, name: who.name } };
      const said = h("p", "tell__said");
      said.setAttribute("role", "status");
      const send = h("button", "pill pill--primary", ["Send"]);
      send.type = "submit";
      const form = h("form", "tell__form", [h("p", "tell__to", [faceEl, `To ${who.name}, ${who.role}`]), label, input, h("div", "tell__foot", [h("span", "tell__hint", [`${who.name} answers ${talkWhere(to)} and turns work into a plan you approve.`]), send]), said]);
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const t = input.value.trim();
        if (!t) return input.focus();
        send.disabled = true;
        faceEl.setState("think");
        said.textContent = "Sending…";
        // It goes into the chat you are in, and you stay where you are (step 14).
        // A new conversation in that context (part 5), and you stay where you are (step 14).
        void request("/api/chats", { method: "POST", body: tellBody(to, who.id, t) })
          .then((r) => {
            const id = r.status === 201 ? toldThread(r.body) : null;
            if (!id) return Promise.reject(new Error(String(r.status)));
            d.close();
            toast(`Sent to ${who.name} ${talkWhere(to)}.`, undefined, { label: "Open the chat", href: `/chat.html?thread=${encodeURIComponent(id)}` });
            onTold?.();
          })
          .catch(() => {
            send.disabled = false;
            faceEl.setState("idle");
            said.textContent = `That didn't reach ${who.name}. Your words are still here; try again.`;
          });
      });
      d.append(form);
      queueMicrotask(() => input.focus());
    }
    document.body.append(d);
    d.showModal();
    backCloses(d);
  };

  // ⌘K: find anything.
  const finderSource = {
    projects: () => groups().flatMap((g) => g.projects.map((p) => ({ id: p.id, name: p.name, brand: g.id ? g.name : null, href: projectHref(p.id) }))),
    lead: () => lead()?.name ?? null,
    ask: (t: string) => openTell(t),
    extra: () => [TELL_COMMAND(lead()?.name ?? null, () => openTell())],
    names: () => loadNames().then((d) => d?.entries ?? []),
  };
  const find = () => {
    if (drawer.open) drawer.close();
    openFinder(finderSource);
  };
  for (const b of [sideFind, headFind]) b.addEventListener("click", find);
  for (const b of [sideTell, headTell]) b.addEventListener("click", () => openTell());
  // The Tell buttons say whom they tell: the team's Tech Lead, once the team is read.
  const drawTell = () => {
    const who = tellWho(lead());
    sideTell.setAttribute("aria-label", `Tell ${who}, C`);
    headTell.setAttribute("aria-label", `Tell ${who}`);
  };
  drawTell();

  let afterG = 0;
  document.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement | null;
    const typing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if (document.querySelector("dialog[open]:not(.app-drawer)") && !(e.metaKey || e.ctrlKey)) return;
    const k = shellKey({ key: e.key, metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey, typing }, Date.now() - afterG < 1200);
    if (!k) return;
    if (k === "go") {
      afterG = Date.now();
      return;
    }
    e.preventDefault();
    afterG = 0;
    if (k === "palette") find();
    else if (k === "tell") openTell();
    else if (k === "needs") location.assign("/work.html");
  });

  // Data: drawn from the cache at once, then read again ---------------------------------------
  draw();
  const setWaiting = (n: number | null) => {
    data = { ...data, waiting: n };
    draw();
    save();
  };
  // Everything the nav draws, in one request (GET /api/shell): projects and their states, the
  // waiting count, the team with its faces, watchdog rules off, Map my servers waiting.
  const readShell = async () => {
    const { status, body: b } = await request("/api/shell");
    const sh = shellOf(status, b);
    if (!sh) {
      if (status === 401 && (opts.fetchWaiting ?? true)) setWaiting(null);
      return;
    }
    // The faces the owner gave Weemuus: every face drawn after this uses them.
    setSavedFaces(sh.faces as Record<string, SavedFace>);
    setFaceWays(sh.ways);
    setVoices(sh.voices);
    // What changed since the last read (or the last page's): played once on this draw.
    moments = momentsOf(data.activity, sh.activity);
    countHop = (opts.fetchWaiting ?? true) && data.waiting !== null && sh.waiting > data.waiting;
    data = { ...data, faces: sh.faces as Record<string, SavedFace>, ways: sh.ways, voices: sh.voices, projects: sh.projects, states: sh.states, activity: sh.activity, team: sh.team, role: sh.role, ...((opts.fetchWaiting ?? true) ? { waiting: sh.waiting, lessonWaits: sh.lessonWaits } : {}) };
    rulesOff = sh.rulesOff;
    mapWaiting = sh.mapWaiting;
    draw();
    drawTell();
    save();
  };
  const teamRead = readShell();
  const refreshProjects = readShell;
  // Live: the shell is read again every 15 s while the page is in view (as Needs you reads its
  // list), and at once when the page comes back, so a run that starts or ends, or a card that
  // opens, shows in the nav without a reload.
  let reading = false;
  const readAgain = () => {
    if (reading || document.visibilityState !== "visible") return;
    reading = true;
    void readShell()
      .catch(() => undefined)
      .finally(() => {
        reading = false;
      });
  };
  setInterval(readAgain, SHELL_POLL_MS);
  document.addEventListener("visibilitychange", readAgain);
  // A tap outside the Projects head's menu closes it.
  document.addEventListener("click", (e) => {
    if (!projectsMenu || (e.target instanceof Node && (e.target as Element).closest?.(".app-side__sec-row"))) return;
    projectsMenu = false;
    draw();
  });
  const setTitle = (t: string, c: { text: string; href: string } | null = null, more: { id?: string | null; status?: { text: string; tone: string } | null } = {}) => {
    titleOverride = { title: t, crumb: c, id: more.id ?? null, status: more.status ?? null };
    drawHead();
  };
  mounted = {
    setWaiting,
    setLessonWaits: (on: boolean) => {
      data = { ...data, lessonWaits: on };
      draw();
      save();
    },
    refreshProjects,
    role: async () => {
      await teamRead.catch(() => undefined);
      return data.role ?? "owner";
    },
    menuButton,
    setTitle,
    setActions: (...nodes: HTMLElement[]) => {
      actions.replaceChildren(...nodes);
      header.classList.toggle("has-actions", nodes.length > 0);
    },
    setProject: (id: string, cur: ProjectTab, name: string) => {
      projectPage = { id, name };
      projectId = id;
      titleOverride = null;
      draw();
      tabsSlot.replaceChildren(projectTabs(id, cur, name));
      phoneTabs.replaceChildren(projectTabs(id, cur, name));
      header.classList.add("has-tabs");
      drawHead();
    },
    markProject: (id: string | null) => {
      if (projectId === id) return;
      projectId = id;
      draw();
    },
    tell: (t?: string, to?: TalkTo) => openTell(t ?? "", to),
    setTellTo: (to: TalkTo | null, onSent?: () => void) => {
      tellTo = to;
      onTold = onSent ?? null;
    },
    plainHead: () => document.body.classList.add("head-plain"),
    setRail,
    lead: () => lead(),
    ready: () => teamRead,
    team: () => data.team,
  };
  return mounted;
}


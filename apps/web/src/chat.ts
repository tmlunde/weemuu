// Chat (part 5 desktop direction A, phone direction B): one page
// for every thread, chat.html?thread=… (?agent=, ?project=, ?task= open or start one in that
// context; chat-view.ts startOf).
//   - Wide: the app nav, the Chats pane (search, filter chips, Needs you, Pinned, Recent), the
//     thread. The pane folds with its button, [ or ⌘\ (⌘\ while typing too), remembered per
//     viewer; folded, the nav is an icon rail with the 4 most recent threads' faces.
//   - Phone: one thread; its title opens the same list as a sheet.
//   - The thread: its title (rename it), the context chip, with whom and Add a Weemuu, "N more
//     on PHO-41". Tool calls fold ("Looked at photon02 · 5 tool calls · 41 s"); a Weemuu↔Weemuu
//     ask is a card that opens that thread, read-only; one stop line when Claude is signed out or
//     the usage limit is reached. The composer's mode pill sets this thread's mode.
//   - ⌘K switches between threads, Weemuus, projects and tasks; ⌘↵ starts a conversation about one.
// The reply streams (live-reply.ts, GET /api/chats/:id/live) while the thread is read again every
// 2 s. Every call goes through request(). Agent text is drawn with textContent (rich-text.ts).
import { attacher, dropFiles, filesView, type Attacher } from "./attach.ts";
import { boardCard } from "./board-card.ts";
import { isBoardCard } from "./board-view.ts";
import "@workforce/ui/styles.css";
import "./base.css";
import "./setup-steps.css";
import "./first-run.css";
import "./setup-done.css";
import "./chats-list.css";
import "./chat-thread.css";
import "./chat-extras.css";
import "./project-head.css";
import "./project-thread.css";
import "./project-composer.css";
import "./project-context.css";
import "./chat.css";
import { actionPill, applyHand, avatar, castHand, LINE_ICONS, type Hand } from "@workforce/ui";
import { chatGroups, contextChip, faces, threadRows } from "./chats-parts.ts";
import {
  askWords,
  COLLAPSE_KEY,
  FILTERS,
  foldText,
  isCollapseKey,
  isCreated,
  isPane,
  isPosted,
  isThread,
  joinerOf,
  modeOf,
  moreText,
  parseCollapsed,
  railFaces,
  sections,
  startOf,
  stopAction,
  switcherHits,
  threadHref,
  personLine,
  threadControls,
  whoAnswersText,
  withText,
  coffeeSub,
  faceState,
  faceWords,
  keepBox,
  TASK_START,
  type Draft,
  type Filter,
  type Hit,
  type Message,
  type Pane,
  type Thread,
  type Who,
  giverOf,
  handoffOf,
  handoffStatus,
} from "./chat-view.ts";
import { chatsError, checkDraft, MAX_MESSAGE, stampText } from "./chats-view.ts";
import { loadClaudeBanner } from "./claude-banner.ts";
import { followThread, type Follow } from "./follow.ts";
import { memberHead } from "./guest-line.ts";
import { signInHref } from "./home-view.ts";
import { liveReply, type LiveReply } from "./live-reply.ts";
import { mountNav } from "./nav.ts";
import { nowPanel } from "./now-panel.ts";
import "./now-panel.css";
import type { NamesPayload } from "./composer-names.ts";
import { loadNameKeys, nameLinks, typedLinks } from "./name-links.ts";
import { attachNames, type NamesComposer } from "./names-composer.ts";
import { loadNames } from "./names-data.ts";
import { request } from "./request.ts";
import { richText } from "./rich-text.ts";
import { runTrail } from "./run-trail.ts";
import { trailFrom } from "./run-trail-view.ts";
import type { AgentMode } from "./team-view.ts";
import { voiceButton } from "./voice.ts";
import { MODE_CHOICES, modeLabel } from "./weemuu-view.ts";
import { chatSound } from "./chat-sound.ts";
import { h } from "./work-parts.ts";
import { itemCard, type Item } from "./item-card.ts";


const POLL_MS = 2000;
/** An open task's thread with nothing running: read again this often, for the turn a handoff starts. */
const SLOW_POLL_MS = 5000;
const PHONE = matchMedia("(max-width: 759px)");
const SVG = "http://www.w3.org/2000/svg";

const nav = mountNav("chats");
/** Part 8b: only the owner answers asks and sets a thread's mode; anyone else sees them read-only (threadControls). */
let owner = true;
let controls = threadControls("owner");
void nav.role().then((r) => {
  owner = r === "owner";
  controls = threadControls(r);
  // Draw the thread again with only the controls that work for them.
  if (!owner && (current || draft)) render();
});
nav.plainHead();
const main = document.getElementById("chat")!;
main.classList.add("project-page", "chat-app");

function icon(name: keyof typeof LINE_ICONS, size = 18): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  for (const [k, v] of Object.entries({ width: String(size), height: String(size), viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.6", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) svg.setAttribute(k, v);
  for (const d of LINE_ICONS[name]) {
    const p = document.createElementNS(SVG, "path");
    p.setAttribute("d", d);
    svg.append(p);
  }
  return svg;
}
function iconButton(name: keyof typeof LINE_ICONS, label: string, className = ""): HTMLButtonElement {
  const b = h("button", `ib ${className}`.trim(), [icon(name)]);
  b.type = "button";
  b.setAttribute("aria-label", label);
  b.title = label;
  return b;
}
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, v: string): void {
  try {
    localStorage.setItem(key, v);
  } catch {
    // Private window: it opens unfolded next time.
  }
}
const said = h("p", "sr-only");
said.setAttribute("role", "status");
const say = (t: string) => (said.textContent = t);

// Sound in chat: off until the owner turns it on in a thread's head (chat-sound.ts).
const sound = chatSound();

// State -------------------------------------------------------------------------------------
let pane: Pane | null = null;
let filter: Filter = "all";
let query = "";
let collapsed = parseCollapsed(read(COLLAPSE_KEY));
let current: Thread | null = null;
let draft: (Draft & { mode: AgentMode | null }) | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let failures = 0;
let gen = 0;
let banner: HTMLElement | null = null;

// Now: what the thread's Weemuu is doing, beside the thread (its button, or the ] key); on a phone in its place.
const NOW_KEY = "weemuu.now.open";
let nowOpen = read(NOW_KEY) === "1";
let now: { id: string; panel: ReturnType<typeof nowPanel> } | null = null;
const nowAside = h("aside", "chat-now");
nowAside.id = "chat-now";
function nowButton(): HTMLButtonElement {
  // The word alone: a key cap beside it read as a bracket in the head ("Now  ]").
  const b = h("button", "ctx-toggle chat-now__toggle", [h("span", "ctx-toggle__word", ["Now"])]);
  b.type = "button";
  b.setAttribute("aria-keyshortcuts", "]");
  b.setAttribute("aria-controls", nowAside.id);
  b.setAttribute("aria-expanded", String(nowOpen));
  b.addEventListener("click", () => setNow(!nowOpen));
  return b;
}
function setNow(on: boolean): void {
  nowOpen = on && !!now;
  write(NOW_KEY, nowOpen ? "1" : "0");
  main.classList.toggle("chat-app--now", nowOpen);
  nowAside.hidden = !nowOpen;
  now?.panel.setVisible(nowOpen);
  document.querySelectorAll(".chat-now__toggle").forEach((b) => b.setAttribute("aria-expanded", String(nowOpen)));
}
/** Now follows the thread's first Weemuu. */
function nowFor(who: Who | null): void {
  if (now?.id === who?.id) return setNow(nowOpen);
  now?.panel.setVisible(false);
  now = who ? { id: who.id, panel: nowPanel(who.id, who.name) } : null;
  nowAside.replaceChildren(...(now ? [now.panel.el] : []));
  nowAside.setAttribute("aria-label", who ? `What ${who.name} is doing now` : "Now");
  setNow(nowOpen);
}

// The page's frame: the pane and the thread -------------------------------------------------
const paneList = h("div", "chat-pane__list");
const search = h("input", "chat-pane__search");
search.type = "search";
search.placeholder = "Search chats";
search.setAttribute("aria-label", "Search chats");
const chips = h("div", "chat-chips");
chips.setAttribute("role", "group");
chips.setAttribute("aria-label", "Show");
const newButton = iconButton("plus", "New conversation", "chat-pane__new");
const foldButton = iconButton("pane", "Hide the Chats list, [", "chat-pane__fold");
const paneHead = h("div", "chat-pane__head", [h("h2", "chat-pane__title", ["Chats"]), newButton, foldButton]);
const searchRow = h("div", "chat-pane__searchrow", [icon("find", 16), search, h("kbd", "chat-kbd", ["⌘K"])]);
const paneEl = h("aside", "chat-pane", [paneHead, searchRow, chips, paneList]);
paneEl.setAttribute("aria-label", "Chats");
const threadEl = h("section", "chat-thread");
nowAside.hidden = true;
main.replaceChildren(paneEl, threadEl, nowAside, said);

function drawChips(into: HTMLElement, after: () => void): void {
  into.replaceChildren(
    ...FILTERS.map((f) => {
      const b = h("button", "chat-chip", [f.label]);
      b.type = "button";
      b.setAttribute("aria-pressed", String(filter === f.id));
      b.addEventListener("click", () => {
        filter = f.id;
        after();
      });
      return b;
    }),
  );
}

function paneGroups(idPrefix: string): HTMLElement[] {
  if (!pane) return [];
  const s = sections(pane.threads, filter, query);
  const groups = chatGroups(s, Date.now(), current?.thread.id ?? null, idPrefix);
  if (!groups.length) return [h("p", "chat-pane__empty", [query.trim() ? "No conversation matches." : "No conversations here yet."])];
  return groups;
}

function drawPane(): void {
  drawChips(chips, drawPane);
  paneList.replaceChildren(...paneGroups("chats"));
  main.classList.toggle("chat-app--folded", collapsed);
  foldButton.setAttribute("aria-expanded", String(!collapsed));
  nav.setRail(collapsed && pane && !PHONE.matches ? railFaces(pane.threads).map((r) => ({ ...r, href: threadHref(r.id) })) : null, { current: current?.thread.id ?? null, onExpand: () => setCollapsed(false) });
  drawHeadRecent();
}

function setCollapsed(on: boolean): void {
  collapsed = on;
  write(COLLAPSE_KEY, on ? "1" : "0");
  drawPane();
  say(on ? "Chats list hidden." : "Chats list shown.");
}
foldButton.addEventListener("click", () => setCollapsed(true));
search.addEventListener("input", () => {
  query = search.value;
  drawPane();
});
newButton.addEventListener("click", () => startDraft({ members: pane?.leadId ? [pane.leadId] : [], projectId: null, task: null }));

/** Pane rows open a thread in place; a modified click opens a new tab as links do. */
document.addEventListener("click", (e) => {
  const a = (e.target as HTMLElement | null)?.closest<HTMLAnchorElement>("a[data-thread]");
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  e.preventDefault();
  document.querySelector<HTMLDialogElement>("dialog.chat-sheet[open]")?.close();
  void openThread(a.dataset.thread!, true);
});
addEventListener("popstate", () => void route());

async function loadPane(): Promise<boolean> {
  const r = await request("/api/chats");
  if (r.status !== 200 || !isPane(r.body)) {
    failed(r.status, r.body);
    return false;
  }
  pane = r.body;
  drawPane();
  return true;
}

function failed(status: number, body: unknown): void {
  const { text, signIn, action } = chatsError(status === 200 ? 500 : status, body);
  const alert = h("p", "setup__alert", [text]);
  alert.setAttribute("role", "alert");
  const next = signIn ? Object.assign(h("a", "pill pill--primary", ["Sign in"]), { href: signInHref(location) }) : action ? Object.assign(h("a", "pill", [action.label]), { href: action.href }) : null;
  // The menu stays in reach on a phone, where the page's own head replaces the app's top line.
  threadEl.replaceChildren(h("header", "chat-head", [nav.menuButton]), h("div", "chat__failed", [h("h1", "", ["Chat"]), alert, ...(next ? [next] : [])]));
}

// The thread's head -------------------------------------------------------------------------
const headRecent = h("div", "chat-head__recent");
function drawHeadRecent(): void {
  // Header faces show only while the pane is folded (round 2 b).
  if (!collapsed || !pane || PHONE.matches) return void headRecent.replaceChildren();
  const find = h("button", "chat-head__find", [icon("find", 14), h("span", "", ["⌘K"])]);
  find.type = "button";
  find.setAttribute("aria-label", "Switch conversation, ⌘K");
  find.addEventListener("click", () => openSwitcher());
  headRecent.replaceChildren(
    ...railFaces(pane.threads, 5).map((r) => {
      const a = h("a", "chat-head__face", [faces(r.who.slice(0, 1), 28)]);
      a.href = threadHref(r.id);
      a.dataset.thread = r.id;
      a.title = `${r.title} · ${r.line}`;
      a.setAttribute("aria-label", `${r.title}, ${r.line}`);
      if (r.id === current?.thread.id) a.setAttribute("aria-current", "page");
      if (r.dot) a.append(Object.assign(h("span", `chat-dot chat-dot--${r.dot}`), { ariaHidden: "true" }));
      return a;
    }),
    find,
  );
}

function popover(anchor: HTMLElement, body: HTMLElement[], label: string): void {
  document.querySelector(".chat-pop")?.remove();
  const pop = h("div", "chat-pop", body);
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", label);
  anchor.after(pop);
  const close = (e: Event) => {
    if (e instanceof KeyboardEvent ? e.key === "Escape" : !pop.contains(e.target as Node) && e.target !== anchor) {
      pop.remove();
      document.removeEventListener("click", close, true);
      document.removeEventListener("keydown", close, true);
      if (e instanceof KeyboardEvent) anchor.focus();
    }
  };
  setTimeout(() => {
    document.addEventListener("click", close, true);
    document.addEventListener("keydown", close, true);
  });
  pop.querySelector<HTMLElement>("button, a, input")?.focus();
}

/** Add a Weemuu: the team's live Weemuus not in it yet. */
function addMenu(anchor: HTMLElement, inIt: string[], add: (id: string) => void): void {
  const left = (pane?.agents ?? []).filter((a) => !inIt.includes(a.id));
  popover(
    anchor,
    left.length
      ? left.map((a) => {
          const b = h("button", "chat-pop__row", [avatar({ name: a.name, role: a.role, id: a.id, size: 24, decorative: true }), h("span", "", [a.name]), h("span", "chat-pop__muted", [a.role])]);
          b.type = "button";
          b.addEventListener("click", () => {
            document.querySelector(".chat-pop")?.remove();
            add(a.id);
          });
          return b;
        })
      : [h("p", "chat-pop__muted", ["Everyone on the team is in it."])],
    "Add a Weemuu",
  );
}

/** Add a project: a thread started without one gets one, so its Weemuus read that project's files. */
function projectMenu(anchor: HTMLElement, pick: (id: string, name: string) => void): void {
  const all = pane?.projects ?? [];
  popover(
    anchor,
    all.length
      ? all.map((p) => {
          const b = h("button", "chat-pop__row", [h("span", "", [p.name])]);
          b.type = "button";
          b.addEventListener("click", () => {
            document.querySelector(".chat-pop")?.remove();
            pick(p.id, p.name);
          });
          return b;
        })
      : [h("p", "chat-pop__muted", ["No projects yet."])],
    "Add a project",
  );
}

function threadHead(t: Thread["thread"] | null, d: (Draft & { mode: AgentMode | null }) | null): HTMLElement {
  const who: Who[] = t ? (t.peer ? [t.peer.from, t.peer.to] : t.members) : (d?.members ?? []).map((id) => pane?.agents.find((a) => a.id === id)).filter((a): a is NonNullable<typeof a> => !!a);
  // Phone: the title is the switcher (direction B). Wide: it is the title, with a pen to rename.
  const titleText = t?.title ?? "New conversation";
  // One h1: its words on a wide screen, the switcher button on a phone.
  const sheet = h("button", "chat-head__switch", [titleText, h("span", "chat-head__caret", ["▾"])]);
  sheet.type = "button";
  sheet.setAttribute("aria-label", `${titleText}. Switch conversation`);
  sheet.addEventListener("click", openSheet);
  const title = h("h1", "chat-head__h1", [h("span", "chat-head__title", [titleText]), sheet]);
  title.id = "chat-title";
  const titleRow = h("div", "chat-head__titlerow", [title]);
  if (t && !t.peer) {
    if (controls.rename) {
      const pen = iconButton("pen", "Rename this conversation", "chat-head__pen");
      pen.addEventListener("click", () => rename(titleRow, t));
      titleRow.append(pen);
    }
    if (controls.pin) {
      // A pin is each person's own (crew-server chats.ts).
      const pin = iconButton("pin", t.pinned ? "Unpin" : "Pin", "chat-head__pin");
      pin.setAttribute("aria-pressed", String(t.pinned));
      pin.addEventListener("click", () => void patch(t.id, { pinned: !t.pinned }).then((ok) => ok && say(t.pinned ? "Unpinned." : "Pinned.")));
      titleRow.append(pin);
    }
  }
  const ctx = h("div", "chat-head__ctx");
  const chip = contextChip(t ?? { project: d?.projectId ? { name: pane?.projects.find((p) => p.id === d.projectId)?.name ?? "" } : null, task: d?.task ?? null });
  if (chip) {
    ctx.append(chip);
    if (d) {
      const x = iconButton("x", "Not about this", "chat-chip-x");
      x.addEventListener("click", () => {
        draft = { ...d, projectId: null, task: null };
        renderDraft();
      });
      chip.append(x);
    }
  }
  // A task's thread links to its record (part 7): its state, plan, hand-in and asks.
  if (t?.task && !d) {
    const rec = h("a", "chat-head__record", [`Open ${t.task}`]);
    rec.href = `/n.html?${encodeURIComponent(t.task)}`;
    ctx.append(rec);
  }
  if (t?.peer) ctx.append(h("span", "chat-head__with", [`${t.peer.from.name} asked ${t.peer.to.name}`]));
  else if (t) {
    ctx.append(h("span", "chat-head__with", [`with ${withText(t)}`]));
    // A coffee chat says it fades (C3).
    const sub = coffeeSub(t);
    if (sub) ctx.append(h("span", "chat-head__with chat-head__coffee", [sub]));
    if (!t.readOnly && controls.add) {
      const add = h("button", "chat-head__add", [icon("plus", 14), "Add a Weemuu"]);
      add.type = "button";
      add.addEventListener("click", () => addMenu(add, t.members.map((m) => m.id), (id) => void patch(t.id, { members: [...t.members.map((m) => m.id), id] })));
      ctx.append(add);
    }
    // No project yet (and not a task's): the owner adds one, and the Weemuus read its files.
    if (!t.readOnly && controls.mode && !t.project && !t.task) {
      const proj = h("button", "chat-head__add", [icon("plus", 14), "Add a project"]);
      proj.type = "button";
      proj.addEventListener("click", () => projectMenu(proj, (id, name) => void patch(t.id, { projectId: id }).then((ok) => ok && say(`This conversation is about ${name} now. Its Weemuus read ${name}'s files.`))));
      ctx.append(proj);
    }
  } else if (d) {
    ctx.append(h("span", "chat-head__with", ["With"]));
    for (const a of who) {
      const x = iconButton("x", `Without ${a.name}`, "chat-chip-x");
      x.addEventListener("click", () => {
        draft = { ...d, members: d.members.filter((m) => m !== a.id) };
        renderDraft();
      });
      ctx.append(h("span", "chat-member", [avatar({ name: a.name, role: a.role, id: a.id, size: 20, decorative: true }), h("strong", "", [a.name]), x]));
    }
    const add = h("button", "chat-head__add", [icon("plus", 14), "Add"]);
    add.type = "button";
    add.addEventListener("click", () => addMenu(add, d.members, (id) => ((draft = { ...d, members: [...d.members, id] }), renderDraft())));
    ctx.append(add);
  }
  if (t?.task && current?.siblings.length) {
    const more = h("button", "chat-head__more", [moreText(current.siblings.length, t.task), h("span", "chat-head__caret", ["▾"])]);
    more.type = "button";
    more.addEventListener("click", () => popover(more, [threadRows(current!.siblings, Date.now())], `More on ${t.task}`));
    ctx.append(more);
  }
  const mainCol = h("div", "chat-head__main", [titleRow, ctx]);
  if (t?.parent) {
    const up = threadLink({ id: t.parent.id, title: `‹ ${t.parent.title}` });
    up.className = "chat-head__parent";
    mainCol.prepend(up);
  }
  // Sound in chat (chat-sound.ts): where a Weemuu answers the owner, not a teammate's thread.
  const speaker = t && !t.peer ? [sound.button(who[0] ? { id: who[0].id, name: who[0].name } : null)] : [];
  return h("header", "chat-head", [nav.menuButton, faces(who.slice(0, 2), 32), mainCol, headRecent, ...speaker, ...(t && !t.peer && controls.now ? [nowButton()] : [])]);
}

function rename(row: HTMLElement, t: Thread["thread"]): void {
  const input = h("input", "chat-head__rename");
  input.value = t.title;
  input.maxLength = 120;
  input.setAttribute("aria-label", "Conversation title");
  row.replaceChildren(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (save: boolean) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (save && v && v !== t.title) void patch(t.id, { title: v }).then((ok) => ok && say("Renamed."));
    else render();
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") finish(true);
    if (e.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
}

async function patch(id: string, body: Record<string, unknown>): Promise<boolean> {
  const r = await request(`/api/chats/${encodeURIComponent(id)}`, { method: "PATCH", body });
  if (r.status !== 200) {
    say((r.body as { message?: string } | null)?.message ?? "That didn't save. Try again.");
    return false;
  }
  await Promise.all([refresh(), loadPane()]);
  return true;
}

// Messages ----------------------------------------------------------------------------------
/** Each Weemuu's own hand, from its page (GET /api/agents/<id>), read once; the cast's until then. */
const hands = new Map<string, Promise<Hand | null>>();
function handFor(el: HTMLElement, who: Who): void {
  applyHand(el, castHand(who));
  if (!hands.has(who.id))
    hands.set(
      who.id,
      request(`/api/agents/${encodeURIComponent(who.id)}`).then((r) => {
        const hand = (r.body as { hand?: Hand | null } | null)?.hand;
        return r.status === 200 && hand && typeof hand.informal === "number" && typeof hand.bounce === "number" ? hand : null;
      }),
    );
  void hands.get(who.id)!.then((hand) => hand && applyHand(el, hand));
}

function messageView(m: Message, t: Thread["thread"], now: number): HTMLLIElement {
  const li = h("li", `chat-msg chat-msg--${m.author}`);
  li.dataset.id = m.id;
  if (m.kind === "stop") {
    li.classList.add("chat-stop");
    const act = stopAction(m.stop);
    // The sentence, then its one action as the yellow pill: the stop's code itself never shows.
    const line = h("div", "chat-stop__line", [h("p", "chat-stop__text", [m.text])]);
    if (act) line.append(Object.assign(h("a", "pill pill--your-turn chat-stop__act", [act.label]), { href: act.href }));
    li.append(line);
    return li;
  }
  // A handoff in a task's thread (board Handoff): the baton passes from one face to the next.
  const hand = handoffOf(m);
  if (hand) {
    li.classList.add("chat-handoff");
    const i = current?.messages.findIndex((x) => x.id === m.id) ?? -1;
    const giver = i >= 0 && current ? giverOf(current.messages, i) : null;
    const face = (name: string) => {
      const who = t.members.find((x) => x.name === name);
      return avatar({ name, role: who?.role ?? null, id: who?.id ?? name, size: 28, decorative: true });
    };
    const track = h("span", "chat-handoff__track", [
      ...(giver ? [h("span", "chat-handoff__face", [face(giver)]), h("span", "chat-handoff__path", [h("span", "chat-handoff__baton")])] : []),
      h("span", "chat-handoff__face chat-handoff__face--to", [face(hand.holder)]),
    ]);
    track.setAttribute("aria-hidden", "true");
    const steps = h("span", "chat-handoff__steps", [hand.from ? `${hand.from} → ${hand.to}` : hand.to]);
    const what = h("p", "chat-handoff__what", [giver ? `${giver} hands ${hand.ref} to ${hand.holder}` : `${hand.holder} has ${hand.ref}`]);
    const status = h("p", "chat-handoff__status");
    status.setAttribute("aria-live", "polite");
    li.append(h("section", "chat-handoff__card", [h("div", "chat-handoff__head", [track, steps]), what, ...(hand.note ? [h("p", "chat-handoff__note", [`"${hand.note}"`])] : []), status]));
    li.querySelector("section")!.setAttribute("aria-label", `Handoff: ${hand.from ? `${hand.from} to ${hand.to}` : hand.to}`);
    return li;
  }
  if (m.kind === "note") {
    li.classList.add("chat-note");
    // Weemuu's own note names what it made ("PHO-12 is set up: …"): the name links to its record.
    li.append(h("p", "chat-note__line", nameLinks(m.text)));
    return li;
  }
  // A coffee chat's face as a turn (C3): no words, the Weemuu's face doing it.
  const facing = faceWords(m);
  if (facing && m.agent) {
    li.classList.add("chat-face");
    li.append(h("p", "chat-face__line", [avatar({ name: m.agent.name, role: m.agent.role, id: m.agent.id, size: 24, decorative: true, state: faceState(m) }), h("span", "", [facing])]));
    return li;
  }
  if (m.kind === "board" && m.board && isBoardCard(m.board)) {
    // A board the Weemuu showed (docs/plans/boards.md): its card, under the maker's name.
    li.classList.add("chat-msg--board");
    if (m.agent) li.append(memberHead(m.agent));
    li.append(boardCard(m.board, m.agent?.name ?? null));
    return li;
  }
  if (m.kind === "ask" && m.ask) {
    const w = askWords(m.ask);
    const card = h("a", "chat-askcard", [
      h("span", "chat-askcard__faces", [avatar({ name: m.ask.from.name, role: m.ask.from.role, id: m.ask.from.id, size: 24, decorative: true }), h("span", "chat-askcard__arrow", ["→"]), avatar({ name: m.ask.to.name, role: m.ask.to.role, id: m.ask.to.id, size: 24, decorative: true })]),
      h("span", "chat-askcard__body", [
        h("span", "chat-askcard__top", [h("strong", "", [w.title]), h("span", `chat-askcard__state chat-askcard__state--${m.ask.status}`, [...(m.ask.status === "working" ? [Object.assign(h("span", "chat-dot chat-dot--working"), { ariaHidden: "true" })] : []), w.state])]),
        h("span", "chat-askcard__q", [m.text]),
      ]),
    ]);
    card.href = threadHref(m.ask.chatId);
    card.dataset.thread = m.ask.chatId;
    li.classList.add("chat-msg--askcard");
    li.append(card);
    return li;
  }
  const several = t.members.length > 1 || !!t.peer;
  // A person's line: their own on the right ("You"); anyone else's on the left under their name and initials.
  const person = personLine(m);
  if (person) {
    li.className = `chat-msg ${person.mine ? "chat-msg--owner" : "chat-msg--person"}`;
    if (!person.mine) li.append(h("p", "chat-msg__guest", [Object.assign(h("span", `chat-person${person.owner ? " chat-person--owner" : ""}`, [person.initials]), { ariaHidden: "true" }), h("span", "", [person.name])]));
  }
  const name = person ? person.name : m.author === "weemuu" ? "Weemuu" : (m.agent?.name ?? "");
  if (m.author === "agent" && m.agent && several) li.append(memberHead(m.agent));
  // The steps it took, folded to one line like Claude Code's; the same trail streamed live.
  if (m.tools) li.append(runTrail(trailFrom(m.tools.items), { live: false, summary: foldText(m.tools) }));
  // A Weemuu's reply is in its ink hand (live-reply.ts), the owner's words in the page's type.
  const bubble = m.author === "agent" ? h("div", "chat-msg__bubble rich crew-hand crew-hand--ink", [h("span", "sr-only", [`${name}: `]), ...richText(m.text, nameLinks)]) : h("p", "chat-msg__bubble", [h("span", "sr-only", [`${name}: `]), ...typedLinks(m.text)]);
  if (m.author === "agent" && m.agent) handFor(li, m.agent);
  const when = stampText(m.at, now);
  // The files sent with it (attachments, docs/plans/attachments.md); a message may be only files.
  const files = filesView(t.id, m);
  if (m.text || !files) li.append(bubble);
  if (files) li.append(files);
  li.append(h("span", "chat-msg__meta", [when ? `${name} · ${when}` : name]));
  return li;
}

/** An ask from this thread (an Allow for this task, a plan OK, a question): its card, answered here. */
function itemSlot(i: Item): HTMLLIElement {
  const li = h("li", "chat-msg chat-msg--agent chat-item", [
    itemCard(i, {
      readOnly: !owner,
      onChange: () => {
        // The answer resumes the Weemuu: read the thread while its reply comes in.
        resumeUntil = Date.now() + 20_000;
        void refresh();
      },
    }),
  ]);
  li.dataset.id = `item-${i.id}`;
  li.dataset.state = i.state;
  li.dataset.at = i.createdAt;
  return li;
}
/** After an answer here, the thread is read again for a while: the resumed reply starts by itself. */
let resumeUntil = 0;

// The composer ------------------------------------------------------------------------------
interface View {
  log: HTMLOListElement;
  box: HTMLElement;
  follow: Follow;
  live: LiveReply | null;
  liveWho: string | null;
  error: HTMLElement;
  draft: HTMLTextAreaElement;
  send: HTMLButtonElement;
  names: NamesComposer | null;
}
let view: View | null = null;
/** Each thread's files to send (attach.ts), kept across draws. */
const attachers = new Map<string, Attacher>();
/** A new conversation's files, held until it exists (attach.ts uploadTo). */
const draftFiles = attacher(null, (text) => {
  const alert = threadEl.querySelector<HTMLElement>(".chat__error");
  if (alert) alert.textContent = text;
});

function modePill(mode: AgentMode, own: boolean, set: (m: AgentMode | null) => void, agentMode: AgentMode): HTMLButtonElement {
  const b = h("button", "chat-mode", [h("span", `chat-mode__dot chat-mode__dot--${mode}`), modeLabel(mode), h("span", "chat-mode__caret", ["▾"])]);
  b.type = "button";
  b.setAttribute("aria-label", `Mode: ${modeLabel(mode)}${own ? "" : " (the Weemuu's own)"}. Change it for this conversation`);
  b.setAttribute("aria-haspopup", "dialog");
  b.addEventListener("click", () =>
    popover(
      b,
      [
        h("p", "chat-pop__head", ["This conversation's mode"]),
        ...[...MODE_CHOICES.map((c) => ({ id: c.id as AgentMode | null, label: c.label, line: c.line })), { id: null, label: `The Weemuu's own (${modeLabel(agentMode)})`, line: "Each Weemuu works in the mode set on its page." }].map((c) => {
          const row = h("button", "chat-pop__row chat-pop__mode", [h("strong", "", [c.label]), h("span", "chat-pop__muted", [c.line])]);
          row.type = "button";
          row.setAttribute("aria-pressed", String(own ? c.id === mode : c.id === null));
          row.addEventListener("click", () => {
            document.querySelector(".chat-pop")?.remove();
            set(c.id);
          });
          return row;
        }),
      ],
      "Mode",
    ),
  );
  return b;
}

/**
 * The composer: the textarea with Names on it (names-composer.ts: the @ list of Weemuus, projects
 * and tasks, picks as chips under the text, the found line, and "Kooti joins and answers this
 * one" when the text starts with a Weemuu), the mode pill, the mic and Send. `members`: the
 * conversation's Weemuus now, the first of them its host.
 */
function composer(placeholder: string, mode: { mode: AgentMode; own: boolean; agentMode: AgentMode; set: (m: AgentMode | null) => void }, members: () => string[], submit: (text: string, p: NamesPayload, files: string[]) => Promise<void>, attach: Attacher | null = null): { el: HTMLElement; draft: HTMLTextAreaElement; send: HTMLButtonElement; error: HTMLElement; names: NamesComposer } {
  const label = h("label", "sr-only", [placeholder]);
  label.htmlFor = "draft";
  const draftEl = h("textarea", "chat__draft");
  draftEl.id = "draft";
  draftEl.rows = 1;
  draftEl.maxLength = MAX_MESSAGE;
  draftEl.placeholder = placeholder;
  draftEl.setAttribute("autocomplete", "off");
  const send = h("button", "chat__send");
  send.type = "submit";
  send.setAttribute("aria-label", "Send");
  send.innerHTML = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"></path></svg>';
  const grow = () => {
    draftEl.style.height = "auto";
    draftEl.style.height = `${Math.min(draftEl.scrollHeight + 2, 160)}px`;
  };
  const mic = voiceButton(draftEl, grow);
  // The mode is the owner's to set (threadControls): no pill for anyone else.
  const pill = controls.mode ? [modePill(mode.mode, mode.own, mode.set, mode.agentMode)] : [];
  // Two rows, like Claude's own composer: the files and the
  // words the whole width, then the paperclip and mode at the left, the mic and send at the right.
  const tools = h("div", "chat__tools", [...(attach ? [attach.button] : []), ...pill, h("span", "chat__tools-end", [...(mic ? [mic] : []), send])]);
  const form = h("form", "chat__compose", [...(attach ? [attach.tray] : []), label, draftEl, tools]);
  form.noValidate = true;
  const names = attachNames(draftEl, { host: () => members()[0] ?? null, whoSays: (id, name) => whoAnswersText(name, members().includes(id)) });
  const error = h("p", "setup__alert chat__error");
  error.setAttribute("role", "alert");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    // Files alone are a message too; uploads still going, or one that failed, hold it.
    const files = attach?.count() ?? 0;
    if (attach?.busy()) {
      error.textContent = "Wait a moment: the files are still uploading.";
      return draftEl.focus();
    }
    if (attach?.failed()) {
      error.textContent = "A file didn't upload. Remove it, or add it again.";
      return draftEl.focus();
    }
    const c = files && !draftEl.value.trim() ? ({ ok: true, text: "" } as const) : checkDraft(draftEl.value);
    if (!c.ok) {
      error.textContent = c.message;
      return draftEl.focus();
    }
    error.textContent = "";
    send.disabled = true;
    void submit(c.text, names.payload(), attach?.ids() ?? []).finally(() => {
      send.disabled = false;
      grow();
    });
  });
  draftEl.addEventListener("input", grow);
  if (attach) draftEl.addEventListener("paste", (e) => attach.paste(e));
  draftEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !matchMedia("(pointer: coarse)").matches) {
      e.preventDefault();
      form.requestSubmit();
    }
  });
  return { el: h("div", "chat__bottom", [error, names.above, form]), draft: draftEl, send, error, names };
}

// Rendering ---------------------------------------------------------------------------------
/** A link to a thread that opens it in place (the click handler above). */
function threadLink(t: { id: string; title: string }): HTMLAnchorElement {
  const a = h("a", "", [t.title]);
  a.href = threadHref(t.id);
  a.dataset.thread = t.id;
  return a;
}

function render(): void {
  if (draft) return renderDraft();
  const t = current;
  if (!t) return renderEmpty();
  document.title = `${t.thread.title} · Chat · Weemuu`;
  const log = h("ol", "chat__list");
  const box = h("div", "chat__log", [log]);
  box.setAttribute("aria-label", `Messages in ${t.thread.title}`);
  box.tabIndex = 0;
  const follow = followThread(box);
  let bottom: HTMLElement;
  let error: HTMLElement = h("p");
  let draftEl: HTMLTextAreaElement = h("textarea");
  let send: HTMLButtonElement = h("button");
  let names: NamesComposer | null = null;
  if (t.thread.readOnly) {
    const parent = t.thread.parent;
    const note = t.thread.peer
      ? [`${t.thread.peer.from.name} asked ${t.thread.peer.to.name}. You can read it here; answer in `, ...(parent ? [threadLink(parent)] : ["the conversation it came from"]), "."]
      : ["Its task is done, so this conversation is read-only. Start a new one about it any time."];
    bottom = h("div", "chat__bottom chat-readonly", [h("p", "", note)]);
  } else {
    // Its files to send stay while the thread is drawn again (one attacher per thread).
    const files = attachers.get(t.thread.id) ?? attacher(t.thread.id, (text) => view && (view.error.textContent = text));
    attachers.set(t.thread.id, files);
    const c = composer(`Write to ${t.thread.members[0]?.name ?? "the team"}…`, { mode: modeOf(t.thread), own: t.thread.mode !== null, agentMode: t.thread.agentMode, set: (m) => void patch(t.thread.id, { mode: m }) }, () => (current?.thread.id === t.thread.id ? current : t).thread.members.map((m) => m.id), (text, p, ids) => post(t.thread.id, text, p, ids), files);
    bottom = c.el;
    // A coffee chat always runs small and short (C3): no mode to choose.
    if (t.thread.kind === "coffee") c.el.querySelector(".chat-mode")?.remove();
    ({ error, draft: draftEl, send, names } = c);
  }
  const v: View = { log, box, follow, live: null, liveWho: null, error, draft: draftEl, send, names };
  nowFor(t.thread.peer ? null : (t.thread.members[0] ?? null));
  const panel = h("div", "chat__panel", [box, follow.button, bottom]);
  const dropTo = attachers.get(t.thread.id);
  if (dropTo && !t.thread.readOnly) dropFiles(panel, dropTo);
  threadEl.replaceChildren(threadHead(t.thread, null), ...(banner ? [banner] : []), panel);
  view = v;
  update(v, t, true);
  box.setAttribute("role", "log");
}

/** Each handoff card's line: the new holder working now (See their work), done (See what they made). */
function handoffs(v: View, t: Thread): void {
  for (const li of v.log.querySelectorAll<HTMLLIElement>(".chat-handoff")) {
    const i = t.messages.findIndex((m) => m.id === li.dataset.id);
    const st = i >= 0 ? handoffStatus(t, i) : null;
    const box = li.querySelector<HTMLElement>(".chat-handoff__status")!;
    li.classList.toggle("chat-handoff--working", !!st?.link && st.link.to === "live");
    if (!st) {
      box.replaceChildren();
      continue;
    }
    const key = `${st.text}|${st.link?.to ?? ""}`;
    if (box.dataset.key === key) continue;
    box.dataset.key = key;
    const parts: (Node | string)[] = [h("span", "", [st.text])];
    if (st.link) {
      const to = st.link.to;
      const a = h("a", "chat-handoff__see", [`${st.link.label} ›`]);
      a.href = to === "live" ? "#live" : `#m-${to}`;
      a.addEventListener("click", (e) => {
        e.preventDefault();
        const target = to === "live" ? (v.live?.line ?? null) : v.log.querySelector<HTMLElement>(`[data-id="${CSS.escape(to)}"]`);
        if (!target) return;
        target.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
        // Open the live trail, so "their work" is the steps they take, not only the pencil.
        if (to === "live") target.querySelector<HTMLElement>("summary, .run-trail__toggle, button")?.click();
        target.classList.add("chat-seen");
        setTimeout(() => target.classList.remove("chat-seen"), 1600);
      });
      parts.push(" · ", a);
    }
    box.replaceChildren(...parts);
  }
}

function update(v: View, t: Thread, scroll = false): void {
  const now = Date.now();
  // Sound in chat: a Weemuu's reply that came since the thread was opened is said (when it's on).
  sound.arrived(t.thread.id, t.messages);
  const shown = new Set([...v.log.children].map((li) => (li as HTMLElement).dataset.id));
  let newest: HTMLElement | null = null;
  for (const m of t.messages) {
    const old = v.log.querySelector<HTMLElement>(`[data-id="${CSS.escape(m.id)}"]`);
    if (old && m.kind === "ask") old.replaceWith(messageView(m, t.thread, now));
    else if (!shown.has(m.id)) v.log.append((newest = messageView(m, t.thread, now)));
  }
  // Each ask where it was asked: after the last message before it. A changed one is drawn again.
  for (const i of t.items) {
    const old = v.log.querySelector<HTMLElement>(`[data-id="item-${CSS.escape(i.id)}"]`);
    if (old && old.dataset.state === i.state) continue;
    const card = itemSlot(i);
    if (old) {
      old.replaceWith(card);
      continue;
    }
    const before = t.messages.filter((m) => m.at <= i.createdAt).at(-1);
    let anchor = before ? v.log.querySelector<HTMLElement>(`[data-id="${CSS.escape(before.id)}"]`) : null;
    // After the cards asked before it, too.
    for (let next = anchor ? anchor.nextElementSibling : v.log.firstElementChild; next instanceof HTMLElement && next.classList.contains("chat-item") && (next.dataset.at ?? "") <= i.createdAt; next = next.nextElementSibling) anchor = next;
    if (anchor) anchor.after(card);
    else v.log.prepend(card);
    if (i.state === "open") newest = card;
  }
  // A reply after a card goes below it.
  for (const m of t.messages) {
    const li = v.log.querySelector<HTMLElement>(`[data-id="${CSS.escape(m.id)}"]`);
    const card = [...v.log.querySelectorAll<HTMLElement>(".chat-item")].find((c) => (t.items.find((i) => `item-${i.id}` === c.dataset.id)?.createdAt ?? "") > m.at);
    if (li && card && card.compareDocumentPosition(li) & Node.DOCUMENT_POSITION_FOLLOWING) card.before(li);
  }
  v.log.querySelector(".chat-msg--empty")?.remove();
  if (!t.messages.length && !t.items.length) v.log.append(h("li", "chat-msg chat-msg--empty", [t.thread.readOnly ? "Nothing said here yet." : `Say what you need. ${t.thread.members.map((m) => m.name).join(" and ")} ${t.thread.members.length > 1 ? "get" : "gets"} the context.`]));
  // The live reply, in the face of whoever answers.
  const who = t.replying ? (t.thread.members.find((m) => m.id === t.replying!.id) ?? t.thread.members[0]) : null;
  if (who && v.liveWho !== who.id) {
    v.live?.stop();
    v.live?.line.remove();
    v.live = liveReply({ url: `/api/chats/${encodeURIComponent(t.thread.id)}/live`, log: v.log, follow: v.follow, who: { id: who.id, name: who.name, role: who.role }, trail: (items) => runTrail(trailFrom(items), { live: true }), voice: (s) => sound.live({ id: who.id, name: who.name }, s.startedAt, s.voice) });
    v.liveWho = who.id;
    v.box.append(v.live.line);
  }
  if (t.replying) v.live?.start();
  else v.live?.stop();
  // A coffee chat's Keep it? (C3), last in the log while it asks.
  const keep = keepBox(t);
  const shownKeep = v.log.querySelector<HTMLElement>(".chat-keep");
  if (keep?.show && !shownKeep) v.log.append(keepView(t.thread.id, keep, v));
  else if (!keep?.show && shownKeep) shownKeep.remove();
  else if (shownKeep && shownKeep !== v.log.lastElementChild) v.log.append(shownKeep);
  handoffs(v, t);
  if (newest || scroll) v.follow.follow(newest?.classList.contains("chat-msg--agent") ? newest : null);
  // An open task's thread keeps listening, slower: the next step's turn starts by itself (a handoff), not from here.
  const busy = !!t.replying || t.messages.some((m) => m.ask?.status === "working") || Date.now() < resumeUntil;
  poll(busy || (!!t.thread.task && !t.thread.readOnly), !busy);
}

/** Keep it? (C3): a task (the owner names the project with @), a note, or just chatting. */
function keepView(id: string, k: NonNullable<ReturnType<typeof keepBox>>, v: View): HTMLLIElement {
  const choose = (choice: "note" | "chat", done: string) => async () => {
    const r = await request(`/api/chats/${encodeURIComponent(id)}/keep`, { method: "POST", body: { choice } });
    if (r.status !== 200) return say("That didn't save. Try again.");
    say(done);
    // The header says it's kept now (the log redraws on refresh; the header doesn't).
    if (choice === "note") for (const el of document.querySelectorAll<HTMLElement>(".chat-head__coffee")) el.textContent = coffeeSub({ kind: "coffee", kept: true });
    await Promise.all([refresh(), loadPane()]);
  };
  const task = actionPill({
    label: k.task,
    kind: "ghost",
    onClick: () => {
      v.draft.value = TASK_START;
      v.draft.focus();
      v.draft.setSelectionRange(TASK_START.length, TASK_START.length);
      // The @ list opens, as when the owner types the @ themself.
      v.draft.dispatchEvent(new Event("input", { bubbles: true }));
    },
  });
  const note = actionPill({ label: k.note, kind: "ghost", onClick: () => void choose("note", "Kept. Its notes are on What they always know.")() });
  const chat = h("button", "chat-keep__chat", [k.chat]);
  chat.type = "button";
  chat.addEventListener("click", () => void choose("chat", "Fine. It fades tomorrow.")());
  const box = h("li", "chat-msg chat-keep", [h("p", "chat-keep__ask", [k.ask]), h("div", "chat-keep__acts", [task, note, chat])]);
  box.dataset.id = "keep";
  return box;
}

function renderEmpty(): void {
  document.title = "Chat · Weemuu";
  const start = h("button", "pill pill--primary", ["New conversation"]);
  start.type = "button";
  start.addEventListener("click", () => newButton.click());
  threadEl.replaceChildren(h("header", "chat-head", [nav.menuButton, h("div", "chat-head__main", [h("h1", "chat-head__h1", [h("span", "chat-head__title", ["Chat"])])]), headRecent]), h("div", "chat-intro", [h("p", "", [pane?.agents.length ? "Start a conversation with a Weemuu, about a project or a task." : "No one to chat with yet. Weemuus you hire show up here."]), pane?.agents.length ? start : Object.assign(h("a", "pill", ["Hire a Weemuu"]), { href: "/hire.html" })]));
}

function renderDraft(): void {
  const d = draft!;
  nowFor(null);
  document.title = "New conversation · Chat · Weemuu";
  const lead = pane?.agents.find((a) => a.id === d.members[0]);
  const intro = h("div", "chat-intro chat-intro--card");
  const others = d.task ? (pane?.threads ?? []).filter((t) => t.task === d.task && !t.peer) : d.projectId ? (pane?.threads ?? []).filter((t) => t.project?.id === d.projectId && !t.task && !t.peer) : [];
  const names = d.members.map((id) => pane?.agents.find((a) => a.id === id)?.name).filter(Boolean) as string[];
  const about = d.task ?? pane?.projects.find((p) => p.id === d.projectId)?.name ?? null;
  intro.append(h("p", "chat-intro__title", about ? ["New conversation about ", h("strong", "", [about])] : ["New conversation"]));
  if (names.length) intro.append(h("p", "", [`${names.join(" and ")} ${names.length > 1 ? "get" : "gets"} ${about ? `${d.task ? "the task" : "the project"}${others.length ? ` and the ${others.length} other conversation${others.length > 1 ? "s" : ""} about it` : ""}, so you don't have to repeat yourself` : "what you write"}.`]));
  else intro.append(h("p", "", ["Add a Weemuu to talk to."]));
  if (others.length) intro.append(threadRows(others.slice(0, 5), Date.now()));
  intro.append(h("p", "chat-intro__note", ["The title is made from your first message. Rename it any time."]));
  const c = composer(
    lead ? `Write to ${lead.name}…` : "Add a Weemuu first",
    { mode: d.mode ?? lead?.mode ?? "manual", own: d.mode !== null, agentMode: lead?.mode ?? "manual", set: (m) => ((draft = { ...d, mode: m }), renderDraft()) },
    () => d.members,
    async (text, p) => {
      // "@Kooti …" at the start: Kooti joins the new conversation and answers it.
      const joiner = joinerOf(p, d.members);
      const members = joiner ? [...d.members, joiner] : d.members;
      if (!members.length) {
        c.error.textContent = "Add a Weemuu to talk to first, or start with @ and their name.";
        return;
      }
      // With files (attachments): the conversation first, then its files, then the words with them.
      const withFiles = draftFiles.count() > 0;
      const r = await request("/api/chats", { method: "POST", body: { members, projectId: d.projectId, task: d.task, ...(d.mode ? { mode: d.mode } : {}), ...(withFiles ? {} : { text }) } });
      if (r.status !== 201 || !isCreated(r.body)) {
        c.error.textContent = (r.body as { message?: string } | null)?.message ?? "That didn't send. Your words are still here; try again.";
        return;
      }
      const id = r.body.thread.id;
      let failed: string | null = null;
      if (withFiles) {
        const ids = await draftFiles.uploadTo(id);
        const sent = ids ? await request(`/api/chats/${encodeURIComponent(id)}/messages`, { method: "POST", body: { text, files: ids, ...(joiner ? {} : p.to ? { to: p.to } : {}) } }) : null;
        if (!sent || sent.status !== 202) failed = (sent?.body as { message?: string } | null)?.message ?? "The conversation started, but a file didn't go. Add it again here.";
      }
      draft = null;
      draftFiles.reset();
      await loadPane();
      await openThread(id, false);
      if (failed && view) view.error.textContent = failed;
    },
    draftFiles,
  );
  const panel = h("div", "chat__panel", [h("div", "chat__log", [intro]), c.el]);
  dropFiles(panel, draftFiles);
  threadEl.replaceChildren(threadHead(null, d), ...(banner ? [banner] : []), panel);
  view = null;
  stopPoll();
  c.draft.focus();
}

function startDraft(d: Draft): void {
  draft = { ...d, mode: null };
  draftFiles.reset();
  current = null;
  history.pushState(null, "", `/chat.html?new=1${d.task ? `&task=${encodeURIComponent(d.task)}` : d.projectId ? `&project=${encodeURIComponent(d.projectId)}` : d.members[0] ? `&agent=${encodeURIComponent(d.members[0])}` : ""}`);
  drawPane();
  renderDraft();
}

async function post(id: string, text: string, p: NamesPayload, files: string[] = []): Promise<void> {
  const v = view;
  if (!v) return;
  // "@Kooti …" at the start, and Kooti isn't in this conversation: Kooti joins first, so Kooti answers.
  const members = current?.thread.id === id ? current.thread.members.map((m) => m.id) : [];
  const joiner = current?.thread.id === id ? joinerOf(p, members) : null;
  if (joiner) {
    // Not patch(): that draws the thread again, words and all, before the message has gone.
    const j = await request(`/api/chats/${encodeURIComponent(id)}`, { method: "PATCH", body: { members: [...members, joiner] } });
    if (j.status !== 200) {
      v.error.textContent = (j.body as { message?: string } | null)?.message ?? "They couldn't join. Your words are still here; try again.";
      return;
    }
  }
  const r = await request(`/api/chats/${encodeURIComponent(id)}/messages`, { method: "POST", body: { text, ...(p.to ? { to: p.to } : {}), ...(files.length ? { files } : {}) } });
  if (r.status !== 202 || !isPosted(r.body)) {
    v.error.textContent = (r.body as { message?: string } | null)?.message ?? "That didn't send. Your words are still here; try again.";
    return;
  }
  v.draft.value = "";
  v.names?.reset();
  attachers.get(id)?.reset();
  failures = 0;
  await refresh(true);
  void loadPane();
}

// Reading the thread ------------------------------------------------------------------------
function stopPoll(): void {
  if (timer) clearTimeout(timer);
  timer = null;
}
function poll(on: boolean, slow = false): void {
  stopPoll();
  if (!on) return;
  const g = gen;
  timer = setTimeout(() => {
    timer = null;
    void refresh().then((ok) => {
      if (g !== gen) return;
      if (!ok) {
        failures++;
        poll(true);
      }
    });
  }, Math.min((slow ? SLOW_POLL_MS : POLL_MS) * 2 ** failures, 30_000));
}

/** Reads the thread on screen again; a reply that came in reads the pane again too. */
async function refresh(scroll = false): Promise<boolean> {
  const t = current;
  if (!t) return true;
  const r = await request(`/api/chats/${encodeURIComponent(t.thread.id)}`);
  if (current?.thread.id !== t.thread.id) return true;
  if (r.status !== 200 || !isThread(r.body)) return false;
  failures = 0;
  const was = t;
  current = r.body;
  const headChanged = was.thread.title !== r.body.thread.title || was.thread.pinned !== r.body.thread.pinned || was.thread.mode !== r.body.thread.mode || was.thread.members.length !== r.body.thread.members.length || was.siblings.length !== r.body.siblings.length;
  if (headChanged || !view) render();
  else update(view, r.body, scroll);
  if (was.replying && !r.body.replying) void loadPane();
  return true;
}

async function openThread(id: string, push: boolean): Promise<void> {
  gen++;
  stopPoll();
  draft = null;
  const r = await request(`/api/chats/${encodeURIComponent(id)}`);
  if (r.status !== 200 || !isThread(r.body)) return failed(r.status, r.body);
  current = r.body;
  const url = threadHref(id);
  if (push) history.pushState(null, "", url);
  else history.replaceState(null, "", url);
  view = null;
  render();
  drawPane();
  // Read since: its row loses the bold.
  if (pane) pane = { ...pane, threads: pane.threads.map((x) => (x.id === id ? { ...x, unread: false } : x)) };
}

async function route(): Promise<void> {
  if (!pane) return;
  const s = startOf(location.search, pane);
  if ("thread" in s) return openThread(s.thread, false);
  if ("draft" in s) {
    draft = { ...s.draft, mode: null };
    current = null;
    drawPane();
    return renderDraft();
  }
  current = null;
  draft = null;
  drawPane();
  renderEmpty();
}

// The phone's switcher sheet ------------------------------------------------------------------
function openSheet(): void {
  if (!pane) return;
  const d = h("dialog", "chat-sheet");
  d.setAttribute("aria-label", "Chats");
  const list = h("div", "chat-pane__list");
  const s = h("input", "chat-pane__search");
  s.type = "search";
  s.placeholder = "Search chats";
  s.setAttribute("aria-label", "Search chats");
  s.value = query;
  const ch = h("div", "chat-chips");
  const draw = () => {
    drawChips(ch, draw);
    list.replaceChildren(...paneGroups("sheet"));
  };
  s.addEventListener("input", () => {
    query = s.value;
    draw();
  });
  const add = h("button", "pill chat-sheet__new", [icon("plus", 16), "New"]);
  add.type = "button";
  add.addEventListener("click", () => {
    d.close();
    newButton.click();
  });
  const close = iconButton("x", "Close", "chat-sheet__close");
  close.addEventListener("click", () => d.close());
  d.append(h("div", "chat-pane__head", [h("h2", "chat-pane__title", ["Chats"]), add, close]), h("div", "chat-pane__searchrow", [icon("find", 16), s]), ch, list);
  d.addEventListener("close", () => d.remove());
  d.addEventListener("click", (e) => e.target === d && d.close());
  document.body.append(d);
  draw();
  d.showModal();
}

// ⌘K: the switcher ------------------------------------------------------------------------------
function openSwitcher(): void {
  if (!pane || document.querySelector("dialog.chat-switch")) return;
  const p = pane;
  const d = h("dialog", "chat-switch");
  d.setAttribute("aria-label", "Switch conversation");
  const input = h("input", "chat-switch__input");
  input.type = "search";
  input.placeholder = "Conversations, Weemuus, projects, tasks";
  input.setAttribute("aria-label", "Find a conversation, a Weemuu, a project or a task");
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-controls", "chat-switch-list");
  input.setAttribute("aria-expanded", "true");
  const list = h("div", "chat-switch__list");
  list.id = "chat-switch-list";
  list.setAttribute("role", "listbox");
  const keys = h("p", "chat-switch__keys", [h("kbd", "", ["↑"]), h("kbd", "", ["↓"]), " move  ", h("kbd", "", ["↵"]), " open  ", h("kbd", "", ["⌘↵"]), " new conversation about it"]);
  let hits: Hit[] = [];
  let at = 0;
  const open = (hit: Hit, fresh: boolean) => {
    d.close();
    if (fresh && hit.kind !== "thread") return startDraft(hit.draft);
    if (fresh && hit.kind === "thread") return startDraft({ members: hit.row.members.map((m) => m.id), projectId: hit.row.project?.id ?? null, task: hit.row.task });
    if (hit.kind === "thread") return void openThread(hit.row.id, true);
    history.pushState(null, "", hit.href);
    void route();
  };
  const draw = () => {
    const groups = switcherHits(p, input.value);
    hits = groups.flatMap((g) => g.hits);
    at = Math.min(at, Math.max(0, hits.length - 1));
    let i = 0;
    list.replaceChildren(
      ...groups.map((g) =>
        h("div", "chat-switch__group", [
          h("p", "chat-switch__label", [g.label]),
          ...g.hits.map((hit) => {
            const n = i++;
            const row = h("div", "chat-switch__row");
            row.id = `chat-switch-${n}`;
            row.setAttribute("role", "option");
            row.setAttribute("aria-selected", String(n === at));
            if (hit.kind === "thread") row.append(faces(hit.row.peer ? [hit.row.peer.from, hit.row.peer.to] : hit.row.members, 28), h("span", "chat-switch__text", [h("strong", "", [hit.row.title]), h("span", "chat-switch__sub", [...(contextChip(hit.row) ? [contextChip(hit.row)!] : []), withText(hit.row)])]), h("span", "chat-switch__state", [hit.row.needsYou ? "Needs you" : hit.row.working ? "Working" : ""]));
            else if (hit.kind === "weemuu") row.append(avatar({ name: hit.who.name, role: hit.who.role, id: hit.who.id, size: 28, decorative: true }), h("span", "chat-switch__text", [h("strong", "", [hit.who.name]), h("span", "chat-switch__sub", [hit.who.role])]));
            else if (hit.kind === "project") row.append(h("span", "chat-switch__icon", [icon("folder", 16)]), h("span", "chat-switch__text", [h("strong", "", [hit.name]), h("span", "chat-switch__sub", ["Project"])]));
            else row.append(h("span", "chat-switch__icon", [icon("work", 16)]), h("span", "chat-switch__text", [h("strong", "mono", [hit.ref]), h("span", "chat-switch__sub", [[hit.project, `${hit.threads} conversation${hit.threads === 1 ? "" : "s"}`].filter(Boolean).join(" · ")])]));
            row.addEventListener("click", (e) => open(hit, e.metaKey || e.ctrlKey));
            return row;
          }),
        ]),
      ),
    );
    if (!hits.length) list.append(h("p", "chat-switch__none", ["Nothing matches."]));
    input.setAttribute("aria-activedescendant", hits.length ? `chat-switch-${at}` : "");
    list.querySelector(`#chat-switch-${at}`)?.scrollIntoView({ block: "nearest" });
  };
  input.addEventListener("input", () => ((at = 0), draw()));
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      at = e.key === "ArrowDown" ? Math.min(at + 1, hits.length - 1) : Math.max(at - 1, 0);
      draw();
    } else if (e.key === "Enter" && hits[at]) {
      e.preventDefault();
      open(hits[at]!, e.metaKey || e.ctrlKey);
    }
  });
  d.append(h("div", "chat-switch__top", [icon("find", 18), input, h("kbd", "chat-kbd", ["esc"])]), list, keys);
  d.addEventListener("close", () => d.remove());
  d.addEventListener("click", (e) => e.target === d && d.close());
  document.body.append(d);
  draw();
  d.showModal();
  input.focus();
}

// Keys: ⌘K here is the switcher (before the nav's own finder), [ and ⌘\ fold the pane.
addEventListener(
  "keydown",
  (e) => {
    const t = e.target as HTMLElement | null;
    const typing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      e.stopImmediatePropagation();
      openSwitcher();
      return;
    }
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "]" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey && now) {
      e.preventDefault();
      setNow(!nowOpen);
      return;
    }
    if (!PHONE.matches && isCollapseKey({ key: e.key, metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey, typing })) {
      e.preventDefault();
      e.stopImmediatePropagation();
      setCollapsed(!collapsed);
    }
  },
  true,
);
PHONE.addEventListener?.("change", () => drawPane());

async function start(): Promise<void> {
  // The names (the @ list, and links in what was said) are read before the first thread is drawn.
  const [ok, b] = await Promise.all([loadPane(), loadClaudeBanner().catch(() => null), loadNames(), loadNameKeys()]);
  banner = b;
  banner?.classList.add("chat__banner");
  if (ok) await route();
}

// The page is exactly the screen; only the messages scroll (chat-thread.css). A phone keyboard that
// closes, or a message scrolled into view, can scroll the page itself and leave the composer
// half way up with nothing under it: it goes back.
function pinPage(): void {
  if (window.scrollY !== 0 || document.documentElement.scrollTop !== 0) window.scrollTo(0, 0);
}
window.addEventListener("scroll", pinPage, { passive: true });
window.visualViewport?.addEventListener("resize", pinPage);
document.addEventListener("focusout", () => setTimeout(pinPage, 300));

void start();


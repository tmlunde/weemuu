// Work's Pipeline (board Main; on a phone, board Phone) with the alive faces (design 8 Dec, "An alive
// Work page"): the floor (the team's faces and one sentence) above six step columns side by side on a
// wide screen, and on a phone one step at a time behind step tabs, Your turn first. Each card is a link
// to the task's record with its holder's face at 32 px (a part's at 24) and the line that says what is
// really happening; only the owner's turn is in weight with the yellow. The board updates in place by
// ref on every poll (work.ts), so faces are kept, and each change is shown once: a pass, a column move,
// a start, a new card, a stop, the owner's turn. States and words from alive-view.ts, never guessed here.
import { aliveFace, flip, keepBudget, oneShot, paintFace, reducedMotion, youChip, type AliveFace } from "./alive.ts";
import { aliveOf, diffOf, floorOf, partAlive, snapOf, type Alive, type AliveTask, type ChangeKind, type Mate, type MateView, type Snap } from "./alive-view.ts";
import { cardsFor, mayDrop, mayFinish, phoneTabs, pipelineOf, stepWord, STEP_LIST, type Card, type Column, type StepId } from "./pipeline-view.ts";
import { enableDrag } from "./pipeline-drag.ts";
import { tabRow } from "./shell-parts.ts";
import { h } from "./work-parts.ts";

// The six columns fit from 1280 px (with the side bar); narrower, one step at a time behind the step tabs.
const PHONE = "(max-width: 1279px)";
/** At most one change of a line's words every 4 s, so a fast run doesn't flicker the board. */
const LINE_EVERY_MS = 4000;
/** The owner's turn hops again when the page comes back into view, at most this often. */
const HOP_AGAIN_MS = 10 * 60_000;

export interface PipelineOptions {
  projectId: string | null;
  hrefOf: (c: { ref: string }) => string;
  move?: (ref: string, to: StepId) => void;
  /** The owner's Mark done on a whole task waiting at Ship (work.ts finishTask); without it, no button. */
  finish?: (ref: string) => void;
  /** The team, as Now lists it (GET /api/work lanes.now): the floor's faces. */
  team: readonly Mate[];
  /** Every open task, not only this board's: what each Weemuu is doing, and who keeps a task in line. */
  all: readonly AliveTask[];
}
export interface Pipeline {
  el: HTMLElement;
  /** A new poll's answer: everything changes in place, and what changed is shown once. */
  update(tasks: readonly AliveTask[], o: { team: readonly Mate[]; all: readonly AliveTask[] }): void;
  /** The page is in view again: whatever still waits for the owner hops once (at most every 10 min). */
  revisit(): void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const youDot = () => {
  const d = h("span", "pipe-you");
  d.setAttribute("aria-hidden", "true");
  return d;
};

/** A face and two lines: whose it is, and what is happening. Kept between polls. */
interface Who {
  slot: HTMLElement;
  face: AliveFace | null;
  key: string;
  name: HTMLElement;
  act: HTMLElement;
  alive: Alive | null;
  fact: string | null;
  factAt: number;
  timer: ReturnType<typeof setTimeout> | null;
  lastHop: number;
  size: number;
}

function whoNode(size: number, nameTag: "b" | "span" = "span"): Who {
  const slot = h("span", "pipe-face");
  const name = h(nameTag, "pipe-who__name");
  const act = h("span", "wl-act pipe-act");
  return { slot, face: null, key: "", name, act, alive: null, fact: null, factAt: 0, timer: null, lastHop: 0, size };
}

/** Its words: the clock ticks as text; a new fact cross-fades, at most one every 4 s. */
function setWords(w: Who, a: Alive): void {
  w.alive = a;
  const cls = `wl-act pipe-act${a.you ? " pipe-act--you" : a.broken ? " pipe-act--broken" : ""}`;
  if (w.act.className.replace(" wl-swap", "") !== cls) w.act.className = cls + (w.act.classList.contains("wl-swap") ? " wl-swap" : "");
  if (w.fact === a.fact) {
    if (!w.act.classList.contains("wl-swap") && w.act.textContent !== a.line) w.act.textContent = a.line;
    return;
  }
  const now = Date.now();
  if (w.fact === null || reducedMotion()) {
    w.fact = a.fact;
    w.factAt = now;
    w.act.textContent = a.line;
    return;
  }
  const wait = w.factAt + LINE_EVERY_MS - now;
  if (wait > 0) {
    w.timer ??= setTimeout(() => {
      w.timer = null;
      if (w.alive) setWords(w, w.alive);
    }, wait);
    return;
  }
  w.fact = a.fact;
  w.factAt = now;
  w.act.classList.add("wl-swap");
  setTimeout(() => {
    w.act.textContent = w.alive?.line ?? a.line;
    w.act.classList.remove("wl-swap");
  }, 200);
}

/** Its face for this state and holder; a new holder (a pass) after the old one's boing and exit. */
function setFace(w: Who, a: Alive, holder: { name: string; id: string | null; role: string | null }, ev: ReadonlySet<ChangeKind>): void {
  const key = a.face === null ? (a.state === "forYou" ? "you" : "none") : a.brand ? "brand" : `id:${holder.id ?? holder.name}`;
  if (key !== w.key) {
    const old = w.slot.firstElementChild as HTMLElement | null;
    const oldFace = w.face;
    let next: HTMLElement | null = null;
    w.face = null;
    if (key === "you") next = youChip(w.size);
    else if (key !== "none") {
      w.face = aliveFace({ name: a.brand ? "Weemuu" : holder.name, role: holder.role, id: a.brand ? null : holder.id, size: w.size, state: a.face!, motion: a.motion, dim: a.dim, brand: a.brand });
      next = w.face.wrap;
    }
    const passing = ev.has("pass") && !!oldFace && !!old && w.key !== "" && !reducedMotion();
    w.key = key;
    if (passing) {
      // The old holder handed over: one boing, a beat, out to the right; the new one pops in from the left (1.3 s).
      oldFace!.face.setState("happy");
      void oneShot(oldFace!.wrap, "boing")
        .then(() => sleep(340))
        .then(() => oneShot(oldFace!.wrap, "leave"))
        .then(() => {
          if (next) {
            old!.replaceWith(next);
            if (w.face?.wrap === next) void oneShot(next, "enter");
          } else old!.remove();
        });
    } else w.slot.replaceChildren(...(next ? [next] : []));
    if (w.face && !passing) once(w, ev);
    return;
  }
  if (w.face && a.face) {
    // A failed test shows a 1.2 s surprise, then its working state again: the run goes on.
    if (!w.face.wrap.dataset.surprise) paintFace(w.face, a);
    else paintFace(w.face, { face: null, motion: a.motion, dim: a.dim });
  }
  once(w, ev);
}

/** The one-shots this poll brought (alive.ts), on a kept face. */
function once(w: Who, ev: ReadonlySet<ChangeKind>): void {
  const f = w.face;
  if (!f) return;
  if (ev.has("yours")) {
    w.lastHop = Date.now();
    void oneShot(f.wrap, "hop");
  } else if (ev.has("stopped")) void oneShot(f.wrap, "jolt");
  else if (ev.has("done")) void oneShot(f.wrap, "boing");
  else if (ev.has("wake")) void oneShot(f.wrap, "wake");
  if (ev.has("testFailed") && !reducedMotion()) {
    f.wrap.dataset.surprise = "1";
    f.face.setState("surprised");
    void oneShot(f.wrap, "jolt");
    setTimeout(() => {
      delete f.wrap.dataset.surprise;
      if (w.alive?.face && w.face === f) f.face.setState(w.alive.face);
    }, 1200);
  }
}

interface PartNode {
  li: HTMLLIElement;
  a: HTMLAnchorElement;
  top: HTMLElement;
  title: HTMLElement;
  who: Who;
}
interface CardNode {
  ref: string;
  li: HTMLLIElement;
  /** The structure it was drawn with: a single card, or a whole task with these parts. */
  sig: string;
  link: HTMLAnchorElement;
  top: HTMLElement;
  title: HTMLElement;
  box: HTMLElement;
  who: Who | null;
  note: HTMLElement | null;
  parts: Map<string, PartNode>;
  step: StepId;
  yours: boolean;
  /** Mark done, under a card waiting at Ship; null without o.finish. */
  finish: HTMLButtonElement | null;
}

interface MateNode {
  li: HTMLLIElement;
  a: HTMLAnchorElement;
  face: AliveFace;
  name: HTMLElement;
  what: HTMLElement;
  view: MateView | null;
  lastHop: number;
}

export function pipelineView(first: readonly AliveTask[], o: PipelineOptions): Pipeline {
  const root = h("div", "pipe");
  let tasks = first;
  let all = o.all;
  let team = o.team;
  let cols: Column[] = [];
  let snaps: Map<string, Snap> | null = null;
  const cards = new Map<string, CardNode>();
  const mates = new Map<string, MateNode>();
  const mq = matchMedia(PHONE);
  let tab: "you" | StepId | null = null;

  // ---- The floor (replaces "1 is moving."): one face per Weemuu and one sentence.
  const say = h("p", "floor__say");
  say.id = "floor-say";
  const row = h("ul", "floor__row");
  row.setAttribute("aria-label", "Who is doing what");
  const floor = h("section", "floor", [say, row]);
  floor.setAttribute("aria-labelledby", say.id);

  // ---- The board: six columns, made once, their cards placed on every update.
  const colEls = new Map<StepId, { sec: HTMLElement; count: HTMLElement; ul: HTMLUListElement; none: HTMLElement }>();
  for (const step of STEP_LIST) {
    const count = h("span", "pipe-col__count");
    const head = h("h2", "pipe-col__head", [stepWord(step), count]);
    head.id = `pipe-${step}`;
    const ul = h("ul", "pipe-col__cards");
    const none = h("p", "pipe-col__none", ["Nothing here"]);
    const who = h("p", "pipe-col__who");
    const sec = h("section", "pipe-col", [head, who, ul, none]);
    sec.dataset.dropStep = step;
    sec.setAttribute("aria-labelledby", head.id);
    colEls.set(step, { sec, count, ul, none });
  }
  const board = h("div", "pipe-board", [...colEls.values()].map((c) => c.sec));
  const phoneBox = h("div", "pipe-phonebox");

  const rowBy = (ref: string) => all.find((t) => t.name === ref) ?? tasks.find((t) => t.name === ref) ?? null;
  const roleOf = (id: string | null) => (id ? (team.find((m) => m.agentId === id)?.roleWord ?? null) : null);
  const holderOf = (t: { agent: string | null; agentId?: string | null }, a: Alive) => ({ name: a.state === "forYou" ? "You" : a.brand ? "Weemuu" : (t.agent ?? "Nobody yet"), id: t.agentId ?? null, role: roleOf(t.agentId ?? null) });

  /** Each card's and part row's state now, and where its card stands. */
  function states(now: number): { alive: Map<string, Alive>; next: Map<string, Snap> } {
    const alive = new Map<string, Alive>();
    const next = new Map<string, Snap>();
    for (const col of cols) {
      for (const c of col.cards) {
        const t = rowBy(c.ref);
        if (!t) continue;
        const a = aliveOf(t, now, all);
        alive.set(c.ref, a);
        next.set(c.ref, snapOf(t, a, col.step));
        for (const p of t.parts ?? []) {
          const pr = rowBy(p.name);
          const pa = pr ? aliveOf(pr, now, all) : partAlive(p);
          alive.set(p.name, pa);
          next.set(p.name, pr ? snapOf(pr, pa, pr.step ?? p.step) : { step: p.step, agentId: (p as { agentId?: string | null }).agentId ?? null, state: pa.state, you: pa.you, testAt: null });
        }
      }
    }
    return { alive, next };
  }

  function topOf(c: Card, yours: boolean): (Node | string)[] {
    return [...(yours ? [youDot()] : []), h("span", "pipe-card__ref mono", [c.ref]), ...(c.project ? [h("span", "pipe-card__project", [`· ${c.project}`])] : [])];
  }

  function makeCard(c: Card, t: AliveTask): CardNode {
    const li = h("li", "") as HTMLLIElement;
    li.dataset.ref = c.ref;
    const link = h("a", "pipe-card") as HTMLAnchorElement;
    const top = h("span", "pipe-card__top");
    const title = h("span", "pipe-card__title");
    const grouped = !!t.parts?.length;
    const node: CardNode = { ref: c.ref, li, sig: sigOf(t), link, top, title, box: link, who: null, note: null, parts: new Map(), step: c.step, yours: false, finish: null };
    if (grouped) {
      node.note = h("span", "pipe-card__note");
      link.append(top, title, node.note);
      const ul = h("ul", "pipe-parts");
      ul.setAttribute("aria-label", `${c.ref}'s parts`);
      for (const p of t.parts!) {
        const who = whoNode(24);
        const a = h("a", "pipe-part") as HTMLAnchorElement;
        const ptop = h("span", "pipe-part__top");
        const ptitle = h("b", "pipe-part__title");
        a.append(who.slot, h("span", "pipe-part__body", [ptop, ptitle, who.act]));
        a.href = o.hrefOf({ ref: p.name });
        const pli = h("li", "", [a]) as HTMLLIElement;
        node.parts.set(p.name, { li: pli, a, top: ptop, title: ptitle, who });
        ul.append(pli);
      }
      node.box = h("div", "pipe-group", [link, ul]);
      li.append(node.box);
    } else {
      node.who = whoNode(32);
      const box = h("span", "pipe-who", [node.who.slot, h("span", "pipe-who__text", [node.who.name, node.who.act])]);
      link.append(top, title, box);
      li.append(link);
    }
    link.href = o.hrefOf(c);
    if (o.finish) {
      // Beside the card's link, never in it (a button inside a link is neither); patchCard shows it.
      const b = h("button", "pill pill--secondary pipe-card__finish", ["Mark done"]) as HTMLButtonElement;
      b.type = "button";
      b.setAttribute("aria-label", `Mark ${c.ref} done`);
      b.hidden = !mayFinish(t);
      b.addEventListener("click", () => o.finish!(c.ref));
      li.append(b);
      node.finish = b;
    }
    return node;
  }

  const sigOf = (t: AliveTask) => (t.parts?.length ? `parts:${t.parts.map((p) => p.name).join(",")}` : "one");

  function patchCard(n: CardNode, c: Card, t: AliveTask, alive: Map<string, Alive>, ev: Map<string, Set<ChangeKind>>, now: number): void {
    const a = alive.get(c.ref) ?? aliveOf(t, now, all);
    const none = new Set<ChangeKind>();
    n.step = c.step;
    if (n.finish) n.finish.hidden = !mayFinish(t);
    n.li.dataset.dragRef = c.ref;
    n.li.dataset.dragStep = c.step;
    if (n.title.textContent !== t.title) n.title.textContent = t.title;
    if (n.parts.size) {
      const partYours = [...n.parts.keys()].some((r) => alive.get(r)?.you);
      n.yours = a.you || partYours;
      n.box.className = `pipe-group${n.yours ? " pipe-group--you" : ""}`;
      n.link.className = "pipe-card";
      n.top.replaceChildren(...topOf(c, n.yours));
      // The whole task's line: how its parts are doing, or its own ask in weight.
      n.note!.textContent = a.line;
      n.note!.className = `pipe-card__note${a.you ? " pipe-card__note--you" : ""}`;
      for (const p of t.parts ?? []) {
        const pn = n.parts.get(p.name);
        if (!pn) continue;
        const pr = rowBy(p.name);
        const pa = alive.get(p.name) ?? (pr ? aliveOf(pr, now, all) : partAlive(p));
        pn.a.className = `pipe-part${pa.you ? " pipe-part--you" : ""}${pa.state === "done" ? " pipe-part--done" : ""}`;
        const step = pr?.step ?? p.step;
        pn.top.replaceChildren(...(pa.you ? [youDot()] : []), h("span", "pipe-card__ref mono", [p.name.split("-")[1] ?? p.name]), ...(pa.state === "done" ? [] : [h("span", "pipe-part__step", [` · ${stepWord(step)}`])]));
        if (pn.title.textContent !== p.title) pn.title.textContent = p.title;
        setFace(pn.who, pa, holderOf(pr ?? { agent: p.agent, agentId: (p as { agentId?: string | null }).agentId ?? null }, pa), ev.get(p.name) ?? none);
        // The row shows its title already: a part for the owner just says whose it is.
        setWords(pn.who, pa.state === "forYou" ? { ...pa, fact: "For you", line: "For you" } : pa);
      }
      return;
    }
    n.yours = a.you;
    n.link.className = `pipe-card${a.you ? " pipe-card--you" : ""}${a.broken ? " pipe-card--stopped" : ""}`;
    n.top.replaceChildren(...topOf(c, a.you));
    const holder = holderOf(t, a);
    if (n.who!.name.textContent !== holder.name) n.who!.name.textContent = holder.name;
    setFace(n.who!, a, holder, ev.get(c.ref) ?? none);
    setWords(n.who!, a);
  }

  // ---- The floor's faces: kept by Weemuu, in the team's stable order.
  function patchFloor(now: number, withEvents: boolean): void {
    const f = floorOf(team, all, now);
    say.replaceChildren(...(f.you ? [h("b", "", [f.you]), " "] : []), f.rest);
    floor.hidden = !team.length;
    const order: HTMLLIElement[] = [];
    for (const v of f.mates) {
      let m = mates.get(v.agentId);
      if (!m) {
        const fc = aliveFace({ name: v.name, role: v.roleWord, id: v.agentId, size: 48, state: v.face, motion: v.motion, dim: v.dim });
        const name = h("span", "mate__name", [v.name]);
        const what = h("span", "mate__what");
        const a = h("a", "mate", [fc.wrap, name, what]) as HTMLAnchorElement;
        a.addEventListener("click", (e) => {
          const target = mates.get(v.agentId)?.view?.target;
          if (target && focusCard(target)) e.preventDefault();
        });
        m = { li: h("li", "", [a]) as HTMLLIElement, a, face: fc, name, what, view: null, lastHop: 0 };
        mates.set(v.agentId, m);
      }
      const was = m.view;
      paintFace(m.face, v);
      if (withEvents && was && !reducedMotion()) {
        if (v.you && !was.you) {
          m.lastHop = Date.now();
          void oneShot(m.face.wrap, "hop");
        } else if (v.motion && !was.motion && was.state !== "free") void oneShot(m.face.wrap, "wake");
      }
      m.view = v;
      m.a.className = `mate${v.you ? " mate--you" : ""}${v.rest ? " mate--rest" : ""}`;
      if (v.target) m.a.href = o.hrefOf({ ref: v.target });
      else m.a.removeAttribute("href");
      m.what.replaceChildren(h("span", "", [v.word]), ...(v.ref ? [h("span", "mate__ref mono", [v.ref])] : []));
      order.push(m.li);
    }
    for (const [id, m] of mates) {
      if (f.mates.some((v) => v.agentId === id)) continue;
      m.li.remove();
      mates.delete(id);
    }
    if (order.some((li, i) => row.children[i] !== li) || row.children.length !== order.length) row.replaceChildren(...order);
  }

  /** A tap on a floor face: its card, scrolled to and focused (on a phone, its step's tab first). */
  function focusCard(ref: string): boolean {
    const whole = cards.get(ref) ?? [...cards.values()].find((n) => n.parts.has(ref));
    if (!whole) return false;
    if (mq.matches) {
      const want = whole.yours ? "you" : whole.step;
      if (tab !== want) {
        tab = want;
        place(new Map());
      }
    }
    const link = whole.parts.get(ref)?.a ?? whole.link;
    link.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
    link.focus({ preventScroll: true });
    return true;
  }

  /** The cards in their columns (wide) or behind the step tabs (phone); a card that moved slides there (FLIP). */
  function place(ev: Map<string, Set<ChangeKind>>): void {
    const moving = [...cards.values()].filter((n) => ev.get(n.ref)?.has("move") || ev.get(n.ref)?.has("yours"));
    const before = new Map(moving.filter((n) => n.li.isConnected).map((n) => [n, n.li.getBoundingClientRect()]));
    if (!mq.matches) {
      for (const col of cols) {
        const el = colEls.get(col.step)!;
        const lis = col.cards.map((c) => cards.get(c.ref)!.li);
        if (lis.some((li, i) => el.ul.children[i] !== li) || el.ul.children.length !== lis.length) el.ul.replaceChildren(...lis);
        el.count.textContent = String(col.cards.length);
        el.ul.hidden = !col.cards.length;
        el.none.hidden = !!col.cards.length;
        (el.sec.querySelector(".pipe-col__who") as HTMLElement).textContent = col.who;
      }
      if (board.parentElement !== root) root.replaceChildren(floor, board);
      // On a wide screen a card that changed column, or became the owner's (top of its column), slides there.
      for (const [n, r] of before) flip(n.li, r);
      return;
    }
    const tabs = phoneTabs(cols);
    if (tab === null || (tab === "you" && !tabs[0]!.count && !cardsFor(cols, "you").length)) tab = tabs[0]!.count ? "you" : (tabs.find((x) => x.count && x.id !== "you")?.id ?? "you");
    const focused = (document.activeElement as HTMLElement | null)?.closest?.("[role=tab]") as HTMLElement | null;
    const hadFocus = focused && phoneBox.contains(focused) ? focused.dataset.tab : null;
    const tabsEl = tabRow("Steps", tabs.map((x) => ({ id: x.id, label: x.label, count: x.count })), tab, (id) => {
      tab = id;
      place(new Map());
      phoneBox.querySelector<HTMLElement>(`[role=tab][data-tab="${id}"]`)?.focus();
    }, [], true);
    for (const b of tabsEl.querySelectorAll<HTMLElement>("[role=tab][data-tab]")) if (b.dataset.tab !== "you") b.dataset.dropStep = b.dataset.tab!;
    const shown = cardsFor(cols, tab);
    // On a phone a card leaves its tab with no motion; the tabs' counts say where it went.
    const list = h("ul", "pipe-phone", shown.map((c) => cards.get(c.ref)!.li));
    list.setAttribute("aria-label", tabs.find((x) => x.id === tab)!.label);
    phoneBox.replaceChildren(tabsEl, shown.length ? list : h("p", "work-none", [tab === "you" ? "Nothing waits for you." : "Nothing at this step."]));
    if (hadFocus) phoneBox.querySelector<HTMLElement>(`[role=tab][data-tab="${hadFocus}"]`)?.focus();
    if (phoneBox.parentElement !== root) root.replaceChildren(floor, phoneBox);
  }

  function render(withEvents: boolean): void {
    const now = Date.now();
    cols = pipelineOf(tasks, now, o.projectId);
    const { alive, next } = states(now);
    const changes = withEvents ? diffOf(snaps, next) : [];
    snaps = next;
    const ev = new Map<string, Set<ChangeKind>>();
    for (const c of changes) ev.set(c.ref, (ev.get(c.ref) ?? new Set()).add(c.kind));
    const seen = new Set<string>();
    for (const col of cols) {
      for (const c of col.cards) {
        const t = rowBy(c.ref);
        if (!t) continue;
        seen.add(c.ref);
        let n = cards.get(c.ref);
        if (n && n.sig !== sigOf(t)) {
          // Split into parts, or a part added: drawn again, in the same place.
          const fresh = makeCard(c, t);
          n.li.replaceWith(fresh.li);
          n = fresh;
          cards.set(c.ref, n);
        }
        const arrived = !n;
        if (!n) {
          n = makeCard(c, t);
          cards.set(c.ref, n);
        }
        patchCard(n, c, t, alive, ev, now);
        if (arrived && ev.get(c.ref)?.has("arrive")) void oneShot(n.li, "arrive");
      }
    }
    for (const [ref, n] of cards) {
      if (seen.has(ref)) continue;
      n.li.remove();
      cards.delete(ref);
    }
    place(ev);
    patchFloor(now, withEvents);
    keepBudget();
  }

  render(false);
  mq.addEventListener("change", () => {
    if (root.isConnected) render(false);
  });
  // The clocks tick (text only), and time alone moves a state on (quiet at 3 min, stood still at 15): every 5 s.
  // Once the board is gone (another tab, a redraw), its clock stops.
  let shown = false;
  const ticker = setInterval(() => {
    if (!root.isConnected) {
      if (shown) clearInterval(ticker);
      return;
    }
    shown = true;
    if (!document.hidden) render(false);
  }, 5000);

  // Drag a card to another step: the columns, or on a phone the step tabs.
  if (o.move) {
    const cardBy = (ref: string) => cols.flatMap((c) => c.cards).find((c) => c.ref === ref);
    enableDrag(root, { may: (ref, to) => !!cardBy(ref) && mayDrop(cardBy(ref)!, to as StepId), drop: (ref, to) => o.move!(ref, to as StepId) });
  }

  return {
    el: root,
    update(next, u) {
      tasks = next;
      all = u.all;
      team = u.team;
      render(true);
    },
    revisit() {
      if (reducedMotion()) return;
      const now = Date.now();
      const hop = (f: AliveFace | null, w: { lastHop: number }) => {
        if (f && now - w.lastHop >= HOP_AGAIN_MS) {
          w.lastHop = now;
          void oneShot(f.wrap, "hop");
        }
      };
      for (const n of cards.values()) {
        if (n.who?.alive?.you) hop(n.who.face, n.who);
        for (const p of n.parts.values()) if (p.who.alive?.you) hop(p.who.face, p.who);
      }
      for (const m of mates.values()) if (m.view?.you) hop(m.face, m);
    },
  };
}

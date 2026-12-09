// Needs you (part 6; lean spec §1 queue.html): every ask the team has for the owner, from the one
// item table in one request (GET /api/items), each answered in place with the same card the
// thread shows (item-card.ts): an Allow for this task, a plan OK, a design pick, a Weemuu's
// question. The page keeps its look: a short list is the oldest ask as the hero with the rest
// under Then; four or more get the tabs (All, Plans, Results, Permissions, Stuck), the asks
// grouped by the conversation they came from, and the picked one beside the list. J and K move.
// What was answered lately stays below with Undo. On a phone a row opens its card in place.
// Server text goes in with textContent only.
import "@workforce/ui/styles.css";
import "./base.css";
import "./setup-steps.css";
import "./first-run.css";
import "./setup-done.css";
import "./queue.css";
import { avatar, button, face } from "@workforce/ui";
import { itemCard } from "./item-card.ts";
import { isWaiting, kindWord, type Item } from "./item-card-view.ts";
import { mountNav } from "./nav.ts";
import { inItemTab, isItemsBody, itemGroups, rowTop } from "./needs-view.ts";
import { loadError, MANY, moveSelection, NEEDS_TABS, needsHash, needsSummary, parseNeedsHash, shortAge, type NeedsTab } from "./queue-view.ts";
import { request } from "./request.ts";
import { keysLine, pageKey, tabRow } from "./shell-parts.ts";
import { signInHref } from "./home-view.ts";
import { select as selectUrl } from "./history.ts";
import { h } from "./work-parts.ts";
import { partiesWaiting, partyNotice } from "./party-link.ts";

const main = document.getElementById("queue")!;
const nav = mountNav("queue", { fetchWaiting: false });
nav.plainHead();
const phone = matchMedia("(max-width: 759px)");

let open: Item[] = [];
let answered: Item[] = [];
const kept = parseNeedsHash(location.hash);
let tab: NeedsTab = kept?.tab ?? "all";
let selected: string | null = kept?.id ?? null;

const many = () => open.length >= MANY;
const shown = () => inItemTab(itemGroups(open).flatMap((g) => g.items), tab);
const current = () => shown().find((i) => i.id === selected) ?? null;
const keepPlace = () => {
  if (open.length && many()) selectUrl(`${location.pathname}${location.search}${needsHash(tab, selected)}`);
};

/** An answer or an undo here: the lists move, the nav's count follows, the next ask is picked. */
function changed(next: Item): void {
  const was = open.findIndex((i) => i.id === next.id);
  open = open.filter((i) => i.id !== next.id);
  answered = answered.filter((i) => i.id !== next.id);
  if (isWaiting(next)) open = [...open, next].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  else answered = [next, ...answered];
  if (selected === next.id && !isWaiting(next)) selected = shown()[Math.max(0, Math.min(was, shown().length - 1))]?.id ?? null;
  nav.setWaiting(open.length);
  draw();
}

const card = (i: Item, level: 2 | 3 = 3) => itemCard(i, { level, onChange: changed });

function faceOf(i: Item, size: number): HTMLElement {
  return i.agent ? avatar({ name: i.agent.name, role: i.agent.role, id: i.agent.id, size, decorative: true, state: "needs" }) : face({ name: "Weemuu", size, state: "needs", decorative: true });
}

function rowView(i: Item): HTMLElement {
  const on = i.id === selected;
  if (on && phone.matches) {
    const r = h("div", "needs-row needs-row--card is-on", [card(i)]);
    r.setAttribute("role", "listitem");
    r.dataset.id = i.id;
    return r;
  }
  const top = h("span", "needs-row__top", [h("span", "needs-row__kind", [kindWord(i.kind)]), ...rowTop(i).map((x, n) => h("span", n === 0 && i.taskRef ? "mono needs-row__id" : "needs-row__who", [x])), h("span", "needs-row__when", [shortAge(i.createdAt, Date.now())])]);
  const pick = h("button", "needs-row__pick", [faceOf(i, 28), h("span", "needs-row__text", [top, h("span", "needs-row__line", [i.title])])]);
  pick.type = "button";
  pick.setAttribute("aria-pressed", String(on));
  pick.addEventListener("click", () => pickOne(i.id));
  const row = h("div", `needs-row${on ? " is-on" : ""} crew-rise`, [pick]);
  row.setAttribute("role", "listitem");
  row.dataset.id = i.id;
  return row;
}

const side = h("div", "needs-detail");
side.setAttribute("aria-live", "polite");
function drawDetail(): void {
  const i = current();
  if (!i) return void side.replaceChildren();
  const where = i.chatId ? Object.assign(h("a", "needs-detail__open", [`Open “${i.chatTitle ?? "the conversation"}”`]), { href: `/chat.html?thread=${encodeURIComponent(i.chatId)}` }) : null;
  const keys = keysLine([
    [["J", "K"], "move"],
    [["↵"], "opens the conversation"],
  ]);
  side.replaceChildren(h("div", "needs-detail__body crew-rise", [card(i, 2), ...(where ? [where] : []), keys]));
}

function pickOne(id: string | null): void {
  selected = id;
  keepPlace();
  if (phone.matches || !many()) return draw();
  for (const r of main.querySelectorAll<HTMLElement>(".needs-row")) {
    const on = r.dataset.id === id;
    r.classList.toggle("is-on", on);
    r.querySelector(".needs-row__pick")?.setAttribute("aria-pressed", String(on));
  }
  drawDetail();
}

const title = () => h("h1", "t28 needs__title", ["Needs you"]);
/** A task gone live whose party the owner hasn't watched: a notice under the title, until watched. */
let parties: Awaited<ReturnType<typeof partiesWaiting>> = [];
const live = () => parties.map(partyNotice);

/** What was answered lately: one line each, with Undo. */
function answeredSection(): HTMLElement[] {
  if (!answered.length) return [];
  const list = h("ul", "needs-answered", answered.slice(0, 20).map((i) => h("li", "", [card(i)])));
  list.setAttribute("aria-label", "Answered lately");
  return [h("section", "needs-rest", [h("h2", "needs-rest__h", ["Answered lately"]), list])];
}

function draw(): void {
  if (!open.length) {
    main.replaceChildren(
      h("div", "page-col", [
        title(), ...live(),
        h("div", "needs-empty crew-rise", [face({ name: "Weemuu", size: 96, state: "idle", decorative: true }), h("p", "t17", ["Nothing needs you."]), h("p", "t13", ["The team is working. We'll tell you when it's your turn."])]),
        ...answeredSection(),
      ]),
    );
    return;
  }
  if (!many()) {
    // A short list: the picked ask (else the oldest) as the hero card, the rest under Then.
    const all = itemGroups(open).flatMap((g) => g.items);
    const hero = all.find((i) => i.id === selected) ?? all[0]!;
    const rest = all.filter((i) => i !== hero);
    const heroBox = h("div", "needs-hero needs-hero--item crew-rise", [card(hero, 2)]);
    heroBox.dataset.id = hero.id;
    const parts: HTMLElement[] = [title(), ...live(), heroBox];
    if (rest.length) {
      const list = h("div", "needs-group__rows", rest.map(rowView));
      list.setAttribute("role", "list");
      list.setAttribute("aria-label", "Then");
      parts.push(h("section", "needs-rest", [h("h2", "needs-rest__h", ["Then"]), list]));
    }
    main.replaceChildren(h("div", "page-col", [...parts, ...answeredSection()]));
    return;
  }
  const counts = new Map(NEEDS_TABS.map((t) => [t.id, inItemTab(open, t.id).length]));
  const tabs = tabRow(
    "Needs you",
    NEEDS_TABS.map((t) => ({ ...t, count: counts.get(t.id) ?? 0 })),
    tab,
    (id) => {
      tab = id;
      selected = shown()[0]?.id ?? null;
      draw();
    },
    [],
    true,
  );
  const list = shown();
  if (!list.some((i) => i.id === selected)) selected = phone.matches ? null : (list[0]?.id ?? null);
  const groups = itemGroups(list).map((g) => {
    const head = h("h2", "needs-group__head", [g.name, " ", h("span", "needs-group__count", [String(g.items.length)])]);
    head.id = `needs-group-${g.key.replace(/[^a-z0-9-]/gi, "-")}`;
    const rows = h("div", "needs-group__rows", g.items.map(rowView));
    rows.setAttribute("role", "list");
    rows.setAttribute("aria-labelledby", head.id);
    return h("section", "needs-group", [head, rows]);
  });
  const rows = h("div", "needs-list", groups.length ? groups : [h("p", "needs-list__none", [`Nothing under ${NEEDS_TABS.find((t) => t.id === tab)!.label} right now.`])]);
  const listBox = h("div", "needs-list__box", [h("p", "needs-sum", [needsSummary(open.length)]), rows, h("p", "needs-list__foot", ["Nothing changes on a server without your yes."]), ...answeredSection()]);
  main.replaceChildren(h("div", "needs-many__head", [title(), ...live()]), tabs, h("div", "needs", [listBox, side]));
  keepPlace();
  drawDetail();
  main.querySelector<HTMLElement>(".needs-row.is-on")?.scrollIntoView({ block: "nearest" });
}

function failed(status: number, body: unknown): void {
  const { text, signIn } = loadError(status, body);
  const p = h("p", "setup__alert", [text]);
  p.setAttribute("role", "alert");
  const next = signIn ? button({ label: "Sign in", href: signInHref(location) }) : button({ label: "Try again", variant: "quiet", onClick: () => void load() });
  main.replaceChildren(h("div", "page-col needs-failed", [title(), ...live(), p, h("div", "setup__nav", [next])]));
}

async function read(): Promise<boolean | { status: number; body: unknown }> {
  const r = await request("/api/items");
  if (r.status !== 200 || !isItemsBody(r.body)) return r;
  const same = r.body.open.map((i) => `${i.id}:${i.state}`).join() === open.map((i) => `${i.id}:${i.state}`).join() && r.body.answered.length === answered.length;
  open = r.body.open;
  answered = r.body.answered;
  nav.setWaiting(open.length);
  return !same;
}

async function load(): Promise<void> {
  // The parties waiting are asked beside the asks; they redraw the page only when there are some.
  const waiting = partiesWaiting().catch(() => []);
  const r = await read();
  if (typeof r === "object") return failed(r.status, r.body);
  draw();
  parties = await waiting;
  if (parties.length) draw();
}

phone.addEventListener("change", () => draw());

document.addEventListener("keydown", (e) => {
  if (!pageKey(e) || !open.length || !many()) return;
  const k = e.key.toLowerCase();
  if (k === "j" || k === "k") {
    e.preventDefault();
    pickOne(moveSelection(shown().map((i) => i.id), selected, k === "j" ? 1 : -1));
    main.querySelector<HTMLElement>(".needs-row.is-on .needs-row__pick")?.focus();
  } else if (e.key === "Enter" && !(e.target as HTMLElement | null)?.closest("button, a, input")) {
    const i = current();
    if (i?.chatId) location.assign(`/chat.html?thread=${encodeURIComponent(i.chatId)}`);
  }
});

void load();
// Live: read again every 15 s while the page is in view; redraw only when something changed and
// the owner isn't typing an answer.
setInterval(() => {
  if (document.visibilityState !== "visible" || main.contains(document.activeElement) && (document.activeElement as HTMLElement).tagName === "INPUT") return;
  void read().then((r) => r === true && draw());
}, 15_000);

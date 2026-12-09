// Team (H1, the design canvas's Team boards): the faces in four columns by way of thinking, the
// owner as the yellow mark, a dashed circle where a way is empty, one line on the mix, a row per
// Weemuu (what it is on now; Review in yellow when it waits for you) and one Who's next row.
// Day one (no Weemuus, nobody invited) is Who's next itself: Weemuu's suggestion with Meet and Hire.
// The people stand in the columns too, as round initials (the
// owner's yellow), count in the mix, and have their own rows: role, projects, way. Your way, not set
// yet, is one quiet "How do you think?" here; your own row changes it (PUT /api/company/you for the
// owner, /api/team/you for anyone else, only their own). A member sees whom who-may.ts lets her.
// Agent and server text is written with textContent only, never as HTML.
import "@workforce/ui/styles.css";
import "./base.css";
import "./setup-steps.css";
import "./first-run.css";
import "./setup-done.css";
import "./hire.css";
import "./team.css";
import { loadPrepareCard } from "./prepare-card.ts";
import { actionPill, avatar, button, LINE_ICONS, lineIcon } from "@workforce/ui";
import { isItem, type Item } from "./item-card-view.ts";
import { isTeamPeople, isTeamView, mixLine, notSetLine, nowText, ownerOnly, personLine, ROLE_WORD, teamError, waitingFirst, wayColumns, youInitial, type Member, type Person, type TeamPeople, type TeamView, type Way } from "./team-view.ts";
import { checkHire, drawnFace, hireFailedText, isHire, isHiringView, personalityFor, roleChoices, roleLine, WAY_NAMES, WAY_ORDER, type HiringView } from "./hire-view.ts";
import { mountNav } from "./nav.ts";
import { weemuuHref } from "./weemuu-view.ts";
import { aliveFace, floorNow, keepBudget, mateLine } from "./alive.ts";
import type { MateView } from "./alive-view.ts";
import { signInHref } from "./home-view.ts";
import { h, type Child } from "./work-parts.ts";

const nav = mountNav("team");
const main = document.getElementById("team")!;
nav.plainHead();

const wide = () => matchMedia("(min-width: 600px)").matches;

/** What each Weemuu waits for, from Needs you (GET /api/items): its oldest open ask, by agent id. */
let asks = new Map<string, Item>();
/** What each Weemuu does now (GET /api/work, the Work page's floor): its face and line, the same mapping as Work. */
let floor: Map<string, MateView> | null = null;

/** The row's yellow Review: opens the ask in its thread (else Needs you). It never pulses. */
function askPill(ask: Item, who: string): HTMLElement {
  const p = actionPill({ label: "Review", kind: "your-turn", big: true, href: ask.chatId ? `/chat.html?thread=${encodeURIComponent(ask.chatId)}` : "/queue.html" });
  p.setAttribute("aria-label", `Review ${who}'s ask: ${ask.title}`);
  p.dataset.pill = ask.id;
  return p;
}

/** The owner's yellow mark. */
function youMark(initial: string): HTMLElement {
  const m = h("span", "team-you", [initial]);
  m.setAttribute("role", "img");
  m.setAttribute("aria-label", "You");
  return m;
}

/** A person's mark: a round initial, the owner's yellow, anyone else's neutral; never a creature face. */
function personMark(p: Person, decorative = false): HTMLElement {
  const m = h("span", p.role === "owner" ? "team-you" : "team-you team-you--person", [youInitial(p.name)]);
  m.dataset.person = p.id;
  if (decorative) m.setAttribute("aria-hidden", "true");
  else {
    m.setAttribute("role", "img");
    m.setAttribute("aria-label", p.you ? "You" : p.name);
  }
  return m;
}

/** The people on Team: GET /api/team/people, else the owner alone from Who's next (an older server). */
let people: TeamPeople | null = null;

/** The four ways, the people and faces standing in them. */
function columns(members: Member[], folks: readonly Person[]): HTMLElement {
  const size = wide() ? 72 : 50;
  const cols = wayColumns(members, folks).map((c) => {
    const faces: Child[] = [];
    for (const p of c.people) faces.push(personMark(p));
    for (const m of c.members) {
      const f = avatar({ name: m.name, role: m.role, id: m.id, size });
      f.dataset.member = m.id;
      faces.push(f);
    }
    if (c.empty) {
      const gap = h("span", "team-gap");
      gap.setAttribute("role", "img");
      gap.setAttribute("aria-label", "Nobody yet");
      faces.push(gap);
    }
    const col = h("li", `team-way${c.empty ? " team-way--empty" : ""}`, [h("div", "team-way__faces", faces), h("span", "team-way__name", [c.name])]);
    col.setAttribute("aria-label", `${c.name}: ${[...c.people.map((p) => (p.you ? "you" : p.name)), ...c.members.map((m) => m.name)].join(", ") || "nobody yet"}`);
    return col;
  });
  const list = h("ul", "team-ways", cols);
  list.setAttribute("aria-label", "The team by way of thinking");
  return list;
}

/** One Weemuu: face, name and role, what it is on; Review beside it when it waits for you. */
function row(m: Member, hireId: string | null): HTMLElement {
  const size = wide() ? 56 : 48;
  const v = floor?.get(m.id) ?? null;
  const pic = v && !m.paused ? aliveFace({ name: m.name, role: m.role, id: m.id, size, state: v.face, motion: v.motion, dim: v.state === "free" ? 0 : v.dim }).wrap : avatar({ name: m.name, role: m.role, id: m.id, decorative: true, size });
  const line = (v && !m.paused ? mateLine(v) : null) ?? nowText(m);
  const link = h("a", "team-row__link", [pic, h("span", "team-row__text", [h("span", "team-row__head", [h("span", "team-row__name", [m.name]), h("span", "team-row__role", [m.role])]), h("span", "team-row__now", [line])])]);
  // A hire not live yet opens its card on Who's next, where Take live is.
  link.href = hireId && m.stage === "hired" ? `/hire.html#hire-${encodeURIComponent(hireId)}` : weemuuHref(m.id);
  const ask = !m.paused ? asks.get(m.id) : undefined;
  return h("li", "team-row", [link, ...(ask ? [askPill(ask, m.name)] : [])]);
}

/** The one Who's next row under the team. */
function nextRow(v: HiringView | null): HTMLElement {
  const s = v?.suggestion ?? null;
  const label = v && s ? roleChoices(v).find((c) => c.id === s.role)?.label : null;
  const ring = h("span", "team-gap team-gap--plus", [lineIcon(LINE_ICONS.plus, 18)]);
  const a = h("a", "team-row__link", [ring, h("span", "team-row__text", [h("span", "team-row__name", ["Who's next?"]), h("span", "team-row__now", [s && label ? `Weemuu suggests ${s.name}, ${label}` : "Pick someone to hire"])]), lineIcon(["M9 6l6 6-6 6"], 16)]);
  a.href = "/hire.html";
  return h("li", "team-row team-row--next", [a]);
}

/** Day one's "You" row: how the owner thinks (optional), the four ways folded under it. */
function youRow(v: HiringView, initial: string): HTMLElement[] {
  const you = v.you ?? null;
  const open = h("button", "team-me", [
    youMark(initial),
    h("span", "team-row__text", [h("span", "team-row__name", ["You"]), h("span", "team-row__now", [you ? `You think like ${you === "explorer" ? "an" : "a"} ${WAY_NAMES[you]}` : "How do you think? Optional"])]),
    lineIcon(["M6 9l6 6 6-6"], 16),
  ]) as HTMLButtonElement;
  open.type = "button";
  open.setAttribute("aria-expanded", "false");
  open.setAttribute("aria-controls", "team-me-ways");
  const ways = wayChips(you, "team-me-ways");
  ways.hidden = true;
  open.addEventListener("click", () => {
    ways.hidden = !ways.hidden;
    open.setAttribute("aria-expanded", String(!ways.hidden));
  });
  return [open, ways];
}

/** Your own way: the owner's through Company's route, anyone else's through Team's (only their own). */
function saveWay(way: Way | null): Promise<void> {
  const url = (people?.me.role ?? "owner") === "owner" ? "/api/company/you" : "/api/team/you";
  return fetch(url, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ way }) })
    .catch(() => null)
    .then(() => load());
}

/** The four ways as chips; the one you think like is pressed. */
function wayChips(you: Way | null, id: string): HTMLElement {
  const ways = h(
    "div",
    "team-me__ways",
    WAY_ORDER.map((w) => {
      const b = h("button", `wn-chip${you === w ? " wn-chip--on" : ""}`, [WAY_NAMES[w]]) as HTMLButtonElement;
      b.type = "button";
      b.setAttribute("aria-pressed", String(you === w));
      b.addEventListener("click", () => {
        b.disabled = true;
        void saveWay(you === w ? null : w);
      });
      return b;
    }),
  );
  ways.id = id;
  ways.setAttribute("role", "group");
  ways.setAttribute("aria-label", "You think like");
  return ways;
}

/** Not set yet: "How do you think?" on Team itself, the four ways open under it. Quiet, never a nag. */
function askWay(me: Person): HTMLElement {
  const title = h("h2", "team-ask__title", ["How do you think?"]);
  title.id = "team-ask-title";
  const s = h("section", "team-ask", [h("div", "team-ask__head", [personMark(me, true), title]), wayChips(null, "team-ask-ways")]);
  s.setAttribute("aria-labelledby", title.id);
  return s;
}

/** One person: their mark, name and role, where they are and how they think. Your own row opens your four ways. */
function personRow(p: Person): HTMLElement {
  const text = h("span", "team-row__text", [h("span", "team-row__head", [h("span", "team-row__name", [p.you ? `${p.name} (you)` : p.name]), h("span", "team-row__role", [ROLE_WORD[p.role]])]), h("span", "team-row__now", [personLine(p)])]);
  if (!p.you) return h("li", "team-row team-person", [h("div", "team-row__link team-row__plain", [personMark(p, true), text])]);
  const open = h("button", "team-row__link team-me__open", [personMark(p, true), text, h("span", "sr-only", ["Change how you think"]), lineIcon(["M6 9l6 6 6-6"], 16)]) as HTMLButtonElement;
  open.type = "button";
  open.setAttribute("aria-expanded", "false");
  open.setAttribute("aria-controls", "team-you-ways");
  const ways = wayChips(p.way, "team-you-ways");
  ways.hidden = true;
  open.addEventListener("click", () => {
    ways.hidden = !ways.hidden;
    open.setAttribute("aria-expanded", String(!ways.hidden));
  });
  return h("li", "team-row team-person team-person--you", [h("div", "team-person__you", [open, ways])]);
}

/** The people: the owner first, then everyone the viewer may see; Invite someone for the owner and admins. */
function peopleList(folks: readonly Person[], role: Person["role"]): HTMLElement {
  const title = h("h2", "team-people__title", ["People"]);
  title.id = "team-people-title";
  const list = h("ul", "team-rows", folks.map(personRow));
  list.setAttribute("aria-labelledby", title.id);
  const invite = role !== "member" ? [Object.assign(h("a", "team-invite", ["Invite someone"]), { href: "/members.html" })] : [];
  return h("section", "team-people", [title, list, ...invite]);
}

/** Day one: only you. Weemuu's suggestion is the page, with Meet and Hire (the design's Team-day-one board). */
function dayOne(v: HiringView, initial: string): Child[] {
  const s = v.suggestion;
  const c = s ? roleChoices(v).find((x) => x.id === s.role) : undefined;
  const title = h("h1", "sr-only", ["Team"]);
  if (!s || !c) return [title, ...youRow(v, initial), h("div", "setup__nav", [button({ label: "Who's next?", href: "/hire.html" })])];
  const name = h("h2", "wn-hero__name", [s.name]);
  name.id = "team-next-name";
  const error = h("section", "wn-failed");
  error.setAttribute("role", "alert");
  error.tabIndex = -1;
  const hire = button({ label: `Hire ${s.name}` }) as HTMLButtonElement;
  const faceBox = h("div", "wn-hero__face", [avatar({ name: s.name, role: c.id, id: `hire-${c.id}`, decorative: true, size: wide() ? 176 : 144 })]);
  hire.addEventListener("click", () => {
    if (hire.disabled) return;
    const checked = checkHire(s.name, personalityFor(c.personality, s.name));
    if (!checked.ok) return;
    hire.disabled = true;
    hire.textContent = `Hiring ${s.name}…`;
    error.classList.remove("wn-failed--on");
    error.replaceChildren();
    void fetch("/api/hires", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ role: c.id, name: checked.name, personality: checked.personality, ...(drawnFace(faceBox.firstElementChild) ? { face: drawnFace(faceBox.firstElementChild) } : {}) }) })
      .then(async (r) => ({ status: r.status, body: (await r.json().catch(() => null)) as unknown }))
      .catch(() => ({ status: 0, body: null as unknown }))
      .then(({ status, body }) => {
        const made = (body as { hire?: unknown } | null)?.hire;
        // Live at once (H3): Hired, with what they always know and a first chat.
        if (status === 201 && isHire(made)) return void location.assign(`/hire.html?hired=${encodeURIComponent(made.id)}`);
        hire.disabled = false;
        hire.textContent = `Hire ${s.name}`;
        error.replaceChildren(h("h2", "wn-failed__title", [h("span", "wn-failed__dot"), `${s.name} wasn't hired`]), h("p", "", [hireFailedText(status, body)]));
        error.classList.add("wn-failed--on");
        error.focus({ preventScroll: true });
      });
  });
  const hero = h("section", "wn-hero team-day-one", [
    h("p", "wn-hero__label", ["Who's next?"]),
    faceBox,
    name,
    h("p", "wn-hero__role", [roleLine(c.label, s.way)]),
    h("p", "wn-hero__why", [s.why]),
    Object.assign(h("a", "team-else", ["Someone else"]), { href: "/hire.html" }),
    h("div", "wn-bar", [button({ label: `Meet ${s.name}`, variant: "quiet", href: `/hire.html?role=${encodeURIComponent(c.id)}&meet` }), hire]),
  ]);
  hero.setAttribute("aria-labelledby", name.id);
  return [title, ...youRow(v, initial), hero, error];
}

function show(view: TeamView, prepare: HTMLElement | null, hiring: HiringView | null): void {
  const initial = youInitial(hiring?.youName);
  const folks = people?.people ?? (hiring ? ownerOnly(hiring.you ?? null, hiring.youName) : []);
  const role = people?.me.role ?? (hiring ? "owner" : "member");
  const me = folks.find((p) => p.you) ?? null;
  main.classList.add("team-page");
  // Day one: the owner alone, no Weemuus and nobody invited yet.
  if (!view.members.length && hiring && folks.length <= 1) {
    main.classList.add("team-page--day-one");
    main.replaceChildren(...dayOne(hiring, initial), ...(prepare ? [prepare] : []));
    return;
  }
  main.classList.remove("team-page--day-one");
  const hireIds = new Map((hiring?.hires ?? []).flatMap((x) => (x.agentId ? [[x.agentId, x.id] as const] : [])));
  const line = mixLine(view.members, folks);
  const unset = notSetLine(folks);
  const mix = h("section", "team-mix", [
    h("h1", "team-mix__title", ["Team"]),
    columns(view.members, folks),
    ...(line ? [h("p", "team-mix__line", [line])] : []),
    ...(unset ? [h("p", "team-mix__unset", [unset])] : []),
  ]);
  // Who's next is the owner's (GET /api/hires); a member doesn't hire.
  const next = hiring && roleChoices(hiring).length ? [nextRow(hiring)] : [];
  const weemuus = view.members.length || next.length ? [h("ul", "team-rows", [...waitingFirst(view.members).map((m) => row(m, hireIds.get(m.id) ?? null)), ...next])] : [];
  weemuus[0]?.setAttribute("aria-label", "Your Weemuus");
  main.replaceChildren(mix, ...(me && !me.way ? [askWay(me)] : []), ...weemuus, ...(folks.length ? [peopleList(folks, role)] : []), ...(prepare ? [prepare] : []));
}

function failed(status: number): void {
  const { text, signIn } = teamError(status);
  const p = h("p", "setup__alert", [text]);
  p.setAttribute("role", "alert");
  const next = signIn ? button({ label: "Sign in", href: signInHref(location) }) : button({ label: "Try again", variant: "quiet", onClick: () => void load() });
  main.replaceChildren(h("div", "setup__intro", [h("h1", "t28", ["Team"])]), p, h("div", "setup__nav", [next]));
}

async function load(): Promise<void> {
  const prepare = loadPrepareCard().catch(() => null);
  const team = fetch("/api/team/people")
    .then(async (r) => (r.ok ? ((await r.json()) as unknown) : null))
    .then((b) => (isTeamPeople(b) ? b : null))
    .catch(() => null);
  const hiring = fetch("/api/hires")
    .then(async (r) => (r.ok ? ((await r.json()) as unknown) : null))
    .then((b) => (isHiringView(b) ? b : null))
    .catch(() => null);
  // One count everywhere: what waits in Needs you, as the sidebar and Needs you count it.
  const items = fetch("/api/items")
    .then(async (r) => (r.ok ? ((await r.json()) as { open?: unknown }) : null))
    .then((b) => (b && Array.isArray(b.open) ? b.open.filter(isItem) : null))
    .catch(() => null);
  // The saved faces first (nav's shell), so every face is drawn in its own colour (H3).
  const now = floorNow().catch(() => null);
  const [res] = await Promise.all([fetch("/api/team").catch(() => null), nav.ready().catch(() => undefined)]);
  if (!res || !res.ok) return failed(res?.status ?? 0);
  const body: unknown = await res.json().catch(() => null);
  if (!isTeamView(body)) return failed(502);
  people = await team;
  floor = await now;
  const open = await items;
  if (open) nav.setWaiting(open.length);
  asks = new Map();
  for (const it of open ?? []) if (it.state === "open" && it.agent && !asks.has(it.agent.id)) asks.set(it.agent.id, it);
  show(open ? { ...body, waiting: open.length } : body, await prepare, await hiring);
  keepBudget();
  glide();
}

/**
 * After Hire (H3): the new member glides into the Team row, the one motion that explains where
 * they went (0.6 s, the kit's settle curve); reduced motion shows them in place. Once.
 */
function glide(): void {
  const q = new URLSearchParams(location.search);
  const id = q.get("joined");
  if (!id) return;
  q.delete("joined");
  history.replaceState(history.state, "", `${location.pathname}${q.size ? `?${q}` : ""}${location.hash}`);
  const f = [...main.querySelectorAll<HTMLElement>(".team-ways [data-member]")].find((x) => x.dataset.member === id);
  if (!f || typeof f.animate !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  f.animate([{ transform: "translateY(-48px) scale(1.6)", opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: "none", opacity: 1 }], { duration: 600, easing: "cubic-bezier(.16,1,.3,1)" });
}

void load();

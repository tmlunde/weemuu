// Servers: one card per connected server, with what its last read-only check found (services and
// containers, memory, disk, load, deploys) and its weaknesses; "Check now" and a schedule.
// Design: -dd's s-Servers (desktop: the list beside one server) and sm-Servers / sm-Server
// (phone: the list, then one server as its own page). The server in view is in the URL hash:
// picking one replaces the address (no history step per server); on a phone the server is one
// step over the list, so Back and "‹ Servers" return to the list (step 14, change 18).
// Each server lists its projects, what of each runs here and the addresses they serve, and
// what is worth fixing, each with Fix: a message to the Tech Lead in the project's chat, which
// becomes a plan for the owner's yes like any other work (change 3). Work about the server
// shows under Fixes, with its record.
import "@workforce/ui/styles.css";
import "./base.css";
import "./setup-steps.css";
import "./first-run.css";
import "./setup-done.css";
import "./connections.css";
import "./servers.css";
import { button } from "@workforce/ui";
import { isConnection, isLocalServer, serverWhere } from "./connections-view.ts";
import { signInHref } from "./home-view.ts";
import { mountNav } from "./nav.ts";
import { layer, origin, select } from "./history.ts";
import { toast } from "./shell-parts.ts";
import { askHref, type QueueItem } from "./queue-view.ts";
import { recordHref } from "./record-view.ts";
import { talkWhere, tellBody, toldThread, type TalkTo } from "./talk-view.ts";
import { getJson, h, loaded } from "./spaces-parts.ts";
import { request } from "./request.ts";
import { localAgentsPart } from "./local-agents.ts";
import {
  mapHero,
  type MapHeroState,
  SCHEDULE_CHOICES,
  checkedWords,
  deployWords,
  isServer,
  bytesWords,
  serviceWords,
  dockerWords,
  loadWords,
  type EveryHours,
  type Gauge,
  type Load,
  type Server,
  fixesFor,
  fixProject,
  fixText,
  worthFixing,
  type Problem,
  type ServerProject,
  fineOnes,
  settledKeys,
  settledProblems,
  listStatus,
  lookOf,
  mayDoWords,
} from "./servers-view.ts";

const nav = mountNav("servers");
nav.plainHead();
const main = document.getElementById("servers")!;
let servers: Server[] = [];
let timer: number | undefined;
let showSystem = false;

const isServers = (v: unknown): v is { servers: Server[] } =>
  typeof v === "object" && v !== null && Array.isArray((v as { servers?: unknown }).servers) && (v as { servers: unknown[] }).servers.every((s) => isServer(s, isConnection));

const send = (path: string, method: "POST" | "PATCH", body?: unknown) => request(path, { method, ...(body !== undefined ? { body } : {}) });

function errorWords(status: number, body: unknown): string {
  if (status === 0) return "Weemuu can't reach its server right now. Check that Weemuu is running, then try again.";
  if (status === 401) return "You're signed out. Sign in and try again.";
  const code = (body as { error?: unknown } | null)?.error;
  if (code === "checking") return "A check is running already. It shows here when it's done.";
  if (code === "not_found") return "That server is gone. Reload the page.";
  const message = (body as { message?: unknown } | null)?.message;
  return typeof message === "string" && message.trim() ? message.trim().slice(0, 300) : "That didn't work. Try again.";
}

async function load(): Promise<boolean> {
  const r = await request("/api/servers");
  if (r.status !== 200 || !isServers(r.body)) {
    const p = h("p", "setup__alert", [errorWords(r.status === 200 ? 500 : r.status, r.body)]);
    p.setAttribute("role", "alert");
    main.replaceChildren(
      intro(),
      p,
      h("div", "setup__nav", [r.status === 401 ? button({ label: "Sign in", href: signInHref(location) }) : button({ label: "Try again", variant: "quiet", onClick: () => void start() })]),
    );
    return false;
  }
  servers = r.body.servers;
  return true;
}

function intro(): HTMLElement {
  const h1 = h("h1", "t28", ["Servers"]);
  h1.tabIndex = -1;
  const top = h("div", "setup__intro", [h1, h("p", "setup__lead", ["What runs where, and what needs a look. Weemuus read your servers freely; a change asks you once per task."])]);
  const hero = servers.length ? mapHero(mapState) : null;
  if (!hero) {
    if (mapState?.proposal?.created) {
      const map = h("a", "srv-map-link", ["Map my servers again ›"]);
      map.href = "/map-servers.html";
      top.append(map);
    }
    return top;
  }
  const title = h("p", "t17 srv-hero__title", [hero.title]);
  title.id = "srv-hero-title";
  const box = h("section", "srv-hero", [title, h("p", "t15", [hero.text]), h("div", "", [button({ label: hero.action, href: "/map-servers.html" })])]);
  box.setAttribute("aria-labelledby", title.id);
  return h("div", "", [top, box]);
}

/** Map my servers' state, for the hero; null when it can't be read (then there's no hero). */
let mapState: MapHeroState | null = null;

const selectedId = () => decodeURIComponent(location.hash.replace(/^#/, ""));

// ---- this server -----------------------------------------------------------------------------

/** "Scan this server": adds the machine Weemuu runs on (no key), starts its first check, and shows it. */
async function addThis(b: HTMLButtonElement, out: HTMLElement): Promise<void> {
  b.disabled = true;
  const r = await send("/api/servers/this", "POST");
  const id = (r.body as { server?: { connection?: { id?: unknown } } } | null)?.server?.connection?.id;
  if ((r.status !== 201 && r.status !== 200) || typeof id !== "string") {
    b.disabled = false;
    out.textContent = errorWords(r.status, r.body);
    return;
  }
  if (!(await load())) return;
  pick(id);
  poll();
}

/** The quiet offer, while this server isn't on the list. */
function thisServerOffer(): HTMLElement | null {
  if (servers.some((x) => isLocalServer(x.connection))) return null;
  const out = h("p", "conn-status");
  out.setAttribute("role", "status");
  const b = button({ label: "Check the server Weemuu runs on", variant: "quiet", onClick: (e) => void addThis(e.currentTarget as HTMLButtonElement, out) });
  return h("div", "srv-this", [b, h("p", "setup__muted t13", ["No key needed. Weemuu reads it as its own user."]), out]);
}

// ---- the list ------------------------------------------------------------------------------

function card(s: Server, current: boolean): HTMLElement {
  const name = s.connection.label;
  const local = isLocalServer(s.connection);
  // One dot and a few words: the rest is the server's own page (docs/plans/servers.md §4).
  const st = listStatus(s);
  const dot = h("span", `srv-dot srv-dot--${st.tone}`);
  dot.setAttribute("aria-hidden", "true");
  const when = s.checkedAt ? checkedWords(s.checkedAt).replace(/^Checked /, "") : "";
  const a = h("a", `srv-card${current ? " is-current" : ""}`, [
    // This server's label already says so ("This server · quillo").
    h("span", "srv-card__head", [h("span", "srv-card__name", [local && !/^This server/.test(name) ? `This server · ${name}` : name]), ...(when ? [h("span", "srv-card__when", [when])] : [])]),
    h("span", "srv-card__status-line", [dot, st.text]),
  ]);
  a.href = `#${encodeURIComponent(s.connection.id)}`;
  if (current) a.setAttribute("aria-current", "true");
  a.addEventListener("click", (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    pick(s.connection.id);
  });
  return h("li", "", [a]);
}

function listView(currentId: string): HTMLElement {
  const ul = h("ul", "srv-list", servers.map((s) => card(s, s.connection.id === currentId)));
  ul.setAttribute("aria-label", "Servers");
  const add = button({ label: "+ Connect a server", variant: "quiet", href: "/connections.html#new-server" });
  return h("div", "srv-list-box", [ul, add, ...[thisServerOffer()].filter((x): x is HTMLElement => !!x), h("p", "setup__muted", ["pm2 apps aren't checked yet; they never show as OK. Each project's What runs where shows the same services by project."])]);
}

// ---- one server ----------------------------------------------------------------------------

function gauge(label: string, g: Gauge | null): HTMLElement {
  const meter = h("div", "srv-gauge__bar");
  const fill = h("div", `srv-gauge__fill${g && g.usedPct >= 85 ? " is-high" : ""}`);
  if (g) fill.style.width = `${Math.min(100, Math.max(0, g.usedPct))}%`;
  meter.append(fill);
  meter.setAttribute("role", "img");
  meter.setAttribute("aria-label", g ? `${label}: ${Math.round(g.usedPct)}% used, ${bytesWords(g.used)} of ${bytesWords(g.total)}` : `${label}: not checked`);
  return h("div", "srv-gauge", [h("span", "srv-gauge__label", [label]), h("span", "srv-gauge__pct", [g ? `${Math.round(g.usedPct)}%` : "—"]), meter, h("span", "setup__muted srv-gauge__of", [g ? `${bytesWords(g.used)} of ${bytesWords(g.total)}` : "Not checked"])]);
}

function loadGauge(l: Load | null): HTMLElement {
  const w = loadWords(l);
  return h("div", "srv-gauge", [h("span", "srv-gauge__label", ["Load"]), h("span", "srv-gauge__pct", [w ? w.now : "—"]), h("span", "setup__muted srv-gauge__of", [w ? w.then : "Not checked"])]);
}

function servicesView(s: Server): HTMLElement {
  const shown = s.services.filter((x) => showSystem || x.group !== "system");
  const hidden = s.services.length - shown.length;
  const rows = shown.map((x) => {
    const w = serviceWords(x);
    return h("li", "srv-svc", [
      h("span", "srv-svc__name", [h("span", "conn-mono", [x.name]), h("span", "setup__muted srv-svc__kind", [x.kind === "docker" ? " · container" : " · service"])]),
      h("span", `conn-pill conn-pill--${w.tone}`, [w.text]),
      ...(x.detail ? [h("span", "setup__muted srv-svc__detail", [x.detail])] : []),
    ]);
  });
  const title = h("h2", "srv-h2", ["What runs here"]);
  title.id = "srv-runs";
  const toggle = button({
    label: showSystem ? "Hide the system's own services" : `Show the system's own services (${hidden})`,
    variant: "link",
    onClick: () => {
      showSystem = !showSystem;
      draw();
    },
  });
  const list = rows.length ? h("ul", "srv-svcs", rows) : h("p", "setup__muted", [s.checkedAt ? "No app or infrastructure service found." : "Press Check now to see what runs here."]);
  const docker = dockerWords(s);
  const section = h("section", "srv-section", [title, list, ...(docker ? [h("p", "setup__muted", [docker])] : []), ...(hidden || showSystem ? [toggle] : [])]);
  section.setAttribute("aria-labelledby", title.id);
  return section;
}

function deploysView(s: Server): HTMLElement {
  const title = h("h2", "srv-h2", ["Deploys"]);
  title.id = "srv-deploys";
  const list = s.deploys.length
    ? h(
        "ul",
        "srv-deploys",
        s.deploys.map((d) =>
          h("li", "", [
            h("span", "", [deployWords(d)]),
            h("span", "setup__muted conn-mono srv-deploy__path", [d.path]),
            ...((d.behindMain ?? 0) > 0 ? [h("span", "conn-row__warn", ["Behind main"])] : []),
            ...(d.reason ? [h("span", "setup__muted", [d.reason])] : []),
          ]),
        ),
      )
    : h("p", "setup__muted", [s.checkedAt ? "No git deploy found. Name a project's deploy folders when you link this server to it." : s.error ? "None known: the check didn't work." : "Not checked yet."]);
  const section = h("section", "srv-section", [title, list]);
  section.setAttribute("aria-labelledby", title.id);
  return section;
}

function checkRow(s: Server): HTMLElement {
  const out = h("p", "conn-status");
  out.setAttribute("role", "status");
  const now = button({
    variant: "quiet",
    label: s.checking ? "Checking…" : "Check now",
    onClick: async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      const r = await send(`/api/servers/${encodeURIComponent(s.connection.id)}/check`, "POST");
      if (r.status !== 202 && r.status !== 200) {
        b.disabled = false;
        out.textContent = errorWords(r.status, r.body);
        return;
      }
      s.checking = true;
      draw();
      poll();
    },
  });
  if (s.checking) (now as HTMLButtonElement).disabled = true;
  // A failed check says its reason (below), not "Not checked yet" beside "Check failed".
  // "Last good check" is the last check that worked (the history, newest first), never a failed one.
  const good = s.history ? (s.history.find((x) => x.ok)?.at ?? null) : s.checkedAt;
  const when = h("p", "srv-checked", [s.checking ? "Checking now…" : s.error ? (good ? `Last good check: ${checkedWords(good).replace(/^Checked /, "")}` : "No check has worked yet") : checkedWords(s.checkedAt)]);
  return h("div", "srv-check", [when, now, out, ...(s.error ? [h("p", "setup__alert", [s.error])] : [])]);
}

/** When Weemuu checks it, at the foot of the server (docs/plans/servers.md §4). */
function scheduleRow(s: Server): HTMLElement {
  const out = h("p", "conn-status");
  out.setAttribute("role", "status");
  const sel = document.createElement("select");
  sel.id = "srv-schedule";
  for (const c of SCHEDULE_CHOICES) {
    const o = document.createElement("option");
    o.value = c.value === null ? "" : String(c.value);
    o.textContent = c.label;
    sel.append(o);
  }
  sel.value = s.schedule.everyHours === null ? "" : String(s.schedule.everyHours);
  sel.addEventListener("change", async () => {
    const everyHours = (sel.value === "" ? null : Number(sel.value)) as EveryHours;
    const r = await send(`/api/servers/${encodeURIComponent(s.connection.id)}`, "PATCH", { everyHours });
    if (r.status !== 200) {
      out.textContent = errorWords(r.status, r.body);
      sel.value = s.schedule.everyHours === null ? "" : String(s.schedule.everyHours);
      return;
    }
    s.schedule = { everyHours };
    out.textContent = "Saved.";
  });
  const label = h("label", "", ["Check it"]);
  label.htmlFor = sel.id;
  return h("div", "field srv-schedule", [label, sel, out]);
}

// ---- projects here, worth fixing, fixes (step 14, change 3) --------------------------------

function projectsView(s: Server): HTMLElement | null {
  const ps = s.projects ?? [];
  const title = h("h2", "srv-h2", ["Projects here"]);
  title.id = "srv-projects";
  const body = ps.length
    ? h(
        "ul",
        "srv-projects",
        ps.map((p) => {
          const chat = h("a", "srv-projects__name", [p.name]);
          chat.href = `/chat.html?project=${encodeURIComponent(p.id)}`;
          const runs = h("a", "srv-projects__more", ["What runs where"]);
          runs.href = `/project.html?id=${encodeURIComponent(p.id)}&view=architecture#runs`;
          const urls = p.urls.map((u) => Object.assign(h("a", "srv-projects__url conn-mono", [u.replace(/^https:\/\//, "")]), { href: u, target: "_blank", rel: "noopener noreferrer" }));
          return h("li", "srv-projects__row", [
            h("span", "srv-projects__head", [chat, runs]),
            ...(p.services.length ? [h("span", "setup__muted conn-mono", [p.services.join(" · ")])] : []),
            ...(urls.length ? [h("span", "srv-projects__urls", urls)] : []),
          ]);
        }),
      )
    : h("p", "setup__muted", ["No project is linked to this server yet. Link it on a project's page, under Servers."]);
  const section = h("section", "srv-section", [title, body]);
  section.setAttribute("aria-labelledby", title.id);
  return section;
}

/** Fixes asked this session, so a row says so after Fix (Work keeps the lasting record below). */
const ASKED_KEY = "weemuu.fix-asked";
function asked(): Record<string, string> {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(ASKED_KEY) ?? "{}");
    return v && typeof v === "object" ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
}
function markAsked(key: string, where: string): void {
  try {
    sessionStorage.setItem(ASKED_KEY, JSON.stringify({ ...asked(), [key]: where }));
  } catch {
    // Blocked storage: the row forgets after a reload; Fixes below still shows the plan.
  }
}

/** Where Fix writes: the chat this page was opened from (its project), else the server's one project, else the Tech Lead. */
function fixTo(s: Server, picked: ServerProject | null): TalkTo | null {
  const p = picked ?? fixProject(s.projects ?? [], origin()?.url ?? null);
  if (p) return { project: { id: p.id, name: p.name } };
  // Several projects and none picked: the Tech Lead works out which one it is for.
  const lead = nav.lead();
  return lead ? { agent: { id: lead.id, name: lead.name } } : null;
}

async function fix(s: Server, problem: Problem, to: TalkTo, btn: HTMLButtonElement): Promise<void> {
  btn.disabled = true;
  const project = "project" in to ? to.project : null;
  const host = typeof s.connection.config.host === "string" ? s.connection.config.host : null;
  const leadRef = nav.lead();
  const lead = leadRef?.name ?? "The Tech Lead";
  // A new conversation about it with the Tech Lead (part 5).
  const res = leadRef ? await request("/api/chats", { method: "POST", body: tellBody(to, leadRef.id, fixText({ label: s.connection.label, host }, problem, project)) }) : null;
  btn.disabled = false;
  const thread = res?.status === 201 ? toldThread(res.body) : null;
  if (!thread) {
    toast(`That didn't reach ${lead}. Press Fix again.`);
    return;
  }
  markAsked(`${s.connection.id}:${problem.key}`, JSON.stringify(to));
  toast(`Asked ${lead} ${talkWhere(to)} to plan the fix. It comes to you for a yes.`, undefined, { label: "Open the chat", href: `/chat.html?thread=${encodeURIComponent(thread)}` });
  draw();
}

/** Who Ask writes to, and a button that asks about one problem, or all of them as one message. */
function askButton(s: Server, p: Problem, label: string, cls: string): HTMLElement | null {
  const to = fixTo(s, null);
  if (!to) return null;
  const b = h("button", cls, [label]) as HTMLButtonElement;
  b.type = "button";
  b.setAttribute("aria-label", `${label}: ${p.text}`);
  b.addEventListener("click", () => void fix(s, p, to, b));
  return b;
}

/** The one next step (docs/plans/servers.md §4): what needs a look, and one yellow Ask for all of it. */
function nextCard(s: Server): HTMLElement | null {
  const problems = worthFixing(s);
  if (!problems.length) return null;
  const done = asked();
  const look = lookOf(s, problems);
  const open = problems.filter((p) => !done[`${s.connection.id}:${p.key}`] && !look?.held.has(p.key));
  const lead = nav.lead()?.name ?? "the Tech Lead";
  const title = h("h2", "srv-next__title", [problems.length === 1 ? problems[0]!.text.replace(/\.$/, "") : `${problems.length} things need a look`]);
  title.id = "srv-next-title";
  const kids: Node[] = [h("p", "srv-next__label", ["Next step"]), title];
  if (problems.length > 1) kids.push(h("p", "srv-next__body", [problems.map((p) => p.short).join(" · ")]));
  if (look) {
    // Duuni already has them: the one step is to read what he found (his asks wait in Needs you).
    const see = Object.assign(h("a", "pill pill--your-turn pill--big srv-next__act", [`See what ${lead} found`]), { href: `/chat.html?thread=${encodeURIComponent(look.chat)}` });
    kids.push(h("div", "srv-next__actions", [see, h("span", "setup__muted", [`${lead} read what the check found and says what's fine and what needs you. A change waits for your Allow in Needs you.`])]));
  }
  if (open.length) {
    const all: Problem = open.length === 1 ? open[0]! : { key: "all", text: open.map((p) => p.text).join(" "), short: `${open.length} things`, tone: "warn" };
    const b = askButton(s, all, open.length === 1 ? `Ask ${lead} to look` : `Ask ${lead} to look at all ${open.length}`, "pill pill--your-turn pill--big srv-next__act");
    if (b && look) kids.push(h("div", "srv-next__actions", [h("span", "setup__muted", [`New since ${lead} looked: ${open.map((p) => p.short).join(", ")}.`]), Object.assign(b, { className: "pill pill--secondary" })]));
    else if (b) {
      if (open.length > 1) b.addEventListener("click", () => open.forEach((p) => markAsked(`${s.connection.id}:${p.key}`, "{}")));
      kids.push(h("div", "srv-next__actions", [b, h("span", "setup__muted", [`${lead} reads what's wrong and plans the fix; nothing changes on the server before your yes.`])]));
    }
  } else if (!look) kids.push(h("p", "srv-next__body", [`Asked. ${lead}'s plan comes to you for a yes; it shows under Fixes.`]));
  const card = h("section", "srv-next", kids);
  card.setAttribute("aria-labelledby", title.id);
  return card;
}

function worthView(s: Server): HTMLElement | null {
  const problems = worthFixing(s);
  if (!s.checkedAt) return null;
  const title = h("h2", "srv-h2", [problems.length ? "Needs a look" : "Nothing needs a look"]);
  title.id = "srv-worth";
  const done = asked();
  const rows = problems.map((p) => {
    const was = done[`${s.connection.id}:${p.key}`];
    const parts: HTMLElement[] = [h("span", "srv-worth__text", [p.text])];
    const lookNow = lookOf(s, problems);
    if (lookNow?.held.has(p.key)) parts.push(Object.assign(h("a", "srv-worth__asked", [`${nav.lead()?.name ?? "The Tech Lead"} is on it`]), { href: `/chat.html?thread=${encodeURIComponent(lookNow.chat)}` }));
    else if (was) parts.push(h("span", "setup__muted srv-worth__asked", ["Asked"]));
    else {
      const b = askButton(s, p, "Ask", "pill pill--secondary srv-worth__fix");
      if (b) parts.push(b);
    }
    // The row's actions stay together, beside the words or under them on a phone.
    const [words, ...acts] = parts;
    return h("li", "srv-worth__row", [words!, h("span", "srv-worth__acts", [...acts, settleButton(s, p, true)])]);
  });
  const body = rows.length ? [h("ul", "srv-worth", rows)] : [h("p", "setup__muted", ["Everything that should run is running."])];
  const section = h("section", "srv-section", [title, ...body]);
  section.setAttribute("aria-labelledby", title.id);
  return section;
}

let fineOpen = false;

/** It's fine (or Undo): the owner's say on one problem, kept on the server; never counted or handed over again. */
function settleButton(s: Server, p: Problem, fine: boolean): HTMLElement {
  const b = h("button", "pill pill--secondary srv-worth__fine", [fine ? "It's fine" : "Undo"]) as HTMLButtonElement;
  b.type = "button";
  b.setAttribute("aria-label", fine ? `It's fine: ${p.text}` : `Count it again: ${p.text}`);
  b.addEventListener("click", async () => {
    b.disabled = true;
    const r = await send(`/api/servers/${encodeURIComponent(s.connection.id)}`, "PATCH", { settle: p.key, fine });
    if (r.status !== 200) {
      b.disabled = false;
      toast(errorWords(r.status, r.body));
      return;
    }
    const settled = settledKeys(s).filter((k) => k !== p.key);
    s.connection.config = { ...s.connection.config, settled: fine ? [...settled, p.key] : settled };
    toast(fine ? `Noted: ${p.short} is fine. It won't count again.` : `${p.short} counts again.`);
    draw();
  });
  return b;
}

/** Stopped by design, each with why, folded. */
function fineView(s: Server): HTMLElement | null {
  const fine = fineOnes(s);
  const said = settledProblems(s);
  if (!fine.length && !said.length) return null;
  const summary = h("summary", "srv-fine__summary", [`Checked and fine · ${fine.length + said.length}`]);
  const list = h("ul", "srv-fine", [
    ...said.map((p) => h("li", "srv-fine__said", [h("span", "", [p.text]), h("span", "setup__muted", ["You said it's fine."]), settleButton(s, p, false)])),
    ...fine.map((x) => h("li", "", [h("span", "conn-mono", [x.name]), h("span", "setup__muted", [x.fine ?? ""])])),
  ]);
  const box = h("details", "srv-section srv-fine__box", [summary, h("p", "setup__muted t13", ["Stopped on purpose, or you said they're fine. Not counted."]), list]) as HTMLDetailsElement;
  // A redraw (a resize, an Undo) keeps it open.
  // The one on screen now (being replaced) says whether it was open; read before it goes.
  fineOpen = main.querySelector<HTMLDetailsElement>("details.srv-fine__box")?.open ?? fineOpen;
  box.open = fineOpen;
  return box;
}

/** What Weemuus may do here, said once and honestly (docs/plans/servers.md §1). */
function mayDoView(s: Server): HTMLElement {
  const local = isLocalServer(s.connection);
  const title = h("h2", "srv-h2", ["What Weemuus may do here"]);
  title.id = "srv-maydo";
  const manage = h("a", "", ["Who may change things, in Connections"]);
  manage.href = `/connections.html#c/${encodeURIComponent(s.connection.id)}`;
  const section = h("section", "srv-section", [title, h("p", "srv-maydo", [mayDoWords(s, local)]), ...(local && s.agents ? [localAgents(s, s.agents)] : local ? [] : [h("p", "t15", [manage])])]);
  section.setAttribute("aria-labelledby", title.id);
  return section;
}

let work: { asks: QueueItem[]; tasks: { id: string; title: string; goal?: string; name?: string | null; stage: string }[] } = { asks: [], tasks: [] };
async function loadWork(): Promise<void> {
  const [q, w] = await Promise.all([getJson("/api/queue?status=waiting"), getJson("/api/work")]);
  const asks = q.status === 200 && Array.isArray((q.body as { items?: unknown } | null)?.items) ? (q.body as { items: QueueItem[] }).items : [];
  const wb = w.status === 200 ? (w.body as { inProgress?: unknown; proposed?: unknown; done?: unknown } | null) : null;
  const tasks = wb ? [wb.inProgress, wb.proposed, wb.done].flatMap((x) => (Array.isArray(x) ? (x as typeof work.tasks) : [])) : [];
  work = { asks, tasks };
}

function fixesView(s: Server): HTMLElement | null {
  const f = fixesFor(s.connection.label, work.asks, work.tasks);
  if (!f.asks.length && !f.tasks.length) return null;
  const title = h("h2", "srv-h2", ["Fixes"]);
  title.id = "srv-fixes";
  const rows = [
    ...f.asks.map((a) => h("li", "srv-fix", [Object.assign(h("a", "srv-fix__name", [a.name ?? a.title]), { href: askHref(a) }), h("span", "", [a.name ? a.title.replace(/^[A-Za-z ]+: /, "") : ""]), h("span", "srv-fix__state", ["Waiting for your yes"])])),
    ...f.tasks.map((t) => h("li", "srv-fix", [Object.assign(h("a", "srv-fix__name", [t.name ?? t.title]), { href: t.name ? recordHref(t.name) : `/n.html?task=${encodeURIComponent(t.id)}` }), h("span", "", [t.name ? t.title : ""]), h("span", "srv-fix__state", [t.stage === "done" ? "Done" : t.stage === "proposed" ? "Waiting for your yes" : "Working"])])),
  ];
  const section = h("section", "srv-section", [title, h("ul", "srv-fixes", rows)]);
  section.setAttribute("aria-labelledby", title.id);
  return section;
}

/** This server: "Let Weemuus use this server", with the card's line kept in step. */
function localAgents(s: Server, agents: NonNullable<Server["agents"]>): HTMLElement {
  return localAgentsPart({
    id: s.connection.id,
    agents,
    changed: (a) => {
      s.agents = a;
      const card = main.querySelector<HTMLElement>(`.srv-card[href="#${CSS.escape(encodeURIComponent(s.connection.id))}"] .srv-card__line`);
      if (card) card.textContent = `This server, checked here${a.mayUse ? " · Weemuus may use it" : ""}`;
    },
  });
}

function detail(s: Server, phone: boolean): HTMLElement {
  const h1 = h(phone ? "h1" : "h2", "srv-name", [s.connection.label]);
  h1.tabIndex = -1;
  const local = isLocalServer(s.connection);
  const back = h("a", "conn-panel__back srv-back", ["‹ Servers"]);
  back.href = location.pathname;
  back.addEventListener("click", (e) => {
    e.preventDefault();
    unpick();
  });
  const health = h("section", "srv-section", [h("h2", "srv-h2", ["How it's doing"]), h("div", "srv-gauges", [gauge("Memory", s.memory), gauge("Disk", s.disk), loadGauge(s.load)])]);
  const box = h("section", "srv-detail", [
    ...(phone ? [back] : []),
    h("div", "srv-detail__head", [h1]),
    h("p", `setup__muted${local ? "" : " conn-mono"}`, [local ? "Checked here, with no key" : serverWhere(s.connection)]),
    checkRow(s),
    ...[nextCard(s), worthView(s), fineView(s), fixesView(s)].filter((x): x is HTMLElement => !!x),
    health,
    servicesView(s),
    deploysView(s),
    ...[projectsView(s)].filter((x): x is HTMLElement => !!x),
    mayDoView(s),
    h("div", "srv-foot", [scheduleRow(s), button({ label: "Manage the connection", variant: "quiet", href: `/connections.html#c/${encodeURIComponent(s.connection.id)}` })]),
  ]);
  box.setAttribute("aria-label", s.connection.label);
  return box;
}

// ---- drawing -------------------------------------------------------------------------------

// The shell's phone width (nav.ts): one breakpoint for the whole app.
const PHONE = "(max-width: 759px)";
const phoneWidth = () => window.matchMedia(PHONE).matches;

/** The server in view, by replaceState: no history step per server. On a phone it is one step over the list. */
let closeServer: (() => void) | null = null;
function pick(id: string): void {
  select(`${location.pathname}${location.search}#${encodeURIComponent(id)}`);
  if (phoneWidth() && !closeServer) {
    closeServer = layer(() => {
      closeServer = null;
      select(`${location.pathname}${location.search}`);
      draw();
      main.querySelector<HTMLElement>(`.srv-card[href="#${CSS.escape(encodeURIComponent(id))}"]`)?.focus();
    });
  }
  draw();
  main.querySelector<HTMLElement>(".srv-name")?.focus();
}
/** Back to the list on a phone: the server's history step comes out, or the address loses its hash. */
function unpick(): void {
  // Its history step comes out by the browser's Back, which closes it (see pick).
  if (closeServer) return history.back();
  select(`${location.pathname}${location.search}`);
  draw();
}

function draw(): void {
  const id = selectedId();
  const phone = phoneWidth();
  if (!servers.length) {
    main.replaceChildren(
      intro(),
      h("section", "srv-empty", [
        h("p", "", ["No server is connected yet."]),
        h("p", "setup__muted", ["Add one in Connections: Weemuu makes its key there, and you add one line on the server."]),
        button({ label: "Add a server", href: "/connections.html#new-server" }),
        ...[thisServerOffer()].filter((x): x is HTMLElement => !!x),
      ]),
    );
    return;
  }
  const current = servers.find((s) => s.connection.id === id) ?? null;
  if (phone) {
    if (current) return main.replaceChildren(detail(current, true));
    return main.replaceChildren(intro(), listView(""), loaded("Servers loaded"));
  }
  const shown = current ?? servers[0]!;
  main.replaceChildren(intro(), h("div", "srv-grid", [listView(shown.connection.id), detail(shown, false)]), loaded("Servers loaded"));
}

function poll(): void {
  if (timer !== undefined) clearTimeout(timer);
  timer = window.setTimeout(async () => {
    const was = servers.some((s) => s.checking);
    if (!was) return;
    if (await load()) draw();
    if (servers.some((s) => s.checking)) poll();
  }, 3000);
}

async function start(): Promise<void> {
  const map = request("/api/map-servers").then((r) => (r.status === 200 && r.body && typeof r.body === "object" ? (r.body as MapHeroState) : null));
  if (!(await load())) return;
  await Promise.all([loadWork(), nav.ready()]);
  mapState = await map.catch(() => null);
  draw();
  if (servers.some((s) => s.checking)) poll();
}

window.addEventListener("hashchange", () => {
  draw();
  main.querySelector<HTMLElement>(".srv-name")?.focus();
});
window.matchMedia(PHONE).addEventListener("change", () => draw());
void start();

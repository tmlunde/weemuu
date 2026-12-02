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
import { mapHero, statusWords, type MapHeroState,
  SCHEDULE_CHOICES,
  accessWords,
  checkedWords,
  deployWords,
  flagWords,
  isServer,
  bytesWords,
  serverPill,
  serviceWords,
  allFlags,
  dockerWords,
  unknownWords,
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
  const top = h("div", "setup__intro", [h1, h("p", "setup__lead", ["What runs on each server, checked read-only. Checks cost nothing and change nothing."])]);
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
  const pill = serverPill(s);
  const status = statusWords(s);
  const name = s.connection.label;
  // This server has no key: none of the key's weaknesses or unknowns apply.
  const local = isLocalServer(s.connection);
  const flags = local ? {} : allFlags(s.flags, s.connection.config.flags);
  const unknown = local ? null : unknownWords(flags);
  const mem = s.memory ? `Memory ${Math.round(s.memory.usedPct)}%` : "Memory —";
  const deploy = s.deploys[0] ? `deploy ${deployWords(s.deploys[0]).split(" · ")[0]}` : "no deploy found";
  // Before a check there's nothing to say about memory or deploys; after a failed one, its reason.
  const line = s.error ? s.error : !s.checkedAt ? "Not checked yet" : `${mem} · ${deploy} · ${checkedWords(s.checkedAt)}`;
  const a = h("a", `srv-card${current ? " is-current" : ""}`, [
    // A healthy server says nothing; one with work says what, in calm words with weight.
    h("span", "srv-card__head", [h("span", "srv-card__name", [name]), ...(status ? [h("span", `srv-card__status${pill.tone === "failed" ? " is-failed" : ""}`, [status])] : [])]),
    h("span", `srv-card__line${local ? "" : " conn-mono"}`, [local ? `This server, checked here${s.agents?.mayUse ? " · Weemuus may use it" : ""}` : serverWhere(s.connection)]),
    h("span", "srv-card__line", [line]),
    ...flagWords(flags)
      .filter((f) => f.tone === "warn")
      .map((f) => h("span", "conn-row__warn", [f.text])),
    ...(unknown ? [h("span", "srv-card__line", [unknown])] : []),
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
  // A failed check says its reason (below), not "Not checked yet" beside "Check failed".
  // "Last good check" is the last check that worked (the history, newest first), never a failed one.
  const good = s.history ? (s.history.find((x) => x.ok)?.at ?? null) : s.checkedAt;
  const when = h("p", "srv-checked", [s.checking ? "Checking now…" : s.error ? (good ? `Last good check: ${checkedWords(good).replace(/^Checked /, "")}` : "No check has worked yet") : checkedWords(s.checkedAt)]);
  return h("div", "srv-check", [when, now, h("div", "field srv-schedule", [label, sel]), out, ...(s.error ? [h("p", "setup__alert", [s.error])] : [])]);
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
  const lead = nav.lead();
  return lead && !(s.projects ?? []).length ? { agent: { id: lead.id, name: lead.name } } : null;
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

function worthView(s: Server): HTMLElement {
  const problems = worthFixing(s);
  const title = h("h2", "srv-h2", ["Worth fixing"]);
  title.id = "srv-worth";
  const done = asked();
  const projects = s.projects ?? [];
  const rows = problems.map((p) => {
    const was = done[`${s.connection.id}:${p.key}`];
    const parts: HTMLElement[] = [h("span", "srv-worth__text", [p.text])];
    if (was) {
      const to = ((): TalkTo | null => {
        try {
          return JSON.parse(was) as TalkTo;
        } catch {
          return null;
        }
      })();
      parts.push(h("span", "setup__muted srv-worth__asked", [to ? `Asked ${talkWhere(to)}` : "Asked"]));
    } else {
      const to = fixTo(s, null);
      if (to) {
        const b = h("button", "pill pill--secondary srv-worth__fix", ["Fix"]);
        b.type = "button";
        b.setAttribute("aria-label", `Fix: ${p.text}`);
        b.addEventListener("click", () => void fix(s, p, to, b));
        parts.push(b);
      } else if (projects.length > 1) {
        // Several projects run here and none is where you came from: say which one it is for.
        const pick = h("span", "srv-worth__pick", [
          h("span", "setup__muted", ["Fix for"]),
          ...projects.map((pr) => {
            const b = h("button", "pill pill--secondary", [pr.name]);
            b.type = "button";
            b.setAttribute("aria-label", `Fix for ${pr.name}: ${p.text}`);
            b.addEventListener("click", () => void fix(s, p, { project: { id: pr.id, name: pr.name } }, b));
            return b;
          }),
        ]);
        parts.push(pick);
      }
    }
    return h("li", "srv-worth__row", parts);
  });
  const body = rows.length ? h("ul", "srv-worth", rows) : h("p", "setup__muted", [s.checkedAt ? "Nothing to fix here." : "Press Check now to see what's worth fixing."]);
  const note = rows.length ? [h("p", "setup__muted t13", ["Fix asks the Tech Lead for a plan; nothing runs before your yes. Weemuu only reads this server."])] : [];
  const section = h("section", "srv-section", [title, body, ...note]);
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
  const pill = serverPill(s);
  const h1 = h(phone ? "h1" : "h2", "srv-name", [s.connection.label]);
  h1.tabIndex = -1;
  // This server has no key: no access line and no flags; it says where it's checked instead.
  const local = isLocalServer(s.connection);
  const access = local ? null : accessWords(s.connection);
  // A weakness Weemuu saw is a row under Worth fixing, with Fix; up here only what it couldn't see.
  const flags = local ? [] : flagWords(allFlags(s.flags, s.connection.config.flags)).filter((f) => f.tone !== "warn");
  const back = h("a", "conn-panel__back srv-back", ["‹ Servers"]);
  back.href = location.pathname;
  back.addEventListener("click", (e) => {
    e.preventDefault();
    unpick();
  });
  const head = h("div", "srv-detail__head", [h1, h("span", `conn-pill conn-pill--${pill.tone}`, [pill.text])]);
  const box = h("section", "srv-detail", [
    ...(phone ? [back] : []),
    head,
    h("p", `setup__muted${local ? "" : " conn-mono"}`, [serverWhere(s.connection)]),
    ...(access ? [h("p", `conn-access conn-access--${access.tone}`, [access.text])] : []),
    ...(flags.length ? [h("ul", "conn-flags", flags.map((f) => h("li", `conn-flag conn-flag--${f.tone}`, [f.text])))] : []),
    ...(local && s.agents ? [localAgents(s, s.agents)] : []),
    checkRow(s),
    h("div", "srv-gauges", [gauge("Memory", s.memory), gauge("Disk", s.disk), loadGauge(s.load)]),
    worthView(s),
    ...[fixesView(s)].filter((x): x is HTMLElement => !!x),
    ...[projectsView(s)].filter((x): x is HTMLElement => !!x),
    servicesView(s),
    deploysView(s),
    h("div", "conn-buttons", [button({ label: "Manage the connection", variant: "quiet", href: `/connections.html#c/${encodeURIComponent(s.connection.id)}` })]),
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
        h("p", "setup__muted", ["Add one in Connections: Weemuu gets its own read-only user there, with one block you run as root."]),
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

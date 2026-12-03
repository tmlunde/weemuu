// Projects › New project (lean spec §1): a project from GitHub in three steps, each in the URL
// hash so Back and reload work. 1 Repos (pick 1 to 5 shared repos, a name, the access level: Off,
// Read, Work or Ship, Read by default, and who keeps the views if anyone); 2 Servers (link the
// servers it runs on; can be skipped); 3 Under way, with Retry. POST /api/projects makes it, and
// the press on Create is the level's yes. Weemuu copies and scans the repos itself, with no agent;
// at Off nothing reads them. Every call goes through request() or the Connections client.
import "@workforce/ui/styles.css";
import "./base.css";
import "./setup-steps.css";
import "./first-run.css";
import "./setup-done.css";
import "./connections.css";
import "./new-project.css";
import { isKeeps, suggestKeepers, type Keeps } from "./keeps-view.ts";
import { avatar, button } from "@workforce/ui";
import { connectionsApi } from "./connections-api.ts";
import { parseDeployDirs } from "./servers-view.ts";
import { connectionRow, isApp, serverWhere, type Connection, type Repo } from "./connections-view.ts";
import { accessPicker } from "./access-picker.ts";
import { DEFAULT_LEVEL } from "./access-view.ts";
import {
  MAX_REPOS,
  OVERALL_WORDS,
  SERVER_RIGHTS,
  asOnboarded,
  createBody,
  mergeRepos,
  defaultKeeper,
  isLinkedServers,
  isOnboarding,
  keeperChoices,
  nameFromRepo,
  onboardingError,
  overall,
  projectPage,
  runsPage,
  stepLine,
  type Onboarding,
} from "./onboarding-view.ts";
import { h, loaded } from "./spaces-parts.ts";
import { request } from "./request.ts";
import { mountNav } from "./nav.ts";
import { navGroups, teamOf, type NavGroup } from "./nav-view.ts";

mountNav("projects");
const api = connectionsApi();
const main = document.getElementById("new-project")!;
let timer: number | undefined;

const STEPS = ["Repos", "Servers", "Under way"] as const;

/** What the owner picked in step 1, kept for this tab so later steps can name it. */
interface Picked {
  repos: string[];
  keepers: { architecture?: string | undefined; designs?: string | undefined };
}
const KEY = (pid: string) => `weemuu.onboard.${pid}`;
function remember(pid: string, p: Picked): void {
  try {
    sessionStorage.setItem(KEY(pid), JSON.stringify(p));
  } catch {
    /* only names on later steps; they fall back to plain words */
  }
}
/** What crew-server says about the project, or else what this tab picked. */
function picked(pid: string, o: Onboarding | null): Picked {
  const tab = recall(pid);
  return {
    repos: o?.repos?.length ? o.repos : tab.repos,
    keepers: { architecture: o?.keepers?.architecture?.name ?? tab.keepers.architecture, designs: o?.keepers?.designs?.name ?? tab.keepers.designs },
  };
}
function recall(pid: string): Picked {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY(pid)) ?? "null") as Picked | null;
    if (v && Array.isArray(v.repos)) return v;
  } catch {
    /* as above */
  }
  return { repos: [], keepers: {} };
}

// ---- pieces -------------------------------------------------------------------------------

function crumbs(): HTMLElement {
  const a = h("a", "", ["All projects"]);
  a.href = "/";
  const nav = h("nav", "np-crumbs", [a, " › New project"]);
  nav.setAttribute("aria-label", "Breadcrumb");
  return nav;
}

function stepper(current: number): HTMLElement {
  const ol = h(
    "ol",
    "np-steps",
    STEPS.map((s, i) => {
      const li = h("li", i < current ? "is-done" : "", [h("span", "np-steps__n", [String(i + 1)]), s]);
      if (i === current) li.setAttribute("aria-current", "step");
      return li;
    }),
  );
  ol.setAttribute("aria-label", "Steps");
  return ol;
}

function head(step: number, title: string, lead: string): HTMLElement[] {
  const h1 = h("h1", "", [title]);
  h1.tabIndex = -1;
  return [crumbs(), stepper(step), h("div", "setup__intro", [h1, h("p", "setup__lead", [lead])])];
}

/** A project link that leads nowhere: say so, and offer a new project or the list. */
function gone(step: number, title: string): void {
  const p = alertLine();
  p.textContent = "Weemuu can't find that project any more.";
  show([
    ...head(step, title, ""),
    p,
    h("div", "np-foot", [button({ label: "Start a new project", href: "/new-project.html" }), button({ label: "Back to All projects", variant: "quiet", href: "/" })]),
  ]);
}

function alertLine(): HTMLParagraphElement {
  const p = h("p", "setup__alert");
  p.setAttribute("role", "alert");
  return p;
}

function statusLine(): HTMLParagraphElement {
  const p = h("p", "conn-status");
  p.setAttribute("role", "status");
  return p;
}

function show(nodes: Node[]): void {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
  main.replaceChildren(...nodes);
  main.querySelector<HTMLElement>("h1")?.focus();
}

function select(label: string, options: { value: string; text: string }[], value: string): { box: HTMLElement; s: HTMLSelectElement } {
  const s = document.createElement("select");
  const id = `np-${label.toLowerCase().replace(/\W+/g, "-")}`;
  s.id = id;
  for (const o of options) {
    const opt = document.createElement("option");
    opt.value = o.value;
    opt.textContent = o.text;
    s.append(opt);
  }
  s.value = value;
  const l = h("label", "", [label]);
  l.htmlFor = id;
  return { box: h("div", "field", [l, s]), s };
}

// ---- 1 Repos --------------------------------------------------------------------------------

async function reposStep(): Promise<void> {
  show([...head(0, "New project from GitHub", "Pick a repo you've connected. Weemuu reads it and writes a first overview for each role."), h("p", "", ["Loading…"])]);
  const [list, shell, kept] = await Promise.all([api.list(), request("/api/shell"), request("/api/keeps")]);
  if (!list.ok) return show([...head(0, "New project from GitHub", ""), h("p", "setup__alert", [list.message])]);
  // Every GitHub connection: the app (the owner's own repos) first, then a token (repos on other accounts).
  const all = list.value.connections.filter((c) => c.kind === "github" && c.readable).sort((a, b) => Number(isApp(b)) - Number(isApp(a)));
  const github = all[0];
  if (!github)
    return show([
      ...head(0, "New project from GitHub", "Pick a repo you've connected. Weemuu reads it and writes a first overview for each role."),
      h("p", "setup__alert", ["Connect GitHub first. It takes a minute, all in the browser."]),
      h("div", "setup__nav", [button({ label: "Connect GitHub", href: "/connections.html#github" })]),
    ]);
  const got = await Promise.all(all.map(async (c) => ({ c, r: await api.repos(c.id) })));
  const failed = got.find((x) => !x.r.ok);
  if (failed && !failed.r.ok && failed.c.id === github.id) return show([...head(0, "New project from GitHub", ""), h("p", "setup__alert", [failed.r.message])]);
  const repos = { ok: true as const, value: mergeRepos(got.flatMap((x) => (x.r.ok ? [{ connectionId: x.c.id, repos: x.r.value }] : []))) };
  // The team and the main projects (groups) from the shell; none to pick when there are none, or they can't be read.
  const choices = keeperChoices(shell.status === 200 ? teamOf({ members: (shell.body as { team?: unknown } | null)?.team }) : []);
  reposForm(github, repos.value, choices, navGroups(shell.status, shell.body)?.groups ?? [], kept.status === 200 && isKeeps(kept.body) ? kept.body : null);
}

function reposForm(github: Connection, repos: (Repo & { connectionId: string })[], choices: ReturnType<typeof keeperChoices>, groups: NavGroup[], keeps: Keeps | null = null): void {
  // From a link: ?repo= picks that repo (Connections' "Make a project"), ?brand= its main project.
  const query = new URLSearchParams(location.search);
  const wantRepo = query.get("repo")?.toLowerCase() ?? null;
  const wantBrand = query.get("brand");
  const err = alertLine();
  const search = document.createElement("input");
  search.id = "np-search";
  search.type = "search";
  search.autocomplete = "off";
  search.spellcheck = false;
  const searchLabel = h("label", "", ["Find a repo"]);
  searchLabel.htmlFor = search.id;

  const rows = repos
    .slice()
    .sort((a, b) => Number(b.allowed ?? false) - Number(a.allowed ?? false) || a.fullName.localeCompare(b.fullName))
    .map((r) => {
      const meta = [r.private ? "Private" : "Public", r.defaultBranch].join(" · ");
      const text = h("span", "np-repo__text", [h("span", "np-repo__name", [r.fullName]), h("span", "setup__muted", [r.project ? `In ${r.project.name} already` : r.allowed ? meta : "Not shared with Weemuu yet"])]);
      if (r.project) {
        const open = button({ label: `Open ${r.project.name}`, variant: "quiet", href: `/conversations.html?id=${encodeURIComponent(r.project.id)}` });
        return { r, cb: null as HTMLInputElement | null, li: h("li", "np-repo np-repo--off", [h("span", "np-repo__spacer"), text, open]) };
      }
      if (!r.allowed) {
        const share = button({ label: "Share it in Connections", variant: "quiet", href: `/connections.html#c/${r.connectionId}` });
        return { r, cb: null as HTMLInputElement | null, li: h("li", "np-repo np-repo--off", [h("span", "np-repo__spacer"), text, share]) };
      }
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.value = r.fullName;
      const label = h("label", "np-repo__pick conn-check", [cb, text]);
      return { r, cb, li: h("li", "np-repo", [label, h("span", "conn-pill conn-pill--ok", ["Connected"])]) };
    });
  const ul = h("ul", "np-repos", rows.map((x) => x.li));
  ul.setAttribute("aria-label", "Repos");
  const none = h("p", "setup__muted", ["No repo matches."]);
  none.hidden = true;
  search.addEventListener("input", () => {
    const q = search.value.trim().toLowerCase();
    let shown = 0;
    for (const x of rows) {
      const hit = !q || x.r.fullName.toLowerCase().includes(q);
      x.li.hidden = !hit;
      if (hit) shown++;
    }
    none.hidden = shown > 0;
  });

  const name = document.createElement("input");
  name.id = "np-name";
  name.autocomplete = "off";
  name.maxLength = 80;
  const nameLabel = h("label", "", ["Project name"]);
  nameLabel.htmlFor = name.id;
  let nameTouched = false;
  name.addEventListener("input", () => (nameTouched = true));
  for (const x of rows)
    x.cb?.addEventListener("change", () => {
      const first = rows.find((y) => y.cb?.checked);
      if (!nameTouched) name.value = first ? nameFromRepo(first.r.fullName) : "";
    });

  const group = groups.length ? select("Main project", [{ value: "", text: "None" }, ...groups.map((g) => ({ value: g.id, text: g.name }))], groups.some((g) => g.id === wantBrand) ? wantBrand! : "") : null;

  const keeperOptions = [{ value: "", text: "No one yet" }, ...choices.map((c) => ({ value: c.agentId, text: c.name }))];
  const arch = select("Maps the architecture", keeperOptions, defaultKeeper(choices, "tech_lead") ?? "");
  const des = select("Collects the designs", keeperOptions, defaultKeeper(choices, "designer") ?? "");
  const faces = h("div", "np-faces");
  const drawFaces = () =>
    faces.replaceChildren(
      ...[arch.s.value, des.s.value]
        .filter((v, i, a) => v && a.indexOf(v) === i)
        .map((v) => {
          const c = choices.find((x) => x.agentId === v)!;
          return h("span", "np-face", [avatar({ name: c.name, role: c.role, id: c.agentId, decorative: true }), c.name]);
        }),
    );
  // Who keeps what it is made of (docs/plans/keepers.md) is the suggestion: the main project's
  // design system keeper collects the designs, the first repo's keeper maps it; the owner's own pick stays.
  const touched = { arch: false, des: false };
  arch.s.addEventListener("change", () => ((touched.arch = true), drawFaces()));
  des.s.addEventListener("change", () => ((touched.des = true), drawFaces()));
  const suggest = () => {
    const want = suggestKeepers(keeps, group?.s.value || null, rows.filter((x) => x.cb?.checked).map((x) => x.r.fullName));
    const has = (id: string | null) => !!id && choices.some((c) => c.agentId === id);
    if (!touched.des && has(want.designs)) des.s.value = want.designs!;
    if (!touched.arch && has(want.architecture)) arch.s.value = want.architecture!;
    drawFaces();
  };
  group?.s.addEventListener("change", suggest);
  for (const x of rows) x.cb?.addEventListener("change", suggest);
  suggest();
  const who = h("fieldset", "np-who", [h("legend", "", ["Who works on it"]), faces, h("div", "np-who__picks", [arch.box, des.box])]);
  who.append(h("p", "setup__muted", [choices.length ? "Optional. Weemuu reads the repos itself either way." : "No Weemuu is on the team yet. Weemuu reads the repos itself either way."]));

  const level = accessPicker({ label: "What the team may do", level: DEFAULT_LEVEL });

  const go = button({ label: "Create project", type: "submit" });
  const form = h("form", "np-form", [
    h("div", "field np-search", [searchLabel, search]),
    ul,
    none,
    h("div", "np-grid", [h("div", "np-namebox", [h("div", "field", [nameLabel, name]), ...(group ? [group.box] : [])]), who]),
    accessSection(level.el),
    err,
    h("div", "np-foot", [go, h("span", "setup__muted", ["Pressing Create is your yes to this level. Change it any time on the project's page."])]),
  ]);
  form.noValidate = true;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    err.textContent = "";
    const picked = rows.filter((x) => x.cb?.checked).map((x) => x.r.fullName);
    if (!picked.length || picked.length > MAX_REPOS) return void (err.textContent = `Pick 1 to ${MAX_REPOS} repos.`);
    if (!name.value.trim()) return void (err.textContent = "Give the project a name.");
    (go as HTMLButtonElement).disabled = true;
    const via = Object.fromEntries(rows.filter((x) => x.cb?.checked).map((x) => [x.r.fullName, x.r.connectionId]));
    const body = createBody({ connectionId: via[picked[0]!] ?? github.id, via, repos: picked, name: name.value, brandId: group?.s.value ?? "", architecture: arch.s.value, designs: des.s.value, access: level.value() });
    void request("/api/projects", { method: "POST", body }).then((r) => {
      (go as HTMLButtonElement).disabled = false;
      const ok = r.status === 201 ? asOnboarded(r.body) : null;
      if (!ok) return void (err.textContent = onboardingError(r.status === 201 ? 500 : r.status, r.body));
      const names = (id: string) => (id ? choices.find((c) => c.agentId === id)?.name : undefined);
      remember(ok.projectId, { repos: picked, keepers: { architecture: names(arch.s.value), designs: names(des.s.value) } });
      location.hash = `#servers/${encodeURIComponent(ok.projectId)}`;
    });
  });
  const want = wantRepo ? rows.find((x) => x.cb && x.r.fullName.toLowerCase() === wantRepo) : undefined;
  if (want?.cb) {
    want.cb.checked = true;
    want.cb.dispatchEvent(new Event("change"));
  }
  show([...head(0, "New project from GitHub", "Pick a repo you've connected. Weemuu reads it and writes a first overview for each role."), form, loaded("Repos loaded")]);
}

/** The access level: Off, Read, Work, Ship, with its one line (the read yes is the press on Create). */
function accessSection(picker: HTMLElement): HTMLElement {
  const title = h("h2", "conn-step__title", ["What the team may do"]);
  title.id = "np-access-title";
  const s = h("section", "conn-step", [title, picker]);
  s.setAttribute("aria-labelledby", title.id);
  return s;
}

// ---- 2 Servers ------------------------------------------------------------------------------

async function serversStep(pid: string): Promise<void> {
  const title = "Which servers does it run on?";
  const lead = "Link the servers this project runs on. Weemuu checks them to map what runs where. Skip it if there are none; you can link them any time.";
  show([...head(1, title, lead), h("p", "", ["Loading…"])]);
  const path = `/api/projects/${encodeURIComponent(pid)}/servers`;
  const [list, got] = await Promise.all([api.list(), request(path)]);
  if (got.status === 404) return gone(1, title);
  if (!list.ok || got.status !== 200 || !isLinkedServers(got.body)) return show([...head(1, title, lead), h("p", "setup__alert", [(!list.ok ? list.message : onboardingError(got.status === 200 ? 500 : got.status, got.body)) || "That didn't work."])]);
  const ps = got.body;
  const servers = list.value.connections.filter((c) => c.kind === "server");
  const err = alertLine();
  const next = `#status/${encodeURIComponent(pid)}`;

  const linked = new Set(ps.servers.map((s) => s.connection.id));
  const suggested = (c: Connection) => ps.suggestions.some((s) => s.host === c.config.host);
  const cards = servers.map((c) => {
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = linked.has(c.id) || suggested(c);
    const row = connectionRow(c);
    const pick = h("label", "conn-check", [cb, h("span", "", [h("span", "np-repo__name", [c.label]), " ", h("span", "setup__muted conn-mono", [serverWhere(c)])])]);
    const statusPill = c.status === "ok" ? [] : [h("span", `conn-pill conn-pill--${row.pill.tone}`, [row.pill.text])];
    // A server Weemuu can't sign in to yet can be linked, but says what to do first.
    const notYet = h("p", "setup__alert np-server__warn", ["Weemuu can't check this server yet. Press Test in Connections."]);
    notYet.hidden = c.status === "ok" || !cb.checked;
    cb.addEventListener("change", () => (notYet.hidden = c.status === "ok" || !cb.checked));
    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = ps.servers.find((x) => x.connection.id === c.id)?.checks ?? true;
    const checkLabel = h("label", "conn-check", [check, h("span", "", [h("span", "np-repo__name", ["Check this server"]), h("span", "setup__muted", [" · Weemuu checks what runs there (services, containers, memory) to map what runs where. A change on it always asks you first."])])]);
    const dirs = document.createElement("textarea");
    dirs.id = `np-dirs-${c.id}`;
    dirs.rows = 2;
    dirs.spellcheck = false;
    dirs.placeholder = "/srv/reports-api";
    dirs.value = (ps.servers.find((x) => x.connection.id === c.id)?.deployDirs ?? []).join("\n");
    const dirsLabel = h("label", "", ["Deploy folders (optional)"]);
    dirsLabel.htmlFor = dirs.id;
    const dirsHint = h("p", "setup__muted", ["Where the project is checked out on this server, one per line. Weemuu reads which commit is there. Folders the repo names are added by themselves."]);
    dirsHint.id = `${dirs.id}-hint`;
    dirs.setAttribute("aria-describedby", dirsHint.id);
    const more = h("div", "np-server__more", [checkLabel, h("div", "field", [dirsLabel, dirsHint, dirs])]);
    more.hidden = !cb.checked;
    cb.addEventListener("change", () => (more.hidden = !cb.checked));
    const tag = suggested(c) ? [h("span", "conn-pill conn-pill--testing", ["Named in the repo"])] : [];
    return { c, cb, check, dirs, card: h("li", "np-server", [h("div", "np-server__head", [pick, ...statusPill, ...tag]), notYet, more]) };
  });

  // Hosts the repos name that aren't connected yet.
  const known = new Set(servers.map((c) => c.config.host));
  const unknown = ps.suggestions.filter((s) => !known.has(s.host));
  const unknownList = unknown.length
    ? h("section", "conn-step", [
        h("h2", "conn-step__title", ["The repos also name these"]),
        h(
          "ul",
          "np-plain",
          unknown.map((s) => h("li", "", [h("span", "conn-mono", [`${s.user ? `${s.user}@` : ""}${s.host}`]), h("span", "setup__muted", [` · in ${s.sources.slice(0, 3).join(", ")}`])])),
        ),
        h("div", "conn-buttons", [button({ label: "Add a server in Connections", variant: "quiet", href: "/connections.html#new-server" })]),
      ])
    : null;

  const save = button({ label: "Save and continue", type: "submit" });
  const form = h("form", "np-form", [
    servers.length ? h("ul", "np-servers", cards.map((x) => x.card)) : h("p", "setup__muted", ["No servers are connected yet. Add one in Connections, or skip this for now."]),
    h("p", "setup__muted", [SERVER_RIGHTS]),
    ...(unknownList ? [unknownList] : []),
    err,
    h("div", "np-foot", [...(servers.length ? [save] : []), button({ label: servers.length ? "Skip for now" : "Continue", variant: servers.length ? "link" : "primary", href: next })]),
  ]);
  form.noValidate = true;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    err.textContent = "";
    const picked = cards.filter((x) => x.cb.checked);
    const dirs = picked.map((x) => ({ x, d: parseDeployDirs(x.dirs.value) }));
    const bad = dirs.find((y) => !y.d.ok);
    if (bad && !bad.d.ok) return void (err.textContent = `${bad.x.c.label}: ${bad.d.error}`);
    const body = dirs.map(({ x, d }) => ({ connectionId: x.c.id, checks: x.check.checked, deployDirs: d.ok ? d.dirs : [] }));
    (save as HTMLButtonElement).disabled = true;
    void request(path, { method: "PUT", body: { servers: body } }).then((r) => {
      (save as HTMLButtonElement).disabled = false;
      if (r.status !== 200 || !isLinkedServers(r.body)) return void (err.textContent = onboardingError(r.status === 200 ? 500 : r.status, r.body));
      location.hash = next;
    });
  });
  show([...head(1, title, lead), form, loaded("Servers loaded")]);
}

// ---- 3 Under way --------------------------------------------------------------------------

async function statusStep(pid: string): Promise<void> {
  const title = "Under way";
  const r = await request(`/api/projects/${encodeURIComponent(pid)}/onboarding`);
  if (r.status === 404) return gone(2, title);
  if (r.status !== 200 || !isOnboarding(r.body)) {
    return show([...head(2, title, ""), h("p", "setup__alert", [onboardingError(r.status === 200 ? 500 : r.status, r.body)]), h("div", "setup__nav", [button({ label: "Try again", variant: "quiet", onClick: () => void statusStep(pid) })])]);
  }
  const o = r.body;
  const was = main.querySelector("[data-onboarding]");
  const view = statusView(pid, o);
  if (was && location.hash === `#status/${encodeURIComponent(pid)}`) {
    // Only the steps change between checks; the heading keeps focus where it is.
    was.replaceWith(view);
  } else show([...head(2, title, "Each step, as it happens."), view]);
  if (overall(o) === "working") timer = window.setTimeout(() => void statusStep(pid), 3000);
}

function statusView(pid: string, o: Onboarding): HTMLElement {
  const p = picked(pid, o);
  const state = overall(o);
  const lead = h("p", state === "failed" ? "setup__alert" : "setup__lead", [OVERALL_WORDS[state]]);
  lead.setAttribute("role", "status");
  const ol = h(
    "ol",
    "np-progress",
    o.steps.map((s) => {
      const l = stepLine(s);
      return h("li", "np-progress__step", [
        h("span", "np-progress__label", [l.label]),
        h("span", `conn-pill conn-pill--${l.tone}`, [l.state]),
        ...(l.reason ? [h("span", "setup__muted np-progress__reason", [l.reason])] : []),
      ]);
    }),
  );
  ol.setAttribute("aria-label", "Onboarding steps");
  const files = typeof o.designFiles === "number" ? [h("p", "setup__muted", [o.designFiles === 0 ? "The scan found no design files in the repo." : `The scan found ${o.designFiles} design file${o.designFiles === 1 ? "" : "s"} in the repo; ${p.keepers.designs ? `${p.keepers.designs} keeps` : "they are in"} the project's design library.`])] : [];
  const out = statusLine();
  const actions: Node[] = [];
  if (state === "failed")
    actions.push(
      button({
        label: "Retry",
        onClick: async (e) => {
          const b = e.currentTarget as HTMLButtonElement;
          b.disabled = true;
          const r = await request(`/api/projects/${encodeURIComponent(pid)}/onboarding/retry`, { method: "POST" });
          b.disabled = false;
          if (r.status !== 200 && r.status !== 201) return void (out.textContent = onboardingError(r.status, r.body));
          void statusStep(pid);
        },
      }),
    );
  if (!o.steps.some((s) => s.id === "servers" && s.state === "done")) actions.push(button({ label: "Link servers", variant: "quiet", href: `#servers/${encodeURIComponent(pid)}` }));
  if (o.steps.some((s) => s.id === "server_map" && s.state === "done")) actions.push(button({ label: "See what runs where", variant: "quiet", href: runsPage(pid) }));
  actions.push(button({ label: "Open the project", variant: state === "done" ? "primary" : "quiet", href: projectPage(pid) }));
  const box = h("div", "np-status", [lead, ol, ...files, out, h("div", "np-foot", actions)]);
  box.dataset.onboarding = "1";
  return box;
}

// ---- routing ------------------------------------------------------------------------------

function route(): void {
  const m = /^#(servers|read|status)\/([^/]+)$/.exec(location.hash);
  if (!m) return void reposStep();
  const pid = decodeURIComponent(m[2]!);
  if (m[1] === "servers") return void serversStep(pid);
  // The old "your yes" step is gone (the level picked on Create is the yes): its links land on Under way.
  if (m[1] === "read") history.replaceState(null, "", `#status/${encodeURIComponent(pid)}`);
  void statusStep(pid);
}

window.addEventListener("hashchange", route);
route();


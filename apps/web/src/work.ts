// Work (review 2: work-status, work-tabs, work-empty). On top, for the owner, Your turn: every ask
// the team has for them, answered in place (work-turn.ts; Needs you is this now, docs/plans/simple-nav.md).
// Then three tabs, Pipeline, List and Finished; a phone opens on the List. The List is
// grouped Waiting for you, Working, Next and Stopped. Each row is the name and title, the
// project and who does it, and its status in calm 13 px words; only "Waiting for you" is in
// weight, and nothing here is yellow, because nothing here is pressed to answer (that is Needs
// you). A row opens its record; costs and dates are there. ?project=<id> shows one project's,
// and with nothing on the go, one line and one action: "Ask for a plan". New task makes one in a
// project for a Weemuu, and starts it (part 7: GET /api/work and POST /api/tasks are the page's
// only two requests, over lean.task). Agent text is written with textContent only, never as HTML.
import "@workforce/ui/styles.css";
import "./base.css";
import "./setup-steps.css";
import "./first-run.css";
import "./setup-done.css";
import "./work.css";
import { actionPill, avatar, button } from "@workforce/ui";
import {
  agentFrom,
  byAgent,
  activeGroups,
  doneNote,
  emptyWords,
  finishedOf,
  isLanes,
  isWorkView,
  lanesSayAnything,
  loadedText,
  monthOf,
  nowRowView,
  projectFrom,
  rowDetail,
  rowHref,
  rowStatus,
  stuckBanner,
  TABS,
  tabCount,
  workError,
  workSummary,
  type Lanes,
  type Month,
  type Tab,
  type WorkTask,
  type WorkView,
} from "./work-view.ts";
import { mountNav } from "./nav.ts";
import { request } from "./request.ts";
import { tabRow, toast } from "./shell-parts.ts";
import { finishQuestion } from "./record-lean-view.ts";
import { choicesOf, newTaskError, type Choices } from "./work-new.ts";
import { h } from "./work-parts.ts";
import { signInHref } from "./home-view.ts";
import { pipelineView, type Pipeline } from "./pipeline.ts";
import { yourTurn } from "./work-turn.ts";
import { aliveTaskOf, type AliveTask, type Mate } from "./alive-view.ts";
import "./pipeline.css";

const nav = mountNav("work");
/** Your turn: the owner's asks, above the tabs (read once the role is known). */
const turn = yourTurn({ setWaiting: (n) => nav.setWaiting(n) });
let turnRead = false;
/** Moving tasks is the owner's (crew-server: the step route is theirs). */
let isOwner = false;
void nav.role().then((r) => {
  isOwner = r === "owner";
});
nav.plainHead();
const main = document.getElementById("work")!;
main.classList.add("page-col");
const announce = document.getElementById("work-status")!;
const projectId = projectFrom(location.search);
const agentId = agentFrom(location.search);

function rowView(t: WorkTask): HTMLLIElement {
  const a = h("a", "work-row");
  a.href = rowHref(t);
  const title = h("span", "work-row__title", [...(t.name ? [h("span", "work-row__name mono", [t.name])] : []), t.title]);
  const text = h("span", "work-row__text", [title, h("span", "work-row__detail", [rowDetail(t)])]);
  const who = t.agent ?? "A Weemuu";
  const st = rowStatus(t);
  const status = h("span", `work-row__status${st.strong ? " work-row__status--you" : ""}`, [st.text]);
  text.append(h("span", "sr-only", [`, ${who}, `]));
  a.append(text, avatar({ name: who, id: t.agentId ?? t.agent ?? t.id, decorative: true, size: 32 }), status);
  return h("li", "", [a]);
}

function group(title: string, tasks: WorkTask[], i: number): HTMLElement {
  const head = h("h2", "work-group__head", [title, h("span", "work-group__count", [String(tasks.length)])]);
  head.id = `work-group-${i}`;
  const list = h("ul", "work-rows", tasks.map(rowView));
  const section = h("section", "work-group", [head, list]);
  section.setAttribute("aria-labelledby", head.id);
  return section;
}

// ---- Now and Next up (step 12, the board's section 9), above today's groups on Active.

/** Now comes with Work's own answer (part 7: no Next-up order to keep); this month too. */
function lanesOf(raw: unknown): { lanes: Lanes; month: Month | null } | null {
  const o = raw as { lanes?: unknown; month?: unknown };
  return isLanes(o.lanes) ? { lanes: o.lanes, month: monthOf(o.month) } : null;
}

function headLine(word: string, rest: string, id: string, first = false): HTMLHeadingElement {
  const head = h("h2", `work-lanes__head${first ? " work-lanes__head--first" : ""}`, [word, h("span", "work-lanes__headrest", [rest])]);
  head.id = id;
  return head;
}

function stateView(text: string, tone: "on" | "rest" | "stuck"): HTMLElement {
  const dot = h("i");
  dot.setAttribute("aria-hidden", "true");
  return h("span", `work-st work-st--${tone}`, [dot, text]);
}


function lanesView(state: { lanes: Lanes; month: Month | null }): HTMLElement {
  const { lanes } = state;
  const shown = agentId ? lanes.now.filter((r) => r.agentId === agentId) : lanes.now;
  const parts: HTMLElement[] = [h("p", "work-lanes__meta", [workSummary(lanes.summary, state.month)])];
  for (const s of lanes.stuck.filter((x) => !agentId || x.agentId === agentId)) {
    const b = stuckBanner(s);
    // A task's name never breaks at its hyphen ("PHO-" then "23").
    const rest = ` ${b.rest}`.split(/([A-Z][A-Z0-9]*-\d+)/).map((x, i) => (i % 2 ? h("span", "work-lanes__name", [x]) : x));
    parts.push(h("div", "work-lanes__stuck", [h("p", "", [h("b", "", [b.lead]), ...rest]), actionPill({ label: b.action, kind: "your-turn", big: true, href: b.href })]));
  }
  const now = h(
    "ul",
    "work-lanes__rows",
    shown.map((r) => {
      const v = nowRowView(r);
      const text = h("span", "work-lane__tx", [h("b", "work-lane__title", [v.title]), h("span", "work-lane__sub", [v.sub])]);
      const inner = [avatar({ name: r.name, role: r.roleWord, id: r.agentId, decorative: true, size: 32 }), text, stateView(v.state, v.tone)];
      if (!v.href) return h("li", "", [h("div", "work-lane", inner)]);
      const a = h("a", "work-lane work-lane--link", inner);
      a.href = v.href;
      return h("li", "", [a]);
    }),
  );
  now.setAttribute("aria-labelledby", "work-now");
  parts.push(headLine("Now", "one task per Weemuu", "work-now", true), now);
  const section = h("section", "work-lanes", parts);
  section.setAttribute("aria-label", "Now");
  return section;
}

/** New task: a project, a title, what it should achieve, who does it; started at once unless unticked. */
function newTaskForm(choices: Choices, projectId: string | null, onClose: () => void): HTMLElement {
  const field = (label: string, control: HTMLElement, id: string) => {
    control.id = id;
    const l = h("label", "", [label]);
    l.htmlFor = id;
    return h("div", "field", [l, control]);
  };
  const project = h("select", "work-new__select");
  for (const p of choices.projects) project.append(Object.assign(h("option", "", [p.name]), { value: p.id, selected: p.id === projectId }));
  const title = h("input");
  title.type = "text";
  title.maxLength = 200;
  const goal = h("textarea");
  goal.rows = 3;
  goal.maxLength = 4000;
  const who = h("select", "work-new__select");
  for (const a of choices.agents) who.append(Object.assign(h("option", "", [`${a.name} · ${a.role}`]), { value: a.id }));
  const start = h("input");
  start.type = "checkbox";
  start.checked = true;
  start.id = "work-new-start";
  const startLabel = h("label", "work-new__check", [start, " Start now"]);
  const err = h("p", "field__error");
  err.setAttribute("role", "alert");
  const make = button({ label: "Make the task", type: "submit" });
  const cancel = button({ label: "Cancel", variant: "quiet", onClick: onClose });
  const form = h("form", "work-new", [
    h("h2", "work-new__head", ["New task"]),
    field("Project", project, "work-new-project"),
    field("Title", title, "work-new-title"),
    field("What it should achieve", goal, "work-new-goal"),
    field("Who does it", who, "work-new-who"),
    startLabel,
    err,
    h("div", "setup__nav", [make, cancel]),
  ]);
  form.setAttribute("aria-label", "New task");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!title.value.trim()) return void ((err.textContent = "Give it a title."), title.focus());
    make.setAttribute("disabled", "");
    const r = await request("/api/tasks", { method: "POST", body: { projectId: project.value, title: title.value.trim(), goal: goal.value.trim(), agentId: who.value || null, start: start.checked } });
    make.removeAttribute("disabled");
    const ref = (r.body as { ref?: unknown } | null)?.ref;
    if (r.status === 201 && typeof ref === "string") return location.assign(`/n.html?${encodeURIComponent(ref)}`);
    err.textContent = newTaskError(r.status, r.body);
  });
  queueMicrotask(() => title.focus());
  return form;
}

function emptyView(project: { id: string; name: string } | null, choices: Choices): HTMLElement {
  const lead = choices.agents.find((a) => /^tech lead$/i.test(a.role)) ?? null;
  const w = emptyWords(project, lead?.name ?? null);
  const parts: HTMLElement[] = [];
  if (lead) parts.push(avatar({ name: lead.name, role: "Tech Lead", id: lead.id, decorative: true, size: 96 }));
  parts.push(h("p", "work-empty__title", [w.title]), h("p", "work-empty__text", [w.text]), button({ label: w.action.label, href: w.action.href }));
  return h("div", "work-empty", parts);
}

function projectOf(view: WorkView, choices: Choices): { id: string; name: string } | null {
  if (!projectId) return null;
  const known = [...view.inProgress, ...view.proposed, ...view.done].find((t) => t.project?.id === projectId)?.project;
  if (known) return known;
  const p = choices.projects.find((x) => x.id === projectId);
  return p ? { id: p.id, name: p.name } : { id: projectId, name: projectId };
}

/** One quiet line: each Weemuu's proposals left this week (the allowance is weekly on purpose). */
function allowance(view: WorkView): HTMLElement[] {
  const { perWeek, agents } = view.proposals;
  if (!agents.length) return [];
  return [h("p", "work-none", [`Proposals left this week, of ${perWeek} each: ${agents.map((a) => `${a.agent} ${a.left}`).join(", ")}.`])];
}

function failed(status: number): void {
  const { text, signIn } = workError(status);
  const p = h("p", "setup__alert", [text]);
  p.setAttribute("role", "alert");
  const next = signIn ? button({ label: "Sign in", href: signInHref(location) }) : button({ label: "Try again", variant: "quiet", onClick: () => void load() });
  main.replaceChildren(h("h1", "work-title", ["Work"]), turn.el, p, h("div", "setup__nav", [next]));
}

/** A card dropped on another step: the server moves it (gate.ts move), Work reads again, and says what stayed. */
async function moveTask(ref: string, to: string): Promise<void> {
  const r = await request(`/api/tasks/${encodeURIComponent(ref)}/step`, { method: "POST", body: { step: to } });
  const b = r.body as { moved?: string[]; left?: { why: string }[]; message?: string } | null;
  if (r.status !== 200) toast(b?.message ?? "That didn't move. Try again.");
  else if (b?.left?.length) toast(b.left.map((l) => l.why).join(" "));
  else toast(`${ref} moved to ${to.charAt(0).toUpperCase()}${to.slice(1)}.`);
  await load();
}

/** Mark done on a card at Ship (POST /api/tasks/:ref/finish): a pull request Weemuu hasn't merged asks once first. */
async function finishTask(ref: string): Promise<void> {
  const path = `/api/tasks/${encodeURIComponent(ref)}/finish`;
  let r = await request(path, { method: "POST", body: {} });
  const got = r.body as { done?: unknown; unmerged?: unknown; message?: string } | null;
  if (r.status === 200 && got?.done === false && Array.isArray(got.unmerged)) {
    if (!confirm(finishQuestion(ref, got.unmerged.filter((x): x is string => typeof x === "string")))) return;
    r = await request(path, { method: "POST", body: { unmerged: true } });
  }
  toast(r.status === 200 ? `${ref} is done.` : ((r.body as { message?: string } | null)?.message ?? "That didn't go through. Try again."));
  await load();
}

// ---- Work updates itself (design 8 Dec, "Work updates itself"): GET /api/work every 10 s while the
// page is in view (5 s while a run is open), none while hidden, once at once when it comes back. The
// Pipeline changes in place by ref; the List and Finished draw again only when something changed and
// nothing in them has focus. A failed poll keeps what is shown; the next one tries again.
const POLL_MS = 10_000;
const POLL_RUNNING_MS = 5_000;
let pipe: Pipeline | null = null;
let shownJson = "";
let tab: "pipeline" | Tab | null = null;
let creating = location.hash === "#new";
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let anyRunning = false;

/** The open tasks, with the alive fields checked (a field of the wrong shape is left out). */
const aliveRows = (rows: readonly WorkTask[]): AliveTask[] => rows.map((r) => aliveTaskOf(r as unknown as Record<string, unknown>) as unknown as AliveTask);
/** The floor's team: Now's rows (GET /api/work lanes.now), in the server's order; without them, the Weemuus that hold open work. */
const matesOf = (raw: WorkView): Mate[] => {
  const l = lanesOf(raw);
  if (l) return l.lanes.now.map((r) => ({ agentId: r.agentId, name: r.name, role: r.role, roleWord: r.roleWord, ...(r.paused ? { paused: true } : {}) }));
  const seen = new Map<string, Mate>();
  for (const t of raw.inProgress) if (t.agentId && t.agent && !seen.has(t.agentId)) seen.set(t.agentId, { agentId: t.agentId, name: t.agent, role: "", roleWord: "" });
  return [...seen.values()];
};

function schedule(): void {
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = null;
  if (document.hidden) return;
  pollTimer = setTimeout(() => void load(true), anyRunning ? POLL_RUNNING_MS : POLL_MS);
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (pollTimer) clearTimeout(pollTimer);
    pollTimer = null;
    return;
  }
  pipe?.revisit();
  void load(true);
});

async function load(poll = false): Promise<void> {
  if (!poll) isOwner = (await nav.role().catch(() => "member")) === "owner";
  if (isOwner && !turnRead && !projectId && !agentId) {
    turnRead = true;
    void turn.load();
  }
  const res = await request("/api/work");
  if (res.status !== 200) {
    if (poll) return schedule();
    return failed(res.status);
  }
  const raw: unknown = res.body;
  if (!isWorkView(raw)) {
    if (poll) return schedule();
    return failed(502);
  }
  const json = JSON.stringify(raw);
  const same = json === shownJson;
  shownJson = json;
  const body = byAgent(raw, agentId);
  const open = aliveRows(raw.inProgress);
  anyRunning = open.some((t) => t.running);
  if (poll) {
    // The Pipeline's clocks tick on their own; only new facts change it.
    if (!same && tab === "pipeline" && pipe?.el.isConnected) pipe.update(aliveRows(body.inProgress), { team: matesOf(raw), all: open });
    else if (!same && tab !== "pipeline" && !creating && !main.querySelector("[role=tabpanel]")?.contains(document.activeElement)) show(raw, body, open, false);
    return schedule();
  }
  show(raw, body, open);
  schedule();
}

function show(raw: WorkView, body: WorkView, open: AliveTask[], first = true): void {
  const choices = choicesOf(raw);
  const project = projectOf(body, choices);
  const who = agentId ? ([...raw.inProgress, ...raw.proposed, ...raw.done].find((t) => t.agentId === agentId)?.agent ?? null) : null;
  const heading = h("h1", "work-title", [project ? `${project.name} · Work` : who ? `${who}'s work` : "Work"]);
  if (who) document.title = `${who}'s work · Weemuu`;
  if (project) {
    document.title = `${project.name} · Work · Weemuu`;
    // A project's Work is one of its tabs (change 7).
    nav.setProject(project.id, "work", project.name);
  }
  const groups = activeGroups(body, projectId);
  const finished = finishedOf(body, projectId);
  // Now is the whole team's: on a project's Work it isn't shown.
  let lanes = projectId ? null : lanesOf(raw);
  if (lanes && !lanesSayAnything(lanes.lanes)) lanes = null;
  const newButton = choices.projects.length && choices.agents.length ? button({ label: "New task", variant: "quiet", onClick: () => ((creating = true), draw()) }) : null;
  const formSlot = () => (creating ? [newTaskForm(choices, projectId, () => ((creating = false), draw()))] : []);
  const asked = location.hash.slice(1);
  // Pipeline first (docs/plans/process.md W3: where each task is in the process), then the list, then what's finished.
  // A phone opens on the List: the Pipeline's six columns are for a wide screen.
  tab ??= asked === "finished" ? "finished" : asked === "active" ? "active" : asked === "pipeline" ? "pipeline" : matchMedia("(max-width: 759px)").matches ? "active" : "pipeline";
  const panel = h("div", "work-panel");
  panel.setAttribute("role", "tabpanel");
  const counts = projectId ? { active: groups.reduce((n, g) => n + g.tasks.length, 0), finished: finished.length } : { active: tabCount("active", body), finished: tabCount("finished", body) };
  const team = matesOf(raw);
  const draw = () => {
    const headRow = h("div", "work-head", [heading, ...(newButton && !creating ? [newButton] : [])]);
    pipe = null;
    if (!groups.length && !finished.length && !lanes) {
      main.replaceChildren(headRow, turn.el, ...formSlot(), ...(creating ? [] : [emptyView(project, choices)]));
      return;
    }
    const tabList = [{ id: "pipeline" as const, label: "Pipeline", count: counts.active }, ...TABS.map((t) => ({ ...t, label: t.id === "active" ? "List" : t.label, count: counts[t.id] }))];
    const tabs = tabRow("Work", tabList, tab!, (id) => {
      tab = id;
      try {
        history.replaceState(null, "", `${location.search}#${id}`);
      } catch {
        // A sandboxed page may refuse; the tab still works.
      }
      draw();
      main.querySelector<HTMLElement>(`[role=tab][data-tab="${id}"]`)?.focus();
    }, [], true, true);
    const tabEl = tabs.querySelector<HTMLElement>(`[role=tab][data-tab="${tab}"]`)!;
    tabEl.id = "work-tab";
    panel.setAttribute("aria-labelledby", tabEl.id);
    // The Pipeline takes the page's width (board Main): six columns side by side.
    main.classList.toggle("work--wide", tab === "pipeline");
    if (tab === "pipeline") {
      pipe = pipelineView(aliveRows(body.inProgress), { projectId, team, all: open, hrefOf: (c) => `/n.html?${encodeURIComponent(c.ref)}`, ...(isOwner ? { move: (ref: string, to: string) => void moveTask(ref, to), finish: (ref: string) => void finishTask(ref) } : {}) });
      panel.replaceChildren(pipe.el);
    } else if (tab === "active") {
      const top = lanes ? [lanesView(lanes)] : [];
      panel.replaceChildren(...top, ...(groups.length ? groups.map((g, i) => group(g.title, g.tasks, i)) : lanes ? [] : [h("p", "work-none", ["Nothing on the go right now."])]), ...allowance(body));
    } else {
      const note = projectId ? null : doneNote(body);
      panel.replaceChildren(...(finished.length ? [group("Finished", finished, 9)] : [h("p", "work-none", ["Nothing finished yet."])]), ...(note ? [h("p", "work-none", [note])] : []));
    }
    // The title and its tabs go together, the tabs close under it (page-head).
    main.replaceChildren(h("div", "page-head", [headRow, turn.el, tabs]), ...formSlot(), panel);
    turn.settle();
  };
  draw();
  if (first) announce.textContent = !groups.length && !finished.length && !lanes ? "Work loaded: nothing on the go." : loadedText(body);
}

void load();

// One record per name, and the only page of a task (step 14, the owner: "Should be one page"):
// /n.html?PHO-12. Links that only know an id (?task=, ?plan=, ?item=; the server sends the old
// work-task, task and plan pages here) land here and the address becomes the name.
// The header row names it: the project › PHO-12, the title, its state, and "Ask Duuni about
// it". The record reads down the middle: the goal, what waits for the owner with the whole
// answer (the numbered answers, a plan's open decisions, a note, Send back and Drop), why it is
// stuck, the steps, the done-when lines, the limits, the work handed in and its closing report,
// what happened, and its runs. Its facts sit at the side: who (a link to the
// Weemuu), your yes, cost against the cap, branch and pull request. Text with textContent only.
import "@workforce/ui/styles.css";
import "./base.css";
import "./setup-steps.css";
import "./first-run.css";
import "./setup-done.css";
import "./work.css";
import "./queue.css";
import "./record.css";
import { actionPill, avatar } from "@workforce/ui";
import { answerView, approveOrOpen, askWithPlan, request } from "./answer-form.ts";
import { openDesignFull, rendersBlock } from "./design-card.ts";
import { ownerLook } from "./owner-look.ts";
import { designCardFrom, type DesignCard } from "./design-card-view.ts";
import { mountNav } from "./nav.ts";
import { projectHref, tellWho } from "./nav-view.ts";
import { backPlace, backLink, replaceTo, select } from "./history.ts";
import { signInHref } from "./home-view.ts";
import { quickWay } from "./plan-view.ts";
import { h, handInView, limitsView } from "./work-parts.ts";
import { ANOTHER_ROUND, askHref, askPageHref, asker, isRoundsStuck, itemPill, kindWord, nextAfter, shortTitle, titleText, type QueueItem } from "./queue-view.ts";
import { addressOf, recordFrom, recordHref, withWaiting, type RecordView, type WorkRecord, type WorkStage } from "./record-view.ts";
import { stageStrip } from "./stage-strip.ts";
import { boardCard } from "./board-card.ts";
import { cameFromWords, holderLine, mayDrop, STEP_LIST, stepWord, stripOf, type RecordProcess, type StepId } from "./pipeline-view.ts";
import { handInOf, isTaskDetail, whenText, type TaskDetail } from "./work-view.ts";
import { itemCard } from "./item-card.ts";
import { actionsOf, asksOf, designLink, failedView, isShipping, leanOf, machineCheckLine, stateLine, yesLine, type LeanRecord, type PartSpec, type RecordAction } from "./record-lean-view.ts";
import { taskWork } from "./task-work.ts";
import { isQuestionItem, questionChatHref } from "./question-view.ts";
import { loadNameKeys } from "./name-links.ts";
import type { TalkTo } from "./talk-view.ts";

const nav = mountNav("projects");
/** Moving a task is the owner's (the Pipeline's drag, and Move to here). */
let mayMove = false;
void nav.role().then((r) => (mayMove = r === "owner"));
const main = document.getElementById("record")!;
let names = new Map<string, string>();
let live: RecordView | null = null;
/** The task's lean part (part 7): its state, plan, asks as cards, and what the owner can do. */
let lean: LeanRecord | null = null;
/** The stage a work item's panel shows, kept across redraws of the same record. */
let shownStage: string | null = null;

function section(title: string, ...body: HTMLElement[]): HTMLElement {
  const id = `record-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  const head = h("h2", "record__h", [title]);
  head.id = id;
  const s = h("section", "record__section", [head, ...body]);
  s.setAttribute("aria-labelledby", id);
  return s;
}

const answerId = (item: QueueItem) => `record-answer-${item.id}`;

/** Brings an ask's whole answer into view, on this page: what the pill does when one press can't answer. */
function toAnswer(item: QueueItem): void {
  const form = document.getElementById(answerId(item));
  if (form instanceof HTMLDetailsElement) form.open = true;
  form?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  form?.querySelector<HTMLElement>("input, textarea, button")?.focus({ preventScroll: true });
}

/**
 * A Weemuu's question (plan "Questions"): answered in one place, its card in the project chat.
 * The record only says it waits and opens the chat there: no second Answer form.
 */
function questionWaits(r: RecordView, item: QueueItem): HTMLElement {
  const mark = h("span", "record-waits__dot");
  mark.setAttribute("aria-hidden", "true");
  const href = questionChatHref({ itemId: item.id, project: item.project ?? r.project ?? null, name: item.name ?? null, chat: item.chat ?? null });
  const open = actionPill({ label: "Open in chat", kind: "your-turn", href });
  open.setAttribute("aria-label", `Open in chat: ${shortTitle(item)}`);
  const box = h("div", "record-waits", [mark, h("span", "record-waits__text", [...(item.name && item.name !== r.name ? [h("span", "mono", [item.name]), " "] : []), "Waiting for your answer. ", h("span", "record__muted", [titleText(item)])]), open]);
  box.setAttribute("role", "region");
  box.setAttribute("aria-label", "Waits for you");
  return box;
}

/** What waits for the owner on this record, with its one yellow pill. */
function waitsView(r: RecordView, item: QueueItem): HTMLElement {
  const mark = h("span", "record-waits__dot");
  mark.setAttribute("aria-hidden", "true");
  // One press approves what may be approved on the spot; the rest goes to its answer below.
  const pill = actionPill({ label: itemPill(item), kind: "your-turn", href: `#${answerId(item)}` });
  pill.setAttribute("aria-label", `${itemPill(item)}: ${shortTitle(item)}`);
  pill.dataset.pill = item.id;
  pill.addEventListener("click", (e) => {
    e.preventDefault();
    if (quickWay(item)) return void approveOrOpen(item, asker(item, names)?.name ?? null, () => void answered(`Approved: ${shortTitle(item)}.`, item), pill, () => toAnswer(item));
    toAnswer(item);
  });
  const box = h("div", "record-waits", [
    mark,
    h("span", "record-waits__text", [...(item.name && item.name !== r.name ? [h("span", "mono", [item.name]), " "] : []), `${kindWord(item)}: ${titleText(item)}. `, h("span", "record__muted", [item.kind === "result_to_review" ? "Look, then approve." : "Read it, then answer."])]),
    pill,
  ]);
  box.setAttribute("role", "region");
  box.setAttribute("aria-label", "Waits for you");
  return box;
}

function fact(k: string, ...v: (Node | string)[]): HTMLElement {
  return h("div", "record-fact", [h("span", "record-fact__k", [k]), h("span", "record-fact__v", v)]);
}

/** A Weemuu's name as a link to their page (change 9). */
function whoLink(id: string, name: string): HTMLAnchorElement {
  const a = h("a", "record-who__name", [name]);
  a.href = `/weemuu.html?id=${encodeURIComponent(id)}`;
  return a;
}

/** The closing report the Weemuu wrote when handing it in, with the work itself. */
function reportView(d: TaskDetail): HTMLElement | null {
  const { report, task } = d;
  const handIn = handInOf(d);
  if (!report && !task.proof && !handIn) return null;
  const parts: HTMLElement[] = [];
  if (report) {
    parts.push(h("div", "work-section", [h("h3", "crew-label", ["What changed"]), h("p", "work-task__proof crew-reading", [report.changed])]));
    parts.push(h("div", "work-section", [h("h3", "crew-label", ["How to check it"]), h("p", "work-task__proof crew-reading", [report.howToCheck])]));
    if (typeof report.docs === "string" && report.docs) parts.push(h("div", "work-section", [h("h3", "crew-label", ["Design system and docs"]), h("p", "work-task__proof crew-reading", [report.docs])]));
  }
  if (task.proof) parts.push(h("div", "work-section", [h("h3", "crew-label", ["Proof"]), h("p", "work-task__proof", [task.proof])]));
  if (handIn) parts.push(handInView(handIn, task.stage, "h3", task.id));
  if (report?.submittedAt) parts.push(h("p", "record__muted", [`Handed in ${whenText(report.submittedAt)}`]));
  return section("Handed in", ...parts);
}

/** The facts of a work item: Now, Next, Path, Your yeses, Cost, Branch, Pull request. */
function workFacts(w: WorkRecord): HTMLElement[] {
  return w.facts.map((f) => fact(f.k, f.mono ? h("span", "record-mono", [f.v]) : f.v));
}

/** A stage's panel: its Weemuu's face at 48 px, what it does, and its exit checks with who and when. */
function stagePanel(st: WorkStage, team: Map<string, { role?: string | null }>): HTMLElement {
  const faceEl =
    st.doer && st.doer !== "owner"
      ? avatar({ name: st.doer.name, role: team.get(st.doer.id)?.role ?? null, id: st.doer.id, decorative: true, size: 48, state: st.mark === "now" ? (st.stage === "build" ? "write" : st.stage === "verify" ? "read" : "think") : "idle" })
      : h("span", "stage-panel__you", [st.doer === "owner" ? "You" : ""]);
  if (!(faceEl instanceof HTMLElement) || faceEl.classList.contains("stage-panel__you")) faceEl.setAttribute("aria-hidden", "true");
  const head = h("h2", "stage-panel__h", [st.word]);
  head.id = `stage-panel-${st.stage}`;
  const checks = h(
    "ul",
    "stage-checks",
    st.checks.map((c) => {
      const parts: (Node | string)[] = [];
      const mark = h("span", `stage-checks__m stage-checks__m--${c.mark}`, c.glyph ? [c.glyph] : [h("span", "stage-strip__you")]);
      mark.setAttribute("aria-hidden", "true");
      parts.push(mark, h("span", "stage-checks__text", [c.text]), h("span", "stage-checks__who", [c.who]));
      if (c.sub) parts.push(h("span", "stage-checks__sub", [c.sub]));
      parts.push(h("span", "sr-only", [c.mark === "ok" ? " (done)" : c.mark === "failed" ? " (failed)" : ""]));
      return h("li", "", parts);
    }),
  );
  const body = h("div", "stage-panel__body", [head, h("p", "record__muted stage-panel__line", [st.line]), ...(st.checks.length ? [checks] : []), ...(st.note ? [noteOf(st.note)] : [])]);
  const panel = h("section", `stage-panel${st.mark === "failed" ? " stage-panel--failed" : ""}`, [faceEl, body]);
  panel.setAttribute("aria-labelledby", head.id);
  return panel;
}

/** A repair's note: its first sentence in bold ("Repair 1 of 2 in Verify."), as the board has it. */
function noteOf(text: string): HTMLElement {
  const i = text.indexOf(". ");
  return h("p", "stage-panel__note", i > 0 ? [h("b", "", [text.slice(0, i + 1)]), text.slice(i + 1)] : [text]);
}

/**
 * The Review panel's pictures (board section 4): Weemuu's renders of the hand-in, each opening the
 * design's full view, and "Open full size". Read once per record, then kept.
 */
let reviewCard: { name: string; card: Promise<DesignCard | null> } | null = null;
function reviewRenders(name: string, into: HTMLElement): void {
  if (reviewCard?.name !== name) {
    const who = Object.fromEntries(names);
    reviewCard = { name, card: request(`/api/work-items/${encodeURIComponent(name)}/design`).then((r) => (r.status === 200 ? designCardFrom(r.body, who) : null)) };
  }
  void reviewCard.card.then((c) => {
    if (!c || !into.isConnected) return;
    into.replaceChildren(...rendersBlock(c, () => openDesignFull(c, live?.project ? { where: live.project.name } : {})));
  });
}

/** The steps of the stage shown, each with its kind (build, design, draft). */
function stageSteps(st: WorkStage): HTMLElement | null {
  if (!st.steps.length) return null;
  const list = h(
    "ol",
    "record-steps",
    st.steps.map((s) => {
      const name: HTMLElement = s.href ? Object.assign(h("a", "record-steps__name", [s.name]), { href: s.href }) : h("span", "record-steps__name", [s.name]);
      return h("li", "record-steps__row", [name, h("span", "record-steps__what", [h("span", "", [s.title, h("span", "record__muted", [` · ${s.kind}`])])]), h("span", "record-steps__state", [s.state])]);
    }),
  );
  const head = h("h2", "record__h", [`Steps in ${st.word}`]);
  head.id = "record-stage-steps";
  const sec = h("section", "record__section", [head, list]);
  sec.setAttribute("aria-labelledby", head.id);
  return sec;
}

/** Where back goes from the record when it was opened on its own: its project's conversations, else Work. */
const upOf = (r: RecordView) => (r.project ? { url: projectHref(r.project.id), label: r.project.name } : { url: "/work.html", label: "Work" });
/** Discuss: Chat about this task (its newest open conversation, or a new one with the lead). */
const discussHref = (r: RecordView) => `/chat.html?task=${encodeURIComponent(r.name.split(".")[0]!)}${r.project ? `&project=${encodeURIComponent(r.project.id)}` : ""}`;

function processParts(l: LeanRecord, p: RecordProcess): HTMLElement[] {
  const yours = asksOf(l).open.length > 0 || l.state === "review";
  const out: HTMLElement[] = [stageStrip(stripOf(p, { yours, done: l.state === "done" }), p.step, () => undefined)];
  out.push(h("p", "record__muted record-holder", [holderLine(p, { agent: l.agent?.name ?? null, state: l.state, running: l.running, now: Date.now() })]));
  const link = (ref: string) => Object.assign(h("a", "mono", [ref]), { href: recordHref(ref) });
  const links: (Node | string)[][] = [];
  if (p.parent) links.push(["Part of ", link(p.parent.ref), ` · ${p.parent.title}`]);
  if (p.waitsFor) links.push([p.waitsFor.handedIn ? "Waited for " : "Waits for ", link(p.waitsFor.name), ` · ${p.waitsFor.title}`]);
  const from = cameFromWords(p.cameFrom);
  if (from) links.push([from]);
  if (links.length) out.push(h("ul", "record-links", links.map((x) => h("li", "", x))));
  // Move to another step: what the Pipeline's drag does, without a drag (keyboard, screen reader).
  const to = STEP_LIST.filter((s) => mayDrop({ step: p.step, part: !!p.parent, hasParts: p.parts.length > 0 }, s));
  if (mayMove && l.state !== "done" && l.state !== "dropped" && to.length) {
    const select = h("select", "record-move__select") as HTMLSelectElement;
    select.id = "record-move";
    for (const s of to) select.append(Object.assign(h("option", "", [stepWord(s)]), { value: s }));
    const go = h("button", "pill pill--secondary record-move__go", ["Move"]) as HTMLButtonElement;
    go.type = "button";
    const said = h("p", "record__muted record-move__said");
    said.setAttribute("role", "status");
    go.addEventListener("click", async () => {
      go.disabled = true;
      const r = await request(`/api/tasks/${encodeURIComponent(l.ref)}/step`, { method: "POST", body: { step: select.value as StepId } });
      go.disabled = false;
      const b = r.body as { left?: { why: string }[]; message?: string } | null;
      if (r.status !== 200) return void (said.textContent = b?.message ?? "That didn't move. Try again.");
      said.textContent = b?.left?.length ? b.left.map((x) => x.why).join(" ") : `Moved to ${stepWord(select.value as StepId)}.`;
      void reload();
    });
    const label = Object.assign(h("label", "record-move__label", [p.parts.length ? "Move its parts to" : "Move to"]), { htmlFor: select.id });
    out.push(h("div", "record-move", [label, select, go]), said);
  }
  if (p.parts.length) {
    const head = h("h2", "record__h", [`Parts · ${p.parts.filter((x) => x.done).length} of ${p.parts.length} in`]);
    head.id = "record-parts";
    const rows = p.parts.map((x) => h("li", "record-steps__row", [link(x.name), h("span", "record-steps__what", [h("b", "", [x.title])]), h("span", "record-steps__state", [x.done ? "In" : `${x.agent ?? "Nobody"} · ${stepWord(x.step)}`])]));
    const sec = h("section", "record__section", [head, h("ol", "record-steps", rows)]);
    sec.setAttribute("aria-labelledby", head.id);
    out.push(sec);
  }
  return out;
}

/** A part made from the picked design: its user story, the design it builds, its APIs, its test criteria. */
function specView(s: PartSpec): HTMLElement {
  const head = h("h2", "record__h", ["What it builds"]);
  head.id = "record-spec";
  const rows: HTMLElement[] = [h("p", "record-spec__story", [s.story])];
  if (s.design) {
    const link = designLink(s.design);
    const a = link ? h("a", "", [`${s.design} ›`]) : null;
    if (a && link) a.href = `/board.html?ref=${encodeURIComponent(link.ref)}${link.screen ? `#screen-${link.screen}` : ""}`;
    rows.push(h("p", "record-spec__line", [h("strong", "", ["Design: "]), a ?? s.design]));
  }
  if (s.api) rows.push(h("p", "record-spec__line", [h("strong", "", ["APIs and data: "]), s.api]));
  const tests = h("ul", "record-spec__tests", s.tests.map((x) => h("li", "", [x])));
  tests.setAttribute("aria-label", "Test criteria");
  rows.push(h("p", "record-spec__line", [h("strong", "", [`Test criteria · ${s.tests.length}`])]), tests);
  const sec = h("section", "record__section record-spec", [head, ...rows]);
  sec.setAttribute("aria-labelledby", head.id);
  return sec;
}

/** What the owner can do here, its asks as cards, the plan, and the work itself (part 7). */
function leanParts(l: LeanRecord): HTMLElement[] {
  const out: HTMLElement[] = [];
  // Where it is in the process (board Record): the path's steps, who has it, its parts and links.
  if (l.process && !l.trial) out.push(...processParts(l, l.process));
  if (l.spec) out.push(specView(l.spec));
  const line = h("p", "record-state", [h("span", "record-tag", [l.trial ? "Trial" : l.state === "todo" ? "To do" : l.state === "doing" ? "Doing" : l.state === "review" ? (isShipping(l) ? "Shipping" : "Review") : l.state === "done" ? "Done" : "Dropped"]), h("span", "", [stateLine(l)])]);
  out.push(line);
  // A check on this machine (part 3): what ran, how it went, and what it printed when it failed.
  if (l.machineCheck && (l.state === "review" || l.state === "done")) {
    const c = l.machineCheck;
    const box = h("div", "record-check", [h("p", "", [machineCheckLine(c)])]);
    if (c.state === "failed" && c.tail) box.append(h("details", "record-check__out", [h("summary", "", ["What it printed"]), h("pre", "", [c.tail])]));
    box.setAttribute("role", "status");
    out.push(box);
  }
  if (l.failed && l.state === "review") {
    const f = failedView(l.failed);
    const box = h("div", "record-failed", [h("p", "", [f.text]), ...(f.fix ? [actionPill({ label: f.fix.label, kind: "your-turn", href: f.fix.href })] : [])]);
    box.setAttribute("role", "status");
    out.push(box);
  }
  const acts = actionsOf(l);
  if (acts.length) {
    const err = h("p", "item-card__error");
    err.setAttribute("role", "alert");
    const row = h("div", "record-actions", acts.map((a) => actionButton(l, a, err)));
    out.push(h("div", "", [row, err]));
  }
  // What it made: its
  // boards, before the questions about them, each with Click through it / Open.
  if (l.boards.length) {
    const head = h("h2", "record__h", [l.boards.length === 1 ? "What it made" : `What it made · ${l.boards.length}`]);
    head.id = "record-made";
    const sec = h("section", "record__section record-made", [head, ...l.boards.map((b) => boardCard(b, null))]);
    sec.setAttribute("aria-labelledby", head.id);
    out.push(sec);
  }
  const { open } = asksOf(l);
  if (open.length) {
    const head = h("h2", "record__h", ["Waits for you"]);
    head.id = "record-waits-for-you";
    const sec = h("section", "record__section record-asks", [head, ...open.map((i) => itemCard(i, { level: 3, onChange: () => void reload() }))]);
    sec.setAttribute("aria-labelledby", head.id);
    out.push(sec);
  }
  if (l.plan) {
    const list = h("ol", "record-steps", l.plan.steps.map((st, i) => h("li", "record-steps__row", [h("span", "record-steps__name mono", [String(i + 1)]), h("span", "record-steps__what", [h("b", "", [st])]), h("span", "record-steps__state", [l.plan!.state === "yes" ? "OK'd" : l.plan!.state === "open" || l.plan!.state === "undone" ? "Waits for your OK" : l.plan!.state === "no" ? "Said no" : ""])])));
    out.push(section(`Plan${l.plan.revision > 1 ? ` (version ${l.plan.revision})` : ""}`, h("p", "record__about crew-reading", [l.plan.summary]), list));
  }
  if (l.chatId && l.state !== "todo") out.push(taskWork(l.chatId, l.running, () => void reload()));
  return out;
}

function actionButton(l: LeanRecord, a: RecordAction, err: HTMLElement): HTMLElement {
  const b = actionPill({ label: a.label, kind: a.yes ? "your-turn" : "secondary" }) as HTMLButtonElement;
  b.addEventListener("click", async () => {
    if (a.id === "drop" && !confirm(`Drop ${l.ref}? Its conversations end and any server change allowed for it ends too.`)) return;
    b.disabled = true;
    const path = `/api/tasks/${encodeURIComponent(l.ref)}/${a.id === "again" ? "start" : a.id === "drop" ? "state" : a.id}`;
    const res = await request(path, { method: "POST", ...(a.id === "drop" ? { body: { state: "dropped" } } : {}) });
    b.disabled = false;
    if (res.status !== 200) {
      const m = (res.body as { message?: unknown } | null)?.message;
      err.textContent = typeof m === "string" ? m : `That didn't go through (error ${res.status}).`;
      return;
    }
    await reload();
  });
  return b;
}

/** The latest read: an older one that answers after it is dropped, so the state shown is the newest. */
let reads = 0;
/** Reads the record again and draws it in place (after an answer, a start, a turn's end). */
async function reload(): Promise<void> {
  const name = live?.name;
  if (!name) return;
  const mine = ++reads;
  const fresh = await load(name);
  if (mine !== reads) return;
  if (fresh && "r" in fresh) await render(fresh.r, fresh.waiting, fresh.detail);
}

async function render(r: RecordView, waiting: QueueItem[], detail: TaskDetail | null): Promise<void> {
  const sameRecord = live?.name === r.name;
  live = r;
  document.title = `${r.name} · ${r.title} · Weemuu`;
  // The sidebar marks the record's project, from the server's answer.
  nav.markProject(r.project?.id ?? null);
  const crumbHref = r.project ? projectHref(r.project.id) : null;
  nav.setTitle(r.title, r.project && crumbHref ? { text: r.project.name, href: crumbHref } : null, { id: r.name, status: { text: r.state.text, tone: r.state.tone } });
  // Asking about it writes into the chat it belongs to, and the answer comes back here (change 2).
  const lead = nav.lead();
  const to: TalkTo | null = r.project ? { project: r.project } : lead ? { agent: { id: lead.id, name: lead.name } } : null;
  nav.setTellTo(to);
  // Discuss (part 5): the task's conversations in Chat, or a new one about it with the lead.
  const ask = actionPill({ label: "Discuss", kind: "ghost", href: discussHref(r) });
  nav.setActions(ask);

  const parts: HTMLElement[] = [];
  // Back to where it was opened from, when that isn't the crumb's project chat already.
  const b = backPlace(upOf(r));
  if (b.history && b.url !== crumbHref) parts.push(h("p", "record__back", [backLink(upOf(r))]));
  const crumbs: (Node | string)[] = [];
  if (r.of) crumbs.push(Object.assign(h("a", "mono", [r.of]), { href: recordHref(r.of) }), " › ");
  const title = h("h1", "record__title", [r.title]);
  title.tabIndex = -1;
  const l = lean?.ref === r.name ? lean : null;
  // A task (part 7) says where it stands in its own line; the old record's origin line is for plans.
  const origin = l ? "" : [r.planned ? `${r.planned.name} planned it` : null, r.project ? `in the ${r.project.name} chat` : null].filter(Boolean).join(" ");
  const w = r.work ?? null;
  const team = new Map(nav.team().map((m) => [m.id, m]));
  // A work item: the strip under the title (full path), or its state in words (a short task),
  // then on a phone the side facts under it (board WeemuuProcess, sections 4 and 6).
  const workHead: HTMLElement[] = [];
  const panelSlot = h("div", "stage-slot");
  if (w) {
    const shown = w.stages.some((x) => x.stage === shownStage) && sameRecord ? shownStage! : w.shown;
    shownStage = shown;
    const drawPanel = (stage: string) => {
      const st = w.stages.find((x) => x.stage === stage)!;
      const steps = stageSteps(st);
      const panel = stagePanel(st, team);
      // Review shows Weemuu's renders of the design (board section 4).
      if (st.stage === "review" && w.path === "full") {
        const slot = h("div", "stage-panel__renders");
        panel.querySelector(".stage-panel__body")!.append(slot);
        reviewRenders(r.name, slot);
      }
      // Verify shows the built pages beside the design, with "Looks right" (library L5).
      if (st.stage === "verify" && w.path === "full") {
        const slot = h("div", "stage-panel__look");
        panel.querySelector(".stage-panel__body")!.append(slot);
        const doer = st.doer && st.doer !== "owner" ? st.doer.name : null;
        void ownerLook(r.name, slot, doer);
      }
      panelSlot.replaceChildren(panel, ...(steps ? [steps] : []));
    };
    if (w.path === "full") {
      workHead.push(
        stageStrip(
          w.stages.map((x) => ({ stage: x.stage, word: x.word, mark: x.mark })),
          shown,
          (stage) => {
            shownStage = stage;
            drawPanel(stage);
          },
        ),
      );
    } else {
      workHead.push(h("p", "record-state", [h("span", "record-tag", ["Short task"]), h("span", "", [w.stateLine ?? ""])]));
      if (w.reason) workHead.push(h("p", "record__muted record-reason", [w.reason]));
    }
    const inline = h("div", "record-facts-inline", workFacts(w));
    inline.setAttribute("aria-label", `About ${r.name}`);
    inline.setAttribute("role", "group");
    workHead.push(inline);
    drawPanel(shown);
  }
  parts.push(h("section", "record__intro", [...(crumbs.length ? [h("p", "record__muted record__of", crumbs)] : []), title, h("p", "record__about crew-reading", [r.about]), ...(origin && !w ? [h("p", "record__muted", [origin])] : []), ...workHead]));
  for (const wt of waiting) parts.push(isQuestionItem(wt) ? questionWaits(r, wt) : waitsView(r, wt));
  if (l) parts.push(...leanParts(l));

  // Why it stopped, in the Weemuu's words, and the owner's last note.
  const t = detail?.task ?? null;
  if (t?.stuck) parts.push(h("div", "work-stuck", [h("p", "work-stuck__why", [t.stuck.reason]), ...(t.stuck.note ? [h("p", "record__muted", [`Your last note: ${t.stuck.note}`])] : [])]));
  else if (t?.note) parts.push(h("p", "record__muted", [`Your last note: ${t.note}`]));

  // The whole answer to each ask, here on the record (what queue-item.html had).
  for (const w of waiting) {
    if (isQuestionItem(w)) continue;
    const who = asker(w, names)?.name ?? null;
    const { ask } = await askWithPlan(w, who, detail, `${w.id.slice(0, 8)}-`);
    const form = answerView(w, who, ask, { idPrefix: `${w.id.slice(0, 8)}-`, keys: waiting.length === 1 ? "page" : "form", onAnswered: (m, i) => void answered(m, i) });
    // One way to answer at a time (finding 20): the yellow pill above, the whole answer folded
    // behind one line. Opening it hides the pill; a link to this answer (#record-answer-…) opens it.
    const box = section(waiting.length > 1 ? `Your answer: ${shortTitle(w)}` : "Your answer", form);
    const fold = h("details", "record-answer", [h("summary", "record-answer__more", [quickWay(w) ? "Answer another way" : "Look closer"]), box]);
    fold.id = answerId(w);
    fold.open = location.hash === `#${fold.id}`;
    const syncPill = () => {
      const pill = main.querySelector<HTMLElement>(`[data-pill="${CSS.escape(w.id)}"]`);
      if (pill) pill.hidden = fold.open;
    };
    fold.addEventListener("toggle", syncPill);
    parts.push(fold);
  }

  if (w) parts.push(panelSlot);

  if (r.steps.length) {
    const list = h(
      "ol",
      "record-steps",
      r.steps.map((s) => {
        const name: HTMLElement = s.href ? Object.assign(h("a", "record-steps__name", [s.name]), { href: s.href }) : h("span", "record-steps__name", [s.name]);
        return h("li", "record-steps__row", [name, h("span", "record-steps__what", [h("b", "", [s.title]), h("span", "record__muted", [s.line])]), h("span", `record-steps__state${s.state === "Waiting for you" ? " record-steps__state--you" : ""}`, [s.state])]);
      }),
    );
    parts.push(section("Steps", list));
  }

  if (r.doneWhen.length) {
    parts.push(
      section(
        "Done when",
        h(
          "ul",
          "record-done",
          r.doneWhen.map((d) => {
            const mark = h("span", d.ticked ? "record-done__mark record-done__mark--on" : "record-done__mark", [d.ticked ? "✓" : "○"]);
            mark.setAttribute("aria-hidden", "true");
            return h("li", "", [mark, h("span", "", [d.text]), h("span", "sr-only", [d.ticked ? " (done)" : " (not yet)"])]);
          }),
        ),
      ),
    );
  }
  if (t && t.limits.length && ["approved", "working", "review", "stuck"].includes(t.stage)) parts.push(section("Limits", limitsView(t)));
  const report = detail ? reportView(detail) : null;
  if (report) parts.push(report);

  parts.push(
    section(
      "What happened",
      r.trail.length
        ? h("ol", "record-trail", r.trail.map((e) => h("li", "", [h("span", "record-mono record__muted", [e.at]), h("span", "", [e.text])])))
        : h("p", "record__muted", [r.yes ? "Nothing yet since your yes." : "Nothing yet: it starts with your yes."]),
    ),
  );
  if (l) {
    const { answered: done } = asksOf(l);
    if (done.length) parts.push(section("Asked and answered", h("div", "record-asks", done.map((i) => itemCard(i, { onChange: () => void reload() })))));
  }

  // While a question waits, talk about it happens on its card: the box is a link to that thread.
  const question = waiting.find((x) => isQuestionItem(x));
  if (question) {
    const href = questionChatHref({ itemId: question.id, project: question.project ?? r.project ?? null, name: question.name ?? null, chat: question.chat ?? null });
    const link = h("a", "record-talk__open", [`Open the chat about ${question.name ?? r.name}`]);
    link.href = href;
    parts.push(h("section", "record__section record-talk", [h("h2", "record__h", [`Talk about ${r.name}`]), h("p", "record__muted", [`${tellWho(lead)} and ${asker(question, names)?.name ?? "the Weemuu"} talk about it in the chat, where the question waits. `, link])]));
  }

  // The side: a 13/15 key-value list (review 2, rec-steps): Who, Your yes, Cost, Branch, Pull request.
  const facts: HTMLElement[] = w ? workFacts(w) : [];
  // The face, then one line of words with each name a link to its Weemuu (change 9).
  const words: (Node | string)[] = [];
  if (r.does) words.push(whoLink(r.does.id, r.does.name), " does it");
  if (r.planned) words.push(r.does ? " · " : "", whoLink(r.planned.id, r.planned.name), " planned it");
  if (words.length && !w) {
    const m = r.does ? team.get(r.does.id) : null;
    const faceEl = r.does ? [avatar({ name: r.does.name, role: m?.role ?? null, id: r.does.id, decorative: true, size: 32, state: "think" })] : [];
    facts.push(fact("Who", h("span", "record-who", [...faceEl, h("span", "record-who__words", words)])));
  }
  if (l) facts.push(fact("Your yes", yesLine(l)));
  else if (!w) facts.push(fact("Your yes", r.yes ? r.yes.replace(/^You said yes /, "") : waiting.length ? "Waiting for it" : "Not asked"));
  if (r.cost) facts.push(fact("Cost", r.cost.text));
  if (r.branch) facts.push(fact("Branch", h("span", "record-mono", [r.branch])));
  if (r.pr) {
    const a = h("a", "record-mono", [r.pr.label]);
    a.href = r.pr.url;
    a.rel = "noopener noreferrer";
    a.target = "_blank";
    facts.push(fact("Pull request", a));
  }
  const aside = h("aside", w ? "record-side record-side--work" : "record-side", facts);
  aside.setAttribute("aria-label", `About ${r.name}`);
  // "record-wrap", not the body's "record-page": a flex body would shrink the shell's panel to its content.
  main.replaceChildren(h("div", "record-wrap", [h("div", "record__body", parts), aside]));
  // Opened from an ask's link (#record-answer-…): its answer comes into view.
  if (location.hash.startsWith("#record-answer-")) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "start" });
  for (const w of waiting) {
    const fold = document.getElementById(answerId(w));
    const pill = main.querySelector<HTMLElement>(`[data-pill="${CSS.escape(w.id)}"]`);
    if (fold instanceof HTMLDetailsElement && pill) pill.hidden = fold.open;
  }
}

/** After an answer on the record: what happened, then the next ask or the way back (change 4). */
async function answered(message: string, item: QueueItem): Promise<void> {
  const list = await request("/api/queue?status=waiting");
  const items = ((list.body as { items?: unknown } | null)?.items ?? []) as QueueItem[];
  const left = list.status === 200 && Array.isArray(items) ? items.filter((i) => i.id !== item.id) : [];
  if (list.status === 200) nav.setWaiting(left.length);
  const next = list.status === 200 ? nextAfter(items, item) : null;
  const heading = h("h2", "record__h", [message]);
  heading.tabIndex = -1;
  const up = live ? upOf(live) : { url: "/queue.html", label: "Needs you" };
  const actions = h("div", "queue__form-actions");
  if (next) {
    // The send-back that stopped the task: what's next is its Stuck item, "Give it another round" (9g).
    const stopped = isRoundsStuck(next) && next.taskId === item.taskId;
    const a = actionPill({ label: stopped ? `${ANOTHER_ROUND}: ${next.name ?? shortTitle(next)}` : `Next ask: ${shortTitle(next)}`, kind: "your-turn", href: askHref(next) });
    actions.append(a);
  }
  const back = backLink(up, "pill pill--ghost");
  actions.append(back);
  const box = h("section", "record__section record-answered", [heading, ...(next ? [] : [h("p", "record__muted", ["Nothing else needs you."])]), actions]);
  box.setAttribute("role", "status");
  const form = document.getElementById(answerId(item));
  if (form) form.replaceWith(box);
  else main.querySelector(".record__body")?.prepend(box);
  // The record reads again under it, so its state and steps say what the answer did.
  const name = live?.name;
  if (name) {
    const fresh = await load(name);
    if (fresh && "r" in fresh) {
      await render(fresh.r, fresh.waiting.filter((w) => w.id !== item.id), fresh.detail);
      const body = main.querySelector(".record__body");
      body?.querySelector(".record__intro")?.after(box);
    }
  }
  heading.focus();
}

async function load(name: string): Promise<{ r: RecordView; waiting: QueueItem[]; detail: TaskDetail | null } | { status: number } | null> {
  const [res] = await Promise.all([request(`/api/names/${encodeURIComponent(name)}`), loadNameKeys(), nav.ready()]);
  if (res.status === 0) return null;
  const body: unknown = res.body;
  const read = res.status === 200 ? recordFrom(body) : null;
  if (!read) {
    // HAR-7 may be a board (docs/plans/boards.md §2: boards share the project's numbers): its own page.
    if (res.status === 404 && (await request(`/api/boards/${encodeURIComponent(name)}`)).status === 200) {
      location.replace(`/board.html?ref=${encodeURIComponent(name.toUpperCase())}`);
      return null;
    }
    return { status: res.status };
  }
  // Names by agent id: the record's own (who), then the team's.
  const who = (body as { who?: unknown }).who;
  names = new Map([...nav.team().map((m): [string, string] => [m.id, m.name]), ...(who && typeof who === "object" ? Object.entries(who as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string") : [])]);
  lean = leanOf(body);
  const t = (body as { task?: unknown }).task;
  // Its asks are cards (lean.items): nothing waits the old way.
  return { r: lean ? withWaiting(read, lean.items.filter((i) => i.state === "open" || i.state === "undone").map(() => ({ taskId: read.taskIds[0] ?? null, sourceId: null }))) : read, waiting: [], detail: isTaskDetail(t) ? t : null };
}

function problem(heading: string, why: string, signIn = false): void {
  const parts: HTMLElement[] = [h("h1", "record__title", [heading]), h("p", "setup__alert", [why])];
  if (signIn) {
    const a = actionPill({ label: "Sign in", kind: "primary", href: signInHref(location) });
    parts.push(h("p", "", [a]));
  }
  main.replaceChildren(h("div", "record__body record__body--alone", parts));
}

/** A link that only knew an id: the name of its work, or the page that shows it without one. */
async function nameOf(addr: { task: string } | { plan: string } | { item: string }): Promise<string | null | { status: number }> {
  if ("item" in addr) {
    const res = await request(`/api/items/${encodeURIComponent(addr.item)}`);
    if (res.status !== 200) return { status: res.status };
    const item = (res.body as { item?: { taskRef?: string | null } } | null)?.item;
    if (item?.taskRef) return item.taskRef;
    replaceTo(askPageHref(addr.item));
    return null;
  }
  const q = "task" in addr ? `task=${encodeURIComponent(addr.task)}` : `plan=${encodeURIComponent(addr.plan)}`;
  const res = await request(`/api/names?${q}`);
  if (res.status === 200 && typeof (res.body as { name?: unknown } | null)?.name === "string") return (res.body as { name: string }).name;
  if (res.status === 200 || res.status === 404 || res.status === 503) {
    // No task by that id (an old link): Work lists every task.
    replaceTo("/work.html");
    return null;
  }
  return { status: res.status };
}

/** The design's full view of a work item, from its latest hand-in. */
async function openDesign(name: string, fromHistory: boolean): Promise<void> {
  const r = await request(`/api/work-items/${encodeURIComponent(name)}/design`);
  const who = Object.fromEntries(names);
  const c = r.status === 200 ? designCardFrom(r.body, who) : null;
  if (c) openDesignFull(c, { fromHistory, ...(live?.project ? { where: live.project.name } : {}) });
}

const SIGNED_OUT = "You're signed out. Sign in, and this record opens again.";

async function start(): Promise<void> {
  const addr = addressOf(location.search);
  if (!addr) return problem("Record", "This link doesn't name any work. A name looks like PHO-12.");
  let name: string;
  if ("name" in addr) name = addr.name;
  else {
    const n = await nameOf(addr);
    if (n === null) return;
    if (typeof n !== "string") return n.status === 401 ? problem("Record", SIGNED_OUT, true) : problem("Record", n.status === 404 ? "This isn't in Weemuu any more. The link may be old." : "Weemuu couldn't open this. Reload, or try again in a moment.");
    name = n;
    // The address becomes the name, without a new history step; an ask keeps its answer in view.
    select(`${recordHref(name)}${"item" in addr ? `#record-answer-${addr.item}` : ""}`);
  }
  const got = await load(name);
  if (got && "r" in got) {
    render(got.r, got.waiting, got.detail);
    // n.html?PHO-21#design: the design's full view, over the record (choice 6, review C9).
    if (location.hash === "#design" && got.r.work) void openDesign(name, true);
    addEventListener("popstate", () => {
      if (location.hash === "#design" && !document.querySelector(".dfull")) void openDesign(name, true);
    });
    return;
  }
  const status = got?.status ?? 0;
  const why = !got
    ? "Weemuu didn't answer. Check the connection and reload."
    : status === 401
      ? SIGNED_OUT
      : status === 404
        ? `There's no ${name}. Names look like PHO-12; a step is PHO-12.2.`
        : `Weemuu couldn't open ${name}. Reload, or try again in a moment.`;
  problem(name, why, status === 401);
}

void start();

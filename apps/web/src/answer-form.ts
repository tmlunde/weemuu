// The answer to one item of Waiting for you, as one question with numbered answers (like
// Claude Code's options): the recommended one marked, a note where the answer takes one, keys
// 1–9 to pick, and Send. Shared by the item's own page and the chats, so the owner can decide
// right where an agent asks (approve design choices in the chat,
// just like in Claude Code). It sends POST /api/queue/<id>/decision, as before.
import { attachNames } from "./names-composer.ts";
import { namedFields } from "./composer-names.ts";
import { button } from "@workforce/ui";
import { answerNote, askAnswers, askOptions, picksNote, planFrom, planItemAnswers, planItemOf, quickWay, type OwnerDecision, type Plan } from "./plan-view.ts";
import { adviceFor, decisionBody, decisionDone, askHref, decisionError, gone, isRoundsStuck, lastNoteOf, MAX_NOTE, questionFor, shortTitle, type Answer, type QueueItem } from "./queue-view.ts";
import { toast } from "./shell-parts.ts";
import type { TaskDetail } from "./work-view.ts";
import { h } from "./work-parts.ts";

export async function request(path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const init: RequestInit = body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
  const res = await fetch(path, init).catch(() => null);
  if (!res) return { status: 0, body: null };
  return { status: res.status, body: await res.json().catch(() => null) };
}

export const itemOf = (body: unknown): QueueItem | null => {
  const item = (body as { item?: unknown } | null)?.item as QueueItem | undefined;
  return item && typeof item.id === "string" && typeof item.title === "string" && typeof item.why === "string" ? item : null;
};

export function alertBox(text = ""): HTMLParagraphElement {
  const p = h("p", "setup__alert", [text]);
  p.setAttribute("role", "alert");
  return p;
}

/** What the answer form asks: the question, its answers, which is recommended, and why. */
export interface Ask {
  question: string;
  options: Answer[];
  /** Index into options, or null when it's the owner's own call. */
  recommended: number | null;
  advice: string;
  /** The advice already names the recommended answer (an agent's own options). */
  adviceNamesIt?: boolean;
  /** Shown above the answers (a plan's open decisions). */
  before?: HTMLElement[];
  /** The note an answer sends, from what the owner typed. */
  noteFor?: (o: Answer, typed: string) => string;
}

/** The answers Crew itself offers for an item, as Ask. */
export function askFor(item: QueueItem, who: string | null, detail: TaskDetail | null): Ask {
  const asked = item.kind === "always_ask" && item.sourceId?.startsWith("ask_owner:") ? askOptions(item) : null;
  if (asked) {
    const q = askAnswers(asked, who);
    const advice = asked.recommended === null ? "Your call." : `${who ?? "The agent"} recommends: ${asked.options[asked.recommended]}.`;
    return { question: q.question, options: q.options, recommended: asked.recommended, advice, adviceNamesIt: true };
  }
  const { question, options: offered } = questionFor(item, who);
  // Another round starts from the note of the send-back that stopped it (9g), for the owner to keep or change.
  const last = isRoundsStuck(item) ? (detail?.task.id === item.taskId ? detail?.task.stuck?.note : null) ?? lastNoteOf(item) : null;
  const options = last ? offered.map((o) => (o.decision === "approve" ? { ...o, prefill: last } : o)) : offered;
  const advice = adviceFor(item, detail?.task ?? null);
  // Only recommend an answer this item offers (a stuck task has no send-back).
  const at = options.findIndex((o) => o.decision === advice.decision);
  return { question, options, recommended: advice.decision && at >= 0 ? at : null, advice: advice.text };
}

/** A plan's open decisions, each a choice with Crew's recommended answer picked. */
export function decisionsView(decisions: OwnerDecision[], pre = ""): { box: HTMLElement; picks: () => number[] } {
  const groups = decisions.map((d, i) => {
    const legend = h("legend", "queue-item__question", [`${i + 1}. ${d.question}`]);
    const set = h("fieldset", "queue-item__options plan__decision", [legend]);
    const radios = d.options.map((text, j) => {
      const radio = h("input");
      radio.type = "radio";
      radio.name = `${pre}pick-${i}`;
      radio.value = String(j);
      radio.id = `${pre}pick-${i}-${j}`;
      radio.checked = j === d.recommended;
      const optionLabel = h("span", "queue-item__option-label", [text]);
      if (j === d.recommended) optionLabel.append(" ", h("span", "queue-item__badge", ["Recommended"]));
      const label = h("label", "queue-item__option", [radio, h("span", "queue-item__option-text", [optionLabel])]);
      label.htmlFor = radio.id;
      set.append(label);
      return radio;
    });
    return { set, radios };
  });
  const heading = h("h2", "", ["Decisions for you"]);
  const intro = h("p", "setup__muted", ["Approving the plan takes these answers. Change any you disagree with."]);
  const box = h("div", "plan__decisions", [heading, intro, ...groups.map((g) => g.set)]);
  const picks = () => groups.map((g) => Number(g.radios.find((r) => r.checked)?.value ?? "-1"));
  return { box, picks };
}

/** The question, its numbered answers, a note when the answer takes one, and Send. */
export interface AnswerOptions {
  /** Prefixes the form's ids, so a chat can hold several forms. */
  idPrefix?: string;
  /** Keys 1–9 pick an answer: anywhere on the page ("page"), or only while the form has focus ("form"). */
  keys?: "page" | "form";
  /** After the decision went through (or the item was decided elsewhere): the words to show. */
  onAnswered: (message: string, item: QueueItem) => void;
  /** The send button's words. */
  sendLabel?: string;
}

export function answerView(item: QueueItem, who: string | null, ask: Ask, opts: AnswerOptions): HTMLElement {
  const pre = opts.idPrefix ?? "";
  const { question, options } = ask;
  const recommended = ask.recommended;
  const form = h("form", "queue-item__answer");
  form.id = `${pre}answer`;
  form.noValidate = true;
  const legend = h("legend", "queue-item__question", [question]);
  const adviceText = recommended !== null && !ask.adviceNamesIt ? `Recommended: ${options[recommended]!.label}. ${ask.advice}` : ask.advice;
  const adviceLine = h("p", "queue-item__advice", [adviceText]);
  adviceLine.id = `${pre}answer-advice`;
  const fieldset = h("fieldset", "queue-item__options", [legend, adviceLine]);
  const radios: HTMLInputElement[] = [];
  options.forEach((o, i) => {
    const radio = h("input");
    radio.type = "radio";
    radio.name = `${pre}answer`;
    radio.value = String(i);
    radio.id = `${pre}answer-${i + 1}`;
    const hint = h("span", "queue-item__hint", [o.hint]);
    hint.id = `${radio.id}-hint`;
    radio.setAttribute("aria-describedby", hint.id);
    const key = h("span", "queue-item__key", [String(i + 1)]);
    key.setAttribute("aria-hidden", "true");
    const optionLabel = h("span", "queue-item__option-label", [o.label]);
    if (i === recommended) {
      // An agent's own answers are never ticked for the owner: a note typed under a ticked answer
      // reads as the answer, and the agent gets both (PHO-6, 23 Nov). The owner picks one.
      if (!ask.adviceNamesIt) radio.checked = true;
      optionLabel.append(" ", h("span", "queue-item__badge", ["Recommended"]));
    }
    const label = h("label", "queue-item__option", [radio, key, h("span", "queue-item__option-text", [optionLabel, hint])]);
    label.htmlFor = radio.id;
    radios.push(radio);
    fieldset.append(label);
  });
  const fieldsetError = h("p", "field__error");
  fieldsetError.id = `${pre}answer-error`;
  fieldset.setAttribute("aria-describedby", `${adviceLine.id} ${fieldsetError.id}`);
  fieldset.append(fieldsetError);

  const note = h("textarea");
  note.id = `${pre}note`;
  note.name = "note";
  note.rows = 3;
  note.maxLength = MAX_NOTE;
  const noteLabel = h("label", "", [""]);
  noteLabel.htmlFor = note.id;
  const noteError = h("p", "field__error");
  noteError.id = `${pre}note-error`;
  note.setAttribute("aria-describedby", noteError.id);
  const noteField = h("div", "field", [noteLabel, note, noteError]);
  noteField.hidden = true;
  // @ names in the note (plan "@ mentions", step 3 for 7b): the list and the found line; the
  // server checks the note's names on submit from step 7b on.
  const noteNames = attachNames(note, { host: null, who: "note", self: item.agentId ?? null, looked: options.find((x) => x.prefill)?.prefill ?? null });
  noteField.insertBefore(noteNames.above, note.closest(".names-field"));

  const alert = alertBox();
  const send = button({ label: opts.sendLabel ?? "Send answer", type: "submit" }) as HTMLButtonElement;
  form.append(...(ask.before ?? []), fieldset, noteField, alert, h("div", "queue__form-actions", [send]));

  const chosen = (): Answer | null => {
    const r = radios.find((x) => x.checked);
    return r ? (options[Number(r.value)] ?? null) : null;
  };
  const clearNote = () => {
    noteError.textContent = "";
    note.removeAttribute("aria-invalid");
  };
  // An answer that starts from a note (9g): it fills in until the owner types, and the found line reads it.
  let edited = false;
  let filling = false;
  note.addEventListener("input", () => {
    if (!filling) edited = true;
  });
  const fill = (text: string) => {
    filling = true;
    note.value = text;
    note.dispatchEvent(new Event("input", { bubbles: true }));
    filling = false;
  };
  const onChoose = () => {
    const o = chosen();
    fieldsetError.textContent = "";
    clearNote();
    if (!edited && o?.prefill && note.value !== o.prefill) fill(o.prefill);
    else if (!edited && o && !o.prefill && note.value && options.some((x) => x.prefill === note.value)) fill("");
    noteField.hidden = !o || o.note === "none";
    note.required = o?.note === "required";
    const to = who ?? "the agent";
    noteLabel.textContent = o?.note === "required" ? `What should ${to} change?` : `A note for ${to}, sent with this answer (optional)`;
  };
  for (const r of radios) r.addEventListener("change", onChoose);
  onChoose();
  note.addEventListener("input", () => note.value.trim() && clearNote());

  // 1, 2, 3 pick an answer, as in Claude Code, unless the owner is typing a note.
  (opts.keys === "form" ? form : document).addEventListener("keydown", (e) => {
    const ev = e as KeyboardEvent;
    // Not while an answer is being sent: the choice on screen must stay the one sent.
    if (!form.isConnected || send.disabled || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const target = ev.target as HTMLElement | null;
    if (target?.closest("textarea, input:not([type=radio]), [contenteditable]")) return;
    // Keys are for the main answer only, not while on a plan's decision.
    if (target instanceof HTMLInputElement && target.type === "radio" && !radios.includes(target)) return;
    if (!/^[1-9]$/.test(ev.key)) return;
    const radio = radios[Number(ev.key) - 1];
    if (!radio) return;
    ev.preventDefault();
    radio.checked = true;
    radio.focus();
    onChoose();
  });

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    void (async () => {
      const o = chosen();
      if (!o) {
        fieldsetError.textContent = "Choose one of the answers.";
        radios[0]?.focus();
        return;
      }
      const typed = o.note === "none" ? "" : note.value;
      if (o.note === "required" && !typed.trim()) {
        noteError.textContent = o.decision === "send_back" ? "Write why you're sending it back, so they know what to change." : "Write your answer.";
        note.setAttribute("aria-invalid", "true");
        note.focus();
        return;
      }
      const built = decisionBody(o.decision, ask.noteFor ? ask.noteFor(o, typed) : typed);
      if (!built.ok) {
        noteError.textContent = built.message;
        note.setAttribute("aria-invalid", "true");
        note.focus();
        return;
      }
      alert.textContent = "";
      send.disabled = true;
      for (const r of radios) r.disabled = true;
      note.readOnly = true;
      // The note's names go with it, checked again on the server (step 7b): "@formi" looks first.
      const named = typed && built.body.note === typed.trim() ? namedFields(noteNames.payload()) : {};
      const res = await request(`/api/queue/${encodeURIComponent(item.id)}/decision`, { ...built.body, ...named });
      const status = itemOf(res.body)?.status ?? "waiting";
      if (res.status === 200) return opts.onAnswered(isRoundsStuck(item) && status === "approved" ? `Given another round: ${shortTitle(item)}. Your note goes with it.` : decisionDone({ status, title: shortTitle(item) }), item);
      if (gone(res.status, res.body)) return opts.onAnswered(`${decisionError(res.status, res.body)}`, item);
      send.disabled = false;
      for (const r of radios) r.disabled = false;
      note.readOnly = false;
      alert.textContent = decisionError(res.status, res.body);
      send.focus();
    })();
  });
  return form;
}


/**
 * Everything to answer an item: Crew's question and answers, and for a plan its open decisions
 * (shown above the answers, taken with an approval). `plan` is the plan when it loaded.
 */
export async function askWithPlan(item: QueueItem, who: string | null, detail: TaskDetail | null, pre = ""): Promise<{ ask: Ask; plan: Plan | null; planMissing: number | null }> {
  let ask = askFor(item, who, detail);
  let plan: Plan | null = null;
  let planMissing: number | null = null;
  const planItem = item.kind === "plan" ? planItemOf(item) : null;
  if (planItem) {
    const res = await request(`/api/plans/${encodeURIComponent(planItem.planId)}`);
    plan = res.status === 200 ? planFrom(res.body) : null;
    if (!plan) planMissing = res.status;
    const q = planItemAnswers(planItem.ask, planItem.stop, who, plan?.costCapUsd);
    const advice = planItem.ask === "proposal" ? adviceFor(item, null).text : "Your call.";
    ask = { question: q.question, options: q.options, recommended: null, advice };
    if (plan && planItem.ask === "proposal" && plan.ownerDecisions.length && item.status === "waiting") {
      const d = decisionsView(plan.ownerDecisions, pre);
      const decisions = plan.ownerDecisions;
      ask = { ...ask, before: [d.box], noteFor: (o, typed) => (o.decision === "approve" ? picksNote(decisions, d.picks(), typed) : typed.trim()) };
    }
  }
  ask.noteFor ??= (o, typed) => answerNote(o, typed);
  return { ask, plan, planMissing };
}

/** What one press of the yellow pill did. `open` sends the owner to the item's page instead. */
export type Quick = { ok: true; text: string; item: QueueItem | null } | { ok: false; text: string; open?: string };

/**
 * One press of the yellow pill (the owner's yes of 26 Nov, inline Approve): for what quickWay
 * allows, the approval the item's page would send with nothing changed, through the same gate,
 * POST /api/queue/<id>/decision. A plan takes its recommended pick on every open decision. When
 * the plan can't be read, the owner goes to the page instead, so nothing is approved unseen.
 */
export async function quickApprove(item: QueueItem, who: string | null): Promise<Quick> {
  const way = quickWay(item);
  if (!way) return { ok: false, text: "", open: askHref(item) };
  const { ask, plan } = await askWithPlan(item, who, null);
  if (way === "plan" && !plan) return { ok: false, text: "", open: askHref(item) };
  const yes = ask.options.find((o) => o.decision === "approve");
  if (!yes) return { ok: false, text: "", open: askHref(item) };
  const built = decisionBody("approve", ask.noteFor ? ask.noteFor(yes, "") : "");
  if (!built.ok) return { ok: false, text: built.message, open: askHref(item) };
  const res = await request(`/api/queue/${encodeURIComponent(item.id)}/decision`, built.body);
  const after = itemOf(res.body);
  if (res.status === 200) return { ok: true, text: decisionDone({ status: after?.status ?? "approved", title: shortTitle(item) }), item: after };
  // Answered elsewhere: nothing more to do here, so it leaves the list like an approval.
  if (gone(res.status, res.body)) return { ok: true, text: decisionError(res.status, res.body), item: null };
  return { ok: false, text: decisionError(res.status, res.body) };
}

/**
 * The yellow pill's press, wherever it is (Needs you's hero, list and A key, the record, the chat
 * card, Team): approve on the spot when quickWay allows, else open the item's page. The toast that
 * follows has no Undo: the gate's decision is final. `done` runs once the item no longer waits.
 */
export async function approveOrOpen(item: QueueItem, who: string | null, done: (q: Extract<Quick, { ok: true }>) => void, pill?: HTMLElement, open: (href: string) => void = (href) => location.assign(href)): Promise<void> {
  if (!quickWay(item)) return open(askHref(item));
  if (pill?.getAttribute("aria-disabled") === "true") return;
  pill?.setAttribute("aria-disabled", "true");
  const q = await quickApprove(item, who);
  pill?.removeAttribute("aria-disabled");
  if (!q.ok && q.open) return open(q.open);
  toast(q.text);
  if (q.ok) done(q);
}

export interface ListOptions extends AnswerOptions {
  /** What Space shows and hides: the task's goal, done-when lines and limits. */
  task?: HTMLElement | null;
}

/**
 * The answer as a terminal list (plan "Terminal feel", M1), like Claude Code's choices: a ❯
 * cursor moved with ↑↓ (or a click), ↵ answers, 1–9 jump, Tab adds a note to an answer that
 * takes one, Space shows the task, Esc leaves the note. A small Answer button serves the
 * mouse. It sends the same decision as answerView.
 */
export function answerList(item: QueueItem, who: string | null, ask: Ask, opts: ListOptions): HTMLElement {
  const pre = opts.idPrefix ?? "";
  const { options } = ask;
  let at = ask.recommended !== null && !ask.adviceNamesIt ? ask.recommended : 0;
  const q = h("p", "term-ask__q", [h("strong", "", [ask.question])]);
  if (ask.recommended !== null) q.append(" ", h("span", "term-ask__rec", [`Recommended: ${options[ask.recommended]!.label.replace(/^Yes, /, "yes, ")}`]));
  const list = h("ul", "term-ask__list");
  list.id = `${pre}choices`;
  list.tabIndex = 0;
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", ask.question);
  const rows = options.map((o, i) => {
    const li = h("li", "term-ask__opt", [
      h("span", "term-ask__cursor", ["❯"]),
      h("span", "term-ask__n", [`${i + 1}.`]),
      h("span", "term-ask__text", [h("span", "term-ask__label", [o.label]), " ", h("span", "term-ask__hint", [o.hint])]),
    ]);
    li.id = `${pre}choice-${i + 1}`;
    li.setAttribute("role", "option");
    li.addEventListener("click", () => {
      move(i);
      list.focus();
    });
    li.addEventListener("dblclick", () => void send());
    return li;
  });
  list.append(...rows);
  const note = h("input", "term-ask__note");
  note.id = `${pre}note`;
  note.maxLength = MAX_NOTE;
  const noteLabel = h("label", "sr-only", [""]);
  noteLabel.htmlFor = note.id;
  const noteRow = h("div", "term-ask__note-row", [h("span", "term-ask__arrow", ["↳"]), noteLabel, note]);
  noteRow.hidden = true;
  const err = h("p", "field__error term-ask__error");
  err.setAttribute("role", "alert");
  const answer = h("button", "term-ask__send", ["Answer"]);
  answer.type = "button";
  const keys = h("span", "term-ask__keys", [`↑↓ choose · ↵ answer · tab add a note${opts.task ? " · space see the task" : ""} · or click`]);
  keys.setAttribute("aria-hidden", "true");
  const task = opts.task ?? null;
  if (task) {
    task.classList.add("term-ask__task");
    task.hidden = true;
  }
  const to = who ?? "the agent";
  function move(i: number) {
    at = (i + options.length) % options.length;
    rows.forEach((r, j) => r.setAttribute("aria-selected", String(j === at)));
    list.setAttribute("aria-activedescendant", rows[at]!.id);
    const o = options[at]!;
    if (o.note === "none") noteRow.hidden = true;
    noteLabel.textContent = o.note === "required" ? `What should ${to} change?` : `A note for ${to} (optional)`;
    note.placeholder = `${noteLabel.textContent} ↵ to send`;
    err.textContent = "";
  }
  function openNote() {
    noteRow.hidden = false;
    // Another round starts from the last send-back's note (9g); left closed, the server sends that note too.
    const pre = options[at]?.prefill;
    if (pre && !note.value) note.value = pre;
    note.focus();
  }
  let sending = false;
  async function send() {
    if (sending) return;
    const o = options[at]!;
    const typed = noteRow.hidden ? "" : note.value;
    if (o.note === "required" && !typed.trim()) {
      err.textContent = o.decision === "send_back" ? "Write what to change, then ↵." : "Write your answer, then ↵.";
      return openNote();
    }
    const built = decisionBody(o.decision, ask.noteFor ? ask.noteFor(o, typed) : typed);
    if (!built.ok) {
      err.textContent = built.message;
      return openNote();
    }
    sending = true;
    answer.disabled = true;
    const res = await request(`/api/queue/${encodeURIComponent(item.id)}/decision`, built.body);
    if (res.status === 200) return opts.onAnswered(decisionDone({ status: itemOf(res.body)?.status ?? "waiting", title: shortTitle(item) }), item);
    if (gone(res.status, res.body)) return opts.onAnswered(decisionError(res.status, res.body), item);
    sending = false;
    answer.disabled = false;
    err.textContent = decisionError(res.status, res.body);
  }
  list.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "ArrowDown") move(at + 1);
    else if (e.key === "ArrowUp") move(at - 1);
    else if (/^[1-9]$/.test(e.key) && Number(e.key) <= options.length) move(Number(e.key) - 1);
    else if (e.key === "Enter") void send();
    else if (e.key === " " && task) task.hidden = !task.hidden;
    else if (e.key === "Tab" && !e.shiftKey && options[at]!.note !== "none" && noteRow.hidden) openNote();
    else return;
    e.preventDefault();
  });
  note.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void send();
    } else if (e.key === "Escape") {
      e.preventDefault();
      noteRow.hidden = true;
      list.focus();
    }
  });
  answer.addEventListener("click", () => void send());
  move(at);
  const box = h("div", "term-ask", [q, ...(ask.before ?? []), ...(task ? [task] : []), list, noteRow, err, h("div", "term-ask__foot", [answer, keys])]);
  return box;
}

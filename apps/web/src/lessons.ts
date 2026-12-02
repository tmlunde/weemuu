// Lessons (part 8; the app board WeemuuApp, Setup › Lessons): how many are in use of 25, a
// Weemuu's proposed lesson with Add the lesson, Change it and Not a lesson (its item, through
// POST /api/items/:id/answer), then the done line with Undo (/undo); the lessons in use, newest
// first, each for one project or every project; the owner's own lesson (POST /api/lessons); and
// why a lesson needs the owner's yes. A row opens to Retire it, with the owner's own confirm.
// Text with textContent only.
import "@workforce/ui/styles.css";
import "./lessons.css";
import { actionPill } from "@workforce/ui";
import { mountNav } from "./nav.ts";
import { answerBody, doneLine, lessonsView, refusal, type Answer, type LessonRow, type LessonsView, type ProposedLesson } from "./lessons-view.ts";
import { request } from "./request.ts";
import { h } from "./work-parts.ts";
import { signInHref } from "./home-view.ts";

const nav = mountNav("lessons");
nav.plainHead();
const main = document.getElementById("lessons")!;

/** Answered this visit: the done line stays where the card was, with Undo. */
const done = new Map<string, { answer: Answer; lesson: ProposedLesson; note?: string }>();
let openRow: string | null = null;

const call = (path: string, method: "GET" | "POST" = "GET", body?: unknown) => request(path, { method, ...(body === undefined ? {} : { body }) });

const say = h("p", "crew-sr");
say.setAttribute("role", "status");
const err = h("p", "lsn-err t15");
err.setAttribute("role", "alert");
err.hidden = true;
const fail = (status: number, body: unknown) => {
  err.textContent = refusal(status, body);
  err.hidden = false;
};

const chip = (stage: string) => h("span", "lsn-chip", [stage]);

function proposedCard(l: ProposedLesson, reload: () => Promise<void>): HTMLElement {
  const headId = `lsn-p-${l.id}`;
  const head = h("h2", "lsn-card__by", [`Proposed by ${l.by.name ?? "a Weemuu"}`, ...(l.by.task ? [" · ", h("span", "mono lsn-card__task", [l.by.task])] : [])]);
  head.id = headId;
  const answer = async (a: Answer, note?: string) => {
    err.hidden = true;
    const r = await call(`/api/items/${encodeURIComponent(l.itemId)}/answer`, "POST", answerBody(a, note));
    if (r.status !== 200) return fail(r.status, r.body);
    done.set(l.id, { answer: a, lesson: l, ...(note ? { note } : {}) });
    say.textContent = doneLine(a, l);
    await reload();
    document.getElementById(`lsn-done-${l.id}`)?.querySelector("button")?.focus();
  };
  const add = actionPill({ label: "Add the lesson", kind: "your-turn", big: true, onClick: () => void answer("add") });
  const change = actionPill({ label: "Change it", kind: "secondary", big: true, onClick: () => {
    form.hidden = false;
    acts.hidden = true;
    note.focus();
  } });
  const not = actionPill({ label: "Not a lesson", kind: "ghost", big: true, onClick: () => void answer("not") });
  const acts = h("div", "lsn-acts", [add, change, not]);
  // Change it: the note goes back to the Weemuu that proposed it.
  const noteId = `lsn-note-${l.id}`;
  const label = h("label", "t13 lsn-label", ["What should change?"]);
  label.htmlFor = noteId;
  const note = h("textarea", "lsn-note t15");
  note.id = noteId;
  note.rows = 2;
  note.maxLength = 2000;
  const send = actionPill({ label: "Send it back", kind: "secondary", big: true, onClick: () => {
    if (!note.value.trim()) {
      err.textContent = "Say what to change.";
      err.hidden = false;
      note.focus();
      return;
    }
    void answer("change", note.value.trim());
  } });
  const cancel = actionPill({ label: "Cancel", kind: "ghost", big: true, onClick: () => {
    form.hidden = true;
    acts.hidden = false;
    change.focus();
  } });
  const form = h("div", "lsn-form", [label, note, h("div", "lsn-acts", [send, cancel])]);
  form.hidden = true;
  const card = h("section", "lsn-card", [h("div", "lsn-card__head", [head, chip(l.scope)]), h("p", "t15 lsn-card__text", [l.text]), ...(l.why ? [h("p", "lsn-muted lsn-card__why", [l.why])] : []), acts, form]);
  card.setAttribute("aria-labelledby", headId);
  return card;
}

function doneRow(id: string, d: { answer: Answer; lesson: ProposedLesson }, reload: () => Promise<void>): HTMLElement {
  const itemId = d.lesson.itemId;
  const undo = h("button", "lsn-undo", ["Undo"]);
  undo.type = "button";
  undo.addEventListener("click", () => {
    void (async () => {
      err.hidden = true;
      const r = await call(`/api/items/${encodeURIComponent(itemId)}/undo`, "POST", {});
      if (r.status !== 200) return fail(r.status, r.body);
      done.delete(id);
      say.textContent = "Your answer is taken back. The lesson waits for your yes again.";
      await reload();
    })();
  });
  const tick = h("span", "lsn-tick", ["✓"]);
  tick.setAttribute("aria-hidden", "true");
  const row = h("div", "lsn-done", [tick, h("span", "", [doneLine(d.answer, d.lesson)]), undo]);
  row.id = `lsn-done-${id}`;
  return row;
}

function lessonRow(r: LessonRow, reload: () => Promise<void>): HTMLElement {
  const open = openRow === r.id;
  const confirmId = `lsn-retire-${r.id}`;
  // The spaces between the parts aren't drawn (grid and flex items), but they keep the words apart for a screen reader.
  const main = h("button", "lsn-row", [h("span", "mono lsn-row__n", [r.n]), " ", h("span", "lsn-row__text", [h("span", "t15", [r.text]), " ", h("span", "lsn-muted t13", [r.caught])]), " ", chip(r.scope)]);
  main.type = "button";
  main.setAttribute("aria-expanded", String(open));
  main.setAttribute("aria-controls", confirmId);
  main.addEventListener("click", () => {
    openRow = open ? null : r.id;
    void reload();
  });
  const retire = actionPill({ label: "Retire it", kind: "secondary", big: true, onClick: () => {
    void (async () => {
      err.hidden = true;
      const res = await call(`/api/lessons/${encodeURIComponent(r.id)}/retire`, "POST", { confirm: true });
      if (res.status !== 200) return fail(res.status, res.body);
      openRow = null;
      say.textContent = "Retired. Runs from now on don't read it.";
      await reload();
    })();
  } });
  const keep = actionPill({ label: "Keep it", kind: "ghost", big: true, onClick: () => {
    openRow = null;
    void reload().then(() => document.querySelector<HTMLButtonElement>(`[aria-controls="${confirmId}"]`)?.focus());
  } });
  const confirm = h("div", "lsn-confirm", [h("p", "t15", ["Retire this lesson? Runs from now on don't read it. It stays in the task log."]), h("div", "lsn-acts", [retire, keep])]);
  confirm.id = confirmId;
  confirm.setAttribute("role", "group");
  confirm.setAttribute("aria-label", `Retire lesson ${r.n}?`);
  confirm.hidden = !open;
  return h("li", "lsn-item", [main, confirm]);
}

/** The owner's own lesson: one line, for every project or one, in use at once. */
function writeForm(v: LessonsView, reload: () => Promise<void>): HTMLElement {
  const title = h("h2", "lsn-sec", ["Write a lesson"]);
  title.id = "lsn-write-h";
  const label = h("label", "t13 lsn-label", ["What every Weemuu should follow"]);
  label.htmlFor = "lsn-write";
  const text = h("textarea", "lsn-note t15");
  text.id = "lsn-write";
  text.rows = 2;
  text.maxLength = 300;
  const forLabel = h("label", "t13 lsn-label", ["For"]);
  forLabel.htmlFor = "lsn-scope";
  const scope = h("select", "lsn-note t15");
  scope.id = "lsn-scope";
  for (const [value, name] of [["", "Every project"], ...v.projects.map((p) => [p.id, p.name] as const)]) {
    const o = h("option", "", [name]);
    o.value = value;
    scope.append(o);
  }
  const add = actionPill({ label: "Add it", kind: "secondary", big: true, onClick: () => {
    void (async () => {
      err.hidden = true;
      if (!text.value.trim()) {
        err.textContent = "Write the lesson first.";
        err.hidden = false;
        text.focus();
        return;
      }
      const r = await call("/api/lessons", "POST", { text: text.value.trim(), ...(scope.value ? { projectId: scope.value } : {}) });
      if (r.status !== 201) return fail(r.status, r.body);
      say.textContent = `Added. Every run ${scope.value ? `in ${scope.selectedOptions[0]?.textContent ?? "that project"} ` : ""}reads it from now on.`;
      await reload();
    })();
  } });
  const sec = h("section", "lsn-in-use", [title, h("div", "lsn-form", [label, text, forLabel, scope, h("div", "lsn-acts", [add])])]);
  sec.setAttribute("aria-labelledby", title.id);
  return sec;
}

function show(v: LessonsView, reload: () => Promise<void>): void {
  const parts: HTMLElement[] = [h("div", "lsn-head", [h("h1", "lsn-title", ["Lessons"]), h("p", "lsn-muted", [v.lead])])];
  // The answered cards keep their place, as done lines; the waiting ones are cards.
  for (const [id, d] of done) if (!v.proposed.some((p) => p.id === id)) parts.push(doneRow(id, d, reload));
  for (const l of v.proposed) {
    if (done.has(l.id)) done.delete(l.id);
    parts.push(proposedCard(l, reload));
  }
  parts.push(err);
  const listId = "lsn-in-use";
  const title = h("h2", "lsn-sec", ["In use"]);
  title.id = `${listId}-h`;
  const list = h("ul", "lsn-list", v.rows.map((r) => lessonRow(r, reload)));
  list.setAttribute("aria-labelledby", title.id);
  parts.push(h("section", "lsn-in-use", [title, v.rows.length ? list : h("p", "t15", ["No lessons in use."])]));
  parts.push(writeForm(v, reload));
  parts.push(h("p", "lsn-muted t13", ["A lesson counts only after your yes, because every Weemuu reads it at the start of each run. Retiring one needs your yes too. A lesson is read as a note: it never grants anything."]));
  parts.push(say);
  main.replaceChildren(h("div", "lsn", parts));
  nav.setLessonWaits(v.proposed.length > 0);
}

function failed(status: number): void {
  const text = status === 401 ? "Sign in to see the lessons." : status === 503 ? "Lessons are off until setup is finished. Finish it in Set up." : "Weemuu couldn't read the lessons right now. Nothing changed.";
  const p = h("p", "lsn-alert", [text]);
  p.setAttribute("role", "alert");
  const next = status === 401 ? actionPill({ label: "Sign in", kind: "primary", big: true, href: signInHref(location) }) : actionPill({ label: "Try again", kind: "secondary", big: true, onClick: () => void load() });
  main.replaceChildren(h("div", "lsn", [h("h1", "lsn-title", ["Lessons"]), p, h("div", "lsn-acts", [next])]));
}

async function load(): Promise<void> {
  const r = await call("/api/lessons");
  if (r.status !== 200) return failed(r.status);
  const v = lessonsView(r.body);
  if (!v) return failed(502);
  show(v, load);
}

void load();

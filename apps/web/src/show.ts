// Show (review 2, "show"): a project as four slides for a tech review. The page: the title at
// 28, the one question a slide still needs (asked by the Tech Lead, answered here with the
// page's one yellow), then the deck with its thumbnails. Present (the header's action) puts
// the slide alone on a dark ground: ← → or a click to move, Esc to leave, "3 / 4" in the
// corner. Above the deck, the project in plain words: the Tech Lead's description in a fixed
// template, with Weemuu's own links (GET/POST …/description). Reads GET /api/projects/:id/show
// (the project, its status and the description, in one answer); the owner's "what it is" goes in
// with PATCH /api/projects/:id. Every call through request(); text with textContent only.
import "@workforce/ui/styles.css";
import "./base.css";
import "./setup-steps.css";
import "./first-run.css";
import "./setup-done.css";
import "./shell.css";
import "./show.css";
import { actionPill, button, face } from "@workforce/ui";
import { mountNav } from "./nav.ts";
import { isProjectDetail, shownProject } from "./projects-view.ts";
import { request } from "./request.ts";
import { errorText } from "./setup-view.ts";
import { toast } from "./shell-parts.ts";
import { bylineText, counterText, descriptionSections, exampleNote, descriptionStatus, gapQuestion, isDescriptionState, isProjectPeople, peopleWords, personRoleWord, presentKey, slides, type DescSection, type DescriptionState, type ProjectPeople, type ShowProject as Project, type Slide } from "./show-view.ts";
import { isProjectStatus, type ProjectStatus } from "./status-line.ts";
import { initialsOf } from "./chat-view.ts";
import { h } from "./work-parts.ts";
import { backCloses } from "./history.ts";
import { signInHref } from "./home-view.ts";

const nav = mountNav("projects");
const main = document.getElementById("show")!;
const projectId = new URLSearchParams(location.search).get("id") ?? "";
const LATER_KEY = `weemuu.show.later.${projectId}`;

let project: Project | null = null;
let status: ProjectStatus | null = null;
let described: DescriptionState | null = null;
let at = 0;

/** The deck, with the Tech Lead's "What it is" on slide 1 when the owner hasn't said it. */
const deckOf = (p: Project) => slides(p, status, described?.description?.text.what ?? null);

const call = (method: "GET" | "PATCH" | "POST", path: string, body?: unknown) => request(path, { method, ...(body === undefined ? {} : { body }) });

const later = (): boolean => {
  try {
    return sessionStorage.getItem(LATER_KEY) === "1";
  } catch {
    return false;
  }
};

/** One slide, the same in the page and in Present. */
function slideView(d: Slide, i: number, n: number, name: string): HTMLElement {
  const parts: Node[] = [h("p", "slide__kicker mono", [`${counterText(i, n)} · ${d.kicker}`]), h("h2", "slide__big", [d.big])];
  if (d.text) parts.push(h("p", "slide__text", [d.text]));
  if (d.lines.length) parts.push(h("ul", "slide__lines", d.lines.map((l) => h("li", "", [l]))));
  const s = h("div", "slide", parts);
  s.setAttribute("aria-label", `Slide ${i + 1} of ${n}, ${name}: ${d.kicker}`);
  return s;
}

/** The question a slide still needs, as the page's one decision. */
function questionCard(p: Project, deck: Slide[], redraw: () => void): HTMLElement | null {
  const q = gapQuestion(p, deck);
  if (!q || later()) return null;
  const input = h("input", "show-ask__field");
  input.id = "show-answer";
  input.maxLength = 300;
  input.placeholder = q.placeholder;
  const label = h("label", "sr-only", [`What is ${p.name}?`]);
  label.htmlFor = input.id;
  const err = h("p", "field__error");
  err.setAttribute("role", "alert");
  const answer = actionPill({
    label: "Answer",
    kind: "your-turn",
    big: true,
    type: "submit",
  });
  const notNow = actionPill({
    label: "Later",
    kind: "plain",
    big: true,
    onClick: () => {
      try {
        sessionStorage.setItem(LATER_KEY, "1");
      } catch {
        // Storage blocked: it goes for this visit only.
      }
      card.remove();
      main.querySelector<HTMLElement>("h1")?.focus();
    },
  });
  const titleId = "show-ask-title";
  const title = h("h2", "show-ask__title", [q.title]);
  title.id = titleId;
  const who = q.asker ? face({ name: q.asker.name, role: q.asker.role, id: q.asker.id, size: 48 }) : h("span", "show-ask__noface");
  const form = h("form", "show-ask__form", [label, input, err, h("div", "show-ask__acts", [answer, notNow])]);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const about = input.value.trim();
    if (!about) {
      err.textContent = `Say what ${p.name} is, in a sentence or two.`;
      input.focus();
      return;
    }
    answer.setAttribute("disabled", "");
    const r = await call("PATCH", `/api/projects/${encodeURIComponent(p.id)}`, { about });
    answer.removeAttribute("disabled");
    if (r.status !== 200) {
      err.textContent = (r.body as { message?: string } | null)?.message ?? errorText(r.status, r.body);
      return;
    }
    project = isProjectDetail(r.body) ? shownProject(r.body) : { ...p, about };
    at = q.slide;
    redraw();
    toast(`Slide ${q.slide + 1} updated`);
    main.querySelector<HTMLElement>(".show-deck .slide")?.focus();
  });
  const card = h("section", "show-ask crew-rise", [who, h("div", "show-ask__text", [title, h("p", "t15", [q.text]), form])]);
  card.setAttribute("aria-labelledby", titleId);
  return card;
}

/** Present: the slide alone on a dark ground. ← → or a click to move, Esc to leave. */
function present(from: HTMLElement): void {
  const p = project;
  if (!p) return;
  const deck = deckOf(p);
  let i = at;
  const stage = h("div", "present__stage");
  const counter = h("p", "present__count mono");
  counter.setAttribute("aria-live", "polite");
  const leave = h("button", "present__leave", ["×"]);
  leave.type = "button";
  leave.setAttribute("aria-label", "Leave Present");
  const dialog = h("dialog", "present", [stage, counter, leave]);
  dialog.setAttribute("aria-label", `${p.name}, tech review`);
  const draw = () => {
    stage.replaceChildren(slideView(deck[i]!, i, deck.length, p.name));
    counter.textContent = counterText(i, deck.length);
  };
  const go = (d: number) => {
    const next = i + d;
    if (next >= deck.length) return void dialog.close();
    i = Math.max(0, next);
    draw();
  };
  dialog.addEventListener("keydown", (e) => {
    const d = presentKey(e.key);
    if (!d) return;
    e.preventDefault();
    go(d);
  });
  stage.addEventListener("click", () => go(1));
  leave.addEventListener("click", () => dialog.close());
  // Leaving full screen (Esc does that first) leaves Present too.
  const onFull = () => {
    if (!document.fullscreenElement && dialog.open) dialog.close();
  };
  dialog.addEventListener("close", () => {
    document.removeEventListener("fullscreenchange", onFull);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    at = i;
    dialog.remove();
    draw0();
    from.focus();
  });
  draw();
  document.body.append(dialog);
  dialog.showModal();
  backCloses(dialog);
  dialog.focus();
  void dialog
    .requestFullscreen?.()
    .then(() => document.addEventListener("fullscreenchange", onFull))
    .catch(() => undefined);
}

/** Weemuu's example project says what it is, in one quiet line with its way to the library. */
function exampleLine(p: Project): HTMLElement[] {
  const n = exampleNote(p);
  if (!n) return [];
  const a = h("a", "", [n.link.label]);
  a.href = n.link.href;
  return [h("p", "t15 setup__muted show-example", [n.text, " ", a, "."])];
}

let draw0: () => void = () => undefined;

function render(p: Project): void {
  document.title = `Show · ${p.name} · Weemuu`;
  nav.setProject(p.id, "show", p.name);
  const presentBtn = button({ label: "Present", variant: "quiet" }) as HTMLButtonElement;
  presentBtn.classList.add("show-present-btn");
  presentBtn.addEventListener("click", () => present(presentBtn));
  nav.setActions(presentBtn);
  const title = h("h1", "t28", [`${p.name}, tech review`]);
  title.tabIndex = -1;
  const view = h("div", "show-deck__view");
  const thumbs = h("div", "show-thumbs");
  thumbs.setAttribute("role", "group");
  thumbs.setAttribute("aria-label", "Slides");
  const deckBox = h("section", "show-deck", [view, thumbs]);
  deckBox.setAttribute("aria-label", "The deck");
  const draw = () => {
    const deck = deckOf(project!);
    at = Math.min(at, deck.length - 1);
    const s = slideView(deck[at]!, at, deck.length, project!.name);
    s.tabIndex = -1;
    view.replaceChildren(s);
    thumbs.replaceChildren(
      ...deck.map((d, n) => {
        const b = h("button", "show-thumb", [h("span", "mono", [String(n + 1)]), h("span", "show-thumb__big", [d.big])]);
        b.type = "button";
        b.setAttribute("aria-pressed", String(n === at));
        b.addEventListener("click", () => {
          at = n;
          draw();
          thumbs.querySelectorAll<HTMLElement>(".show-thumb")[n]?.focus();
        });
        return b;
      }),
    );
  };
  draw0 = draw;
  const redraw = () => {
    const ask = questionCard(project!, deckOf(project!), redraw);
    main.replaceChildren(title, ...exampleLine(project!), ...(ask ? [ask] : []), about, peopleBox, deckBox);
    drawAbout(p, redraw);
    drawPeople(p);
    draw();
  };
  const about = h("section", "show-about");
  about.setAttribute("aria-labelledby", "show-about-title");
  aboutBox = about;
  redraw();
}

// ---- The people on the project (project members): the owner and admins add and take off -----

let people: ProjectPeople | null = null;
const peopleBox = h("section", "show-about show-people");
peopleBox.setAttribute("aria-labelledby", "show-people-title");

function drawPeople(p: Project, said = ""): void {
  const title = h("h2", "show-about__title", ["People"]);
  title.id = "show-people-title";
  if (!people) {
    peopleBox.replaceChildren(title, h("p", "t15 show-about__status", ["The people on it couldn't be loaded. Reload the page to try again."]));
    return;
  }
  const w = peopleWords(people, p.name);
  const status = h("p", "t15 show-about__status", [said]);
  status.setAttribute("role", "status");
  const parts: Node[] = [title, h("p", "t15 show-people__lead", [w.lead]), status];
  if (w.empty) parts.push(h("p", "t15 show-people__lead", [w.empty]));
  else
    parts.push(
      h(
        "ul",
        "show-about__lines show-people__list",
        people.people.map((m) => {
          const row: Node[] = [Object.assign(h("span", "show-people__mark", [initialsOf(m.name)]), { ariaHidden: "true" }), h("span", "show-people__who", [h("span", "show-about__label", [m.name]), h("span", "show-about__note", [personRoleWord(m.role)])])];
          if (people!.canEdit) {
            const off = button({ label: "Take off", variant: "quiet" }) as HTMLButtonElement;
            off.setAttribute("aria-label", `Take off ${m.name}`);
            off.addEventListener("click", () => void changePeople(p, "DELETE", m.id, `${m.name} is off ${p.name}.`));
            row.push(off);
          }
          return h("li", "show-people__row", row);
        }),
      ),
    );
  if (w.pick) {
    const foot: Node[] = [];
    if (people.team.length) {
      const pick = h("select", "show-people__pick");
      pick.id = "show-people-pick";
      const label = h("label", "show-people__picklabel", [w.pick]);
      label.htmlFor = pick.id;
      for (const m of people.team) {
        const o = h("option", "", [`${m.name} · ${personRoleWord(m.role)}`]);
        o.value = m.id;
        pick.append(o);
      }
      const add = button({ label: "Add", variant: "quiet" }) as HTMLButtonElement;
      add.addEventListener("click", () => {
        const m = people?.team.find((x) => x.id === pick.value);
        if (m) void changePeople(p, "PUT", m.id, `${m.name} is on ${p.name}.`);
      });
      foot.push(h("div", "show-people__add", [label, pick, add]));
    } else foot.push(h("p", "show-about__by", [w.pick]));
    parts.push(h("div", "show-about__foot", foot));
  }
  peopleBox.replaceChildren(...parts);
}

async function changePeople(p: Project, method: "PUT" | "DELETE", memberId: string, done: string): Promise<void> {
  const r = await request(`/api/projects/${encodeURIComponent(p.id)}/people/${encodeURIComponent(memberId)}`, { method });
  if (r.status === 200 && isProjectPeople(r.body)) {
    people = r.body;
    drawPeople(p, done);
    return;
  }
  drawPeople(p, (r.body as { message?: string } | null)?.message ?? errorText(r.status, r.body));
}

// ---- The description: the Tech Lead's words in a fixed template, with Weemuu's own links -----

let aboutBox: HTMLElement | null = null;
let polls = 0;
let pollTimer: number | undefined;
const WRITE_ERRORS: Record<string, string> = {
  busy: "It's being written already.",
  no_lead: "A Tech Lead writes it; hire one on Team.",
  chats_off: "Claude isn't ready on this server, so it can't be written now.",
};

/** A link when Weemuu has one, else the words; links open in a new tab, they leave Weemuu. */
function linkOr(text: string, href: string | null, cls: string): HTMLElement {
  if (!href) return h("span", cls, [text]);
  const a = h("a", cls, [text]);
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}

function sectionView(s: DescSection): HTMLElement {
  const body: Node[] = [];
  if (s.steps) body.push(h("ol", "show-about__steps", s.text.map((t) => h("li", "", [t]))));
  else body.push(...s.text.map((t) => h("p", "show-about__text", [t])));
  if (s.lines.length)
    body.push(
      h(
        "ul",
        "show-about__lines",
        s.lines.map((l) => {
          const parts: Node[] = [linkOr(l.label, l.href, "show-about__label")];
          if (l.note) parts.push(h("span", "show-about__note", [l.note]));
          if (l.extra) parts.push(linkOr(l.extra.text, l.extra.href, l.extra.href ? "show-about__extra" : "show-about__note"));
          if (l.list.length) parts.push(h("ul", "show-about__tables mono", l.list.map((t) => h("li", "", [t]))));
          return h("li", "", parts);
        }),
      ),
    );
  return h("div", "show-about__row", [h("h3", "show-about__head", [s.heading]), h("div", "show-about__body", body)]);
}

function drawAbout(p: Project, redraw: () => void): void {
  const box = aboutBox;
  if (!box) return;
  const title = h("h2", "show-about__title", [`About ${p.name}`]);
  title.id = "show-about-title";
  const s = described;
  if (!s) {
    box.replaceChildren(title, h("p", "t15 show-about__status", ["The description couldn't be loaded. Reload the page to try again."]));
    return;
  }
  const st = descriptionStatus(s);
  const said = h("p", "t15 show-about__status", st.text ? [st.text] : []);
  said.setAttribute("role", "status");
  const parts: Node[] = [title, said];
  if (s.description) parts.push(h("div", "show-about__grid", descriptionSections(s.description).map(sectionView)));
  const foot: Node[] = [];
  if (s.description) foot.push(h("p", "show-about__by", [bylineText(s.description)]));
  if (st.button) {
    const write = button({ label: st.button, variant: "quiet" }) as HTMLButtonElement;
    write.addEventListener("click", async () => {
      write.disabled = true;
      const r = await call("POST", `/api/projects/${encodeURIComponent(p.id)}/description`, {});
      if (r.status === 202 && isDescriptionState(r.body)) {
        described = r.body;
        polls = 0;
        drawAbout(p, redraw);
        box.querySelector<HTMLElement>(".show-about__status")?.focus();
        schedulePoll(p, redraw);
        return;
      }
      write.disabled = false;
      const body = r.body as { error?: string; message?: string } | null;
      said.textContent = body?.message ?? WRITE_ERRORS[body?.error ?? ""] ?? errorText(r.status, r.body);
      said.setAttribute("role", "alert");
    });
    foot.push(write);
  }
  if (foot.length) parts.push(h("div", "show-about__foot", foot));
  box.replaceChildren(...parts);
  said.tabIndex = -1;
}

/** While it's being written: look again every few seconds, for a few minutes at most. */
function schedulePoll(p: Project, redraw: () => void): void {
  window.clearTimeout(pollTimer);
  if (!described?.writing || polls > 60) return;
  pollTimer = window.setTimeout(async () => {
    polls++;
    const r = await call("GET", `/api/projects/${encodeURIComponent(p.id)}/description`);
    if (r.status === 200 && isDescriptionState(r.body)) {
      const had = described?.description?.writtenAt;
      described = r.body;
      // A new description can fill slide 1 and answer the question: redraw the page then.
      if (!described.writing && described.description?.writtenAt !== had) {
        redraw();
        toast("The description is written");
      } else drawAbout(p, redraw);
    }
    schedulePoll(p, redraw);
  }, 3000);
}

async function load(): Promise<void> {
  const r = await call("GET", `/api/projects/${encodeURIComponent(projectId)}/show`);
  if (r.status === 401) {
    main.replaceChildren(h("p", "setup__alert", ["You're signed out."]), button({ label: "Sign in", href: signInHref(location) }));
    return;
  }
  const b = r.status === 200 ? (r.body as { project?: unknown; status?: unknown; description?: unknown } | null) : null;
  if (!b || !isProjectDetail(b.project)) {
    main.replaceChildren(h("h1", "t28", ["Show"]), h("p", "t15", [r.status === 404 || r.status === 200 ? "There's no such project." : errorText(r.status, r.body)]), button({ label: "All projects", variant: "quiet", href: "/" }));
    return;
  }
  const p = shownProject(b.project);
  project = p;
  status = isProjectStatus(b.status) ? b.status : null;
  described = isDescriptionState(b.description) ? b.description : null;
  const pr = await call("GET", `/api/projects/${encodeURIComponent(p.id)}/people`);
  people = pr.status === 200 && isProjectPeople(pr.body) ? pr.body : null;
  render(p);
  if (described?.writing) schedulePoll(p, () => render(p));
}

void load();

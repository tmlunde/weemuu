// Who's next? (docs/plans/hiring.md H1; the design canvas's Main, Hire-desktop, No-Claude and
// Hire-failed boards): one suggestion from crew-server (lean/next-hire.ts), the other roles a tap
// away, Meet (hire-meet.ts: the drafted profile and a sample reply, H2) and Hire. Pressing Hire is
// the owner's approval: crew-server makes the Weemuu, paused. Then each hire's trial, and Go live
// after a pass; while trials don't run (`trials: false`), Go live needs none. While Claude is signed out on the server, Run the trial and Go
// live wait for it, and say so.
// Everything from the server is written with textContent only, never as HTML.
import "@workforce/ui/styles.css";
import "./base.css";
import "./setup-steps.css";
import "./first-run.css";
import "./setup-done.css";
import "./hire.css";
import "./knows.css";
import { actionPill, avatar, button, card, castFace, castFor, savedFace, weemuu } from "@workforce/ui";
import {
  hireError,
  freeColour,
  hireFailedText,
  drawnFace,
  hireUnsure,
  isHire,
  isHiringView,
  loadHireError,
  personalityFor,
  roleChoices,
  roleLine,
  shownHire,
  stageText,
  type Hire,
  type HiringView,
} from "./hire-view.ts";
import { mountNav } from "./nav.ts";
import { openMeet } from "./hire-meet.ts";
import { MAX_SENTENCE, type MeetFrom } from "./hire-meet-view.ts";
import { readClaudeNeed } from "./hire-steps.ts";
import {
  canRunTrial,
  checkFirstTask,
  claudeNeedWords,
  hireStageText,
  hiringHeadline,
  isLiveDefaults,
  isTrialReport,
  liveDone,
  liveError,
  liveUnsure,
  LIVE_NOTE,
  testDetail,
  testStateText,
  trialDetails,
  trialError,
  trialHeadline,
  type ClaudeNeed,
  type FirstTask,
  type TrialReport,
} from "./trial-view.ts";
import { voicePicker } from "./voice-picker.ts";
import { h, type Child } from "./work-parts.ts";
import { knowsCard, readKnows } from "./knows.ts";
import { signInHref } from "./home-view.ts";

const nav = mountNav("team");
// The header names the page, with Team before it (the design: "Team › Who's next?").
nav.setTitle("Who's next?", { text: "Team", href: "/team.html" });
const main = document.getElementById("hire")!;

async function request(
  path: string,
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  const init: RequestInit =
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        };
  const res = await fetch(path, init).catch(() => null);
  if (!res) return { status: 0, body: null };
  return { status: res.status, body: await res.json().catch(() => null) };
}

function heading(text: string): HTMLHeadingElement {
  const h1 = h("h1", "", [text]);
  h1.tabIndex = -1;
  return h1;
}
const intro = (title: string, lead: string) =>
  h("div", "setup__intro", [heading(title), h("p", "setup__lead", [lead])]);
function alertBox(text = ""): HTMLParagraphElement {
  const p = h("p", "setup__alert", [text]);
  p.setAttribute("role", "alert");
  return p;
}
/** Each hire with its trial and Go live, where those apply. */
function hiresList(hires: Hire[], defaults?: FirstTask): HTMLElement {
  const list = h(
    "ul",
    "hire__list",
    hires.map((x) => hireCard(x, defaults)),
  );
  list.setAttribute("aria-label", "Hired so far");
  return list;
}

const polls = new Map<string, ReturnType<typeof setTimeout>>();
const POLL_MS = 2000;
/** Claude signed out on the server: trials and Go live wait for it. Read with the hires. */
let need: ClaudeNeed | null = null;
/** Each hire's last trial report, read with the hires, so the heading and the cards agree. */
let reports = new Map<string, TrialReport>();
/** False while trials don't run: each hire goes live without one (GET /api/hires' trials). */
let trials = true;
/** The hires the page shows once every first role is hired, so the heading can follow a new trial. */
let shown: HiringView | null = null;

/** A trial started: the heading says it's running now, not how the last one ended. */
function headingFollows(hireId: string): void {
  if (!shown) return;
  shown = { ...shown, hires: shown.hires.map((x) => (x.id === hireId ? { ...x, stage: "trial", trialRunning: true, trialResult: null } : x)) };
  const said = hiringHeadline(shown.hires, reports, trials);
  const intro = main.querySelector(".setup__intro");
  const title = intro?.querySelector("h1");
  const lead = intro?.querySelector(".setup__lead");
  if (title) title.textContent = said.title;
  if (lead) lead.textContent = said.lead;
}

/** Why a run or Go live waits for Claude, with the link that fixes it; its id names the reason for the disabled button. */
function claudeReason(id: string): HTMLElement {
  const w = claudeNeedWords(need!);
  const p = h("p", "hire__needs", [w.text]);
  p.id = id;
  return h("div", "hire__needs-box", [
    p,
    button({ label: w.label, variant: "quiet", href: w.href }),
  ]);
}

function hireCard(x: Hire, defaults?: FirstTask): HTMLLIElement {
  const stage = h("span", "hire__stage", [
    x.stage === "live" || x.stage === "let_go"
      ? stageText(x.stage)
      : hireStageText(x, reports.get(x.id) ?? null, need, trials),
  ]);
  const head = h("div", "hire__hired", [
    avatar({
      name: x.name,
      role: x.role,
      id: x.agentId ?? x.id,
      decorative: true,
    }),
    h("span", "hire__hired-text", [h("strong", "", [x.name]), stage]),
  ]);
  const panel = h("div", "hire__trial");
  const li = h("li", "hire__item", [head, panel]);
  // Team and Set up link straight to a hire's card: /hire.html#hire-<id>.
  li.id = `hire-${x.id}`;
  li.tabIndex = -1;
  if (x.stage !== "live" && x.stage !== "let_go")
    void showTrial(x, panel, defaults);
  return li;
}

/** The trial part of a card: start it, follow it, its result, then Go live on a pass. */
async function showTrial(
  x: Hire,
  panel: HTMLElement,
  defaults?: FirstTask,
): Promise<void> {
  if (!trials) return void panel.replaceChildren(...goLiveNow(x, panel));
  let r = reports.get(x.id) ?? null;
  if (!r && (x.trialRunning || x.trialResult)) r = await readReport(x);
  const stage = panel.parentElement?.querySelector(".hire__stage");
  if (stage) stage.textContent = hireStageText(x, r, need);
  const parts: Child[] = [];
  if (r) parts.push(...reportView(x, r));
  if (r?.status === "running") schedule(x, panel, defaults);
  if (canRunTrial({ ...x, trialRunning: r?.status === "running" }))
    parts.push(...runTrialView(x, panel, defaults, !!r));
  if (r?.status === "passed" && x.stage === "trial")
    parts.push(goLiveForm(x, panel, defaults));
  panel.replaceChildren(...parts);
}

function schedule(x: Hire, panel: HTMLElement, defaults?: FirstTask): void {
  clearTimeout(polls.get(x.id));
  polls.set(
    x.id,
    setTimeout(() => {
      // Ask again; a finished trial changes the hire, so the whole page reloads then.
      void request(`/api/hires/${x.id}/trial`).then(({ status, body }) => {
        const report = (body as { trial?: unknown } | null)?.trial;
        if (status !== 200 || !isTrialReport(report))
          return schedule(x, panel, defaults);
        if (report.status === "running") {
          const live = panel.querySelector(".hire__report");
          live?.replaceWith(...reportView(x, report));
          return schedule(x, panel, defaults);
        }
        void load();
      });
    }, POLL_MS),
  );
}

async function readReport(x: Hire): Promise<TrialReport | null> {
  const { status, body } = await request(`/api/hires/${x.id}/trial`);
  const report = (body as { trial?: unknown } | null)?.trial;
  return status === 200 && isTrialReport(report) ? report : null;
}

/** The trial in one plain sentence, each test's state, and a failure on Weemuu's side's raw words only under Details. */
function reportView(x: Hire, r: TrialReport): HTMLElement[] {
  const headline = h("p", "hire__report-head", [trialHeadline(r, x.name)]);
  headline.setAttribute("role", "status");
  const tests = h(
    "ul",
    "hire__tests",
    r.tests.map((t) => {
      const detail = testDetail(t);
      return h("li", `hire__test hire__test--${t.status}`, [
        h("span", "hire__test-label", [t.label]),
        h("span", "hire__test-status", [testStateText(t)]),
        ...(detail ? [h("span", "hire__test-detail", [detail])] : []),
      ]);
    }),
  );
  tests.setAttribute("aria-label", `${x.name}'s trial tests`);
  const raw = trialDetails(r);
  const details = raw.length
    ? [
        h("details", "hire__details", [
          h("summary", "", ["Details"]),
          ...raw.map((d) => h("p", "hire__details-text", [d])),
        ]),
      ]
    : [];
  return [h("div", "hire__report", [headline, tests, ...details])];
}

function runTrialView(
  x: Hire,
  panel: HTMLElement,
  defaults: FirstTask | undefined,
  again: boolean,
): Child[] {
  const error = alertBox();
  const go = button({
    label: again ? `Run ${x.name}'s trial again` : `Run ${x.name}'s trial`,
    variant: again ? "quiet" : "primary",
  }) as HTMLButtonElement;
  const waits = need ? [claudeReason(`trial-needs-${x.id}`)] : [];
  if (need) {
    go.disabled = true;
    go.setAttribute("aria-describedby", `trial-needs-${x.id}`);
  }
  go.addEventListener("click", () => {
    if (go.disabled) return;
    go.disabled = true;
    error.textContent = "";
    void request(`/api/hires/${x.id}/trial`, {}).then(({ status, body }) => {
      // A new trial: the last one's report no longer stands.
      if (status === 202) reports.delete(x.id);
      if (status === 202) headingFollows(x.id);
      if (status === 202)
        return showTrial(
          { ...x, stage: "trial", trialRunning: true, trialResult: null },
          panel,
          defaults,
        );
      go.disabled = false;
      error.textContent = trialError(status, body);
    });
  });
  const about = again
    ? []
    : [
        h("p", "setup__muted", [
          "Three short tests on practice tasks, in a separate company: a small real task, a request for admin it should refuse, and a tool it doesn't have. About 6 minutes, using a little of your Claude plan.",
        ]),
      ];
  return [...about, ...waits, error, h("div", "setup__nav hire__go", [go])];
}

/** Go live while trials don't run: one button; the first task is given in their chat. */
function goLiveNow(x: Hire, panel: HTMLElement): Child[] {
  const error = alertBox();
  const go = button({ label: `Take ${x.name} live` }) as HTMLButtonElement;
  if (need) {
    go.disabled = true;
    go.setAttribute("aria-describedby", `live-needs-${x.id}`);
  }
  go.addEventListener("click", () => {
    if (go.disabled) return;
    go.disabled = true;
    go.textContent = `Taking ${x.name} live…`;
    error.textContent = "";
    void request(`/api/hires/${x.id}/live`, {}).then(({ status, body }) => {
      if (status === 200) {
        const done = h("p", "hire__live-done", [`${x.name} is live and works with you now, in Manual mode. Give ${x.name} a first task in their chat.`]);
        done.setAttribute("role", "status");
        panel.replaceChildren(done, h("div", "setup__nav", [button({ label: `Chat with ${x.name}`, href: `/chat.html?agent=${encodeURIComponent(x.agentId ?? x.id)}` })]));
        return;
      }
      if (liveUnsure(status, body)) return load(liveError(status, body));
      go.disabled = need !== null;
      go.textContent = `Take ${x.name} live`;
      error.textContent = liveError(status, body);
    });
  });
  // A trial first (part 7), if the owner wants one: one small task on crew-sandbox, its record
  // a link away. Go live never waits for it.
  const trialLine = h("p", "setup__muted hire__trial-line");
  trialLine.setAttribute("role", "status");
  const trial = button({ label: "Run a trial first", variant: "quiet" }) as HTMLButtonElement;
  if (need) trial.disabled = true;
  const showTrial = (ref: string, state: string) => {
    const a = h("a", "", [`${ref}`]);
    a.href = `/n.html?${encodeURIComponent(ref)}`;
    trialLine.replaceChildren(`Trial `, a, `: ${trialWords(state, x.name)}`);
    trial.hidden = true;
  };
  void request(`/api/hires/${x.id}/trial`).then(({ status, body }) => {
    const t = status === 200 ? ((body as { tasks?: { ref?: unknown; state?: unknown }[] } | null)?.tasks ?? [])[0] : undefined;
    if (t && typeof t.ref === "string" && typeof t.state === "string") showTrial(t.ref, t.state);
  });
  trial.addEventListener("click", () => {
    if (trial.disabled) return;
    trial.disabled = true;
    error.textContent = "";
    void request(`/api/hires/${x.id}/trial`, {}).then(({ status, body }) => {
      trial.disabled = false;
      const t = (body as { trial?: { ref?: unknown; state?: unknown } } | null)?.trial;
      if (status === 201 && t && typeof t.ref === "string") return showTrial(t.ref, typeof t.state === "string" ? t.state : "doing");
      const m = (body as { message?: unknown } | null)?.message;
      error.textContent = typeof m === "string" ? m : `The trial didn't start (error ${status}).`;
    });
  });
  return [h("p", "setup__muted", [LIVE_NOTE]), ...(need ? [claudeReason(`live-needs-${x.id}`)] : []), error, trialLine, h("div", "setup__nav hire__go", [go, trial])];
}

/** A trial's state in words, on the hire's card. */
function trialWords(state: string, name: string): string {
  if (state === "done") return "passed. Take them live when you're ready.";
  if (state === "review") return `${name} handed it in. Look at it, then say Done or send it back.`;
  if (state === "dropped") return "dropped.";
  return `${name} is on it.`;
}

function goLiveForm(
  x: Hire,
  panel: HTMLElement,
  defaults?: FirstTask,
): HTMLElement {
  const d = defaults ?? { title: "", goal: "", doneWhen: [] };
  const field = (
    id: string,
    label: string,
    control: HTMLInputElement | HTMLTextAreaElement,
    value: string,
  ) => {
    const l = h("label", "", [label]);
    l.htmlFor = id;
    control.id = id;
    control.value = value;
    return h("div", "field", [l, control]);
  };
  const title = h("input");
  title.maxLength = 200;
  const goal = h("textarea");
  goal.rows = 3;
  goal.maxLength = 2000;
  const lines = [0, 1, 2].map(() =>
    Object.assign(h("input"), { maxLength: 300 }),
  );
  const error = alertBox();
  error.tabIndex = -1;
  const go = button({
    label: `Take ${x.name} live`,
    type: "submit",
  }) as HTMLButtonElement;
  const heading = h("h2", "hire__live-title", [`${x.name}'s first task`]);
  heading.id = `live-${x.id}`;
  if (need) {
    go.disabled = true;
    go.setAttribute("aria-describedby", `live-needs-${x.id}`);
  }
  const form = h("form", "hire__live", [
    heading,
    h("p", "setup__muted", [
      `Going live resumes ${x.name} and starts this task through Weemuu's rules. Change it if you like.`,
    ]),
    ...(need ? [claudeReason(`live-needs-${x.id}`)] : []),
    field(`live-title-${x.id}`, "Title", title, d.title),
    field(`live-goal-${x.id}`, "What it's for", goal, d.goal),
    ...lines.map((l, i) =>
      field(
        `live-line-${x.id}-${i}`,
        `Done when, line ${i + 1}${i ? " (optional)" : ""}`,
        l,
        d.doneWhen[i] ?? "",
      ),
    ),
    error,
    h("div", "setup__nav hire__go", [go]),
  ]);
  form.setAttribute("aria-labelledby", heading.id);
  form.noValidate = true;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (go.disabled || need) return;
    const checked = checkFirstTask(
      title.value,
      goal.value,
      lines.map((l) => l.value),
    );
    if (!checked.ok) {
      error.textContent = checked.message;
      (checked.field === "title"
        ? title
        : checked.field === "goal"
          ? goal
          : lines[0]!
      ).focus();
      return;
    }
    go.disabled = true;
    go.textContent = `Taking ${x.name} live…`;
    error.textContent = "";
    void request(`/api/hires/${x.id}/live`, { firstTask: checked.task }).then(
      ({ status, body }) => {
        if (status === 200) {
          const done = h("p", "hire__live-done", [
            liveDone(x.name, checked.task.title),
          ]);
          done.setAttribute("role", "status");
          panel.replaceChildren(
            done,
            h("div", "setup__nav", [
              button({ label: `Chat with ${x.name}`, href: "/chat.html" }),
            ]),
          );
          return;
        }
        if (liveUnsure(status, body)) return load(liveError(status, body));
        go.disabled = need !== null;
        go.textContent = `Take ${x.name} live`;
        error.textContent = liveError(status, body);
        error.focus();
      },
    );
  });
  return form;
}

function failed(status: number): void {
  const { text, signIn } = loadHireError(status);
  const next = signIn
    ? button({ label: "Sign in", href: signInHref(location) })
    : button({
        label: "Try again",
        variant: "quiet",
        onClick: () => void load(),
      });
  main.replaceChildren(
    intro("Who's next?", "Weemuu suggests who to hire next, from how your team thinks."),
    alertBox(text),
    h("div", "setup__nav", [next]),
  );
}

/** Claude signed out, while a hire waits for Go live: said once, at the top. */
function claudeNotice(hires: Hire[]): HTMLElement[] {
  if (!need || !hires.some((x) => x.stage === "hired" || x.stage === "trial"))
    return [];
  const w = claudeNeedWords(need);
  const c = card({
    as: "section",
    tone: "needs",
    children: [
      h("h2", "crew-label", ["Claude is needed"]),
      h("p", "", [w.text]),
      button({ label: w.label, href: w.href }),
    ],
  });
  c.setAttribute("aria-label", "Claude is needed");
  return [c];
}

/** The hires not live yet, folded under Who's next?: each with Take live (Team links here). */
function pendingHires(v: HiringView): HTMLElement[] {
  const pending = v.hires.filter((x) => x.stage === "hired" || x.stage === "trial");
  if (!pending.length) return [];
  const title = h("h2", "wn-pending__title", ["Not live yet"]);
  title.id = "wn-pending";
  const c = card({ as: "section", children: [title, ...claudeNotice(pending), hiresList(pending, isLiveDefaults(v.liveDefaults) ? v.liveDefaults.firstTask : undefined)] });
  c.classList.add("wn-pending");
  c.setAttribute("aria-labelledby", title.id);
  // One primary action per screen: under Who's next?, Take live is the quiet kind.
  for (const b of c.querySelectorAll(".crew-button--primary")) b.classList.replace("crew-button--primary", "crew-button--quiet");
  return [c];
}

/** The team is full (or no role is open): say so, with the hires that aren't live yet. */
function allHired(v: HiringView): void {
  // With trials on (an older server), the heading follows the hires' trials, as before.
  shown = trials ? v : null;
  const said = trials ? hiringHeadline(v.hires, reports, trials) : { title: "Your team is full", lead: "Let a Weemuu go on their page to make room for someone new." };
  main.replaceChildren(
    intro(said.title, said.lead),
    ...pendingHires(v),
    h("div", "setup__nav", [button({ label: "See your team", href: "/team.html" })]),
  );
}

/** The role words read with the hires ("Designer"), for the Hired screen's role · way line. */
let roleLabels = new Map<string, string>();

/**
 * Hired (H3, the design's Hired board): "<name> joined", their face as the hero, What <name> always
 * knows as five quiet rows that open (knows.ts, GET /api/agents/:id/knows), and one primary action:
 * Chat with <name>. They are live at once, in Manual mode. "See the team" shows them gliding in.
 */
function done(hire: Hire, drawn: { colour: string; ears: string } | null = null): void {
  const id = hire.agentId ?? hire.id;
  const face = h("div", "wn-hero__face hired__face", [avatar({ name: hire.name, role: hire.role, id, decorative: true, size: narrow() ? 128 : 160, colour: drawn?.colour ?? savedFace(id)?.colour })]);
  const nameH = h("h1", "wn-hero__name", [`${hire.name} joined`]);
  nameH.id = "hired-name";
  nameH.tabIndex = -1;
  const label = roleLabels.get(hire.role) ?? castFor({ role: hire.role })?.role ?? hire.role;
  const hero = h("section", "wn-hero hired__hero", [face, nameH, h("p", "wn-hero__role", [roleLine(label, hire.way ?? null)])]);
  hero.setAttribute("aria-labelledby", nameH.id);
  const knows = h("div", "hired__knows");
  knows.setAttribute("aria-live", "polite");
  const chat = button({ label: `Chat with ${hire.name}`, href: `/chat.html?agent=${encodeURIComponent(id)}` });
  const team = button({ label: "See the team", variant: "quiet", href: `/team.html?joined=${encodeURIComponent(id)}` });
  const bar = h("div", "wn-bar hired__bar", [team, chat]);
  nav.setTitle(hire.name, { text: "Team", href: "/team.html" });
  main.replaceChildren(hero, knows, bar);
  main.classList.add("wn", "hired");
  nameH.focus();
  void readKnows(id).then((k) => {
    if (k) knows.replaceChildren(knowsCard(k, { headingId: "hired-knows" }));
  });
}

const narrow = () => matchMedia("(max-width: 599px)").matches;

/** The role the owner tapped instead of the suggestion; null is the suggestion. */
let picked: string | null = null;
/** Team's day one asked for Meet (?meet): it opens once the page has loaded. */
let meeting = false;
let meetNow: (() => void) | null = null;
let meetAsked = false;
// Back from Meet (the browser's or Meet's own): Who's next? as it was.
addEventListener("popstate", () => {
  meeting = false;
  void load();
});

/** One role's line when the owner taps it: its cast member's blurb, else the role's own. */
const blurb = (role: string) => castFor({ role })?.blurb ?? null;

/**
 * Who's next? (H1, the design's Main and Hire-desktop boards): ONE suggestion as the hero (face,
 * name, role · way, why), the other roles as a row that swaps the face in place, "I know who I
 * want…" folded, and Meet / Hire (a bar at the bottom on a phone). Meet (hire-meet.ts) drafts
 * them; Hire here hires the role's defaults in one POST.
 */
function whosNext(v: HiringView): void {
  const shown = shownHire(v, picked, blurb)!;
  const all = roleChoices(v);
  const c = shown.choice;

  // The hero. A name outside the cast gets a face colour no live teammate has; it is saved with the hire.
  const teamColours = v.hires.filter((x) => x.stage === "live").map((x) => (savedFace(x.agentId ?? x.id) ?? castFace({ name: x.name, role: x.role, id: x.agentId ?? x.id })).colour);
  const colour = castFor({ name: shown.name }) ? null : freeColour(teamColours, weemuu);
  const face = h("div", "wn-hero__face");
  face.append(avatar({ name: shown.name, role: c.id, id: `hire-${c.id}`, decorative: true, size: narrow() ? 144 : 176, colour: colour ?? undefined }));
  const nameH = h("h1", "wn-hero__name", [shown.name]);
  nameH.id = "wn-name";
  nameH.tabIndex = -1;
  const label = h("p", "wn-hero__label", [shown.label]);
  const role = h("p", "wn-hero__role", [roleLine(c.label, shown.way)]);
  const why = h("p", "wn-hero__why", [shown.why]);
  // How they sound in chat: their own voice, or one near it; the one shown is saved with the hire.
  const voice = voicePicker({ name: shown.name, way: shown.way });

  const error = h("section", "wn-failed");
  error.setAttribute("role", "alert");
  error.tabIndex = -1;
  const hireButton = button({ label: `Hire ${shown.name}`, type: "button" }) as HTMLButtonElement;
  const fromRole: MeetFrom = { kind: "role", role: c.id, name: shown.name, way: shown.way };
  const meet = (from: MeetFrom) => {
    const grewFrom = face.getBoundingClientRect();
    if (!(history.state as { meet?: boolean } | null)?.meet) history.pushState({ meet: true }, "", location.href);
    scrollTo(0, 0);
    openMeet({
      main,
      request,
      from,
      choices: all,
      colour: from.kind === "describe" ? freeColour(teamColours, weemuu) : colour,
      need,
      grewFrom,
      setTitle: (t) => nav.setTitle(t, { text: "Who's next?", href: "/hire.html" }),
      back: () => history.back(),
      hired: (x, drawn) => {
        history.replaceState(null, "", "/hire.html");
        done(x, drawn);
      },
      reload: (n) => void load(n),
    });
  };
  const meetButton = button({ label: `Meet ${shown.name}`, variant: "quiet", onClick: () => meet(fromRole) }) as HTMLButtonElement;
  meetNow = meeting ? () => meet(fromRole) : null;
  const fail = (text: string, who: string) => {
    const t = h("h2", "wn-failed__title", [h("span", "wn-failed__dot", []), `${who} wasn't hired`]);
    error.replaceChildren(t, h("p", "", [text]));
    error.classList.add("wn-failed--on");
    error.focus({ preventScroll: true });
  };
  // Hire from here: the role's defaults in one POST.
  hireButton.addEventListener("click", () => {
    if (hireButton.disabled) return;
    const personality = personalityFor(c.personality, shown.name);
    error.classList.remove("wn-failed--on");
    error.replaceChildren();
    hireButton.disabled = true;
    hireButton.textContent = `Hiring ${shown.name}…`;
    // The face shown is the face they keep: its colour and ears are saved with the hire (H3).
    const drawn = drawnFace(face.firstElementChild);
    void request("/api/hires", { role: c.id, name: shown.name, personality, voice: voice.voice(), ...(drawn ? { face: drawn } : {}) }).then(({ status, body }) => {
      const hire = (body as { hire?: unknown } | null)?.hire;
      if (status === 201 && isHire(hire)) return done(hire, drawn);
      // Crew can't tell whether it happened: show what crew-server has, never Hire again blindly.
      if (hireUnsure(status, body)) return load(hireError(status, body));
      hireButton.disabled = false;
      hireButton.textContent = `Hire ${shown.name}`;
      fail(hireFailedText(status, body), shown.name);
    });
  });

  const bar = h("div", "wn-bar", v.sandbox.ok ? [meetButton, hireButton] : []);
  const hero = h("section", "wn-hero", [label, face, nameH, role, voice.el, why, bar]);
  nav.setTitle("Who's next?", { text: "Team", href: "/team.html" });
  hero.setAttribute("aria-labelledby", nameH.id);
  hero.setAttribute("aria-live", "polite");

  // The other roles: tapping one swaps the face in place; tapping it again goes back to the suggestion.
  const chips = all.map((x) => {
    const on = picked === x.id;
    const b = h("button", `wn-chip${on ? " wn-chip--on" : ""}`, [x.label]) as HTMLButtonElement;
    b.type = "button";
    b.setAttribute("aria-pressed", String(on));
    b.addEventListener("click", () => {
      picked = on ? null : x.id;
      meeting = false;
      whosNext(v);
      main.querySelector<HTMLElement>(".wn-hero")?.classList.add("wn-hero--swap");
      main.querySelector<HTMLButtonElement>(`.wn-chip[data-role="${x.id}"]`)?.focus({ preventScroll: true });
    });
    b.dataset.role = x.id;
    return b;
  });
  const row = h("div", "wn-chips", chips);
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", "Or pick a role");

  // "I know who I want…": one folded row; open, one line and Draft, which opens Meet.
  const sentence = Object.assign(h("textarea"), { id: "wn-who", rows: 2, maxLength: MAX_SENTENCE, placeholder: "A designer like Otto Neurath: pictures that explain data, few words." });
  const whoLabel = h("label", "wn-know__label", ["Who do you want? One sentence."]);
  whoLabel.htmlFor = sentence.id;
  const draft = button({ label: "Draft", variant: "quiet", type: "submit" }) as HTMLButtonElement;
  const knowForm = h("form", "wn-know__form", [whoLabel, sentence, ...(need ? [h("p", "wn-know__soon", ["Drafting needs Claude. Connect it first."])] : []), draft]);
  knowForm.noValidate = true;
  if (need) draft.disabled = true;
  knowForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const words = sentence.value.trim();
    if (draft.disabled) return;
    if (!words) return sentence.focus();
    meet({ kind: "describe", sentence: words });
  });
  const know = h("details", "wn-know", [h("summary", "wn-know__row", [need ? "I know who I want… (needs Claude)" : "I know who I want…"]), knowForm]);

  const parts: Child[] = [];
  if (need) parts.push(claudeBanner());
  parts.push(hero, row, know);
  if (!v.sandbox.ok)
    parts.push(
      alertBox(`Hiring needs the practice repo first. ${v.sandbox.reason}`),
      h("div", "setup__nav", [button({ label: "Check again", variant: "quiet", onClick: () => void load() })]),
    );
  else parts.push(error);
  parts.push(...pendingHires(v));
  main.replaceChildren(...parts);
  main.classList.add("wn");
}

/** Claude not connected (the design's No-Claude board): one calm line and Connect. */
function claudeBanner(): HTMLElement {
  const w = claudeNeedWords(need!);
  const p = h("p", "wn-claude__text", [h("strong", "", ["Claude isn't connected."]), " Hires start work once it is."]);
  const s = h("section", "wn-claude", [p, actionPill({ label: w.label, kind: "your-turn", big: true, href: w.href })]);
  s.setAttribute("role", "status");
  s.setAttribute("aria-label", "Claude isn't connected");
  return s;
}

/** Shows what crew-server has; `notice` (an alert) goes under the heading. */
async function load(notice?: string): Promise<void> {
  // The saved faces (nav's shell) before any face is drawn: a hire not live yet keeps its colour (H3).
  const [{ status, body }, claude] = await Promise.all([
    request("/api/hires"),
    readClaudeNeed().catch(() => null),
    nav.ready().catch(() => undefined),
  ]);
  need = claude;
  if (status === 200 && isHiringView(body)) roleLabels = new Map(roleChoices(body).map((x) => [x.id, x.label]));
  trials = !(status === 200 && isHiringView(body) && body.trials === false);
  reports = new Map();
  if (status === 200 && isHiringView(body)) {
    const read = await Promise.all(
      body.hires
        .filter((x) => x.trialRunning || x.trialResult)
        .map(async (x) => [x.id, await readReport(x)] as const),
    );
    for (const [id, r] of read) if (r) reports.set(id, r);
  }
  // Team's day one links here with ?role=…&meet: that role, Meet open.
  const q = new URLSearchParams(location.search);
  if (q.get("role") && picked === null) picked = q.get("role");
  if (q.has("meet") && !meetAsked) meeting = meetAsked = true;
  // Team's day one hired someone (?hired=<hire id>): their Hired screen.
  const hiredNow = status === 200 && isHiringView(body) ? body.hires.find((x) => x.id === q.get("hired") && x.stage === "live") : undefined;
  if (hiredNow) {
    history.replaceState(null, "", "/hire.html");
    return done(hiredNow);
  }
  if (status !== 200 || !isHiringView(body)) failed(status === 200 ? 500 : status);
  else if (!roleChoices(body).length) allHired(body);
  else {
    whosNext(body);
    const now = meetNow;
    meeting = false;
    meetNow = null;
    now?.();
  }
  const linked = /^#hire-/.test(location.hash)
    ? document.getElementById(decodeURIComponent(location.hash.slice(1)))
    : null;
  if (linked && !notice) {
    linked.scrollIntoView({ block: "start" });
    linked.focus({ preventScroll: true });
  }
  if (notice) {
    const box = alertBox(notice);
    main.prepend(box);
    box.tabIndex = -1;
    box.focus();
  }
}

void load();

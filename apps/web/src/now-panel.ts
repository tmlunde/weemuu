// The "Now" tab of a chat (Roadmap after go live, 1): what the agent is doing, as plain
// steps that open to show their raw output, read every 2 s while a run is live, a Pause
// button, and while paused, who paused it and why and a Resume button (crew-server resumes
// only within the safety rules, and says why when it won't). Everything the agent wrote is
// set with textContent.
import "./now-panel.css";
import { button } from "@workforce/ui";
import { activityText, idleText, isNowView, liveText, nowError, pauseError, pausedFix, pausedText, resumeProblem, type Fix, type NowView } from "./now-view.ts";
import { h } from "./work-parts.ts";

const POLL_MS = 2000;

async function request(path: string, method = "GET"): Promise<{ status: number; body: unknown }> {
  const res = await fetch(path, method === "GET" ? {} : { method }).catch(() => null);
  if (!res) return { status: 0, body: null };
  return { status: res.status, body: await res.json().catch(() => null) };
}

export interface NowPanel {
  el: HTMLElement;
  /** Starts reading while the tab shows; stops when it's hidden. */
  setVisible(on: boolean): void;
}

/** onView: each answer read, so a page can say the same thing elsewhere (a Weemuu's hero). */
export function nowPanel(agentId: string, name: string, opts: { onView?: (v: NowView) => void } = {}): NowPanel {
  const status = h("p", "now__status");
  status.setAttribute("role", "status");
  const error = h("p", "setup__alert now__error");
  error.setAttribute("role", "alert");
  // What it is on now, with a timer that counts every second, and its last progress line.
  const activity = h("p", "now__activity t13");
  activity.hidden = true;
  const progress = h("p", "now__progress t15");
  progress.hidden = true;
  let tick: ReturnType<typeof setInterval> | null = null;
  let current: NowView["activity"] = null;
  const showActivity = () => {
    activity.textContent = current ? activityText(current, Date.now()) : "";
    activity.hidden = !current;
  };
  const steps = h("ol", "now__steps");
  steps.setAttribute("aria-label", `What ${name} is doing`);
  const pause = button({ label: `Pause ${name}`, variant: "quiet" }) as HTMLButtonElement;
  const resume = button({ label: `Resume ${name}`, variant: "quiet" }) as HTMLButtonElement;
  resume.hidden = true;
  const why = h("p", "now__paused");
  why.setAttribute("role", "status");
  why.hidden = true;
  // The one thing that fixes the pause, when there is one (raise the limit, see what waits).
  const fix = button({ label: "Fix it", href: "#" }) as HTMLAnchorElement;
  fix.classList.add("now__fix");
  fix.hidden = true;
  const setFix = (f: Fix | null) => {
    fix.hidden = !f;
    if (f) {
      fix.textContent = f.label;
      fix.href = f.href;
    }
  };
  // A refused Resume's checks, in their own words, folded under the sentence.
  const details = h("details", "now__why");
  details.hidden = true;
  // What the last Resume did, shown until the agent is paused again.
  let note = "";
  const taskLink = h("a", "now__task", ["Open its record"]);
  taskLink.hidden = true;
  const el = h("div", "now", [h("div", "now__head", [status, pause, resume]), taskLink, progress, activity, why, fix, error, details, steps]);
  let visible = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  // Each show of the tab is a new generation: an answer from an older one is dropped, so
  // Now → Chat → Now never runs two loops.
  let gen = 0;
  let failures = 0;

  const stepView = (s: NowView["steps"][number]) => {
    const li = h("li", `now__step now__step--${s.kind.replace(/[^a-z]/g, "")}`);
    if (s.detail) {
      const pre = h("pre", "now__detail", [s.detail]);
      li.append(h("details", "", [h("summary", "", [s.title]), pre]));
    } else li.append(h("span", "now__title", [s.title]));
    return li;
  };

  const later = (my: number, ms: number) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void load(my), ms);
  };

  async function load(my: number): Promise<void> {
    timer = null;
    const { status: code, body } = await request(`/api/agents/${encodeURIComponent(agentId)}/now`);
    if (!visible || my !== gen) return;
    if (code !== 200 || !isNowView(body)) {
      error.textContent = nowError(code, body);
      // No answer or a server error: try again, more slowly each time. Signed out, gone or
      // off: stop, and say so.
      if (code === 0 || code >= 500) later(my, Math.min(POLL_MS * 2 ** ++failures, 30_000));
      return;
    }
    failures = 0;
    error.textContent = "";
    opts.onView?.(body);
    status.textContent = body.live ? liveText(body, name) : idleText(body, Date.now());
    // The task it is on (or was on last) opens its record (change 9).
    taskLink.hidden = !body.task;
    if (body.task) taskLink.href = `/n.html?task=${encodeURIComponent(body.task.id)}`;
    current = body.live ? (body.activity ?? null) : null;
    showActivity();
    if (current && !tick) tick = setInterval(showActivity, 1000);
    if (!current && tick) {
      clearInterval(tick);
      tick = null;
    }
    const line = body.live ? body.progress?.line : undefined;
    progress.textContent = line ? `“${line}”` : "";
    progress.hidden = !line;
    const paused = body.paused ?? null;
    if (paused) note = "";
    why.textContent = paused ? pausedText(paused, name) : note;
    why.hidden = !why.textContent;
    setFix(paused ? pausedFix(paused, body.task) : null);
    if (!paused) details.hidden = true;
    pause.hidden = paused !== null;
    resume.hidden = !paused?.canResume;
    // Steps that are open stay open while new ones come in.
    const open = new Set([...steps.querySelectorAll("details[open] summary")].map((s) => s.textContent));
    steps.replaceChildren(...body.steps.map(stepView));
    for (const d of steps.querySelectorAll("details")) if (open.has(d.querySelector("summary")?.textContent ?? "")) d.open = true;
    if (body.live) later(my, POLL_MS);
  }

  pause.addEventListener("click", () => {
    if (pause.disabled) return;
    pause.disabled = true;
    error.textContent = "";
    void request(`/api/agents/${encodeURIComponent(agentId)}/pause`, "POST").then(({ status: code, body }) => {
      pause.disabled = false;
      if (code === 200) void load(gen);
      else error.textContent = pauseError(code, body);
    });
  });

  resume.addEventListener("click", () => {
    if (resume.disabled) return;
    resume.disabled = true;
    error.textContent = "";
    void request(`/api/agents/${encodeURIComponent(agentId)}/resume`, "POST").then(({ status: code, body }) => {
      resume.disabled = false;
      if (code === 200) {
        note = `${name} is resumed. ${name} still starts only work you approve.`;
        void load(gen);
      } else {
        const p = resumeProblem(code, body, name);
        error.textContent = p.text;
        if (p.fix) setFix(p.fix);
        details.replaceChildren(h("summary", "", ["What Weemuu checked"]), h("ul", "", p.details.map((d) => h("li", "", [d]))));
        details.hidden = p.details.length === 0;
      }
    });
  });

  return {
    el,
    setVisible(on) {
      visible = on;
      gen++;
      failures = 0;
      if (timer) clearTimeout(timer);
      timer = null;
      if (tick) clearInterval(tick);
      tick = null;
      if (on) void load(gen);
    },
  };
}

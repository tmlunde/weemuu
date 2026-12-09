// The Work screen's words and shapes (plan section 4, "1b Work", lite). Pure, so it is
// unit-tested; work.ts puts it on the page with textContent only.

export type Stage = "proposed" | "approved" | "working" | "review" | "stuck" | "done" | "dropped";

export interface WorkTask {
  id: string;
  title: string;
  /** Its short name, PHO-12.2, which opens its record; null before it is named. */
  name?: string | null;
  /** The project its name belongs to; null for work without one. */
  project?: { id: string; name: string } | null;
  /** A task's step in stage words (step 13): "Build · step 3 of 4", "Verify · short"; null or left out for other work. */
  process?: string | null;
  agent: string | null;
  agentId?: string | null;
  goal: string;
  stage: Stage;
  doneWhen: { text: string; ticked: boolean }[];
  limits: { label: string; used: number; limit: number }[];
  /** `code`: the limit it reached; "sendBacks" is answered "Give it another round" (9g). Older servers leave it out. */
  stuck: { reason: string; note: string | null; code?: string | null } | null;
  note: string | null;
  /** True while the agent works on a result the owner sent back. */
  sentBack: boolean;
  /** The Ship yes is given and its merge waits for CI: Weemuu merges by itself, nothing waits for the owner (WEEM-1). */
  shipping?: boolean;
  /** A done part of a task that hasn't shipped: the whole task it ships with (stuck-work.md §6); older servers leave it out. */
  shipsWith?: string | null;
  proof: string | null;
  updatedAt: string;
}

export interface WorkView {
  inProgress: WorkTask[];
  proposed: WorkTask[];
  done: WorkTask[];
  doneTotal: number;
  proposals: { perWeek: number; agents: { agent: string; left: number }[] };
}

/** Work's two tabs (review 2, work-tabs): what is on the go, and what is finished. A proposal
 *  waits for the owner's yes, so it is in Needs you too; here it waits under "Waiting for you". */
export type Tab = "active" | "finished";
export const TABS: { id: Tab; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "finished", label: "Finished" },
];

export const TRACK = ["Approved", "Working", "Review", "Done"] as const;

export interface TrackStep {
  label: (typeof TRACK)[number];
  state: "past" | "current" | "stuck" | "future";
}

/** Where a task stands on the Approved → Working → Review → Done track. A stuck task stops at Working. */
export function track(stage: Stage): TrackStep[] {
  const at = stage === "approved" ? 0 : stage === "working" || stage === "stuck" ? 1 : stage === "review" ? 2 : stage === "done" ? 3 : -1;
  return TRACK.map((label, i) => ({
    label,
    state: i < at ? "past" : i === at ? (stage === "stuck" ? "stuck" : "current") : "future",
  }));
}

/** The track in words, for screen readers: "Stage: Working, 2 of 4". */
export function trackText(stage: Stage): string {
  if (stage === "proposed") return "Stage: proposed, not approved yet";
  if (stage === "dropped") return "Stage: dropped";
  const steps = track(stage);
  const i = steps.findIndex((s) => s.state === "current" || s.state === "stuck");
  const where = `${steps[i]!.label}, ${i + 1} of ${steps.length}`;
  return stage === "stuck" ? `Stage: stopped at ${where}, needs you` : `Stage: ${where}`;
}

/** The short line under a task in the list. */
export function statusLine(t: WorkTask): string {
  switch (t.stage) {
    case "stuck":
      return "Stopped · needs you";
    case "approved":
      return "Approved · starts on the next cycle";
    case "working": {
      if (t.sentBack) return "Sent back · working on your note";
      const ticked = t.doneWhen.filter((l) => l.ticked).length;
      return `Working · ${ticked} of ${t.doneWhen.length} done-when lines true`;
    }
    case "review":
      return "Ready for you to check";
    case "proposed":
      return "Waiting for your yes";
    case "done":
      return t.shipsWith ? handedOver(t.shipsWith) : "Done";
    case "dropped":
      return "Dropped";
  }
}

export const limitText = (l: { label: string; used: number; limit: number }) => `${l.label}: ${l.used} of ${l.limit}`;

/** After "try once more" a task works at its limit: say what the next step past it does. */
export const limitHint = (t: WorkTask, l: { used: number; limit: number }): string | null =>
  t.stage !== "stuck" && l.used >= l.limit ? "At the limit: the next send-back stops it again." : null;

/** How many each tab holds: on the go (proposed included), and finished in all. */
export const tabCount = (tab: Tab, view: WorkView) => (tab === "finished" ? view.doneTotal : view.inProgress.length + view.proposed.length);

/** Said when the finished list is cut to the latest ones. */
export const doneNote = (view: WorkView): string | null =>
  view.doneTotal > view.done.length ? `The latest ${view.done.length} of ${view.doneTotal}.` : null;

/** What a screen reader hears when the page has loaded. */
export const loadedText = (view: WorkView) =>
  `Work loaded: ${view.inProgress.length + view.proposed.length} active, ${view.doneTotal} finished.`;

/** One group on the Active tab: "Waiting for you", "Shipping", "Working", "Next" or "Stopped". */
export interface WorkGroup {
  title: "Waiting for you" | "Shipping" | "Working" | "Next" | "Stopped";
  tasks: WorkTask[];
}

/** The Active tab's groups, in that order, leaving out the empty ones. Only one project's, when asked. */
export function activeGroups(view: WorkView, projectId: string | null = null): WorkGroup[] {
  const mine = (t: WorkTask) => !projectId || t.project?.id === projectId;
  const all = [...view.inProgress, ...view.proposed].filter(mine);
  const groups: WorkGroup[] = [
    { title: "Waiting for you", tasks: all.filter((t) => (t.stage === "review" && !t.shipping) || t.stage === "proposed") },
    { title: "Shipping", tasks: all.filter((t) => t.shipping) },
    { title: "Working", tasks: all.filter((t) => t.stage === "working") },
    { title: "Next", tasks: all.filter((t) => t.stage === "approved") },
    { title: "Stopped", tasks: all.filter((t) => t.stage === "stuck") },
  ];
  return groups.filter((g) => g.tasks.length);
}

/** The finished tasks, one project's when asked. */
export const finishedOf = (view: WorkView, projectId: string | null = null) => view.done.filter((t) => !projectId || t.project?.id === projectId);

/** A part that is done while its whole task isn't shipped: nothing of it is shipped yet (stuck-work.md §6). */
export const handedOver = (whole: string) => `Handed over · ships with ${whole}`;

/** A row's status, in calm words (review 2, work-status). Only "Waiting for you" is in weight. */
export function rowStatus(t: WorkTask): { text: string; strong: boolean } {
  if (t.shipping) return { text: "Shipping", strong: false };
  if (t.stage === "review" || t.stage === "proposed") return { text: "Waiting for you", strong: true };
  // A step of a task's plan says its stage, as Now and the tray do: "Build · step 3 of 4", "Verify · short".
  if (t.process && (t.stage === "working" || t.stage === "approved")) return { text: t.process, strong: false };
  if (t.stage === "working") return { text: t.sentBack ? "Working on your note" : "Working", strong: false };
  if (t.stage === "approved") return { text: "Next", strong: false };
  if (t.stage === "stuck") return { text: "Stopped", strong: false };
  if (t.stage === "done" && t.shipsWith) return { text: handedOver(t.shipsWith), strong: false };
  return { text: t.stage === "dropped" ? "Dropped" : "Done", strong: false };
}

/** The 13 px line under a row's title: its project, and what waits on it. */
export function rowDetail(t: WorkTask): string {
  const where = t.project?.name ?? "No project";
  const what = t.shipping ? "waiting for the checks" : t.stage === "review" ? "to review" : t.stage === "proposed" ? "proposed" : t.stage === "stuck" ? (t.stuck?.reason ?? "it stopped") : "";
  return what ? `${where} · ${what}` : where;
}

/** Where a row goes: its record by name, else the task's own page. */
export const rowHref = (t: WorkTask) => (t.name ? `/n.html?${encodeURIComponent(t.name)}` : taskHref(t.id));

/** The project asked for in the address (?project=scan), or null. */
/** One Weemuu's work (work.html?agent=<id>, from their page): only the tasks they do. */
export function byAgent(view: WorkView, agentId: string | null): WorkView {
  if (!agentId) return view;
  const mine = (t: WorkTask) => t.agentId === agentId;
  return { ...view, inProgress: view.inProgress.filter(mine), proposed: view.proposed.filter(mine), done: view.done.filter(mine), doneTotal: view.done.filter(mine).length };
}
export const agentFrom = (search: string): string | null => {
  const a = new URLSearchParams(search).get("agent");
  return a && /^[A-Za-z0-9_-]{1,100}$/.test(a) ? a : null;
};

export const projectFrom = (search: string): string | null => {
  const id = new URLSearchParams(search).get("project") ?? "";
  return /^[a-z0-9][a-z0-9-]{0,39}$/.test(id) ? id : null;
};

/** The empty state (review 2, work-empty): one line at 17, one at 13, one action. */
export function emptyWords(project: { id: string; name: string } | null, lead: string | null): { title: string; text: string; action: { label: string; href: string } } {
  // No Tech Lead yet: there's no one to ask for a plan, so the way on is hiring one.
  if (!lead) return { title: project ? `Nothing on the go in ${project.name}.` : "Nothing on the go.", text: "Plans come from a Tech Lead, and there's none on the team yet.", action: { label: "Hire a Tech Lead", href: "/hire.html" } };
  return {
    title: project ? `Nothing on the go in ${project.name}.` : "Nothing on the go.",
    text: `Ask ${lead} for a plan; nothing starts without your yes.`,
    action: { label: "Ask for a plan", href: project ? `/chat.html?project=${encodeURIComponent(project.id)}&say=${encodeURIComponent("Make a plan for ")}` : "/chat.html" },
  };
}

/** Whether the owner has something to decide on this task, in "Needs you". */
export const needsOwner = (t: WorkTask) => t.stage === "stuck" || t.stage === "proposed" || t.stage === "review";

export function workError(status: number): { text: string; signIn: boolean } {
  if (status === 401) return { text: "Sign in to see the work.", signIn: true };
  if (status === 503) return { text: "The Work screen is off until setup is finished. Finish it in Set up.", signIn: false };
  if (status === 0) return { text: "Can't reach crew-server. Is it running?", signIn: false };
  return { text: `Couldn't load the work (error ${status}). Try again in a moment.`, signIn: false };
}

function isAllowance(v: unknown): boolean {
  if (!v || typeof v !== "object") return false;
  const p = v as Record<string, unknown>;
  return typeof p.perWeek === "number" && Array.isArray(p.agents);
}

export function isWorkView(v: unknown): v is WorkView {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return Array.isArray(o.inProgress) && Array.isArray(o.proposed) && Array.isArray(o.done) && typeof o.doneTotal === "number" && isAllowance(o.proposals);
}

// One task's page (work-task.html?id=…).

export interface TaskDetail {
  task: WorkTask;
  /** docs: what the hand-in changed in the design system and the docs (the house rule, 2 Dec); older hand-ins have none. */
  report: { changed: string; howToCheck: string; docs?: string; submittedAt: string | null } | null;
  timeline: { at: string; who: string; summary: string }[];
  timelineTotal: number;
  /** The commit the agent closed with; missing from an older crew-server. Read with handInOf. */
  handIn?: unknown;
}

export interface HandInFile {
  path: string;
  /** null for a binary file. */
  added: number | null;
  removed: number | null;
}

/** The commit an agent handed in, as crew-server's GET /api/work/<id> sends it. */
export interface HandIn {
  branch: string;
  commit: string;
  files: HandInFile[];
  moreFiles: boolean;
  planStep: boolean;
  pushTo: string | null;
  repo: string | null;
  pr: { url: string; number: number; branch: string; at: string } | null;
  failed: { code: string; reason: string; at: string; tries: number } | null;
  /** At Ship (part 7): Weemuu merges after the owner's Ship yes, and when it did. */
  ship?: boolean;
  mergedAt?: string | null;
  /** Handed-in pictures (renders, drawings), served by GET /api/work/<id>/picture?path=. */
  pictures?: string[];
  /** Handed-in pages (HTML, SVG) Weemuu pictures itself: GET /api/work/<id>/pages (hand-in-pages.ts). */
  pages?: string[];
}

/** Where a handed-in picture is served. */
export const handInPictureHref = (taskId: string, path: string) => `/api/work/${encodeURIComponent(taskId)}/picture?path=${encodeURIComponent(path)}`;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const strOrNull = (v: unknown): v is string | null => v === null || isStr(v);
const countOrNull = (v: unknown) => v === null || (typeof v === "number" && Number.isInteger(v) && v >= 0);

/** The hand-in on a task's detail, checked; null when there is none or it isn't crew-server's shape. */
export function handInOf(d: Pick<TaskDetail, "handIn">): HandIn | null {
  const v = d.handIn;
  if (!isObj(v) || !isStr(v.branch) || !isStr(v.commit) || !/^[0-9a-f]{7,64}$/.test(v.commit) || !Array.isArray(v.files)) return null;
  if (!v.files.every((f) => isObj(f) && isStr(f.path) && countOrNull(f.added) && countOrNull(f.removed))) return null;
  if (typeof v.moreFiles !== "boolean" || typeof v.planStep !== "boolean" || !strOrNull(v.pushTo) || !strOrNull(v.repo)) return null;
  const pr = v.pr;
  // A link only ever to github.com.
  const okPr = pr === null || (isObj(pr) && isStr(pr.url) && /^https:\/\/github\.com\/[^\s]+$/.test(pr.url) && typeof pr.number === "number" && isStr(pr.branch) && isStr(pr.at));
  const f = v.failed;
  const okFailed = f === null || (isObj(f) && isStr(f.code) && isStr(f.reason) && isStr(f.at) && typeof f.tries === "number");
  if (!okPr || !okFailed) return null;
  // Pictures are paths to ask the server for: plain strings only, a dozen at most.
  const pictures = Array.isArray(v.pictures) ? v.pictures.filter(isStr).slice(0, 12) : [];
  const pages = Array.isArray(v.pages) ? v.pages.filter(isStr).slice(0, 4) : [];
  return { ...(v as unknown as HandIn), pictures, pages };
}

/** "Commit 3f2a9c1 on docs/rules, 2 files". */
export function handInSummary(h: HandIn): string {
  const n = h.files.length;
  const files = h.moreFiles ? `more than ${n} files` : `${n} file${n === 1 ? "" : "s"}`;
  return `Commit ${h.commit.slice(0, 7)} on ${h.branch}, ${files}`;
}

/** A file's change: "+12 −3" on screen, and the same in words for a screen reader. */
export function fileChange(f: HandInFile): { short: string; words: string } {
  if (f.added === null || f.removed === null) return { short: "binary", words: "a binary file" };
  const lines = (n: number) => `${n} line${n === 1 ? "" : "s"}`;
  return { short: `+${f.added} −${f.removed}`, words: `${lines(f.added)} added, ${lines(f.removed)} removed` };
}

/** Failures a setting fixes, which crew-server retries without asking (hire/handover-push.ts SELF_FIXING). */
const RETRIES = new Set(["no_repo", "no_connection", "no_write", "not_open", "read_only_app", "reconnect", "github_down"]);

/** What happens with the hand-in: what approving does, the pull request, or why there isn't one. */
export type HandInAfter = { tone: "plain" | "ok" | "broken"; text: string; link?: { label: string; href: string } };
export function handInAfter(h: HandIn, stage: Stage): HandInAfter {
  const on = h.repo ? ` on ${h.repo}` : " on GitHub";
  if (h.pr) {
    const after = h.mergedAt ? ` Weemuu merged it after your Ship yes.` : h.ship ? " Weemuu merges it after your Ship yes." : " Weemuu never merges: you merge it on GitHub.";
    return {
      tone: "ok",
      text: `Weemuu pushed it to ${h.pr.branch}${on} and opened pull request #${h.pr.number}.${after}`,
      link: { label: `Open pull request #${h.pr.number}`, href: h.pr.url },
    };
  }
  if (h.failed) return { tone: "broken", text: `Weemuu couldn't open the pull request. ${h.failed.reason}${RETRIES.has(h.failed.code) ? " Weemuu tries again on its own once that's fixed." : ""}` };
  if (h.planStep) return { tone: "plain", text: "A plan step: it goes in with its plan, not as a pull request of its own." };
  if (!h.pushTo) return { tone: "broken", text: `Weemuu can't make a weemuu/ branch from "${h.branch}", so it won't push this. Send it back and ask for a plain branch name.` };
  if (stage === "done") return { tone: "plain", text: `Approved. Weemuu is pushing it to ${h.pushTo}${on} and opening a pull request. Weemuu never merges.` };
  if (stage === "dropped") return { tone: "plain", text: "Dropped: Weemuu didn't push it." };
  return { tone: "plain", text: `Approving pushes it to ${h.pushTo}${on} and opens a pull request. Weemuu never merges.` };
}

export const taskHref = (id: string) => `/n.html?task=${encodeURIComponent(id)}`;

/** The task id in the address, or "" when there is none or it isn't a plain id. */
export function taskIdFrom(search: string): string {
  const id = new URLSearchParams(search).get("id") ?? "";
  return /^[A-Za-z0-9_-]{1,100}$/.test(id) ? id : "";
}

/** "17 Nov, 10:05", in the browser's time zone unless one is given. */
export function whenText(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, ...(timeZone ? { timeZone } : {}) }).format(d);
  return `${f({ day: "numeric", month: "short" })}, ${f({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`;
}

export const timelineNote = (shown: number, total: number): string | null => (total > shown ? `The latest ${shown} of ${total} entries.` : null);

export function taskError(status: number): { text: string; signIn: boolean } {
  if (status === 404) return { text: "There is no such task in Work. It may belong to another company, or the link is wrong.", signIn: false };
  return workError(status);
}

export function isTaskDetail(v: unknown): v is TaskDetail {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return !!o.task && typeof o.task === "object" && "report" in o && Array.isArray(o.timeline) && typeof o.timelineTotal === "number";
}

// ---- Many tasks (one fixed process, step 12; the board's section 9): Now, one step per
// Weemuu, and Next up per Weemuu in the owner's order, from GET /api/next-up (process/order.ts).

export interface NowRow {
  agentId: string;
  name: string;
  role: string;
  roleWord: string;
  /** Its Weemuu is paused (the owner's switch); older servers leave it out. */
  paused?: boolean;
  /** The stage it is DRI for; null when resting, stuck or on older work. */
  dri: string | null;
  task: { name: string | null; title: string; stage: string; stuck: boolean; workItem: boolean } | null;
  heldBy: string | null;
}
export interface NextRow {
  workItemId: string;
  name: string;
  title: string;
  why: string;
  first: boolean;
  last: boolean;
}
export interface Lane {
  agentId: string;
  name: string;
  next: NextRow[];
}
export interface StuckRow {
  name: string;
  agent: string;
  agentId: string;
  waiting: string[];
  itemId: string | null;
}
export interface Lanes {
  now: NowRow[];
  lanes: Lane[];
  stuck: StuckRow[];
  summary: { working: number; waiting: number };
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isS = (v: unknown): v is string => typeof v === "string";
const isSN = (v: unknown): v is string | null => v === null || typeof v === "string";

export function isLanes(v: unknown): v is Lanes {
  if (!isRec(v) || !Array.isArray(v.now) || !Array.isArray(v.lanes) || !Array.isArray(v.stuck) || !isRec(v.summary)) return false;
  if (typeof v.summary.working !== "number" || typeof v.summary.waiting !== "number") return false;
  const nowOk = v.now.every((r) => isRec(r) && isS(r.agentId) && isS(r.name) && isS(r.roleWord) && isSN(r.dri) && isSN(r.heldBy) && (r.task === null || (isRec(r.task) && isSN(r.task.name) && isS(r.task.title) && isS(r.task.stage) && typeof r.task.stuck === "boolean")));
  const lanesOk = v.lanes.every((l) => isRec(l) && isS(l.agentId) && isS(l.name) && Array.isArray(l.next) && l.next.every((r) => isRec(r) && isS(r.name) && isS(r.title) && isS(r.why) && typeof r.first === "boolean" && typeof r.last === "boolean"));
  const stuckOk = v.stuck.every((s) => isRec(s) && isS(s.name) && isS(s.agent) && isS(s.agentId) && Array.isArray(s.waiting) && s.waiting.every(isS) && isSN(s.itemId));
  return nowOk && lanesOk && stuckOk;
}

/** This month's spend and runs (GET /api/usage's team), when Weemuu can count them. */
export interface Month {
  usd: { used: number; limit: number };
  runs: { used: number; limit: number };
}
export function monthOf(v: unknown): Month | null {
  if (!isRec(v) || !isRec(v.team)) return null;
  const amt = (a: unknown) => (isRec(a) && typeof a.used === "number" && typeof a.limit === "number" ? { used: a.used, limit: a.limit } : null);
  const usd = amt(v.team.estimatedUsd);
  const runs = amt(v.team.runs);
  return usd && runs ? { usd, runs } : null;
}

const dollars = (n: number) => `$${Math.round(n)}`;

/**
 * Work's meta line, as on the board: "3 working · 1 waits for you · This month $96 of $260 · 412 of 520 runs",
 * or "This month $13 · 3 runs" with no limits (no budgets). A member's Work has no month (the server
 * leaves it out): then the line says nothing of it.
 */
export function workSummary(s: Lanes["summary"], month: Month | null): string {
  const parts = [`${s.working} working`, s.waiting === 0 ? "nothing waits for you" : `${s.waiting} ${s.waiting === 1 ? "waits" : "wait"} for you`];
  if (month) {
    const m: string[] = [];
    const limited = month.usd.limit > 0 || month.runs.limit > 0;
    if (month.usd.limit > 0) m.push(`${dollars(month.usd.used)} of ${dollars(month.usd.limit)}`);
    else if (!limited) m.push(dollars(month.usd.used));
    if (month.runs.limit > 0) m.push(`${month.runs.used} of ${month.runs.limit} runs`);
    else if (!limited) m.push(`${month.runs.used} ${month.runs.used === 1 ? "run" : "runs"}`);
    if (m.length) parts.push(`This month ${m.join(" · ")}`);
  }
  return parts.join(" · ");
}

/** "PHO-24", "PHO-24 and PHO-23", "PHO-24, PHO-23 and PHO-25". */
export function andList(xs: readonly string[]): string {
  return xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;
}

/** The banner when a stuck task holds a Weemuu's copy, and the yellow action that answers it. */
export function stuckBanner(s: StuckRow): { lead: string; rest: string; action: string; href: string } {
  const wait = s.waiting.length ? ` ${andList(s.waiting)} ${s.waiting.length === 1 ? "waits" : "wait"}.` : "";
  return {
    lead: `${s.name} is stuck, and its work lives in ${s.agent}'s copy.`,
    rest: `${s.agent} starts nothing else until you answer it.${wait}`,
    action: `Answer ${s.name}`,
    href: s.itemId ? `/n.html?item=${encodeURIComponent(s.itemId)}` : `/n.html?${encodeURIComponent(s.name)}`,
  };
}

/** One row of Now: "Duuni · PHO-11 Scan API: retry on 502", "Tech Lead · DRI for Build", "Build · step 3 of 4". */
export function nowRowView(r: NowRow): { title: string; sub: string; state: string; tone: "on" | "rest" | "stuck"; href: string | null } {
  const t = r.task;
  const href = t?.name ? `/n.html?${encodeURIComponent(t.name)}` : null;
  if (!t) return { title: r.name, sub: "Nothing on the go", state: "Resting", tone: "rest", href: null };
  if (t.stuck || r.heldBy) return { title: r.name, sub: `Held by ${r.heldBy ?? t.name ?? t.title}, which is stuck`, state: t.stage, tone: "stuck", href };
  return { title: `${r.name} · ${t.name ? `${t.name} ` : ""}${t.title}`, sub: r.dri ? `${r.roleWord} · DRI for ${r.dri}` : r.roleWord, state: t.stage, tone: "on", href };
}

/** The lanes worth a list: only Weemuus with something next. One Weemuu's, when asked. */
export const lanesWithNext = (l: Lanes, agentId: string | null = null) => l.lanes.filter((x) => x.next.length && (!agentId || x.agentId === agentId));

/** Whether Now and Next up have anything to say. */
export const lanesSayAnything = (l: Lanes) => l.now.some((r) => r.task) || l.lanes.some((x) => x.next.length) || l.stuck.length > 0;

export const ORDER_NOTE = "Moving a task up never stops a running step, and never puts it ahead of what it waits for.";

/** What a refused move says: the server's words on a 409, else a plain line. */
export function moveRefused(status: number, body: unknown): string {
  if ((status === 409 || status === 404) && isRec(body) && isS(body.message) && body.message.trim()) return body.message;
  if (status === 401) return "Sign in again to change the order.";
  if (status === 0) return "Can't reach crew-server. Is it running?";
  return `Couldn't move it (error ${status}). Try again in a moment.`;
}

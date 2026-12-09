// The Team screen's words and shapes (plan section 4, "Team", lite). Pure, so it is
// unit-tested; team.ts puts it on the page with textContent only.
import { activityText, type Activity, type ProgressLine } from "./now-view.ts";

export type MemberStatus = "waiting" | "working" | "asleep";

/** A model, as crew-server names it: { id: "claude-opus-5-5", name: "Opus" }. */
export type ModelRef = { id: string; name: string };

export interface Member {
  id: string;
  name: string;
  role: string;
  status: MemberStatus;
  doing: string | null;
  /** The step of that task (crew-server lean/team.ts): what the Weemuu does on it. */
  doingStep?: string | null;
  /** The stage it is DRI for, on which task (step 13): "Build on PHO-11". Older servers leave it out. */
  dri?: string | null;
  paused: boolean;
  /** While a run is live: the tool call it is on, and its last progress line. */
  activity?: Activity | null;
  progress?: ProgressLine | null;
  /** What its tasks run on; null when none is set. Older servers leave it out. */
  model?: ModelRef | null;
  /** How it works (plan, design, manual, accept edits, auto); weemuu-view.ts has the words. Older servers leave it out. */
  mode?: AgentMode;
  /** The owner's sandbox switch (agent.sandbox, off by default). Older servers leave it out. */
  sandbox?: boolean;
  /** hired (waiting to go live), live. Older servers leave it out. */
  stage?: "hired" | "trial" | "live";
  /** This month from its own runs: what they cost (SUM(run.cost_usd)), how many. No cap. */
  month?: { usd: number; runs: number; hours: number };
  /** How it thinks (crew-server lean/culture.ts); null for none. Older servers leave it out. */
  way?: "explorer" | "maker" | "finisher" | "skeptic" | null;
}

/** crew-server runs/mode.ts AGENT_MODES. */
export type AgentMode = "plan" | "design" | "manual" | "accept_edits" | "auto";

export interface TeamView {
  members: Member[];
  working: number;
  waiting: number;
  /** The models the owner may switch a Weemuu to. */
  models?: ModelRef[];
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The line under the heading: who is working, waiting and asleep. */
export function summaryLine(view: TeamView): string {
  if (view.members.length === 0) return "No one on the team yet. The agents you hire show up here.";
  const by = (s: MemberStatus) => view.members.filter((x) => x.status === s).length;
  const parts = [
    by("working") ? count(by("working"), "is working", "are working") : "",
    by("waiting") ? count(by("waiting"), "is waiting for you", "are waiting for you") : "",
  ].filter(Boolean);
  // Who rests is said by name, plainly: "Kooti is resting."
  const resting = view.members.filter((x) => x.status === "asleep").map((x) => x.name);
  const rest = resting.length ? `${resting.length > 1 ? `${resting.slice(0, -1).join(", ")} and ${resting.at(-1)} are` : `${resting[0]} is`} resting.` : "";
  if (!parts.length) return rest;
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]!;
  return rest ? `${list}. ${rest}` : `${list}.`;
}

/** "2 things need you", linked to Needs you; null when nothing does. */
export const needsYou = (view: TeamView): string | null =>
  view.waiting ? `${view.waiting} ${view.waiting === 1 ? "thing needs" : "things need"} you` : null;

export function doingText(m: Member): string {
  if (m.paused) return m.doing ? `Paused · ${m.doing}` : "Paused";
  if (m.status === "working") return m.doing ?? m.activity?.label ?? "On a run that isn't on a task";
  return m.doing ?? "Nothing on the go";
}

/** "DRI for Build on PHO-11", under what it is on; null when it is on no task's stage. */
export const driLine = (m: Pick<Member, "dri" | "paused">): string | null => (m.dri && !m.paused ? `DRI for ${m.dri}` : null);

/** A working Weemuu's live line: "Running the full checks · 2 min 22 s", or null. */
export function activityLine(m: Member, now: number): string | null {
  return !m.paused && m.status === "working" && m.activity ? activityText(m.activity, now) : null;
}

export function teamError(status: number): { text: string; signIn: boolean } {
  if (status === 401) return { text: "Sign in to see your team.", signIn: true };
  if (status === 503) return { text: "The Team screen is off until setup is finished. Finish it in Set up.", signIn: false };
  if (status === 502) return { text: "Weemuu couldn't read the team. Check that Weemuu is running on the server, then try again.", signIn: false };
  if (status === 0) return { text: "Can't reach crew-server. Is it running?", signIn: false };
  return { text: `Couldn't load the team (error ${status}). Try again in a moment.`, signIn: false };
}

export function isTeamView(v: unknown): v is TeamView {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return Array.isArray(o.members) && typeof o.working === "number" && typeof o.waiting === "number";
}

/** "2 working · 1 waiting for you · 1 resting": the one line under Team's title. */
export function countsLine(view: TeamView): string {
  if (view.members.length === 0) return "No one on the team yet. The agents you hire show up here.";
  const by = (s: MemberStatus) => view.members.filter((x) => x.status === s && !x.paused).length;
  const paused = view.members.filter((x) => x.paused).length;
  return [
    by("working") ? `${by("working")} working` : "",
    by("waiting") ? `${by("waiting")} waiting for you` : "",
    by("asleep") ? `${by("asleep")} resting` : "",
    paused ? `${paused} paused` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Whoever waits for the owner first, then who works, then the rest; paused last. */
export function waitingFirst(members: Member[]): Member[] {
  const rank = (m: Member) => (m.paused ? 3 : m.status === "waiting" ? 0 : m.status === "working" ? 1 : 2);
  return [...members].sort((a, b) => rank(a) - rank(b));
}

/** A Weemuu's month from its own runs (GET /api/team: SUM(run.cost_usd)), "$9.80 this month";
 *  null without it. No cap and no budget. */
export function monthText(m: Pick<Member, "id" | "month">): string | null {
  if (!m.month) return null;
  if (!m.month.runs) return "No work this month yet";
  return `$${m.month.usd.toFixed(2)} this month`;
}

/** A card's meta line, short as the design's Model column: "Tech Lead · Opus". */
export const cardRole = (m: Pick<Member, "role" | "model">) => (m.model ? `${m.role} · ${m.model.name}` : m.role);

// Team by way of thinking (H1, the design's Team boards): four columns, the owner as the yellow
// mark, a dashed circle where a way is empty; one line on the mix; each row's "now". The people
// stand in the columns with the Weemuus and count in the mix like them.
export type Way = "explorer" | "maker" | "finisher" | "skeptic";
const WAYS: readonly Way[] = ["explorer", "maker", "finisher", "skeptic"];
const WAY_NAME: Record<Way, string> = { explorer: "Explorer", maker: "Maker", finisher: "Finisher", skeptic: "Skeptic" };

/** A person on Team (GET /api/team/people): the owner or someone they invited. */
export interface Person {
  id: string;
  name: string;
  role: "owner" | "admin" | "member";
  way: Way | null;
  /** The projects they are on that the viewer may open; the owner is on every one. */
  projects: string[];
  everyProject: boolean;
  /** This is whoever is looking. */
  you: boolean;
}
export interface TeamPeople {
  me: { role: "owner" | "admin" | "member"; way: Way | null };
  people: Person[];
}

const isWayOrNull = (v: unknown): v is Way | null => v === null || (WAYS as readonly unknown[]).includes(v);
export function isPerson(v: unknown): v is Person {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return typeof o.id === "string" && typeof o.name === "string" && ["owner", "admin", "member"].includes(o.role as string) && isWayOrNull(o.way) && Array.isArray(o.projects) && o.projects.every((x) => typeof x === "string") && typeof o.everyProject === "boolean" && typeof o.you === "boolean";
}
export function isTeamPeople(v: unknown): v is TeamPeople {
  if (!v || typeof v !== "object") return false;
  const o = v as { me?: { role?: unknown; way?: unknown }; people?: unknown };
  return !!o.me && ["owner", "admin", "member"].includes(o.me.role as string) && isWayOrNull(o.me.way) && Array.isArray(o.people) && o.people.every(isPerson);
}

/** Without GET /api/team/people (an older server): the owner alone, from Who's next's answer. */
export const ownerOnly = (you: Way | null, name: string | null | undefined): Person[] => [{ id: "owner", name: name?.trim() || "You", role: "owner", way: you, projects: [], everyProject: true, you: true }];

export const ROLE_WORD: Record<Person["role"], string> = { owner: "Owner", admin: "Admin", member: "Member" };

/** A person's row under their name: where they are, then how they think. */
export function personLine(p: Person): string {
  const where = p.everyProject ? "Every project" : p.projects.length ? (p.projects.length > 2 ? `${p.projects[0]}, ${p.projects[1]} and ${p.projects.length - 2} more` : and(p.projects)) : "No project yet";
  return `${where} · ${p.way ? WAY_NAME[p.way] : "Not set yet"}`;
}

/** "Not set yet: Meri and Kai": the people who haven't said how they think, the viewer aside; "" when none. */
export function notSetLine(people: readonly Person[]): string {
  const n = people.filter((p) => !p.way && !p.you).map((p) => p.name);
  return n.length ? `Not set yet: ${n.length > 3 ? `${n.slice(0, 3).join(", ")} and ${n.length - 3} more` : and(n)}` : "";
}

export interface WayColumn {
  way: Way;
  name: string;
  members: Member[];
  /** The people who think this way: whoever looks first, then the owner, then the rest. */
  people: Person[];
  /** Whoever looks thinks this way. */
  you: boolean;
  empty: boolean;
}

/** The people, as wayColumns and mixLine take them: a list, or (older callers) the owner's way alone. */
const peopleOf = (you: Way | null | readonly Person[]): readonly Person[] => (Array.isArray(you) ? you : ownerOnly(you as Way | null, null));
const byLook = (a: Person, b: Person) => Number(b.you) - Number(a.you) || Number(b.role === "owner") - Number(a.role === "owner");

/** The four columns, in the ways' order; a Weemuu or person without a way stands in none. */
export function wayColumns(members: readonly Member[], you: Way | null | readonly Person[]): WayColumn[] {
  const people = [...peopleOf(you)].sort(byLook);
  return WAYS.map((w) => {
    const in_ = members.filter((m) => m.way === w);
    const ps = people.filter((p) => p.way === w);
    return { way: w, name: WAY_NAME[w], members: in_, people: ps, you: ps.some((p) => p.you), empty: !in_.length && !ps.length };
  });
}

const DOES: Record<Way, [string, string]> = { explorer: ["explores", "explore"], maker: ["builds", "build"], finisher: ["plans", "plan"], skeptic: ["checks", "check"] };
const EVERYONE: Record<Way, string> = { explorer: "Everyone brings options.", maker: "Everyone builds.", finisher: "Everyone plans and ships.", skeptic: "Everyone checks." };
const and = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : (xs[0] ?? ""));

/** One line on the team's mix: who covers what, then what nobody does yet. Calm, never a warning. */
export function mixLine(members: readonly Member[], you: Way | null | readonly Person[]): string {
  // Only who works now: a hire not live yet stands in its column but isn't in the line.
  const cols = wayColumns(members.filter((m) => m.stage !== "hired"), you);
  const names = (c: WayColumn) => [...c.people.map((p) => (p.you ? "You" : p.name)), ...c.members.map((m) => m.name)];
  const covered = cols.filter((c) => names(c).length);
  if (!covered.length) return "";
  const few = (n: string[]) => (n.length > 2 ? `${n[0]}, ${n[1]} and the others` : and(n));
  if (covered.length === 4) {
    const most = [...covered].sort((x, y) => names(y).length - names(x).length)[0]!;
    const n = names(most);
    return n.length > 1 ? `Every way is covered. ${few(n)} ${DOES[most.way][1]}.` : "Every way is covered.";
  }
  if (covered.length === 1 && names(covered[0]!).length > 1) return EVERYONE[covered[0]!.way];
  // At most two names in all; the rest are "the others".
  const said: string[] = [];
  let named = 0;
  let rest = false;
  for (const c of covered) {
    const n = names(c);
    if (named >= 2) {
      rest = true;
      continue;
    }
    const take = n.slice(0, 2 - named);
    named += take.length;
    if (take.length < n.length) rest = true;
    said.push(`${and(take)} ${DOES[c.way][take.length > 1 || take[0] === "You" ? 1 : 0]}`);
  }
  const missing = cols.filter((c) => !names(c).length).map((c) => DOES[c.way][0]);
  // "You" leads; anywhere else in the line it is "you".
  const first = `${and(said)}${rest ? ", and the others help" : ""}`.replace(/(?!^)\bYou\b/g, "you");
  return `${first[0]!.toUpperCase()}${first.slice(1)}. Nobody ${missing.length > 1 ? `${missing.slice(0, -1).join(", ")} or ${missing.at(-1)}` : missing[0]} yet.`;
}

/** What a Weemuu does at a task's step, for the Team line (8 Dec: a tester at Verify said "Working"). */
const STEP_DOING: Record<string, string> = { brief: "Writing the brief", design: "Designing", plan: "Planning", build: "Building", verify: "Testing", ship: "Handing in" };

/** A row's "now": what it is on, in a few words. */
export function nowText(m: Member): string {
  if (m.paused && m.stage === "hired") return "Not live yet";
  if (m.paused) return "Paused";
  if (m.status === "working") return m.doing ? `${STEP_DOING[m.doingStep ?? ""] ?? "Working"}: ${m.doing}` : (m.activity?.label ? `Working: ${m.activity.label}` : "Working");
  if (m.status === "waiting") return m.doing ?? "Waiting for you";
  return m.doing ?? "Resting";
}

/** The owner's mark: their initial, or Y. */
export const youInitial = (name: string | null | undefined) => (name?.trim()[0] ?? "Y").toUpperCase();

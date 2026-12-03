// All projects, Weemuu's home (plan "One window", 2): what needs the owner, which projects
// are moving and who is on them, and which rest. Built from GET /api/queue, GET /api/projects
// and each project's GET /api/projects/<id>/status. Words are made here, apart from the DOM,
// so they can be tested; titles go in with textContent only.
import { projectHref } from "./nav-view.ts";
import { quickWay } from "./plan-view.ts";

/** Kinds Home's pill answers yes in one press, through the one answer route (part 6). */
export const YES_NO: readonly string[] = ["access", "plan", "proposal", "result_to_review", "hire"];
import { needsHash, asker, kindLabel, pillWord, questionFor, shortTitle, type QueueItem } from "./queue-view.ts";
import { span, type ProjectStatus } from "./status-line.ts";

/** "Good morning." before noon, "Good afternoon." until six, then "Good evening.". */
/**
 * A question with answers to pick from, in words, not "Is this OK?": "Pick one of 3.
 * Nuvi suggests: B, plus A's cloud strata in Conditions."
 */
export function pickLine(i: Pick<QueueItem, "kind" | "options" | "recommended">, who: string | null): string | null {
  const opts = i.options ?? [];
  if (i.kind !== "question" || opts.length < 2) return null;
  const rec = typeof i.recommended === "number" ? opts[i.recommended] : undefined;
  return `Pick one of ${opts.length}.${rec ? ` ${who ?? "The Weemuu"} suggests: ${rec}.` : ""}`;
}

export function greeting(hour: number): string {
  if (hour >= 5 && hour < 12) return "Good morning.";
  if (hour >= 12 && hour < 18) return "Good afternoon.";
  return "Good evening.";
}

export interface NeedCard {
  itemId: string;
  /** The project the item is about, when Weemuu knows it. */
  project: string | null;
  asker: string | null;
  kind: string;
  title: string;
  question: string;
  /**
   * The yellow pill, as on Needs you (yellow means your turn everywhere): its word, and whether
   * one press approves it on the spot (quickWay, through quickApprove) or opens the item.
   */
  pill: { label: string; quick: boolean };
  href: string;
  /** The item itself, for the pill's one press. */
  item: QueueItem;
}

export interface ProjectCard {
  id: string;
  name: string;
  href: string;
  /** Who does what, or what finished last. */
  line: string;
  /** How long, and how many more. */
  sub: string;
  agent: string | null;
  /** Its few words in Your projects' list: who is on what, what was done last, or Resting. */
  state: string;
}

export interface AllProjects {
  needs: NeedCard[];
  moving: ProjectCard[];
  resting: ProjectCard[];
  /** Your projects, as one short list (the coffee design's Home): moving first, the example last. */
  rows: ProjectCard[];
  summary: string;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** What Weemuu's example project is, on its Home card. */
export const EXAMPLE_LINE = "How a project, its design library and its Weemuus are set up. Look around; nothing here runs.";
/** The owner's own projects: all but Weemuu's example. */
export const ownProjects = <P extends { example?: boolean }>(projects: P[]): P[] => projects.filter((p) => !p.example);


export function allProjects(
  projects: { id: string; name: string; example?: boolean }[],
  statuses: Record<string, ProjectStatus | null>,
  items: QueueItem[],
  names: Map<string, string>,
  now: number,
): AllProjects {
  const projectOf = new Map<string, string>();
  for (const p of projects) for (const i of statuses[p.id]?.waitingItems ?? []) projectOf.set(i.itemId, p.name);

  const needs = items
    .filter((i) => i.status === "waiting")
    .map((i): NeedCard => {
      const who = asker(i, names)?.name ?? null;
      return { itemId: i.id, project: projectOf.get(i.id) ?? null, asker: who, kind: kindLabel(i.kind), title: shortTitle(i), question: pickLine(i, who) ?? questionFor(i, who).question, pill: { label: pillWord(i.kind), quick: YES_NO.includes(i.kind) || quickWay(i) !== null }, href: `/queue.html${needsHash("all", i.id)}`, item: i };
    });

  const moving: ProjectCard[] = [];
  const resting: ProjectCard[] = [];
  const examples: ProjectCard[] = [];
  for (const p of projects) {
    const s = statuses[p.id];
    const base = { id: p.id, name: p.name, href: projectHref(p.id) };
    // Weemuu's example project rests last, says what it is, and isn't counted as one of the owner's.
    if (p.example) {
      examples.push({ ...base, line: EXAMPLE_LINE, sub: "An example", agent: null, state: "An example" });
      continue;
    }
    if (!s) {
      resting.push({ ...base, line: "Weemuu couldn't read this project right now.", sub: "", agent: null, state: "Couldn't read it" });
      continue;
    }
    const d = s.doing[0];
    if (d) {
      const who = d.agent ?? "Someone";
      const more = s.doing.length > 1 ? ` · ${s.doing.length - 1} more ${plural(s.doing.length - 1, "task", "tasks")}` : "";
      moving.push({ ...base, line: `${who} is on: ${d.title}`, sub: `For ${span(d.since, now)}${more}`, agent: d.agent, state: `${who} is on it` });
    } else if (s.waiting.count === 0) {
      resting.push({ ...base, line: s.lastDone ? `Last done: ${s.lastDone.title}` : "Nothing done here yet.", sub: s.lastDone ? `${span(s.lastDone.at, now)} ago` : "", agent: null, state: "Resting" });
    } else {
      // Waiting for the owner and nobody working: it shows under Needs you; here it rests.
      resting.push({ ...base, line: "Waits for you before it moves on.", sub: "", agent: null, state: "Waits for you" });
    }
  }

  const n = needs.length;
  const first = n === 0 ? "Nothing needs you." : `${n} ${plural(n, "thing needs", "things need")} you.`;
  const parts = [moving.length ? `${moving.length} ${plural(moving.length, "project is", "projects are")} moving` : "", resting.length ? `${resting.length} ${moving.length ? plural(resting.length, "is", "are") : plural(resting.length, "project is", "projects are")} resting` : ""].filter(Boolean);
  const summary = parts.length ? `${first} ${parts.join(", ")}.` : ownProjects(projects).length ? first : `${first} There are no projects yet.`;
  return { needs, moving, resting: [...resting, ...examples], rows: [...moving, ...resting, ...examples], summary };
}

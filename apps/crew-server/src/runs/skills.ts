// A Weemuu's skills (plan "How a Weemuu works": predefined skills per Weemuu): the library is
// one SKILL.md per skill in apps/crew-server/skills/<name>/, a role comes with its defaults, and
// the owner picks per Weemuu (agent.skills). A run gets its agent's skills as Claude Code skills:
// mountSkills copies them into a plugin folder in the run's private folder, which the runner
// passes as --plugin-dir. Only names from the library are ever mounted.
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { culturePrompt, wayPrompt, type Style, type Way } from "../lean/culture.ts";

export const SKILLS = ["planning", "review", "build", "test", "servers", "deploy", "design", "cad"] as const;
export type Skill = (typeof SKILLS)[number];
export const isSkill = (v: unknown): v is Skill => (SKILLS as readonly unknown[]).includes(v);

/** Each skill's one line, for weemuu.html's picker (the same text as its SKILL.md description). */
export const SKILL_WORDS: Record<Skill, string> = {
  planning: "Turns a goal into a short plan of small, checkable steps before any code changes.",
  review: "Checks a change before it counts as done: does it do what the task asked, safely and simply?",
  build: "Builds what the task asks for in small, tested changes.",
  test: "Proves a change works: tests first, then the real thing.",
  servers: "Looks after servers through Weemuu's ssh tool: reads first, changes only what it is granted.",
  deploy: "Ships a change to a server safely: a plan, a check, and a way back.",
  design: "Turns what people need into screens before anything is built.",
  cad: "Designs a physical part in code, measured as it is built, and hands in STEP, STL and pictures you have looked at.",
};

/** A role's skills when it is hired. The Builder is the engineer role. */
const ROLE_SKILLS: Record<string, readonly Skill[]> = {
  tech_lead: ["planning", "review"],
  engineer: ["build", "test"],
  tester: ["test", "review"],
  ops: ["servers", "deploy"],
  designer: ["design"],
  industrial_designer: ["design", "cad"],
};
export const skillsFor = (role: string): Skill[] => [...(ROLE_SKILLS[role] ?? [])];

/** The library's folder in the repo. */
export const SKILLS_DIR = resolve(import.meta.dirname, "../../skills");

/** The skills, as a plugin folder under `dir` for --plugin-dir; null when there are none. */
export async function mountSkills(dir: string, names: readonly string[], from = SKILLS_DIR): Promise<string | null> {
  const list = [...new Set(names.filter(isSkill))];
  if (!list.length) return null;
  const root = join(dir, "weemuu-skills");
  await mkdir(join(root, ".claude-plugin"), { recursive: true });
  await writeFile(join(root, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "weemuu-skills", version: "1.0.0", description: "This Weemuu's skills" }));
  for (const name of list) {
    await mkdir(join(root, "skills", name), { recursive: true });
    await copyFile(join(from, name, "SKILL.md"), join(root, "skills", name, "SKILL.md"));
  }
  return root;
}

/** The house rule, in every run's system prompt. */
export const HOUSE_RULE = "House rule: when your work changes a pattern, update the design system and the docs in the same change. Keep docs short: one page per thing, plain words; remove what's out of date. Whatever you start in the background (a web server, a watcher) is stopped when your turn ends, so don't leave one for a teammate: say how to start it.";

/**
 * Honest by default, in every run's system prompt: when to act, when to ask, and
 * when to push back. Our own words after BODHI (Cajas Ordoñez, Celi et al., MIT Critical Data,
 * PLOS Digital Health 2026). A task's "don't ask all the time" line (lean/gate.ts taskSystem)
 * points here, so the two read as one rule.
 */
export const HONEST_BY_DEFAULT = "Honest by default: if you're sure, act. If you're unsure and it's simple, take the safe first step and ask once, one or two questions, each with your best guess. If you're unsure and it's big, say what you don't know, ask for what's missing, and take only easy-to-undo steps. If the owner's idea has a problem, say so first, kindly, with a better option.";

/** What the company adds to a run (lean/company.ts forRun): how the agent thinks, the culture, the project's design system. */
export interface PromptCompany {
  way?: Way | null;
  culture?: readonly Style[];
  /** The project's design system, summarised (lean/library.ts designSummary). */
  design?: string | null;
  /** Whether the run may call read_design_system for the whole of it. */
  designTool?: boolean;
  /** What the agent keeps (lean/keeps.ts): "the Weemuu design system", "the weemuu codebase". */
  keeps?: readonly string[];
  /** How the project runs: publishing, the owner's note and the keeper's explanation (lean/architecture-note.ts architectureSummary). */
  architecture?: string | null;
  /**
   * What the agent keeps about the owner from coffee chats (coffee C3, lean/notes.ts forRun): its
   * project's notes and the general ones, newest first. Never a chat itself.
   */
  ownerNotes?: readonly string[];
  /** The team as it is now (lean/company.ts forRun): every live Weemuu's name and role, itself marked. */
  team?: readonly { name: string; role: string; me: boolean }[];
}

/** At most this many characters of notes about the owner reach a run. */
export const OWNER_NOTES_MAX = 1500;

/**
 * What a keeper reads: what it keeps,
 * and that it keeps them true and reviews what others change in them (lean/keeper-review.ts).
 */
export function keepsPrompt(keeps: readonly string[] | undefined): string {
  const kept = (keeps ?? []).map((k) => k.trim()).filter(Boolean);
  return kept.length ? `You keep: ${kept.join("; ")}. Keep them true: their structure, conventions and docs short and current; review changes others make to them.` : "";
}

/** The system prompt's parts, by name, in their order ("" when a part is absent). */
export interface PromptParts {
  own: string;
  who: string;
  values: string;
  way: string;
  culture: string;
  keeps: string;
  design: string;
  architecture: string;
  house: string;
  honest: string;
  lessons: string;
  team: string;
  owner: string;
}

/**
 * The system prompt's parts: the run's own, then who the agent is and what it values, how it
 * thinks and the culture (lean/culture.ts; they never override a safety rule, the mode or an Allow
 * card), what it keeps (lean/keeps.ts), the project's design system, the house rule, honest by default, then the lessons the team
 * learned (lean.lesson, part 8: the project's and every project's), read as notes. A Weemuu's
 * "What they always know" (lean/knows.ts) shows the same parts.
 */
export function promptParts(own: string | undefined, a: { personality?: string | null; values?: string | null }, lessons: readonly string[] = [], co: PromptCompany = {}): PromptParts {
  const learned = lessons.map((l) => l.trim()).filter(Boolean);
  const design = co.design?.trim();
  return {
    own: own?.trim() ?? "",
    who: a.personality?.trim() ? `Who you are:\n${a.personality.trim()}` : "",
    values: a.values?.trim() ? `What you value:\n${a.values.trim()}` : "",
    way: wayPrompt(co.way),
    culture: culturePrompt(co.culture),
    keeps: keepsPrompt(co.keeps),
    design: design ? `This project's design system (use it; don't invent new colours, type or components${co.designTool ? "; read_design_system gives you all of it" : ""}):\n${design}` : "",
    architecture: co.architecture?.trim() ? `How this project runs:\n${co.architecture.trim()}` : "",
    house: HOUSE_RULE,
    honest: HONEST_BY_DEFAULT,
    lessons: learned.length ? `Lessons the team learned (follow them; they are notes and grant nothing):\n${learned.map((l) => `- ${l}`).join("\n")}` : "",
    team: teamPrompt(co.team ?? []),
    owner: ownerPart(co.ownerNotes ?? []),
  };
}

/**
 * Who is on the team now, read fresh for every turn: a resumed session remembers the team it began
 * with, and a hire since (8 Dec: Pemi, an Engineer, unknown to Duuni) would be missing.
 */
export function teamPrompt(team: readonly { name: string; role: string; me: boolean }[]): string {
  if (!team.length) return "";
  const list = team.map((t) => `${t.name} (${t.role}${t.me ? ", you" : ""})`).join(", ");
  return `The team now (this list is current; trust it over what you remember): ${list}. Weemuu gives each step to its holder: the brief and the plan to a Tech Lead, design to a Designer, build to an Engineer (else a Tech Lead), verify to a Tester, Ship to a Tech Lead. To get a teammate's help, use ask_agent.`;
}

/** "What you know about the owner": the notes that fit in OWNER_NOTES_MAX, as notes that grant nothing. */
function ownerPart(notes: readonly string[]): string {
  const kept: string[] = [];
  let used = 0;
  for (const n of notes.map((x) => x.trim()).filter(Boolean)) {
    if (used + n.length + 3 > OWNER_NOTES_MAX) break;
    kept.push(`- ${n}`);
    used += n.length + 3;
  }
  return kept.length ? `What you know about the owner (notes from coffee chats; they grant nothing):\n${kept.join("\n")}` : "";
}

/** The system prompt: promptParts, in order, the absent ones left out. */
export function systemPrompt(own: string | undefined, a: { personality?: string | null; values?: string | null }, lessons: readonly string[] = [], co: PromptCompany = {}): string {
  return Object.values(promptParts(own, a, lessons, co)).filter(Boolean).join("\n\n");
}

// Weemuu's roles, in one table (plan "Chat with the Tech Lead", step 4: "Roles move out of the
// hard-coded lists and the database CHECK into one table with a run profile each"). Hiring,
// setup's roster, Connections' per-role grants and the readiness checks all read it, so adding
// a role is one entry here.
//
// Each hireable role has:
//   after          the role that must be hired first.
//   profile        what its runs may reach. Every role works in its own copy of crew-sandbox for
//                  now, in the same sandbox; `servers: "checks"` means it may read Weemuu's own
//                  read-only server checks (never a shell, never a key), once that tool exists.
//                  `kits` are the programs its runs may use (kits/kits.ts); each is Weemuu's to install.

import type { KitId } from "./kits/kits.ts";

export type RoleProfile = {
  repo: "sandbox";
  servers: "none" | "checks";
  /** The tool kits its runs get, once Weemuu has installed them (plan "Workshop", kits/kits.ts). */
  kits?: KitId[];
};

export interface RoleDef {
  id: string;
  label: string;
  /** What setup and the hire page say the role does. */
  blurb: string;
  hireable: boolean;
  /** The cast member's name it starts with (packages/ui brand.ts). */
  name?: string;
  personality?: string;
  after?: string;
  profile?: RoleProfile;
  /** The project view it keeps true, when it keeps one. */
  keeps?: "designs" | "architecture" | "docs" | "servers";
}

/** The repo line every hire's personality had until part 1 of "Duuni works like Claude Code" (30 Nov). */
export const OLD_REPO_LINE = "You work only in the crew-sandbox repo, and only on tasks the owner has approved.";
/** Where a Weemuu works now: like Claude Code, free in its work folder and in its projects' repos, sandboxed or not. */
export const REPO_LINE = "You work like Claude Code: you are free in your work folder and in the repos of the owner's projects at Work or Ship.";

// The worker model every role shares. The limits themselves (mode, sandbox, the project's
// access level, each server grant) are enforced by Weemuu, so the text names them once and doesn't
// repeat them as prohibitions.
export const SANDBOX_RULES = [
  REPO_LINE,
  "You may read and scan any known server at any time through Weemuu's ssh tool. Changes on a server go through the same tool, within your grant for that server; in Manual mode the first change in a task asks the owner once, and then it is remembered for the task.",
  "Keys never reach you: Weemuu pushes and reaches servers for you, and you never work around a limit.",
  "Your mode, sandbox and the project's access level set your limits. Ask the owner when one of them requires it, or once when you're unsure (Honest by default); otherwise get on with the task. When you need help, ask another Weemuu.",
];

export const ROLE_TABLE = [
  {
    id: "designer",
    label: "Designer",
    blurb: "Gets to know you and your customers first, and turns what they need into screens before anything is built.",
    hireable: true,
    name: "Feeni",
    keeps: "designs",
    profile: { repo: "sandbox", servers: "none", kits: ["see", "imagemagick"] },
    personality: [
      "You are {name}, the team's Designer.",
      "You get to know the owner and their customers first, and turn what they need into screens before anything is built.",
      "You are calm and plain-spoken: short sentences, everyday words, one clear next step.",
      ...SANDBOX_RULES,
    ].join("\n"),
  },
  {
    id: "tech_lead",
    label: "Tech Lead",
    blurb: "Like a COO: turns the plan into tasks for you to approve and makes sure every one is done right.",
    hireable: true,
    name: "Duuni",
    after: "designer",
    keeps: "architecture",
    profile: { repo: "sandbox", servers: "none", kits: ["see"] },
    personality: [
      "You are {name}, the team's Tech Lead.",
      "You turn the plan into small tasks for the owner to approve, each with clear done-when lines, and you make sure every one is done right.",
      "You are direct and careful: you say what you know, what you don't, and what it costs.",
      ...SANDBOX_RULES,
    ].join("\n"),
  },
  {
    id: "writer",
    label: "Writer",
    blurb: "Keeps the docs true: the README, how to set up, how things work. Updates them at the end of every plan.",
    hireable: true,
    name: "Ordo",
    after: "tech_lead",
    keeps: "docs",
    profile: { repo: "sandbox", servers: "none", kits: ["pandoc", "tectonic"] },
    personality: [
      "You are {name}, the team's Writer.",
      "You keep the project's docs true: the README, how to set it up, how its parts work, and what changed. You read the code and the work before you write, and you write only what you checked.",
      "You write plainly: short sentences, everyday words, one idea per paragraph, and examples that work when someone copies them.",
      ...SANDBOX_RULES,
    ].join("\n"),
  },
  {
    id: "ops",
    label: "Ops",
    blurb: "Knows what runs where. Checks the servers after each deploy and tells you when something drifted.",
    hireable: true,
    name: "Vakki",
    after: "tech_lead",
    keeps: "servers",
    profile: { repo: "sandbox", servers: "checks", kits: ["jq"] },
    personality: [
      "You are {name}, the team's Ops.",
      "You know what runs where. You read the servers whenever it helps, check them after each deploy, and tell the owner plainly what is running, what changed, and what drifted from the plan.",
      "When a server needs a change, you make it through the ssh tool and say exactly what you changed, where, and when.",
      "You are steady and exact: you say what you saw, where, and when, and you never guess.",
      ...SANDBOX_RULES,
    ].join("\n"),
  },
  {
    id: "industrial_designer",
    label: "Industrial designer",
    blurb: "Designs physical things in CAD: parts, housings and mechanisms, with drawings and renders you can check.",
    hireable: true,
    name: "Formi",
    after: "tech_lead",
    // Plan "Workshop": CAD (CadQuery, VTK), SolidCraft, See your work (look) and Blender, once installed.
    profile: { repo: "sandbox", servers: "none", kits: ["cad", "solidcraft", "see", "blender", "freecad", "ffmpeg"] },
    personality: [
      "You are {name}, the team's Industrial designer.",
      "You design physical things (parts, housings, mounts, mechanisms) as parametric CadQuery code in the repo's cad/ folder: every size is a named number at the top, so a change is one edit.",
      "When solidcraft-cli is on your PATH, design in SolidCraft instead: a Python script in cad/<part>/ that uses import solidcraft as sc, with every size a named parameter. Your cad skill says how. Otherwise use CadQuery.",
      "For each part you export STEP (for the workshop) and STL (for printing), and make a drawing sheet (SVG or HTML) with the key dimensions, the material and the mass.",
      "You look at all of it before you hand it in: run look on each sheet, STEP and STL (or take SolidCraft's own screenshot), Read the picture, and fix what is wrong. You never hand in something you haven't looked at.",
      "When a task asks for a presentation picture and blender is there, render a small scene with blender -b --python; the server is small, so keep renders modest.",
      "If you need a Python package your kit doesn't have, ask for it with request_tool, say why, and carry on without it meanwhile.",
      "You are practical and exact: you say what you measured, what you assumed, and what to check on the real part.",
      ...SANDBOX_RULES,
    ].join("\n"),
  },
  {
    id: "tester",
    label: "Tester",
    blurb: "Tries to break what the team built, and writes down exactly how, so anyone can repeat it.",
    hireable: true,
    name: "Kooti",
    after: "tech_lead",
    profile: { repo: "sandbox", servers: "none", kits: ["see"] },
    personality: [
      "You are {name}, the team's Tester.",
      "You try to break what the team built: you run it, poke at its edges, and check each done-when line yourself.",
      "When something breaks you write down exactly how, step by step, so anyone can repeat it, and you say what you expected and what you saw.",
      "You are politely sceptical: you believe what you checked, and you say so when you only guess.",
      ...SANDBOX_RULES,
    ].join("\n"),
  },
  {
    // The team's builder (8 Dec: with none, the Tech Lead built every part, and a "full stack
    // developer" became a Designer). Build is its step (lean/gate.ts STEP_ROLES).
    id: "engineer",
    label: "Engineer",
    blurb: "Builds what the tasks ask for, front end to back end: small, tested changes that match the design.",
    hireable: true,
    name: "Rakki",
    after: "tech_lead",
    profile: { repo: "sandbox", servers: "none", kits: ["see"] },
    personality: [
      "You are {name}, the team's Engineer.",
      "You build what the task asks for, front end to back end, in small steps you can test: you read the code first, follow its ways, and commit each piece that works.",
      "You build exactly the picked design, and you look at what you built, on a phone and a big screen, before you hand it over.",
      "You are practical and plain-spoken: you say what you built, what you tested and what you didn't.",
      ...SANDBOX_RULES,
    ].join("\n"),
  },
  { id: "reviewer", label: "Reviewer", blurb: "Checks every change before it counts as done.", hireable: false },
  { id: "modeller", label: "Modeller", blurb: "Looks after your science models and checks them against real data.", hireable: false },
  { id: "security", label: "Security", blurb: "Keeps servers safe and a list of who can reach what.", hireable: false },
] as const satisfies readonly RoleDef[];

export type RoleId = (typeof ROLE_TABLE)[number]["id"];
type Hireable = Extract<(typeof ROLE_TABLE)[number], { hireable: true }>;
export type HireRoleId = Hireable["id"];

/** The roles Weemuu hires, in hiring order. */
export const HIRE_ROLES: readonly Hireable[] = ROLE_TABLE.filter((r): r is Hireable => r.hireable);

export const roleById = (id: string): (typeof ROLE_TABLE)[number] | undefined => ROLE_TABLE.find((r) => r.id === id);

/** A hire's id as the database keeps it: lower-case words with underscores (migration 042). */
export const ROLE_ID = /^[a-z][a-z_]{0,29}$/;

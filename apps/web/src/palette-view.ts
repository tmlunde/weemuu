// The / palette (plan "Terminal feel", M2): Weemuu's actions and pages as commands, filtered as
// the owner types, as in Claude Code. Pure, so it is tested; palette.ts puts it on the page.
import { rankNames, type NameEntry, type NameKind } from "@workforce/shared/names-find";

export interface Command {
  /** What the owner types, with its slash: "/tools". */
  name: string;
  /** One line on what it does. */
  what: string;
  /** A page to open, or an action to run. */
  href?: string;
  run?: () => void;
  /** "Setup": shown last, under its own heading (review 2, pchat-slash). */
  group?: "Setup";
}

/** The commands every page has: Weemuu's places and its main actions. */
export const GLOBAL_COMMANDS: Command[] = [
  { name: "/waiting", what: "Your turn: everything that waits for you, at the top of Work", href: "/work.html" },
  { name: "/projects", what: "All projects: repos, designs, what runs where", href: "/" },
  { name: "/new project", what: "Start a project under a brand, from a GitHub repo", href: "/new-project.html", group: "Setup" },
  { name: "/chats", what: "Every conversation with a Weemuu", href: "/chat.html" },
  { name: "/work", what: "Every task, by stage", href: "/work.html" },
  { name: "/team", what: "Your Weemuus, their personalities and hiring", href: "/team.html" },
  { name: "/hire", what: "Start a trial for a new Weemuu", href: "/hire.html", group: "Setup" },
  { name: "/tools", what: "What your Weemuus can use, and add any tool", href: "/tools.html" },
  { name: "/map servers", what: "Projects from what runs where", href: "/map-servers.html", group: "Setup" },
  { name: "/organise projects", what: "Move repos between projects, rename, regroup", href: "/organise.html", group: "Setup" },
  { name: "/servers", what: "What each machine runs", href: "/servers.html" },
  { name: "/connections", what: "GitHub, servers and keys Weemuu holds", href: "/connections.html" },
  { name: "/setup", what: "Claude, your company, budget and rules", href: "/setup.html" },
  { name: "/home", what: "All projects at a glance", href: "/" },
];

/** The four commands people use first, on top of the slash menu in this order. */
export const FIRST_COMMANDS = ["/plan", "/show", "/waiting", "/undo"];

/**
 * The slash menu's order: the four used first, then the other places and actions, then the
 * Setup group (/map servers, /new project, /hire) last. Stable within each part.
 */
export function slashOrder(commands: Command[]): Command[] {
  const first = FIRST_COMMANDS.flatMap((n) => commands.filter((c) => c.name === n && !c.group));
  const rest = commands.filter((c) => !first.includes(c) && !c.group);
  return [...first, ...rest, ...commands.filter((c) => c.group === "Setup")];
}

/** Tell the Tech Lead something from anywhere (the shell sets what it runs). */
/** /tell <the lead's name>, or /tell tech lead while there's no Tech Lead to name. */
export const TELL_COMMAND = (lead: string | null, run: () => void): Command => ({ name: `/tell ${(lead ?? "tech lead").toLowerCase()}`, what: `Tell ${lead ?? "the Tech Lead"} something, from any page (C)`, run });

/** The words after a leading slash, or null when the text isn't a command yet. */
/** Commands that take words after them ("/remember deploys go through ops"): typing those is a message, not a search. */
export const TEXT_COMMANDS = ["remember"];

export function commandQuery(text: string): string | null {
  if (TEXT_COMMANDS.some((c) => text.toLowerCase().startsWith(`/${c} `))) return null;
  return /^\/[^\n]{0,40}$/.test(text) ? text.slice(1).trim().toLowerCase() : null;
}

/**
 * The commands that match, best first: a name that starts with the words, then a name that holds
 * them, then one whose description does. All of them for a bare slash.
 */
export function matchCommands(commands: Command[], query: string): Command[] {
  const q = query.trim().toLowerCase();
  if (!q) return commands;
  const name = (c: Command) => c.name.slice(1).toLowerCase();
  const starts = commands.filter((c) => name(c).startsWith(q));
  const holds = commands.filter((c) => !starts.includes(c) && name(c).includes(q));
  const said = commands.filter((c) => !starts.includes(c) && !holds.includes(c) && c.what.toLowerCase().includes(q));
  return [...starts, ...holds, ...said];
}

/** One line in the ⌘K palette: what it is, its name, and a hint. */
export interface Found {
  kind: "Go to" | "Action" | "Project" | "Record" | "Repo" | "Server" | "Weemuu" | "Design" | "Ask";
  label: string;
  hint: string;
  href?: string;
  run?: () => void;
  /** Set on the "ask Duuni" line: the words to hand over. */
  ask?: string;
}

const RECORD = /^[A-Z][A-Z0-9]{1,4}-\d{1,6}(\.[dD]?\d{1,2})?$/;

/**
 * What ⌘K finds for the words typed: a name like PHO-12 opens its record; "/" lists actions as
 * in a composer; anything else finds pages and actions, then projects by name. With nothing
 * found, the last line hands the words to the Tech Lead instead.
 */
export function findAll(text: string, o: { commands: Command[]; projects: { id: string; name: string; brand: string | null; href: string }[]; lead: string | null; names?: readonly NameEntry[] }): Found[] {
  const t = text.trim();
  const fromCommand = (c: Command): Found => ({ kind: c.run ? "Action" : "Go to", label: c.name, hint: c.what, ...(c.href ? { href: c.href } : {}), ...(c.run ? { run: c.run } : {}) });
  if (t.startsWith("/")) return matchCommands(o.commands, commandQuery(t) ?? t.slice(1).toLowerCase()).map(fromCommand);
  const out: Found[] = [];
  const upper = t.toUpperCase();
  if (RECORD.test(upper)) out.push({ kind: "Record", label: upper, hint: "Open its record", href: `/n.html?${encodeURIComponent(upper)}` });
  out.push(...matchCommands(o.commands, t.toLowerCase()).map(fromCommand));
  const q = t.toLowerCase();
  out.push(
    ...o.projects
      .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.brand ?? "").toLowerCase().includes(q))
      .map((p): Found => ({ kind: "Project", label: p.name, hint: p.brand ?? "Project", href: p.href })),
  );
  // Then names from the composer's list and ranking (mentions choice 23): repos, servers, Weemuus, designs.
  if (t && o.names) out.push(...nameFinds(o.names, t));
  if (t && o.lead) out.push({ kind: "Ask", label: `Ask ${o.lead}: “${t.length > 60 ? `${t.slice(0, 59)}…` : t}”`, hint: "In the thread", ask: t });
  return out;
}

const NAME_KIND: Partial<Record<NameKind, { kind: Found["kind"]; hint: string }>> = {
  repo: { kind: "Repo", hint: "On GitHub, not connected" },
  server: { kind: "Server", hint: "Server" },
  weemuu: { kind: "Weemuu", hint: "Chat" },
  design: { kind: "Design", hint: "Design" },
};

/** ⌘K's names after pages and actions: three per kind, by the @ list's ranking; projects are listed already. */
export function nameFinds(names: readonly NameEntry[], text: string): Found[] {
  const q = text.trim().replace(/^@/, "");
  if (!q) return [];
  return rankNames(names, q).flatMap((g) => {
    const k = NAME_KIND[g.kind];
    if (!k) return [];
    return g.entries.map((e): Found => {
      const v = e.id.slice(e.id.indexOf(":") + 1);
      const href = g.kind === "weemuu" ? `/chat.html?agent=${encodeURIComponent(v)}` : g.kind === "server" ? `/servers.html#${encodeURIComponent(v)}` : g.kind === "repo" ? "/connections.html" : "/library.html";
      return { kind: k.kind, label: e.name, hint: (e as { role?: string }).role ?? k.hint, href };
    });
  });
}

// A Weemuu's commands get an Allow card, and Allow sticks (docs/plans/stuck-work.md §3). Every task
// and thread run (not plan, not auto) runs claude with --permission-prompt-tool mcp__crew__permission
// (runs/args.ts), so what its allow list neither allows nor denies comes here instead of being refused
// in silence. Claude Code asks with {tool_name, input, tool_use_id} and takes {behavior: "allow",
// updatedInput} or {behavior: "deny", message}. The deny lists still win: they are checked before
// this is asked. A safety rule (scripts/lib/safety.ts).
//   decide()     1. local, contained work in the run's own folder runs (localSafe): cd or git -C into
//                   it, git's local commands, reading and listing, mkdir and touch inside it
//                2. an earlier Allow of the owner's covers it (command_grant: this scope, or Always
//                   for this Weemuu; an exact command, or a prefix such as npm ci …): it runs
//                3. else one Allow card (a question item with payload.command; the same command in
//                   the same scope never asks twice), and no for now: the Weemuu is resumed with
//                   the answer (lean/chats.ts resume)
//   grant()      the owner's answer on that card (lean/items.ts answer, in its transaction)
//   end()        Undo, or its task done (lean/items.ts undo, endScope)
import type pg from "pg";
import { isAbsolute, normalize, resolve, sep } from "node:path";
import { scopeOf, scopeWords, type LeanItems } from "./items.ts";

export type Decision = { behavior: "allow"; updatedInput: Record<string, unknown> } | { behavior: "deny"; message: string };
export type CommandAsk = { tool: string; command: string; scope: string; rules: { option: number; kind: "exact" | "prefix"; pattern: string; always: boolean }[] };

/** Open command cards one Weemuu may have in one scope before a new command is refused without one. */
export const MAX_OPEN_ASKS = 3;
const MAX_COMMAND = 2000;

/** What a tool call is, as one line the owner reads and a grant matches; null: not a thing to grant. */
export function commandOf(tool: string, input: Record<string, unknown>): string | null {
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  switch (tool) {
    case "Bash":
      return s(input.command)?.replace(/\s+\n/g, "\n").slice(0, MAX_COMMAND) ?? null;
    case "Read":
    case "Edit":
    case "MultiEdit":
    case "Write":
    case "NotebookEdit":
      return s(input.file_path) ?? s(input.notebook_path);
    case "WebFetch":
      return s(input.url);
    case "Glob":
    case "Grep":
      return s(input.path) ?? s(input.pattern);
    default:
      return null;
  }
}

/** Shell syntax a prefix grant never covers, and local-safe never runs: redirects, substitution, newlines. */
const UNSAFE = /[`<>\n]|\$\(|\$\{/;
/** Harmless redirects of output and errors, taken out before the check. */
const QUIET = /\s+(?:2>&1|[12]?>\s*\/dev\/null)(?=\s|$|[;|&])/g;
/** Commands one after another or piped: the parts, each checked on its own. Quotes aren't parsed, so an operator in quotes makes a part that fails, which asks: the safe side. */
const parts = (cmd: string) => cmd.split(/\s*(?:&&|\|\||;|\|)\s*/).filter(Boolean);
const words = (part: string) => part.trim().split(/\s+/).map((w) => w.replace(/^(['"])(.*)\1$/, "$2"));

const READ_ONLY = new Set(["ls", "cat", "head", "tail", "wc", "sort", "uniq", "diff", "pwd", "which", "file", "stat", "du", "tree", "echo", "printf", "true", "basename", "dirname", "realpath", "grep", "egrep", "fgrep", "rg", "jq", "cut", "tr", "nl", "column", "test", "date"]);
/** git's commands that stay in the copy: never push, pull, fetch, clone, remote, config or submodule. */
const LOCAL_GIT = new Set(["status", "diff", "log", "show", "add", "commit", "switch", "checkout", "branch", "restore", "rev-parse", "rm", "mv", "stash", "ls-files", "blame", "grep", "reset", "merge", "cherry-pick", "describe", "shortlog", "tag", "rebase", "revert", "clean", "apply", "format-patch", "am", "cat-file", "rev-list", "merge-base", "show-ref", "for-each-ref"]);

const inside = (path: string, roots: readonly string[]) => roots.some((r) => path === r || path.startsWith(r.endsWith(sep) ? r : r + sep));

/**
 * Local, contained work in the run's own folders (`roots`, the first is where it starts): runs
 * without a card. Each part of a compound command must be one of: cd into a root; git (with -C
 * into a root, no -c) running a local command; a reading command; find without -exec or -delete;
 * sed -n without -i; mkdir or touch inside a root; node, npm, npx, python3 asking their version.
 */
export function localSafe(command: string, roots: readonly string[]): boolean {
  if (!roots.length) return false;
  const cmd = command.replace(QUIET, "");
  if (!cmd.trim() || UNSAFE.test(cmd)) return false;
  let here = normalize(roots[0]!);
  const at = (p: string) => normalize(isAbsolute(p) ? p : resolve(here, p));
  for (const part of parts(cmd)) {
    const w = words(part);
    const [head, ...rest] = w;
    if (!head) return false;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(head)) return false;
    if (head === "cd") {
      if (rest.length !== 1) return false;
      const to = at(rest[0]!);
      if (!inside(to, roots)) return false;
      here = to;
      continue;
    }
    if (head === "git") {
      let i = 0;
      while (rest[i]?.startsWith("-")) {
        if (rest[i] === "-C") {
          const to = rest[i + 1] ? at(rest[i + 1]!) : null;
          if (!to || !inside(to, roots)) return false;
          i += 2;
        } else if (rest[i] === "--no-pager") i += 1;
        else return false;
      }
      if (!inside(here, roots) || !LOCAL_GIT.has(rest[i] ?? "")) return false;
      if (rest.slice(i).some((a) => a.startsWith("--exec") || a === "-x" || a === "-O" || a.startsWith("--open-files-in-pager") || a.startsWith("--ext-diff") || a.startsWith("--upload-pack") || a.startsWith("--receive-pack"))) return false;
      continue;
    }
    if (READ_ONLY.has(head)) {
      // The few reading commands that can run or write something: rg's preprocessor, sort's output file.
      if (head === "rg" && rest.some((a) => a.startsWith("--pre"))) return false;
      if (head === "sort" && rest.some((a) => a === "-o" || a.startsWith("--output"))) return false;
      continue;
    }
    if (head === "find") {
      if (rest.some((a) => ["-exec", "-execdir", "-delete", "-ok", "-okdir", "-fprint", "-fprintf", "-fls"].includes(a))) return false;
      continue;
    }
    if (head === "sed") {
      if (!rest.includes("-n") || rest.some((a) => a.startsWith("-i") || a === "--in-place" || /(^|;)\s*w\s/.test(a))) return false;
      continue;
    }
    if (head === "mkdir" || head === "touch") {
      const paths = rest.filter((a) => !a.startsWith("-"));
      if (!paths.length || !paths.every((p) => inside(at(p), roots))) return false;
      continue;
    }
    if (["node", "npm", "npx", "python3", "python", "pnpm", "yarn", "java", "gradle"].includes(head) && rest.length === 1 && ["-v", "--version", "-version"].includes(rest[0]!)) continue;
    return false;
  }
  return true;
}

/** A command's prefix grant: its program and, when the next word is a subcommand, that word (npm ci, git fetch). Null for a compound or unsafe command. */
export function prefixOf(command: string): string | null {
  const c = command.trim();
  if (UNSAFE.test(c) || parts(c).length !== 1 || /&|\|/.test(c)) return null;
  const [a, b] = c.split(/\s+/);
  if (!a || /=/.test(a)) return null;
  return b && /^[a-z][a-z0-9:_-]{0,30}$/.test(b) ? `${a} ${b}` : a;
}

/** Whether a grant covers the command: the same command, or (prefix) the prefix and any arguments, never past a pipe or a second command. */
export function covers(g: { kind: "exact" | "prefix"; pattern: string }, command: string): boolean {
  const c = command.trim().replace(/\s+/g, " ");
  if (g.kind === "exact") return c === g.pattern.trim().replace(/\s+/g, " ");
  if (UNSAFE.test(c) || /&|\||;/.test(c)) return false;
  return c === g.pattern || c.startsWith(`${g.pattern} `);
}

export interface CommandAskDeps {
  pool: pg.Pool;
  schema: string;
  items: Pick<LeanItems, "raise">;
  /** The run's folders: where it works (run.cwd) and the other copies it may use; its thread, task and project. */
  runOf: (runId: string) => Promise<{ roots: string[]; chatId: string | null; taskRef: string | null; projectId: string | null } | null>;
  agentName: (agentId: string) => Promise<string>;
  log?: (line: string) => void;
}

export function createCommandAsks(d: CommandAskDeps) {
  const s = d.schema;
  const deny = (message: string): Decision => ({ behavior: "deny", message });

  return {
    /** The prompt tool's answer for one tool call of a run (task-tools.ts permission). */
    async decide(caller: { runId: string; agentId: string }, body: Record<string, unknown>): Promise<Decision> {
      const tool = typeof body.tool_name === "string" ? body.tool_name : "";
      const input = body.input && typeof body.input === "object" && !Array.isArray(body.input) ? (body.input as Record<string, unknown>) : null;
      if (!tool || !input) return deny("Weemuu couldn't read what this was. Don't try it again.");
      if (tool.startsWith("mcp__")) return deny(`${tool} isn't one of your tools in this run.`);
      const run = await d.runOf(caller.runId);
      if (!run) return deny("This run is over.");
      const command = commandOf(tool, input);
      if (!command) return deny(`${tool} isn't allowed in this run, and it isn't something the owner can allow from here.`);
      if (tool === "Bash" && localSafe(command, run.roots)) return { behavior: "allow", updatedInput: input };
      const scope = scopeOf({ taskRef: run.taskRef, chatId: run.chatId, runId: caller.runId });
      const live = (await d.pool.query<{ kind: "exact" | "prefix"; pattern: string }>(`SELECT kind, pattern FROM ${s}.command_grant WHERE agent_id = $1 AND tool = $2 AND ended_at IS NULL AND scope IN ($3, '*')`, [caller.agentId, tool, scope])).rows;
      if (live.some((g) => covers(g, command))) return { behavior: "allow", updatedInput: input };
      const asked = (await d.pool.query<{ state: string; choice: string | null }>(
        `SELECT state, answer->>'choice' AS choice FROM ${s}.item WHERE kind = 'question' AND agent_id = $1 AND payload->'command'->>'scope' = $2 AND payload->'command'->>'tool' = $3 AND payload->'command'->>'command' = $4 ORDER BY created_at DESC LIMIT 1`,
        [caller.agentId, scope, tool, command],
      )).rows[0];
      if (asked?.state === "open" || asked?.state === "undone") return deny(`The owner has this ask already, in Needs you. Don't look for another way to do it: go on with work that doesn't need it, or end your turn; Weemuu brings you back with their answer.`);
      if (asked?.state === "no" || (asked?.state === "yes" && asked.choice === "No")) return deny(`The owner said no to this for ${scopeWords(scope)}. Don't try it, or another way to do the same, again.`);
      const open = (await d.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${s}.item WHERE kind = 'question' AND state = 'open' AND agent_id = $1 AND payload->'command'->>'scope' = $2`, [caller.agentId, scope])).rows[0]!.n;
      if (open >= MAX_OPEN_ASKS) return deny(`${open} of your commands are waiting for the owner already. End your turn now: Weemuu brings you back with their answers.`);
      const name = await d.agentName(caller.agentId);
      const prefix = tool === "Bash" ? prefixOf(command) : null;
      const where = run.taskRef ?? "this conversation";
      const rule = prefix && prefix !== command ? { kind: "prefix" as const, pattern: prefix, words: `\`${prefix} …\` commands` } : { kind: "exact" as const, pattern: command, words: "this exact command" };
      const options = [`Allow for ${where}`, `Always allow for ${name}`, "No"];
      const ask: CommandAsk = { tool, command, scope, rules: [{ option: 0, kind: rule.kind, pattern: rule.pattern, always: false }, { option: 1, kind: rule.kind, pattern: rule.pattern, always: true }] };
      const shown = command.length > 120 ? `${command.slice(0, 119)}…` : command;
      const item = await d.items.raise({
        kind: "question",
        title: `${name} wants to ${tool === "Bash" ? "run" : tool === "WebFetch" ? "fetch" : tool.toLowerCase()}: ${shown}`.slice(0, 200),
        why: `Its mode asks before this. ${options[0]} lets ${name} run ${rule.words} until ${where} is done; ${options[1]} lets it everywhere, until you undo it. The full command:\n${command}`.slice(0, 4000),
        agentId: caller.agentId,
        runId: caller.runId,
        chatId: run.chatId,
        projectId: run.projectId,
        taskRef: run.taskRef,
        payload: { options, recommended: 0, command: ask },
      });
      d.log?.(`command ask ${item.id}: ${name} in ${scope}: ${tool} ${shown}`);
      return deny(`Weemuu asked the owner to allow this (an Allow card in Needs you). Don't look for another way to do it: go on with work that doesn't need it, or end your turn; Weemuu brings you back with their answer.`);
    },
  };
}

/**
 * The owner's answer on a command card (lean/items.ts answer, in its transaction): the grant its
 * option names, if any. Returns what the task log says.
 */
export async function grantCommand(c: Pick<pg.PoolClient, "query">, s: string, o: { itemId: string; agentId: string; ask: CommandAsk; option: number; at: Date }): Promise<string | null> {
  const r = o.ask.rules.find((x) => x.option === o.option);
  if (!r) return null;
  await c.query(`INSERT INTO ${s}.command_grant (agent_id, scope, tool, kind, pattern, item_id, granted_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [o.agentId, r.always ? "*" : o.ask.scope, o.ask.tool, r.kind, r.pattern, o.itemId, o.at]);
  return `${r.kind === "prefix" ? `${r.pattern} …` : r.pattern.slice(0, 200)} ${r.always ? "always" : `for ${scopeWords(o.ask.scope)}`}`;
}

/** A command card read back from its payload; null when it isn't one. */
export function commandAskOf(payload: Record<string, unknown>): CommandAsk | null {
  const a = payload.command as Partial<CommandAsk> | undefined;
  if (!a || typeof a !== "object" || typeof a.tool !== "string" || typeof a.command !== "string" || typeof a.scope !== "string" || !Array.isArray(a.rules)) return null;
  const rules = a.rules.filter((r) => r && typeof r.option === "number" && (r.kind === "exact" || r.kind === "prefix") && typeof r.pattern === "string" && typeof r.always === "boolean");
  return { tool: a.tool, command: a.command, scope: a.scope, rules };
}

export type CommandAsks = ReturnType<typeof createCommandAsks>;

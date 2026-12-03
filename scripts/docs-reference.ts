// pnpm docs:reference: writes the reference pages that come from the code, so nobody types them.
//   apps/docs/pages/reference/agent-tools.md   from TOOLS (packages/agent-tools/src/mcp.ts) and names.ts
//   apps/docs/public/reference/agent-tools.json the same, as data
//   apps/docs/pages/reference/settings.md      from .env.example
//   apps/docs/pages/reference/commands.md      from package.json and the first comment of scripts/<x>.ts
// tests/docs.test.ts fails when these differ from a fresh run: change the source, then run this.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { TOOLS, type ToolDef } from "../packages/agent-tools/src/mcp.ts";
import { GUEST_TOOLS, LEAN_CHAT_TOOLS, LEAN_COFFEE_TOOLS, LEAN_GRANTABLE_TOOLS, LEAN_TASK_TOOLS, PLAN_SAFE_TOOLS } from "../packages/agent-tools/src/names.ts";
import { ROOT } from "./lib/run.ts";

type Prop = { type?: string; description?: string; maxLength?: number; minLength?: number; enum?: unknown[]; items?: Prop; maxItems?: number };

/** Where a tool is offered, in words, from the lists in names.ts that today's runs use. */
const OFFERED: { where: string; list: readonly string[] }[] = [
  { where: "a task", list: LEAN_TASK_TOOLS },
  { where: "a chat", list: LEAN_CHAT_TOOLS },
  { where: "a coffee chat", list: LEAN_COFFEE_TOOLS },
  { where: "a guest's answer", list: GUEST_TOOLS },
  { where: "given on Tools", list: LEAN_GRANTABLE_TOOLS },
];

const HEAD = (title: string, summary: string, covers: string[], generated: string, order: number) =>
  `---\ntitle: ${JSON.stringify(title)}\nsummary: ${JSON.stringify(summary)}\nkind: reference\nbuilders: true\norder: ${order}\ngenerated: ${generated}\ncovers:\n${covers.map((c) => `  - ${c}`).join("\n")}\n---\n\n<!-- Written by pnpm docs:reference. Don't edit: change ${generated} and run it again. -->\n\n`;

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ");

function typeOf(p: Prop): string {
  if (p.enum) return p.enum.map((v) => JSON.stringify(v)).join(" or ");
  if (p.type === "array") return `list of ${p.items ? typeOf(p.items) : "values"}${p.maxItems ? `, up to ${p.maxItems}` : ""}`;
  if (p.type === "string" && p.maxLength) return `text, up to ${p.maxLength}`;
  return p.type ?? "value";
}

export function offeredIn(name: string): string[] {
  return OFFERED.filter((o) => o.list.includes(name)).map((o) => o.where);
}

export function toolsMarkdown(tools: ToolDef[] = TOOLS): string {
  const used = tools.filter((t) => offeredIn(t.name).length > 0).sort((a, b) => a.name.localeCompare(b.name));
  let out = HEAD(
    "Agent tools",
    "Every tool a Weemuu can call in this release: what it does, its fields, and where it is offered.",
    ["packages/agent-tools/src/mcp.ts", "packages/agent-tools/src/names.ts"],
    "packages/agent-tools/src/mcp.ts",
    10,
  );
  out += "A Weemuu runs Claude Code. On top of Claude Code's own tools it gets these, from Weemuu. Each call goes to Weemuu with the run's own token, so a Weemuu can only act on its own task and chat. Nothing here pushes code, changes a server or spends money without the owner's yes.\n\n";
  out += "| Tool | Offered in | Plan mode |\n|---|---|---|\n";
  for (const t of used) out += `| [\`${t.name}\`](#${t.name.replace(/_/g, "-")}) | ${offeredIn(t.name).join(", ")} | ${(PLAN_SAFE_TOOLS as readonly string[]).includes(t.name) ? "Yes" : "No"} |\n`;
  for (const t of used) {
    out += `\n## ${t.name}\n\n${t.description.trim()}\n\n`;
    const props = Object.entries(t.inputSchema.properties) as [string, Prop][];
    if (props.length === 0) {
      out += "No fields.\n";
      continue;
    }
    out += "| Field | Type | Required | What it is |\n|---|---|---|---|\n";
    for (const [k, p] of props) out += `| \`${k}\` | ${cell(typeOf(p))} | ${t.inputSchema.required.includes(k) ? "Yes" : "No"} | ${cell(p.description ?? "")} |\n`;
  }
  return out;
}

export function toolsJson(tools: ToolDef[] = TOOLS): string {
  const used = tools.filter((t) => offeredIn(t.name).length > 0).sort((a, b) => a.name.localeCompare(b.name));
  return `${JSON.stringify(
    used.map((t) => ({ name: t.name, description: t.description, offeredIn: offeredIn(t.name), planMode: (PLAN_SAFE_TOOLS as readonly string[]).includes(t.name), inputSchema: t.inputSchema })),
    null,
    2,
  )}\n`;
}

/** .env.example: each comment block explains the keys under it; "# KEY=" is a key left unset. */
export function settingsMarkdown(envExample: string): string {
  let out = HEAD("Settings", "Every setting in .env: what it does and its value when you leave it as it is.", [".env.example"], ".env.example", 20);
  out += "A Weemuu install keeps its settings in `.env` beside the code. The installer writes it; you rarely need to touch it. Change one, then restart Weemuu.\n\n";
  out += "| Setting | Value as shipped | What it does |\n|---|---|---|\n";
  let notes: string[] = [];
  let last = "";
  for (const raw of envExample.split("\n")) {
    const line = raw.trim();
    const key = /^#?\s*([A-Z][A-Z0-9_]+)=(.*)$/.exec(line);
    if (key) {
      const what = notes.join(" ").trim() || last;
      out += `| \`${key[1]}\` | ${key[2] ? `\`${cell(key[2])}\`` : "empty"} | ${cell(what)} |\n`;
      if (notes.length) last = what;
      notes = [];
    } else if (line.startsWith("#")) {
      notes.push(line.replace(/^#\s?/, ""));
    } else if (!line) {
      notes = [];
      last = "";
    }
  }
  return out;
}

/** The first comment block of scripts/<x>.ts, if the script is one. */
function scriptLine(cmd: string): string {
  const m = /^node scripts\/([\w-]+)\.ts/.exec(cmd);
  if (!m) return "";
  const f = join(ROOT, "scripts", `${m[1]}.ts`);
  if (!existsSync(f)) return "";
  const lines: string[] = [];
  for (const l of readFileSync(f, "utf8").split("\n")) {
    if (!l.startsWith("//")) break;
    lines.push(l.replace(/^\/\/\s?/, ""));
  }
  const text = lines.join(" ").replace(/\s+/g, " ").trim();
  const first = text.split(/(?<=\.)\s/)[0] ?? "";
  return first.length > 220 ? `${first.slice(0, first.lastIndexOf(" ", 220))} …` : first;
}

/** Commands that run a tool, not a script of ours, said in words. */
const KNOWN: Record<string, string> = {
  typecheck: "Type-checks every package and the scripts.",
  lint: "ESLint over the repo.",
  test: "Every unit and repo test (Vitest).",
  audit: "Fails on any known moderate or worse vulnerability in the dependencies.",
  secrets: "Gitleaks over the whole git history.",
  a11y: "Builds the web app and runs the browser checks (axe and layout) at phone, touch and desktop sizes.",
  check: "Everything CI runs: typecheck, lint, test, audit, secrets, a11y.",
  dev: "Runs every app in development mode, rebuilt as you edit.",
  smoke: "The whole stack end to end on a clean machine, as CI runs it.",
  "docs:shots": "Retakes the docs' screenshots: Playwright on the built web app with faked data.",
};

export function commandsMarkdown(pkg: { scripts: Record<string, string> }): string {
  let out = HEAD("Commands", "Every pnpm command in the weemuu repo, and what it runs.", ["package.json", "scripts"], "package.json", 30);
  out += "Run these in the weemuu folder, for example `pnpm check`. They are for people working on weemuu itself; an installed Weemuu needs none of them.\n\n";
  out += "| Command | Runs | What it does |\n|---|---|---|\n";
  for (const [k, v] of Object.entries(pkg.scripts)) out += `| \`pnpm ${k}\` | \`${cell(v)}\` | ${cell(KNOWN[k] ?? scriptLine(v))} |\n`;
  return out;
}

/** Every generated file, by its path in the repo, with its content. */
export function generated(): Record<string, string> {
  return {
    "apps/docs/pages/reference/agent-tools.md": toolsMarkdown(),
    "apps/docs/public/reference/agent-tools.json": toolsJson(),
    "apps/docs/pages/reference/settings.md": settingsMarkdown(readFileSync(join(ROOT, ".env.example"), "utf8")),
    "apps/docs/pages/reference/commands.md": commandsMarkdown(JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"))),
  };
}

if (import.meta.main) {
  for (const [file, text] of Object.entries(generated())) {
    mkdirSync(dirname(join(ROOT, file)), { recursive: true });
    writeFileSync(join(ROOT, file), text);
    console.log(`wrote ${file}`);
  }
}

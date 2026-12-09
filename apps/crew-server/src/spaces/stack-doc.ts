// The stack page (9 Dec, the owner: docs and where it runs kept true as the team codes, "very
// minimal, a strict template, adaptable for frontends, machines, APIs"): one file per repo,
// docs/README.md, with one block per thing that runs. A block is a "## Name" heading and fixed
// one-line fields, nothing else:
//
//   ## Sky view
//   kind: frontend
//   what: The painted 360° sky and tomorrow's light
//   runs: https://app.earnest.io
//   deploy: Amplify, from main
//   needs: lumen-api, solar-api
//   config: VITE_API_URL
//   check: https://app.earnest.io/
//
// Weemuu reads it itself (no agent, nothing run) into the Architecture view (spaces/architecture.ts)
// and Show's facts; a hand-in that changes what runs without its block is refused (lean/ship.ts).
// Text before the first block is the page's own (a title, one line); a block allows no prose.
// config takes setting names only: a value there could be a secret, so a line with one is refused.
import { posix } from "node:path";

export const STACK_DOC = "docs/README.md";
export const STACK_KINDS = ["frontend", "api", "machine", "worker", "data"] as const;
export type StackKind = (typeof STACK_KINDS)[number];
export const STACK_FIELDS = ["kind", "what", "runs", "deploy", "needs", "config", "check"] as const;
type Field = (typeof STACK_FIELDS)[number];

export type StackBlock = { name: string; kind: StackKind; what: string | null; runs: string | null; deploy: string | null; needs: string[]; config: string[]; check: string | null; line: number };
export type StackDoc = { blocks: StackBlock[]; problems: string[] };

export const STACK_LIMITS = { blocks: 20, value: 200, list: 12, problems: 10 } as const;
const SETTING = /^[A-Z][A-Z0-9_]{0,79}$/;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const listOf = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean);

/** Reads the page strictly: the blocks it can trust, and each line that leaves the template, as a sentence. */
export function parseStackDoc(text: string): StackDoc {
  const blocks: StackBlock[] = [];
  const problems: string[] = [];
  const say = (s: string) => void (problems.length < STACK_LIMITS.problems && problems.push(clip(s, 300)));
  let cur: (Partial<Record<Field, string>> & { name: string; line: number }) | null = null;
  let fenced = false;
  const close = () => {
    if (!cur) return;
    const c = cur;
    cur = null;
    if (!c.kind) return say(`${STACK_DOC}: "${c.name}" has no kind line (kind: ${STACK_KINDS.join(" | ")}).`);
    if (!(STACK_KINDS as readonly string[]).includes(c.kind)) return say(`${STACK_DOC}: "${c.name}" has kind "${c.kind}"; it is one of ${STACK_KINDS.join(", ")}.`);
    if (blocks.some((b) => b.name.toLowerCase() === c.name.toLowerCase())) return say(`${STACK_DOC}: two blocks are called "${c.name}".`);
    if (blocks.length >= STACK_LIMITS.blocks) return say(`${STACK_DOC}: more than ${STACK_LIMITS.blocks} blocks; the rest aren't read.`);
    const config = c.config ? listOf(c.config) : [];
    const bad = config.filter((x) => !SETTING.test(x));
    if (bad.length) say(`${STACK_DOC}: "${c.name}" config takes setting names only (LIKE_THIS), never values: ${clip(bad.map((x) => x.split(/[=:\s]/)[0] || "a setting").join(", "), 80)} left out.`);
    blocks.push({
      name: c.name,
      kind: c.kind as StackKind,
      what: c.what ?? null,
      runs: c.runs ?? null,
      deploy: c.deploy ?? null,
      needs: c.needs ? listOf(c.needs).slice(0, STACK_LIMITS.list) : [],
      config: config.filter((x) => SETTING.test(x)).slice(0, STACK_LIMITS.list),
      check: c.check ?? null,
      line: c.line,
    });
  };
  const lines = text.split(/\r?\n/);
  for (const [i, raw] of lines.entries()) {
    const line = raw.trimEnd();
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const head = /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (head) {
      close();
      cur = { name: clip(head[1]!.trim(), 80), line: i + 1 };
      continue;
    }
    if (/^#\s/.test(line)) {
      close();
      continue;
    }
    if (!cur || !line.trim() || /^\s*<!--.*-->\s*$/.test(line)) continue;
    const f = /^\s*[-*]?\s*([a-z]+)\s*:\s*(.*)$/i.exec(line);
    const key = f?.[1]!.toLowerCase();
    if (!f || !(STACK_FIELDS as readonly string[]).includes(key!)) {
      say(`${STACK_DOC}:${i + 1}: "${clip(line.trim(), 60)}" isn't a template line (${STACK_FIELDS.join(", ")}); keep prose out of blocks.`);
      continue;
    }
    const k = key as Field;
    const v = f[2]!.trim();
    if (!v) continue;
    if (cur[k] !== undefined) {
      say(`${STACK_DOC}:${i + 1}: "${cur.name}" has ${k} twice.`);
      continue;
    }
    if (v.length > STACK_LIMITS.value) say(`${STACK_DOC}:${i + 1}: "${cur.name}" ${k} is longer than one short line; it is cut.`);
    cur[k] = k === "kind" ? v.toLowerCase() : clip(v, STACK_LIMITS.value);
  }
  close();
  return { blocks, problems };
}

/** A web address in a runs or check line, or null: what Show links to and the live check can fetch. */
export function urlIn(v: string | null): string | null {
  const m = v ? /\bhttps?:\/\/[^\s<>"')]+/i.exec(v) : null;
  return m ? m[0].replace(/[.,;]+$/, "") : null;
}

/**
 * Files that change what runs, where, or how it gets there: when a hand-in touches one of these
 * and not the stack page, the page is likely out of date.
 */
const RUNS_NAMES = new Set([
  "package.json",
  "dockerfile",
  "containerfile",
  "procfile",
  "amplify.yml",
  "netlify.toml",
  "vercel.json",
  "fly.toml",
  "render.yaml",
  "app.yaml",
  "caddyfile",
  "nginx.conf",
  ".env.example",
  "requirements.txt",
  "pyproject.toml",
  "go.mod",
  "cargo.toml",
  "ecosystem.config.js",
  "ecosystem.config.cjs",
]);
export function changesWhatRuns(path: string): boolean {
  const p = posix.normalize(path.replace(/\\/g, "/"));
  const name = posix.basename(p).toLowerCase();
  if (p.split("/").some((x) => x === "node_modules" || x === "fixtures" || x === "test" || x === "tests")) return false;
  if (RUNS_NAMES.has(name)) return true;
  if (/^(docker-)?compose(\.[\w.-]+)?\.ya?ml$/.test(name) || name.endsWith(".service") || name.endsWith(".timer") || name.endsWith(".caddyfile")) return true;
  if (/^(vite|next|nuxt|astro|svelte)\.config\.[cm]?[jt]s$/.test(name)) return true;
  if (/(^|\/)(deploy|infra|ops|nginx|sites-available|sites-enabled)\//i.test(p)) return true;
  return false;
}

/**
 * The hand-in's rule: what it changes in what runs comes with the stack page, and the page keeps
 * to the template. Answers the reason it is refused, or null.
 */
export function stackRule(files: string[], page: string | null): string | null {
  const touched = files.includes(STACK_DOC);
  const runs = files.filter(changesWhatRuns);
  if (runs.length && !touched) {
    return `This changes what runs (${clip(runs.slice(0, 4).join(", "), 160)}) but not ${STACK_DOC}. Bring its block up to date in the same commit (one block per thing that runs: ## Name, then kind, what, runs, deploy, needs, config, check, one short line each; config names only). Then hand_in again.`;
  }
  if (page === null) return runs.length ? `${STACK_DOC} is missing: add it, one block per thing that runs. Then hand_in again.` : null;
  const doc = parseStackDoc(page);
  if (touched && doc.problems.length) return `${STACK_DOC} leaves the template: ${doc.problems.slice(0, 3).join(" ")} Fix it, then hand_in again.`;
  if (touched && !doc.blocks.length) return `${STACK_DOC} has no block yet: one per thing that runs (## Name, then kind: ${STACK_KINDS.join(" | ")}, and what, runs, deploy, needs, config, check). Then hand_in again.`;
  return null;
}

/** The page a new repo starts with (lean/task-setup.ts seedFiles): its title, one line, and its blocks. */
export function stackPage(name: string, blocks: Omit<StackBlock, "line">[]): string {
  const out = [`# ${name}`, "", "What runs, where, and how it gets there: one block per thing that runs, fixed lines only (kind, what, runs, deploy, needs, config, check). Kept true with every change."];
  for (const b of blocks) {
    out.push("", `## ${b.name}`, `kind: ${b.kind}`);
    if (b.what) out.push(`what: ${b.what}`);
    if (b.runs) out.push(`runs: ${b.runs}`);
    if (b.deploy) out.push(`deploy: ${b.deploy}`);
    if (b.needs.length) out.push(`needs: ${b.needs.join(", ")}`);
    if (b.config.length) out.push(`config: ${b.config.join(", ")}`);
    if (b.check) out.push(`check: ${b.check}`);
  }
  return `${out.join("\n")}\n`;
}

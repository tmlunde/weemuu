// A run's trail (watched live, the way Claude Code's terminal shows it): the
// steps crew-server reads from claude's stream-json (lean/trail.ts), grouped for the page. Pure.
//   - each call is "Tool(main argument)" with "⎿ short result" under it
//   - runs of the same plain kind (reading, shell commands) fold to one quiet line, "Read 4
//     files", "Ran 3 shell commands"; while live, the newest group stays open
//   - the Weemuu's own words sit between the steps
// Used by a thread, a Weemuu↔Weemuu thread and, later, the Work page.

export type TrailItem = { t: "say"; text: string } | { t: "step"; id: string; tool: string; arg: string; result: string | null; ok: boolean | null };
export type Step = Extract<TrailItem, { t: "step" }>;
export type Block = { kind: "say"; text: string } | { kind: "step"; step: Step; current: boolean } | { kind: "group"; label: string; steps: Step[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
export function isTrailItem(v: unknown): v is TrailItem {
  if (!isObj(v)) return false;
  if (v.t === "say") return typeof v.text === "string";
  return v.t === "step" && typeof v.id === "string" && typeof v.tool === "string" && typeof v.arg === "string" && (v.result === null || typeof v.result === "string") && (v.ok === null || typeof v.ok === "boolean");
}
/** The items that have the right shape; anything else is left out. */
export const trailFrom = (v: unknown): TrailItem[] => (Array.isArray(v) ? v.filter(isTrailItem) : []);

/** "Bash(git log -S PG_POOL_SIZE)", "ssh(photon02, uptime)". */
export const stepLine = (s: Step) => (s.arg ? `${s.tool}(${s.arg})` : s.tool);

const KIND: Record<string, "read" | "shell"> = { Read: "read", Glob: "read", Grep: "read", Bash: "shell" };
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const label = (kind: "read" | "shell", n: number) => (kind === "read" ? `Read ${plural(n, "file")}` : `Ran ${plural(n, "shell command")}`);

/** Steps and words in order; 2 or more plain steps of a kind in a row fold to a line. */
export function blocks(items: TrailItem[], live: boolean): Block[] {
  const out: Block[] = [];
  const lastStep = [...items].reverse().find((x): x is Step => x.t === "step");
  let run: Step[] = [];
  let runKind: "read" | "shell" | null = null;
  const flush = (keepOpen: boolean) => {
    if (!run.length) return;
    if (run.length >= 2 && !keepOpen) out.push({ kind: "group", label: label(runKind!, run.length), steps: run });
    else for (const s of run) out.push({ kind: "step", step: s, current: live && s === lastStep && s.result === null });
    run = [];
    runKind = null;
  };
  for (const it of items) {
    if (it.t === "say") {
      flush(false);
      out.push({ kind: "say", text: it.text });
      continue;
    }
    const k = KIND[it.tool] ?? null;
    if (k && k === runKind) {
      run.push(it);
      continue;
    }
    flush(false);
    if (k) {
      run = [it];
      runKind = k;
    } else out.push({ kind: "step", step: it, current: live && it === lastStep && it.result === null });
  }
  // While it runs, the newest group stays open so the current step shows.
  flush(live);
  return out;
}

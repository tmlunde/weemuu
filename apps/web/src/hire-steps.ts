// Where each hire not live yet stands, for Team and Set up: the trial's state in one plain
// sentence and the next thing to do, read from crew-server's /api/hires, the failed trials'
// reports and /api/setup/state (Claude signed out holds trials and Go live).
import { isHiringView, type Hire } from "./hire-view.ts";
import {
  claudeNeed,
  isTrialReport,
  trialStep,
  type ClaudeNeed,
  type TrialReport,
} from "./trial-view.ts";

export interface HireStep {
  hireId: string;
  /** The hire's agent; null for a hire whose agent wasn't made. */
  agentId: string | null;
  name: string;
  /** Where the hire is, in one plain sentence. */
  line: string;
  /** What pressing the button does. */
  note: string;
  button: { label: string; href: string };
}

export interface Hiring {
  steps: HireStep[];
  /** True when a first role is still open; null when hiring is off or didn't answer. */
  moreRoles: boolean | null;
}

type Get = (path: string) => Promise<{ status: number; body: unknown }>;
const get: Get = async (path) => {
  const res = await fetch(path).catch(() => null);
  if (!res) return { status: 0, body: null };
  return { status: res.status, body: await res.json().catch(() => null) };
};

export async function readClaudeNeed(
  read: Get = get,
): Promise<ClaudeNeed | null> {
  const { status, body } = await read("/api/setup/state");
  return claudeNeed(status, body);
}

/** Each hire not live yet, with its step, and whether a role is still open. Empty when hiring is off. */
export async function readHiring(read: Get = get): Promise<Hiring> {
  const [hires, need] = await Promise.all([
    read("/api/hires"),
    readClaudeNeed(read).catch(() => null),
  ]);
  if (hires.status !== 200 || !isHiringView(hires.body))
    return { steps: [], moreRoles: null };
  const trials = hires.body.trials !== false;
  const steps = await Promise.all(
    hires.body.hires.map(async (x: Hire): Promise<HireStep | null> => {
      let report: TrialReport | null = null;
      if (x.trialResult === "failed") {
        const r = await read(`/api/hires/${encodeURIComponent(x.id)}/trial`);
        const t =
          r.status === 200
            ? (r.body as { trial?: unknown } | null)?.trial
            : null;
        report = isTrialReport(t) ? t : null;
      }
      const s = trialStep(x, report, need, trials);
      return s
        ? {
            hireId: x.id,
            agentId: x.agentId,
            name: x.name,
            line: s.text,
            note: s.note,
            button: { label: s.label, href: s.href },
          }
        : null;
    }),
  );
  return {
    steps: steps.filter((s): s is HireStep => s !== null),
    moreRoles: hires.body.next !== null,
  };
}

/** Each hire not live yet, with where it is and what to do next. Empty when hiring is off. */
export async function readHireSteps(read: Get = get): Promise<HireStep[]> {
  return (await readHiring(read)).steps;
}

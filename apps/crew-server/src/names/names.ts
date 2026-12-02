// Names (plan "Names: one ID, one record", 26 Nov; the one thing taken from Linear): every
// piece of work has a short name, PHO-12, and that name always opens the same record.
//
//   project key   2–5 capitals from the project's name (Photon Scan → PHO), unique in the company
//   PHO-12        a plan, numbered in the order work was proposed; its steps are PHO-12.1, .2…
//                 (plan_step s1, s2); a task without a plan is a number of its own
//   PHO-21        a work item (one fixed process, step 2): named at its brief. Its plans have
//                 no names of their own. A short or build plan's steps are PHO-21.1, .2; the
//                 design plan's are PHO-21.d1, .d2
//   WEE-3         work with no project (the Tech Lead's own chat)
//
// Lean names a task by its project's key (lean/work.ts, lean/projects.ts keyCandidates).

export const NO_PROJECT_KEY = "WEE";
/** PHO-12, PHO-12.2; case-insensitive as typed, upper case once read. */
export const NAME = /^([A-Za-z][A-Za-z0-9]{1,4})-(\d{1,6})(?:\.([dD]?)(\d{1,2}))?$/;

/** `design`: a design plan's step (PHO-21.d1). */
export type ParsedName = { key: string; number: number; step: number | null; design?: true };

export function parseName(s: string): ParsedName | null {
  const m = NAME.exec(s.trim());
  if (!m) return null;
  return { key: m[1]!.toUpperCase(), number: Number(m[2]), step: m[4] ? Number(m[4]) : null, ...(m[3] ? { design: true as const } : {}) };
}

export const formatName = (key: string, number: number, step?: number | null, design = false) => `${key}-${number}${step ? `.${design ? "d" : ""}${step}` : ""}`;

/** plan_step "s2" → 2; anything else null. */
export const stepNumber = (planStep: string | null | undefined): number | null => {
  const m = /^s(\d{1,2})$/.exec(planStep ?? "");
  return m ? Number(m[1]) : null;
};

/** Candidate keys for a project's name, best first: PHO, PS, PHS, then PHO2… */
export function keyCandidates(name: string): string[] {
  const words = name
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.toUpperCase());
  const letters = words.join("").replace(/^[0-9]+/, "");
  if (!letters) return ["PRJ", ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `PRJ${n}`)];
  const first = words[0]!.replace(/^[0-9]+/, "") || letters;
  const out = new Set<string>();
  if (first.length >= 3) out.add(first.slice(0, 3));
  if (words.length >= 2) {
    out.add(words.map((w) => w[0]).join("").slice(0, 4));
    out.add((first.slice(0, 2) + words[1]![0]).slice(0, 3));
  }
  out.add(letters.slice(0, 4));
  out.add(letters.slice(0, 2).padEnd(2, "X"));
  const base = first.length >= 3 ? first.slice(0, 3) : letters.slice(0, 3).padEnd(2, "X");
  for (let n = 2; n < 100; n++) out.add(`${base}${n}`);
  return [...out].filter((k) => /^[A-Z][A-Z0-9]{1,4}$/.test(k) && k !== NO_PROJECT_KEY);
}

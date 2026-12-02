// The words of "Verify it yourself" (library L5), pure so they are unit-tested.
export type LookSide = { label: string; picture: string | null; open: string | null; path: string };
export interface LookView {
  name: string;
  open: boolean;
  why: string | null;
  pairs: { title: string; design: LookSide | null; built: LookSide | null }[];
  looked: { at: string } | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const internal = (u: unknown) => u === null || (typeof u === "string" && /^\/[A-Za-z0-9/_.?=&#%-]*$/.test(u) && !u.startsWith("//"));
const okSide = (s: unknown) => s === null || (isObj(s) && typeof s.label === "string" && internal(s.picture) && internal(s.open));

export function isLookView(v: unknown): v is LookView {
  return isObj(v) && typeof v.name === "string" && typeof v.open === "boolean" && Array.isArray(v.pairs) && v.pairs.every((p) => isObj(p) && typeof p.title === "string" && okSide(p.design) && okSide(p.built));
}

/** The line under the heading. */
export function lookLine(v: LookView, verifier: string | null): string {
  if (v.looked) return `You said it looks right. ${verifier ?? "The verifier"} doesn't redo the side-by-side check; the tests and the security read are still theirs.`;
  if (!v.open) return v.why ?? "Nothing to compare now.";
  const n = v.pairs.filter((p) => p.design && p.built).length;
  return `${n} built page${n === 1 ? "" : "s"} beside the design. If they match, say so: it saves ${verifier ?? "the verifier"} that check.`;
}

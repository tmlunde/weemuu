// Words meant for the Weemuu never reach the owner as the Weemuu's own (a tool
// result or an instruction meant for the agent is not something Duuni said). A tool's answer
// to the run says what happened and what to do next ("End your turn now: Weemuu brings you back
// here with the owner's answer."); a model may repeat it in its reply. Pure.
//   ownerWords   the Weemuu's text without Weemuu's instructions to it, and without sentences it
//                repeats from a tool's answer in this run (the trail shows those as "⎿ result")
//   echoesOf     the sentences of a tool's answer worth taking out when repeated
//   heldBack     live text with a half-written instruction held back until it can be taken out

/** A sentence that tells the Weemuu what to do next: Weemuu's own words to it, never the owner's. */
const AGENT_ONLY = /[^.!?\n]*\b(?:end your turn|brings you back (?:here|with)|don't run anything else on)\b[^.!?\n]*[.!?;]?/gi;
/** The start of one of those phrases, as live text may end mid-word. */
const TRIGGERS = ["end your turn", "weemuu brings you back"];
/** Shorter repeats are ordinary words ("Done."), not a tool's answer. */
const MIN_ECHO = 16;

const tidy = (t: string): string =>
  t
    .split("\n")
    .map((l) =>
      l
        .replace(/[ \t]{2,}/g, " ")
        .replace(/\s+([.,;:!?])/g, "$1")
        .replace(/([.!?])[.;:,]+/g, "$1")
        .replace(/[:;,]\s*$/, ".")
        .replace(/^\s*[.;:,]\s*/, "")
        .trimEnd(),
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** The Weemuu's text as the owner sees it. `echoes`: sentences of this run's tool answers. */
export function ownerWords(text: string, echoes: readonly string[] = []): string {
  let t = text;
  for (const e of [...echoes].sort((a, b) => b.length - a.length)) if (e.length >= MIN_ECHO) t = t.split(e).join("");
  return tidy(t.replace(AGENT_ONLY, ""));
}

/** The sentences of a tool's answer: its `message` when it is Weemuu's JSON, else the text. */
export function echoesOf(raw: string): string[] {
  let text = raw;
  try {
    const j = JSON.parse(raw) as unknown;
    if (j && typeof j === "object" && !Array.isArray(j)) {
      const o = j as Record<string, unknown>;
      const waiting = o.waiting && typeof o.waiting === "object" ? (o.waiting as Record<string, unknown>).message : undefined;
      text = [o.message, o.shown, waiting].filter((x): x is string => typeof x === "string").join("\n");
    }
  } catch {
    /* plain text */
  }
  const out = new Set<string>();
  for (const line of text.split("\n")) {
    const l = line.trim();
    if (l.length >= MIN_ECHO) out.add(l);
    for (const s of l.split(/(?<=[.!?])\s+/)) if (s.trim().length >= MIN_ECHO) out.add(s.trim());
  }
  return [...out];
}

/** Live text without instructions, and without the start of one it is still writing. */
export function heldBack(text: string): string {
  const t = text.replace(AGENT_ONLY, (m) => (/[.!?;]$/.test(m) ? "" : m));
  // An unfinished sentence that already holds an instruction waits for its end.
  const lastEnd = Math.max(t.lastIndexOf("."), t.lastIndexOf("!"), t.lastIndexOf("?"), t.lastIndexOf("\n"));
  const tail = t.slice(lastEnd + 1).toLowerCase();
  if (TRIGGERS.some((p) => tail.includes(p))) return t.slice(0, lastEnd + 1);
  // A sentence that may be starting one ("…, then end y") waits too, until its next words.
  for (const p of TRIGGERS) {
    for (let n = Math.min(p.length - 1, tail.length); n >= 3; n--) {
      if (tail.endsWith(p.slice(0, n)) && (tail.length === n || /\s/.test(tail[tail.length - n - 1]!))) return t.slice(0, lastEnd + 1);
    }
  }
  return t;
}

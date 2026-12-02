// The composer's names (plan "@ mentions", step 3; mentions choices 4, 25 and 38): the ranges of
// the text the owner picked from the @ list, kept through any edit, and what a send carries.
// Pure: no DOM, no network. The server trusts none of it (names/check.ts checks every range again).
//
// Spike C's rules: the range map works from the text before and after an edit alone, so keys, IME,
// autocorrect, dictation and paste all take one path. An edit inside a range drops its mapping (the
// words stay, as plain text). A typed "✓" is plain text: only a mapped range is drawn as a chip, and
// its tick lives in the found line, never in the text.

/** A picked name: where it is in the text, its list id (project:photon-scan), and the words it holds. */
export interface Range {
  start: number;
  end: number;
  id: string;
  /** The text the range must still hold ("@Photon Scan"). */
  said: string;
}

/** The ranges after the text changed from `before` to `after`: moved, kept, or dropped if the edit touched them. */
export function remap(ranges: readonly Range[], before: string, after: string): Range[] {
  if (before === after) return ranges.filter((r) => after.slice(r.start, r.end) === r.said);
  let s = 0;
  while (s < before.length && s < after.length && before[s] === after[s]) s++;
  let eb = before.length;
  let ea = after.length;
  while (eb > s && ea > s && before[eb - 1] === after[ea - 1]) {
    eb--;
    ea--;
  }
  const delta = ea - eb;
  const out: Range[] = [];
  for (const r of ranges) {
    // Wholly after the change (an insert at its start moves it), or wholly before (an insert at its end leaves it).
    if (eb <= r.start) out.push({ ...r, start: r.start + delta, end: r.end + delta });
    else if (s >= r.end) out.push(r);
  }
  return out.filter((r) => after.slice(r.start, r.end) === r.said);
}

/** The range that ends at the caret, which one Backspace removes whole. */
export const rangeEndingAt = (ranges: readonly Range[], caret: number): Range | null => ranges.find((r) => r.end === caret) ?? null;

/** Puts a picked name in place of "@que" (from `start` to the caret), with a space after it. */
export function insertPick(text: string, ranges: readonly Range[], start: number, caret: number, said: string, id: string): { text: string; caret: number; ranges: Range[] } {
  const after = text.slice(caret);
  const space = after.startsWith(" ") ? "" : " ";
  const next = `${text.slice(0, start)}${said}${space}${after}`;
  const moved = remap(ranges, text, `${text.slice(0, start)}${after}`).map((r) => (r.start >= start ? { ...r, start: r.start + said.length + space.length, end: r.end + said.length + space.length } : r));
  return { text: next, caret: start + said.length + 1, ranges: [...moved, { start, end: start + said.length, id, said }].sort((a, b) => a.start - b.start) };
}

/** The fields a send adds beside its text: only those that say something, so a plain message is `{text}` as before. */
export function namedFields(p: NamesPayload): { names?: NamesPayload["names"]; removed?: string[]; to?: "host" } {
  return { ...(p.names.length ? { names: p.names } : {}), ...(p.removed.length ? { removed: p.removed } : {}), ...(p.to ? { to: p.to } : {}) };
}

/** What a send carries: the text as the server stores it (trimmed), with ranges in that text. */
export interface NamesPayload {
  text: string;
  names: { start: number; end: number; id: string }[];
  removed: string[];
  /** Set when the owner took "Kooti answers this one" away: the host answers (step 7 reads it). */
  to?: "host";
}

export function payload(raw: string, ranges: readonly Range[], removed: Iterable<string>, toHost = false): NamesPayload {
  const text = raw.trim();
  const cut = raw.length - raw.trimStart().length;
  const names = ranges
    .map((r) => ({ start: r.start - cut, end: r.end - cut, id: r.id }))
    .filter((r) => r.start >= 0 && r.end <= text.length && text.slice(r.start, r.end) === raw.slice(r.start + cut, r.end + cut))
    .slice(0, 50);
  return { text, names, removed: [...new Set(removed)].slice(0, 50), ...(toHost ? { to: "host" as const } : {}) };
}

/** The mirror under the textarea: plain runs, and runs drawn as a chip or a grey maybe. */
export type Segment = { text: string; mark?: "chip" | "maybe" };

export function segments(text: string, marks: readonly { start: number; end: number; mark: "chip" | "maybe" }[]): Segment[] {
  const out: Segment[] = [];
  let i = 0;
  for (const m of [...marks].sort((a, b) => a.start - b.start)) {
    if (m.start < i || m.end > text.length || m.end <= m.start) continue;
    if (m.start > i) out.push({ text: text.slice(i, m.start) });
    out.push({ text: text.slice(m.start, m.end), mark: m.mark });
    i = m.end;
  }
  // A trailing newline needs a character after it to take a line, as in the textarea.
  out.push({ text: `${text.slice(i)}\u200b` });
  return out;
}

/**
 * "Kooti answers this one" (mentions choice 25): the text starts with a picked Weemuu who isn't
 * this chat's own. Only a mapped range counts here; plain "@Kooti" is the server's to read.
 */
export function whoAnswers(raw: string, ranges: readonly Range[], hostId: string | null): string | null {
  const lead = raw.length - raw.trimStart().length;
  const first = ranges.find((r) => r.start === lead);
  if (!first || !first.id.startsWith("weemuu:")) return null;
  const id = first.id.slice("weemuu:".length);
  return id === hostId ? null : first.id;
}

/** The teammates a note names who look first (step 7b): found or picked Weemuus, not the task's own agent, at most two. */
export function noteLookers(items: readonly { type: string; id?: string }[], self: string | null): string[] {
  const out: string[] = [];
  for (const i of items) {
    if (i.type !== "name" || !i.id?.startsWith("weemuu:") || i.id === `weemuu:${self}` || out.includes(i.id)) continue;
    out.push(i.id);
    if (out.length === 2) break;
  }
  return out;
}

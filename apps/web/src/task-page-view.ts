// The task page's words (part 7, board "Weemuu task page, simpler"): one status line, a screen's
// slot (the sketch beside the newest build, its versions), All screens, and the marks that tell
// the design being built from archived ones. Pure, so it is unit-tested; task-page.ts draws it.
import type { RecordProcess } from "./pipeline-view.ts";
import { stepWord } from "./pipeline-view.ts";

export type Picture = { ref: string; v: number; file: string; show: "image" | "screen" };
export interface TaskScreen {
  part: { ref: string; title: string; step: string; state: string; agent: string | null };
  design: (Picture & { title: string | null }) | null;
  built: { ref: string; versions: (Picture & { at: string; note: string | null })[] } | null;
}
export type BoardMark = "building" | "archived" | "option" | "build";
export interface MarkedBoard {
  ref: string;
  label: string | null;
  title: string;
  kind: string;
  version: number;
  mark: BoardMark;
  picked: number | null;
  part: string | null;
}
export interface TaskScreens {
  screens: TaskScreen[];
  boards: MarkedBoard[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const FILE = /^[A-Za-z0-9._-]{1,120}$/;
const isPic = (v: unknown): v is Picture => isObj(v) && isStr(v.ref) && typeof v.v === "number" && isStr(v.file) && FILE.test(v.file) && (v.show === "image" || v.show === "screen");
const MARKS: readonly string[] = ["building", "archived", "option", "build"];

/** GET /api/tasks/:ref/screens, checked; null from an older server or a bad answer. */
export function screensOf(v: unknown): TaskScreens | null {
  if (!isObj(v) || !Array.isArray(v.screens) || !Array.isArray(v.boards)) return null;
  const screens = v.screens.filter(
    (x): x is TaskScreen =>
      isObj(x) &&
      isObj(x.part) &&
      isStr(x.part.ref) &&
      isStr(x.part.title) &&
      isStr(x.part.step) &&
      isStr(x.part.state) &&
      (x.design === null || isPic(x.design)) &&
      (x.built === null || (isObj(x.built) && isStr(x.built.ref) && Array.isArray(x.built.versions) && x.built.versions.every((p) => isPic(p) && isStr((p as { at?: unknown }).at)))),
  );
  const boards = v.boards.filter((b): b is MarkedBoard => isObj(b) && isStr(b.ref) && isStr(b.title) && isStr(b.kind) && typeof b.version === "number" && MARKS.includes(b.mark as string));
  return { screens, boards };
}

/** A screen's status, as its card and its slot say it. */
export function screenStatus(s: TaskScreen): { text: string; tone: "ok" | "you" | "quiet" } {
  const n = s.built?.versions.at(-1)?.v ?? null;
  const v = n ? ` · v${n}` : "";
  if (s.part.state === "done") return { text: `✓ In${v}`, tone: "ok" };
  if (s.part.state === "review") return { text: `Waits for you${v}`, tone: "you" };
  if (!s.built) return { text: s.part.agent ? `Not built yet · ${s.part.agent} on it` : "Not built yet", tone: "quiet" };
  if (s.part.step === "verify") return { text: `Being checked${v}`, tone: "quiet" };
  return { text: `Being built${v}`, tone: "quiet" };
}

/** "5 screens · 2 in · 1 being checked · 2 not built yet". */
export function countLine(screens: readonly TaskScreen[]): string {
  const n = (f: (s: TaskScreen) => boolean) => screens.filter(f).length;
  const bits = [
    [n((s) => s.part.state === "done"), "in"],
    [n((s) => s.part.state === "review"), "wait for you"],
    [n((s) => s.part.state !== "done" && s.part.state !== "review" && !!s.built && s.part.step === "verify"), "being checked"],
    [n((s) => s.part.state !== "done" && s.part.state !== "review" && !!s.built && s.part.step !== "verify"), "being built"],
    [n((s) => s.part.state !== "done" && s.part.state !== "review" && !s.built), "not built yet"],
  ] as const;
  return [`${screens.length} screen${screens.length === 1 ? "" : "s"}`, ...bits.filter(([k]) => k > 0).map(([k, w]) => `${k} ${w}`)].join(" · ");
}

/** "Kiko and Nuvi", "Kiko, Nuvi and Kooti". */
export const namesText = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** The age of a moment in a few words: "now", "12 min", "3 h", "2 days". */
export function ageText(at: string, now: number): string {
  const ms = now - Date.parse(at);
  if (!Number.isFinite(ms) || ms < 60_000) return "now";
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  const hours = Math.round(min / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} days`;
}

/** The one status line under the title: the step, the parts in, who is on it, how long. */
export function statusLine(p: RecordProcess, o: { state: string; agent: string | null; running: boolean; now: number }): string {
  const step = stepWord(p.step);
  if (o.state === "done") return p.parent && p.parent.shipped === false ? `Handed over · it ships with ${p.parent.ref}` : "Shipped";
  if (o.state === "dropped") return `Dropped at ${step}`;
  const bits: string[] = [step];
  if (p.parts.length) {
    bits.push(`${p.parts.filter((x) => x.done).length} of ${p.parts.length} parts in`);
    const busy = [...new Set(p.parts.filter((x) => !x.done && x.agent && !x.you).map((x) => x.agent!))];
    if (busy.length) bits.push(`${namesText(busy)} ${busy.length === 1 ? "is" : "are"} on it`);
  } else if (o.state === "review") bits.push("with you");
  else if (o.state === "todo") bits.push(o.agent ? `${o.agent} starts it` : "not started");
  else if (o.agent) bits.push(`${o.agent} ${o.running ? "is working" : "has it"}`);
  const age = ageText(p.stepAt, o.now);
  if (age !== "now") bits.push(`${age} in it`);
  return bits.join(" · ");
}

/** A part's one line: who has it, or that it waits on the owner, or that it's in. */
export function partState(x: RecordProcess["parts"][number]): { text: string; you: boolean } {
  if (x.done) return { text: x.you ? "✓ You" : "✓ In", you: false };
  if (x.you) return { text: "Waits on you", you: true };
  return { text: `${x.agent ?? "Nobody"} · ${stepWord(x.step)}`, you: false };
}

/** What a board is now, in words for its mark. */
export function markWords(b: Pick<MarkedBoard, "mark" | "picked" | "version">): string {
  if (b.mark === "building") return b.picked && b.picked < b.version ? `Being built (v${b.picked})` : "Being built";
  if (b.mark === "archived") return "Archived";
  if (b.mark === "option") return "To pick from";
  return "Build pictures";
}

/** The versions of the picked board that were not picked: "v1, v2". */
export const archivedVersions = (b: Pick<MarkedBoard, "picked" | "version">): string =>
  b.picked
    ? Array.from({ length: b.version }, (_, i) => i + 1)
        .filter((v) => v !== b.picked)
        .map((v) => `v${v}`)
        .join(", ")
    : "";

/** "v3 of 3 · newest". */
export const versionWords = (i: number, n: number): string => `v${i + 1} of ${n}${i === n - 1 ? " · newest" : ""}`;

/** A version is New for the first hour. */
export const isNew = (at: string, now: number): boolean => now - Date.parse(at) < 60 * 60_000;

/** What "Say what to change" puts in the message box. */
export const sayPrefix = (s: TaskScreen, v: number | null): string => `On ${s.part.title}${v ? ` v${v}` : ""}: `;

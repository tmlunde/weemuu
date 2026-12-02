// Reading and writing the tables in docs/map/<area>.md. Facts columns come from the import graph;
// "What" (at most 25 words) and "Split" (yes / no / already, then a reason) are written by people.
import type { FileFacts } from "./import-graph.ts";

export const START = "<!-- map:start (pnpm map writes between these lines; edit only What and Split) -->";
export const END = "<!-- map:end -->";
export const MAX_WORDS = 25;

export interface MapRow {
  path: string;
  what: string;
  split: string;
}

const HEADER = "| File | Lines | In | Out | Coupling | What | Split |";

export function renderMapTable(rows: Array<FileFacts & { what: string; split: string }>): string {
  const cell = (s: string): string => s.replace(/\|/g, "\\|").replace(/\n/g, " ").trim();
  return [
    HEADER,
    "|---|---|---|---|---|---|---|",
    ...rows
      .sort((a, b) => a.path.localeCompare(b.path))
      .map((r) => `| \`${r.path}\` | ${r.lines} | ${r.fanIn} | ${r.fanOut} | ${r.coupling} | ${cell(r.what)} | ${cell(r.split)} |`),
  ].join("\n");
}

/** Rows of a map file's table: the path and the two hand-written cells. */
export function parseMapRows(md: string): MapRow[] {
  const rows: MapRow[] = [];
  for (const line of md.split("\n")) {
    const m = /^\| `([^`]+)` \|/.exec(line);
    if (!m) continue;
    const cells = line.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim().replace(/\\\|/g, "|"));
    rows.push({ path: m[1]!, what: cells[5] ?? "", split: cells[6] ?? "" });
  }
  return rows;
}

export function replaceBetween(md: string, body: string): string {
  const a = md.indexOf(START);
  const b = md.indexOf(END);
  if (a < 0 || b < a) return `${md.trimEnd()}\n\n${START}\n${body}\n${END}\n`;
  return `${md.slice(0, a)}${START}\n${body}\n${md.slice(b)}`;
}

export const wordCount = (s: string): number => s.split(/\s+/).filter(Boolean).length;

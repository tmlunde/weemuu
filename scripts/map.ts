// pnpm map: refresh the facts in docs/map (lines, fan-in, fan-out, coupling 1–5, cross-area imports)
// from the import graph. The "What" and "Split" cells, and text outside the markers, are written by
// people and kept as they are. New files get a row with empty words; removed files lose theirs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AREAS, AREA_TITLES, areaEdges, buildGraph, type Area } from "./lib/import-graph.ts";
import { parseMapRows, renderMapTable, replaceBetween, START, END } from "./lib/map-file.ts";
import { ROOT } from "./lib/run.ts";

const dir = join(ROOT, "docs/map");
mkdirSync(dir, { recursive: true });
const graph = buildGraph(ROOT);

for (const area of AREAS) {
  const file = join(dir, `${area}.md`);
  const old = existsSync(file) ? readFileSync(file, "utf8") : `# ${AREA_TITLES[area]}\n\n${START}\n${END}\n`;
  const words = new Map(parseMapRows(old).map((r) => [r.path, r]));
  const facts = [...graph.facts.values()].filter((f) => f.area === area);
  const table = renderMapTable(facts.map((f) => ({ ...f, what: words.get(f.path)?.what ?? "", split: words.get(f.path)?.split ?? "" })));
  writeFileSync(file, replaceBetween(old, table));
  console.log(`${area}: ${facts.length} files`);
}

const cross = areaEdges(graph);
const sizes = AREAS.map((a) => {
  const fs = [...graph.facts.values()].filter((f) => f.area === a);
  return `| [${AREA_TITLES[a]}](${a}.md) | ${fs.length} | ${fs.reduce((n, f) => n + f.lines, 0)} | ${fs.filter((f) => f.coupling >= 4).length} |`;
});
const head = `| from ↓ / to → | ${AREAS.map((a) => AREA_TITLES[a]).join(" | ")} |`;
const rows = AREAS.map((from: Area) => `| ${AREA_TITLES[from]} | ${AREAS.map((to) => (from === to ? "·" : String(cross.get(`${from}→${to}`) ?? 0))).join(" | ")} |`);
const overview = [
  "| Area | Files | Lines | Coupling 4–5 |",
  "|---|---|---|---|",
  ...sizes,
  "",
  "Imports that cross areas (a migration counts as imported by each server file naming its table):",
  "",
  head,
  `|${"---|".repeat(AREAS.length + 1)}`,
  ...rows,
].join("\n");
const readme = join(dir, "README.md");
const oldReadme = existsSync(readme) ? readFileSync(readme, "utf8") : `# Code map by area\n\n${START}\n${END}\n`;
writeFileSync(readme, replaceBetween(oldReadme, overview));
console.log("README.md: overview");

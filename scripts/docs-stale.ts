// pnpm docs:stale: the docs pages a change touches. Compares this branch (committed, staged,
// unstaged and new files) with origin/main and lists every page whose covers: names a changed
// file or folder, so the same pull request can bring those pages up to date.
import { loadPages, pagesCovering, PAGES_DIR } from "./lib/docs.ts";
import { output, ROOT } from "./lib/run.ts";

export function changedFiles(base = "origin/main"): string[] {
  const lines = [
    output("git", ["diff", "--name-only", `${base}...HEAD`]),
    output("git", ["diff", "--name-only", "HEAD"]),
    output("git", ["ls-files", "--others", "--exclude-standard"]),
  ];
  return [...new Set(lines.join("\n").split("\n").filter(Boolean))];
}

if (import.meta.main) {
  const changed = changedFiles(process.argv[2] ?? "origin/main");
  const pages = loadPages(ROOT);
  const edited = new Set(changed.filter((f) => f.startsWith(`${PAGES_DIR}/`)).map((f) => f.slice(PAGES_DIR.length + 1)));
  const stale = pagesCovering(pages, changed).filter((p) => !edited.has(p.file));
  if (stale.length === 0) {
    console.log("docs: no page covers what changed, or each one that does was edited too.");
  } else {
    console.log(`docs: ${stale.length} page(s) describe what changed. Read each, and bring it up to date in this pull request:`);
    for (const p of stale) console.log(`  ${PAGES_DIR}/${p.file}  (${p.front.title})`);
  }
}

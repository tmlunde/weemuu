// A repo's files, read for suggestions (servers a project deploys to, design files): Made of
// (lean/made-of.ts) scans a project's clone through it.
import { lstat, opendir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

/** A repo's files for suggestions: no .git, node_modules or links; at most 5000 entries, 8 deep. */
export async function repoFiles(
  root: string,
): Promise<{ path: string; read: () => Promise<string | null> }[]> {
  const out: { path: string; read: () => Promise<string | null> }[] = [];
  let seen = 0;
  async function walk(dir: string, depth: number) {
    if (depth > 8 || seen > 5000) return;
    let d;
    try {
      d = await opendir(dir);
    } catch {
      return;
    }
    for await (const e of d) {
      if (++seen > 5000) break;
      if (e.isSymbolicLink()) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        if (
          e.name === ".git" ||
          e.name === "node_modules" ||
          e.name === "vendor" ||
          e.name === "dist"
        )
          continue;
        await walk(full, depth + 1);
      } else if (e.isFile()) {
        out.push({
          path: relative(root, full),
          read: async () => {
            const st = await lstat(full).catch(() => null);
            if (!st || !st.isFile() || st.size > 256 * 1024) return null;
            return readFile(full, "utf8").catch(() => null);
          },
        });
      }
    }
  }
  await walk(root, 0);
  return out;
}

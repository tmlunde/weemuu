// Private temp folders for a secret that a tool needs as a file: an ssh key for one login, a
// git config with the token's header for one clone. 0700, and removed when the call ends. A
// process killed mid-call can't run its cleanup, so crew-server sweeps leftovers at start.
import { lstat, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The prefixes Weemuu's private temp folders use. */
export const TEMP_PREFIXES = ["weemuu-ssh-", "weemuu-git-"] as const;
export type TempPrefix = (typeof TEMP_PREFIXES)[number];

/** A 0700 temp folder for one call, always removed after. */
export async function withPrivateTemp<T>(prefix: TempPrefix, f: (dir: string) => Promise<T>, base = tmpdir()): Promise<T> {
  const dir = await mkdtemp(join(base, prefix));
  try {
    return await f(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Removes this user's leftover private temp folders older than maxAgeMs. The age keeps it off
 * a call still running in another Weemuu on this machine (every call ends within minutes).
 */
export async function sweepPrivateTemp(o: { base?: string; maxAgeMs?: number; now?: number } = {}): Promise<number> {
  const base = o.base ?? tmpdir();
  const cutoff = (o.now ?? Date.now()) - (o.maxAgeMs ?? 15 * 60_000);
  const uid = process.getuid?.();
  let removed = 0;
  for (const name of await readdir(base).catch(() => [] as string[])) {
    if (!TEMP_PREFIXES.some((p) => name.startsWith(p))) continue;
    const path = join(base, name);
    const st = await lstat(path).catch(() => null);
    if (!st || !st.isDirectory() || st.isSymbolicLink() || (uid !== undefined && st.uid !== uid) || st.mtimeMs > cutoff) continue;
    await rm(path, { recursive: true, force: true });
    removed++;
  }
  return removed;
}

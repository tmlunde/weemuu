// What an update leaves behind, and what of it stays (install.sh, after Weemuu runs again):
//   release files     weemuu-<version>.tar.gz, its .sha256 and an unpacked weemuu-<version> folder,
//                     in the folder the release file came from: the newest `keep` versions stay,
//                     the one just installed always
//   backups           crew-before-<version>.dump in <data>/backups: the newest `keep` stay
// Only names Weemuu gives are ever matched; anything else in those folders is left alone.

const RELEASE = /^weemuu-(\d+)\.(\d+)\.(\d+)(?:-([a-z]+)\.(\d+))?(\.tar\.gz|\.tar\.gz\.sha256)?$/;
const BACKUP = /^crew-before-[A-Za-z0-9._-]{1,80}\.dump$/;

type Version = { key: number[]; pre: boolean; text: string };

function versionOf(name: string): Version | null {
  const m = RELEASE.exec(name);
  if (!m) return null;
  const [, a, b, c, tag, n] = m;
  // 1.2.3-rc.4 comes before 1.2.3: a release without a tag sorts after its candidates.
  return { key: [Number(a), Number(b), Number(c), tag ? 0 : 1, tag ? Number(n) : 0], pre: !!tag, text: name.replace(/(\.tar\.gz|\.tar\.gz\.sha256)$/, "") };
}

const newer = (x: number[], y: number[]) => {
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
  return 0;
};

/** The release names (files and unpacked folders) to remove: all but the newest `keep` versions and `current`. */
export function oldReleases(names: readonly string[], keep: number, current?: string | null): string[] {
  const byVersion = new Map<string, { v: Version; names: string[] }>();
  for (const n of names) {
    const v = versionOf(n);
    if (!v) continue;
    const g = byVersion.get(v.text) ?? { v, names: [] };
    g.names.push(n);
    byVersion.set(v.text, g);
  }
  const sorted = [...byVersion.values()].sort((a, b) => newer(b.v.key, a.v.key));
  const stay = new Set(sorted.slice(0, Math.max(keep, 1)).map((g) => g.v.text));
  if (current) stay.add(`weemuu-${current}`);
  return sorted.filter((g) => !stay.has(g.v.text)).flatMap((g) => g.names).sort();
}

/** The backups to remove: all but the newest `keep`, by their time. */
export function oldBackups(files: readonly { name: string; mtimeMs: number }[], keep: number): string[] {
  return files
    .filter((f) => BACKUP.test(f.name))
    .sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name))
    .slice(Math.max(keep, 1))
    .map((f) => f.name)
    .sort();
}

/** The file name of the backup taken before updating to `version`. */
export function backupName(version: string): string {
  const v = version.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80) || "unknown";
  return `crew-before-${v}.dump`;
}

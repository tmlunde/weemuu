// conda locks (plan "Workshop", "Tools page" T2/T3): what micromamba says it would install,
// as an explicit list of conda-forge packages with their sha256. Pure; used by
// `pnpm kit-lock` for the curated kits and by Add any tool on the server.
/**
 * A conda explicit lock from micromamba's `create --dry-run --json`: each package's URL and
 * sha256, sorted, under a header. Throws unless the solve succeeded and every package is an
 * https URL on conda-forge with a sha256.
 */
export function condaLock(header: string, dryRun: unknown, madeBy = "scripts/kit-lock.ts"): { text: string; count: number; bytes: number } {
  const d = dryRun as { success?: boolean; solver_problems?: unknown; actions?: { FETCH?: { url?: string; sha256?: string; size?: number }[] } } | null;
  if (!d?.success) throw new Error(`micromamba couldn't solve it: ${JSON.stringify(d?.solver_problems ?? null)}`);
  const fetch = d.actions?.FETCH ?? [];
  if (!fetch.length) throw new Error("micromamba listed nothing to fetch");
  const lines = fetch.map((p) => {
    if (!p.url?.startsWith("https://conda.anaconda.org/conda-forge/") || !/^[0-9a-f]{64}$/.test(p.sha256 ?? "")) throw new Error(`not a hashed conda-forge package: ${p.url ?? "?"}`);
    return `${p.url}#sha256:${p.sha256}`;
  });
  return {
    text: [`# ${header}`, `# Made by ${madeBy}; don't edit by hand.`, "@EXPLICIT", ...lines.sort()].join("\n") + "\n",
    count: lines.length,
    bytes: fetch.reduce((n, p) => n + (p.size ?? 0), 0),
  };
}

/** Just the explicit list, for a tool added on the Tools page. */
export const condaLockLines = (dryRun: unknown) => condaLock("Added on the Tools page.", dryRun, "Weemuu's Tools page").text;

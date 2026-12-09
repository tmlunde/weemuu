// What Weemuu checks when the owner presses Done on a For you card (docs/plans/process.md §For
// you), before the team goes on from it. The server checks, never a Weemuu:
//   repo_ready {repo}  one of the owner's GitHub App installations sees the repo (so Weemuu can
//                      clone it and push to it) and it has a first commit (an empty repo has no
//                      branch to work from: 8 Dec, EAR-1), said in words with what to do when it doesn't.
//   site_up {url}      the address answers 2xx or 3xx within 10 seconds (https only).
// A part with no check is done on the owner's word.
import type { ItemView } from "./items.ts";
import type { OwnerCheck } from "./work.ts";

export interface OwnerCheckDeps {
  /** Every repo the GitHub App installations see, as owner/name. */
  appRepos: () => Promise<string[]>;
  /** Whether the repo has a branch (null: couldn't ask). Without it, seen is enough. */
  hasBranch?: (repo: string) => Promise<boolean | null>;
  fetch?: typeof fetch;
}

export type CheckResult = { ok: true } | { ok: false; why: string };

/** The check a For you card carries, read back from its payload; null when it has none or it doesn't fit. */
export function checkOf(payload: Record<string, unknown>): OwnerCheck | null {
  const c = payload.check as { kind?: unknown; repo?: unknown; url?: unknown } | null | undefined;
  if (!c || typeof c !== "object") return null;
  if (c.kind === "repo_ready" && typeof c.repo === "string") return { kind: "repo_ready", repo: c.repo };
  if (c.kind === "site_up" && typeof c.url === "string" && c.url.startsWith("https://")) return { kind: "site_up", url: c.url };
  return null;
}

/** An https address answers 2xx or 3xx within 10 seconds (the site_up check, and the live check's went_live). */
export async function siteUp(url: string, get: typeof fetch = fetch): Promise<CheckResult> {
  if (!url.startsWith("https://")) return { ok: false, why: "not an https address" };
  try {
    const r = await get(url, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(10_000) });
    return r.status >= 200 && r.status < 400 ? { ok: true } : { ok: false, why: `it answers ${r.status}` };
  } catch {
    return { ok: false, why: "no answer" };
  }
}

export function createOwnerChecks(d: OwnerCheckDeps) {
  const get = d.fetch ?? fetch;
  return {
    async check(item: ItemView): Promise<CheckResult> {
      const c = checkOf(item.payload);
      if (!c) return { ok: true };
      if (c.kind === "repo_ready") {
        const seen = await d.appRepos().catch(() => null);
        if (!seen) return { ok: false, why: "Weemuu couldn't ask GitHub just now. Try Done again in a minute." };
        if (seen.some((r) => r.toLowerCase() === c.repo.toLowerCase())) {
          const branch = d.hasBranch ? await d.hasBranch(c.repo).catch(() => null) : true;
          if (branch === null) return { ok: false, why: "Weemuu couldn't ask GitHub just now. Try Done again in a minute." };
          if (branch) return { ok: true };
          return { ok: false, why: `${c.repo} is empty, so the team has nothing to start from. On GitHub, open it and press "Add a README" (or make it again with "Add a README file" ticked). Then press Done again.` };
        }
        return { ok: false, why: `Weemuu's GitHub App doesn't see ${c.repo} yet. Make it on GitHub, then add it to the app: GitHub → Settings → Applications → Weemuu → Configure → Repository access. Then press Done again.` };
      }
      try {
        const r = await get(c.url, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(10_000) });
        if (r.status >= 200 && r.status < 400) return { ok: true };
        return { ok: false, why: `${c.url} answers ${r.status}, not the site yet. Press Done again once it opens.` };
      } catch {
        return { ok: false, why: `${c.url} doesn't answer yet (its address or certificate may still be on its way). Press Done again once it opens.` };
      }
    },
  };
}

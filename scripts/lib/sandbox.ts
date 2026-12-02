// What `pnpm sandbox` does with the sandbox folder, kept apart from git and the file system
// so it can be tested. It clones crew-sandbox into a missing or empty folder, fetches into
// a clone that's there, and refuses anything else: it never deletes or overwrites a folder,
// and never puts the sandbox inside Crew's repo (whose .env holds the board token).
import { isInside, isSandboxOrigin, remoteProblem, SANDBOX_REPO } from "../../packages/shared/src/sandbox.ts";

export type Found = "missing" | "empty" | "not_git" | { remotes: string[]; fetchUrls: string[]; pushUrls: string[] };
export type Plan = { do: "clone" | "fetch"; args: string[] } | { do: "refuse"; why: string };

const elsewhere = "Move it, or set CREW_SANDBOX_DIR to another folder.";

export function planSandbox({ dir, url, found, repoRoot }: { dir: string; url: string; found: Found; repoRoot: string }): Plan {
  if (!isSandboxOrigin(url)) {
    return { do: "refuse", why: `CREW_SANDBOX_REPO is ${url}. Agents only work on ${SANDBOX_REPO}, so that's the only repo pnpm sandbox clones.` };
  }
  if (isInside(dir, repoRoot) || isInside(repoRoot, dir)) {
    return { do: "refuse", why: `${dir} is inside Weemuu's folder ${repoRoot} (or holds it), where an agent could read Weemuu's .env. Leave CREW_SANDBOX_DIR empty for the default, or pick a folder outside.` };
  }
  if (found === "missing" || found === "empty") return { do: "clone", args: ["clone", url, dir] };
  if (found === "not_git") return { do: "refuse", why: `${dir} isn't empty and isn't a git repo. ${elsewhere}` };
  const problem = remoteProblem(found);
  if (problem) return { do: "refuse", why: `${dir} can't be the sandbox: ${problem}. ${elsewhere}` };
  return { do: "fetch", args: ["-C", dir, "fetch", "--prune", "origin"] };
}

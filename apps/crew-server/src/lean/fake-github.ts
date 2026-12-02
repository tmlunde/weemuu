// Dev only (CREW_LEAN_FAKE_GITHUB=<folder>, wire/lean.ts): a GitHub for click-throughs that
// never leaves this machine. Pushes go to bare repos under <folder>/remotes (ship.ts remoteUrl);
// pull requests and merges are kept in <folder>/pulls.json; CI has passed. A file named
// "expired" in <folder> makes the install expired, as GitHub answers for an uninstalled app.
// Never set on a real install: it opens no real pull request.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { GitHubError } from "../connections/github.ts";
import type { ConnectionView } from "../connections/store.ts";
import { Secret } from "../secret.ts";
import type { ShipGitHub } from "./ship.ts";

type Pull = { repo: string; number: number; head: string; sha: string; merged: boolean };

export function fakeGitHub(dir: string): ShipGitHub {
  const file = join(dir, "pulls.json");
  const read = (): Pull[] => (existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Pull[]) : []);
  const write = (p: Pull[]) => writeFileSync(file, JSON.stringify(p, null, 2));
  const live = () => {
    if (existsSync(join(dir, "expired"))) throw new GitHubError("expired");
  };
  const conn = { id: "00000000-0000-4000-8000-0000000000fa", kind: "github", provider: "github_app", label: "GitHub app (fake)", config: {}, repos: [] } as unknown as ConnectionView;
  return {
    connectionFor: async (repo) => {
      // The bare repo a push goes to.
      const bare = join(dir, "remotes", `${repo.toLowerCase()}.git`);
      if (!existsSync(bare)) {
        mkdirSync(bare, { recursive: true });
        spawnSync("git", ["init", "--quiet", "--bare", bare]);
      }
      return conn;
    },
    writeToken: async () => (live(), new Secret("fake-token")),
    openPullRequest: async (_c, pr) => {
      live();
      const all = read();
      const had = all.find((p) => p.repo === pr.repo && p.head === pr.head && !p.merged);
      const sha = spawnSync("git", ["--git-dir", join(dir, "remotes", `${pr.repo.toLowerCase()}.git`), "rev-parse", `refs/heads/${pr.head}`], { encoding: "utf8" }).stdout.trim();
      if (had) return { url: `https://github.com/${pr.repo}/pull/${had.number}`, number: had.number, existed: true };
      const number = all.filter((p) => p.repo === pr.repo).length + 1;
      write([...all, { repo: pr.repo, number, head: pr.head, sha, merged: false }]);
      return { url: `https://github.com/${pr.repo}/pull/${number}`, number, existed: false };
    },
    pullRequest: async (_c, repo, n) => {
      live();
      const p = read().find((x) => x.repo === repo && x.number === n);
      if (!p) throw new GitHubError("not_found");
      return { state: p.merged ? "closed" : "open", merged: p.merged, draft: false, head: p.sha, mergeCommit: p.merged ? p.sha : null };
    },
    ci: async () => (live(), { state: "passed", failing: [], pending: [], count: 1 }),
    mergePullRequest: async (_c, repo, n) => {
      live();
      const all = read();
      const p = all.find((x) => x.repo === repo && x.number === n);
      if (!p) throw new GitHubError("not_found");
      p.merged = true;
      write(all);
      return { mergeCommit: p.sha };
    },
  };
}

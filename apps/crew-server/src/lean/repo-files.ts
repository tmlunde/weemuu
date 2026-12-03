// The one clone per repo serves reads too (lean spec §4.4): Weemuu's work clone
// (hire/work-clone.ts) has no checkout, so a read (architecture scan, design read, describe)
// gets the default branch's files in a private temp folder (git archive | tar), reads them, and
// the folder goes. A repo row whose dir is an ordinary checkout is read the same way, from its
// HEAD: never from files a person has open in it.
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitEnv } from "../hire/copygit.ts";

/** The biggest tree a read unpacks (the scans read far less; this only stops a runaway). */
export const MAX_TREE_BYTES = 512 * 1024 * 1024;

type Spawn = typeof spawn;

/** git archive HEAD of `dir` unpacked into `to`. Rejects when git or tar fail. `run` is for tests. */
export function unpack(dir: string, to: string, run: Spawn = spawn): Promise<void> {
  return new Promise((resolve, reject) => {
    const git = run("git", ["-C", dir, "archive", "--format=tar", "HEAD"], { env: gitEnv(), stdio: ["ignore", "pipe", "pipe"] });
    const tar = run("tar", ["-x", "-f", "-", "-C", to], { stdio: ["pipe", "ignore", "pipe"] });
    let bytes = 0;
    let err = "";
    let failed = false;
    const fail = (why: string) => {
      if (failed) return;
      failed = true;
      git.kill("SIGKILL");
      tar.kill("SIGKILL");
      reject(new Error(why));
    };
    git.stderr.on("data", (c: Buffer) => (err = (err + c.toString()).slice(-500)));
    tar.stderr.on("data", (c: Buffer) => (err = (err + c.toString()).slice(-500)));
    git.stdout.on("data", (c: Buffer) => {
      bytes += c.length;
      if (bytes > MAX_TREE_BYTES) fail("The repo is too big to read");
    });
    git.stdout.pipe(tar.stdin);
    tar.stdin.on("error", () => undefined);
    git.on("error", (e) => fail(e.message));
    tar.on("error", (e) => fail(e.message));
    // Both must close before it's decided: tar can finish before git's own close arrives, and an
    // unknown git code is not a failure (the old check read it as one: "Couldn't unpack the repo: exit 0").
    let gitCode: number | null | undefined;
    let tarCode: number | null | undefined;
    const settle = () => {
      if (failed || gitCode === undefined || tarCode === undefined) return;
      // A repo with no commit yet (made on GitHub, nothing pushed) has no HEAD: an empty tree,
      // nothing to read, not a failure (tar then fails on the empty stream; that's expected).
      if (gitCode !== 0 && /not a valid object name:? '?HEAD'?|does not have any commits|bad revision 'HEAD'/i.test(err)) return resolve();
      if (gitCode !== 0) return fail(`git archive failed: ${err.trim() || `exit ${gitCode}`}`);
      if (tarCode !== 0) return fail(`Couldn't unpack the repo: ${err.trim() || `exit ${tarCode}`}`);
      resolve();
    };
    git.on("close", (code) => {
      gitCode = code;
      settle();
    });
    tar.on("close", (code) => {
      tarCode = code;
      settle();
    });
  });
}

/** Runs `f` with the default branch's files of the clone at `dir`, then removes them. */
export async function withRepoFiles<T>(dir: string, f: (root: string) => Promise<T>): Promise<T> {
  const tmp = await mkdtemp(join(tmpdir(), "weemuu-read-"));
  try {
    const root = join(tmp, "repo");
    await mkdir(root);
    await unpack(dir, root);
    return await f(root);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

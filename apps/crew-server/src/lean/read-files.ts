// The files a chat reads. Weemuu's work clone
// (hire/work-clone.ts) has no checkout, and git refuses a clone owned by another OS user
// ("dubious ownership"), so a Weemuu without a sandbox, running as the agent user, could read
// nothing of its project. A chat now reads a plain copy of the default branch's files instead:
// <data>/work/files/<owner>/<name>, no .git, made with git archive | tar (repo-files.ts unpack)
// and made again when the branch moves (its commit in <name>.head beside it, outside the folder
// the Weemuu sees). Under <data>/work, so agent-user.sh's ACL gives the agent user read only.
import { chmod, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { runGit, gitEnv } from "../hire/copygit.ts";
import { unpack as unpackTree } from "./repo-files.ts";

export interface ReadFilesDeps {
  dataDir: string;
  /** For tests. */
  unpack?: (dir: string, to: string) => Promise<void>;
}

export const readFilesPath = (dataDir: string, repo: string) => {
  const [owner = "", name = ""] = repo.toLowerCase().split("/");
  return join(dataDir, "work", "files", owner, name);
};

export function createReadFiles(d: ReadFilesDeps) {
  const unpack = d.unpack ?? ((dir: string, to: string) => unpackTree(dir, to));
  const busy = new Map<string, Promise<string | null>>();

  async function make(repo: string, clone: string): Promise<string | null> {
    const head = await runGit(["-C", clone, "rev-parse", "HEAD"], { cwd: clone, env: gitEnv() });
    if (head.code !== 0) return null;
    const sha = head.out.trim();
    const target = readFilesPath(d.dataDir, repo);
    const marker = `${target}.head`;
    const was = await readFile(marker, "utf8").catch(() => "");
    const there = await lstat(target).catch(() => null);
    if (there?.isDirectory() && !there.isSymbolicLink() && was.trim() === sha) return target;
    // 0750 on every level: under the agent user's ACL a folder's group bits are its mask.
    const files = join(d.dataDir, "work", "files");
    await mkdir(dirname(target), { recursive: true, mode: 0o750 });
    for (const f of [files, dirname(target)]) await chmod(f, 0o750).catch(() => undefined);
    const staging = await mkdtemp(join(dirname(target), ".staging-"));
    try {
      await unpack(clone, staging);
      await chmod(staging, 0o750);
      await rm(target, { recursive: true, force: true });
      await rename(staging, target);
      await writeFile(marker, `${sha}\n`, { mode: 0o640 });
      return target;
    } catch (e) {
      await rm(staging, { recursive: true, force: true });
      throw e;
    }
  }

  return {
    /** The plain files of `repo`'s default branch from its work clone at `clone`; null when the clone has no commit. */
    forChat(repo: string, clone: string): Promise<string | null> {
      const key = repo.toLowerCase();
      const running = busy.get(key);
      if (running) return running;
      const p = make(key, clone).finally(() => busy.delete(key));
      busy.set(key, p);
      return p;
    },
  };
}

export type ReadFiles = ReturnType<typeof createReadFiles>;

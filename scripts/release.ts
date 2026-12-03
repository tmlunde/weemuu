// Builds a release for `curl -fsSL https://weemuu.com/install | sh` (plan doc: the one-line
// install). The repo stays private; the release file is what servers download.
//   pnpm release <version> [--ref REF] [--out DIR]
// It writes, and publishes nothing:
//   DIR/weemuu-<version>.tar.gz          git archive of REF (default HEAD), under weemuu-<version>/
//   DIR/weemuu-<version>.tar.gz.sha256   "<sha256>  weemuu-<version>.tar.gz"
//   DIR/latest.json                      {version, url, sha256}
// Left out: .git and what the install never uses (the browser tests, the design docs).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { ROOT } from "./lib/run.ts";

export const RELEASE_BASE = "https://weemuu.com/releases";
/** Paths the install doesn't need, left out of the release. */
export const LEFT_OUT = ["apps/web/e2e", "docs"];
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

export function releaseFiles(version: string, sha256: string): { latest: string; sha: string } {
  const file = `weemuu-${version}.tar.gz`;
  return {
    latest: `${JSON.stringify({ version, url: `${RELEASE_BASE}/${file}`, sha256 }, null, 2)}\n`,
    sha: `${sha256}  ${file}\n`,
  };
}

export function release(version: string, o: { ref?: string | undefined; out?: string | undefined; root?: string | undefined } = {}): { file: string; sha256: string } {
  if (!VERSION.test(version)) throw new Error(`"${version}" isn't a version such as 0.1.0`);
  const root = o.root ?? ROOT;
  const ref = o.ref ?? "HEAD";
  const out = resolve(o.out ?? join(root, "dist-release"));
  const commit = spawnSync("git", ["-C", root, "rev-parse", "--verify", `${ref}^{commit}`], { encoding: "utf8" });
  if (commit.status !== 0) throw new Error(`there's no ${ref} in this repo`);
  mkdirSync(out, { recursive: true });
  const file = join(out, `weemuu-${version}.tar.gz`);
  const prefix = `weemuu-${version}/`;
  const r = spawnSync(
    "git",
    [
      "-C",
      root,
      "archive",
      "--format=tar.gz",
      `--prefix=${prefix}`,
      // The install reads these to say what it is installing.
      `--add-virtual-file=${prefix}VERSION:${version}\n`,
      `--add-virtual-file=${prefix}COMMIT:${commit.stdout.trim()}\n`,
      `--output=${file}`,
      ref,
      "--",
      ".",
      ...LEFT_OUT.map((p) => `:(exclude)${p}`),
    ],
    { encoding: "utf8" },
  );
  if (r.status !== 0) throw new Error(`git archive failed: ${r.stderr.trim()}`);
  const sha256 = createHash("sha256").update(readFileSync(file)).digest("hex");
  const files = releaseFiles(version, sha256);
  writeFileSync(`${file}.sha256`, files.sha);
  writeFileSync(join(out, "latest.json"), files.latest);
  return { file, sha256 };
}

if (process.argv[1] && basename(process.argv[1]) === "release.ts") {
  const args = process.argv.slice(2);
  const flag = (name: string) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const version = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
  if (!version) {
    console.error("Usage: pnpm release <version> [--ref REF] [--out DIR]");
    process.exit(64);
  }
  const { file, sha256 } = release(version, { ref: flag("ref"), out: flag("out") });
  console.log(`${file}\nsha256 ${sha256}\nUpload it, its .sha256 and latest.json to ${RELEASE_BASE}/.`);
}

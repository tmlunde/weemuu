// Clones (or fetches) crew-sandbox, the only repo hired agents work in, into CREW_SANDBOX_DIR,
// by default the user's data folder ($XDG_DATA_HOME/crew/crew-sandbox, else
// ~/.local/share/crew/crew-sandbox), never inside this repo. Plain git, so it works on any
// Linux or Mac. Safe to run again. Usage: pnpm sandbox
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { DEFAULT_SANDBOX_URL, sandboxPath } from "../packages/shared/src/sandbox.ts";
import { ROOT, run } from "./lib/run.ts";
import { planSandbox, type Found } from "./lib/sandbox.ts";

const dir = sandboxPath(process.env.CREW_SANDBOX_DIR, ROOT, process.env, homedir());
const url = process.env.CREW_SANDBOX_REPO?.trim() || DEFAULT_SANDBOX_URL;
const git = (...args: string[]) => spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
const lines = (r: ReturnType<typeof git>) => (r.status === 0 ? r.stdout.split("\n").map((l) => l.trim()).filter(Boolean) : []);

function found(): Found {
  if (!existsSync(dir)) return "missing";
  if (!statSync(dir).isDirectory()) return "not_git";
  if (readdirSync(dir).length === 0) return "empty";
  const top = git("rev-parse", "--show-toplevel");
  if (top.status !== 0 || realpathSync(top.stdout.trim()) !== realpathSync(dir)) return "not_git";
  return { remotes: lines(git("remote")), fetchUrls: lines(git("remote", "get-url", "--all", "origin")), pushUrls: lines(git("remote", "get-url", "--push", "--all", "origin")) };
}

const real = (p: string) => (existsSync(p) ? realpathSync(p) : p);
const plan = planSandbox({ dir: real(dir), url, found: found(), repoRoot: real(ROOT) });
if (plan.do === "refuse") {
  console.error(plan.why);
  process.exit(1);
}
if (plan.do === "clone") mkdirSync(dirname(dir), { recursive: true });
try {
  run("git", plan.args);
} catch {
  console.error(
    `git couldn't ${plan.do} ${url}. Check that the repo exists on GitHub and that this machine can read it ` +
      `(for a private repo, use its SSH URL in CREW_SANDBOX_REPO, such as git@github.com:tmlunde/crew-sandbox.git).`,
  );
  process.exit(1);
}
console.log(`crew-sandbox is ready in ${dir}`);

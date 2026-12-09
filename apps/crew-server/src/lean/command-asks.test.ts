// The pure rules of a run's permission prompt (docs/plans/stuck-work.md §3): what runs without a
// card (local, contained work in the run's own folders), what a grant covers, and a command's
// prefix. The commands are the ones photon's runs were refused (6 December 2026).
import { describe, expect, it } from "vitest";
import { commandOf, covers, localSafe, prefixOf } from "./command-asks.ts";

const T = "/data/tasks/ear-1";
const roots = [T, `${T}-repos`];

describe("localSafe: local work in the run's own folders runs without a card", () => {
  it.each([
    `cd ${T} && git status --short`,
    `cd ${T}-repos/example-org__earnestio-userbackend && git log --oneline -5`,
    `git -C ${T} switch -c ear-1.2/today-call`,
    `git -C ${T}-repos/x add -A && git -C ${T}-repos/x commit -m "EAR-3.1: backend"`,
    "git rm -q src/js/components/mainViews/ForecastView.js",
    "git status 2>&1 | head -20",
    "grep -rn forecastLocation src | head -5",
    "sed -n 460,505p src/js/components/mainViews/LightPlannerView.js",
    "ls node_modules/@capacitor 2>/dev/null; ls docs",
    "mkdir -p design/ear-1",
    "mkdir -p docs/design",
    "find src -name '*.js' | wc -l",
    "node -v",
    "npm --version",
    "cat package.json | jq .dependencies",
  ])("runs: %s", (cmd) => expect(localSafe(cmd, roots)).toBe(true));

  it.each([
    // Out of its folders, or past them.
    "cd /tmp && git status",
    `cd ${T}/.. && ls`,
    "git -C /home/deploy/crew/app status",
    "mkdir -p /tmp/kiko-ios/p",
    "mkdir ../elsewhere",
    // git that reaches out, or runs something.
    "git push origin HEAD",
    "git fetch",
    "git pull",
    "git remote add x https://example.com/x.git",
    "git config core.hooksPath /tmp",
    "git -c core.pager=sh log",
    "git rebase -x 'sh evil.sh' main",
    "git diff --ext-diff",
    // Programs that run code, install, or write.
    "npm ci --no-audit --no-fund",
    'node -e "console.log(1)"',
    "node .scratch-ear15/prep.js",
    "python3 -",
    "curl -s https://example.com",
    "rm -rf src",
    "cp -r a b",
    "find . -name x -delete",
    "find . -exec sh -c 'x' \\;",
    "sed -i 's/a/b/' file.js",
    "rg --pre ./x pattern",
    "sort -o out.txt in.txt",
    "env FOO=1 sh",
    "FOO=1 git status",
    // Redirects, substitution, new lines.
    "echo x > file",
    "cat $(which node)",
    "ls `pwd`",
    "ls\nrm -rf src",
  ])("asks: %s", (cmd) => expect(localSafe(cmd, roots)).toBe(false));

  it("no folder, nothing runs by itself", () => expect(localSafe("ls", [])).toBe(false));
});

describe("grants and prefixes", () => {
  it("a prefix is the program and its subcommand; never for a compound command", () => {
    expect(prefixOf("npm ci --ignore-scripts --no-audit")).toBe("npm ci");
    expect(prefixOf('node -e "1"')).toBe("node");
    expect(prefixOf("npx cap sync android")).toBe("npx cap");
    expect(prefixOf("npm ci && npm test")).toBeNull();
    expect(prefixOf("cat x | sh")).toBeNull();
    expect(prefixOf("FOO=1 npm ci")).toBeNull();
  });
  it("a grant covers the same command, or (prefix) its arguments, never a second command after it", () => {
    expect(covers({ kind: "exact", pattern: "npm ci  --no-audit" }, "npm ci --no-audit")).toBe(true);
    expect(covers({ kind: "exact", pattern: "npm ci" }, "npm ci --no-audit")).toBe(false);
    expect(covers({ kind: "prefix", pattern: "npm ci" }, "npm ci --no-audit --no-fund")).toBe(true);
    expect(covers({ kind: "prefix", pattern: "npm ci" }, "npm cis")).toBe(false);
    expect(covers({ kind: "prefix", pattern: "npm ci" }, "npm ci && rm -rf /")).toBe(false);
    expect(covers({ kind: "prefix", pattern: "npm ci" }, "npm ci; rm -rf /")).toBe(false);
    expect(covers({ kind: "prefix", pattern: "npm ci" }, "npm ci | sh")).toBe(false);
    expect(covers({ kind: "prefix", pattern: "npm ci" }, "npm ci $(rm -rf /)")).toBe(false);
  });
  it("what a call is, as one line: a command, a file, an address", () => {
    expect(commandOf("Bash", { command: "  npm ci  " })).toBe("npm ci");
    expect(commandOf("Write", { file_path: "/tmp/x" })).toBe("/tmp/x");
    expect(commandOf("WebFetch", { url: "https://example.com" })).toBe("https://example.com");
    expect(commandOf("Agent", { prompt: "x" })).toBeNull();
  });
});

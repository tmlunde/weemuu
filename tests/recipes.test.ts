// The guards behind docs/map/CHANGES.md: each recipe's step that is easy to miss fails here,
// and the message names the file to add or the line to change. Known gaps are listed by name:
// a new gap fails, and a fixed one fails too until it is taken off its list, so lists only shrink.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { importsOf, sourceFiles } from "../scripts/lib/import-graph.ts";
import { SAFETY_RULES } from "../scripts/lib/safety.ts";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const ls = (dir: string) => readdirSync(join(root, dir));
const SERVER = "apps/crew-server/src";
const WEB = "apps/web/src";
const isTest = (f: string) => /\.(test|testkit)\.ts$/.test(f);
const serverFiles = sourceFiles(root).filter((f) => f.startsWith(`${SERVER}/`) && f.endsWith(".ts"));
const walk = (dir: string): string[] =>
  ls(dir).flatMap((n) => (n.includes(".") ? [`${dir}/${n}`] : existsSync(join(root, dir, n)) ? walk(`${dir}/${n}`) : []));
const serverTests = walk(SERVER).filter((f) => f.endsWith(".test.ts"));

/** Gaps found minus the ones we already know about must be none; known ones still open must be listed. */
function onlyKnown(found: string[], known: readonly string[], fix: string): void {
  const fresh = found.filter((f) => !known.includes(f));
  const fixed = known.filter((k) => !found.includes(k));
  expect(fresh, `${fix} (docs/map/CHANGES.md)`).toEqual([]);
  expect(fixed, "fixed: take these off the known list in tests/recipes.test.ts").toEqual([]);
}

describe("change recipes (docs/map/CHANGES.md)", () => {
  it("names only files that exist", () => {
    const md = read("docs/map/CHANGES.md");
    const paths = [...md.matchAll(/`((?:apps|packages|scripts|tests|docs)\/[^`*<>{}\s]+)`/g)].map((m) => m[1]!);
    expect(paths.length).toBeGreaterThan(20);
    expect(paths.filter((p) => !existsSync(join(root, p)))).toEqual([]);
  });

  it("Agent tool and Docs: the recipes send you to pnpm docs:reference and pnpm docs:stale", () => {
    const md = read("docs/map/CHANGES.md");
    expect(md, "the Agent tool recipe runs pnpm docs:reference").toContain("`pnpm docs:reference` rewrites the docs' Agent tools page");
    expect(md, "Any change starts with pnpm docs:stale").toContain("pnpm docs:stale");
  });

  it("Front end: every page's html is a build entry", () => {
    const vite = read("apps/web/vite.config.ts");
    const missing = ls("apps/web").filter((n) => n.endsWith(".html") && !vite.includes(`"${n}"`));
    expect(missing, "add the page to rollupOptions.input in apps/web/vite.config.ts").toEqual([]);
  });

  it("Front end: every -view.ts has its -view.test.ts", () => {
    const found = ls(WEB)
      .filter((n) => n.endsWith("-view.ts") && !ls(WEB).includes(n.replace(/\.ts$/, ".test.ts")))
      .map((n) => `${WEB}/${n}`);
    onlyKnown(found, [`${WEB}/stage-strip-view.ts`], "add <name>-view.test.ts beside the view");
  });

  it("API: every route path a routes.ts names is called by a server test", () => {
    const tests = serverTests.map(read).join("\n");
    const found = serverFiles
      .filter((f) => f.endsWith("/routes.ts"))
      .flatMap((f) => [...new Set([...read(f).matchAll(/"(\/api\/[a-z0-9/_-]+)"/g)].map((m) => m[1]!))].filter((p) => !tests.includes(p)).map((p) => `${f} ${p}`));
    onlyKnown(found, [], "call the route in a src/<feature>-routes.test.ts through createApp");
  });

  it("Backend: every exported create* service is used outside its own file", () => {
    const code = new Map(serverFiles.filter((f) => !isTest(f)).map((f) => [f, read(f)]));
    const found = [...code].flatMap(([f, text]) =>
      [...text.matchAll(/export (?:async )?function (create[A-Z]\w*)/g)]
        .map((m) => m[1]!)
        .filter((n) => ![...code].some(([g, other]) => g !== f && new RegExp(`\\b${n}\\b`).test(other)))
        .map((n) => `${f} ${n}`),
    );
    // Not dead: each is built in its own file (spawnClaude = createSpawn(), openVault() = createVault(key)),
    // and tests call it on purpose with a short kill grace or a fixed key. The in-memory session
    // store is the tests' (the server keeps sessions in the database).
    onlyKnown(found, [`${SERVER}/runs/claude-cli.ts createSpawn`, `${SERVER}/connections/vault.ts createVault`, `${SERVER}/sessions.ts createSessionStore`], "build the service in a src/wire/<area>.ts, or delete it");
  });

  it("Data: migration numbers are unique and follow each other", () => {
    const nums = ls("apps/crew-server/migrations")
      .filter((n) => n.endsWith(".sql"))
      .map((n) => n.slice(0, 3));
    // 011 was used twice before this rule; applied migrations are never renamed.
    const once = nums.filter((n, i) => !(n === "011" && nums.indexOf(n) !== i));
    expect(new Set(once).size, "two migrations share a number: take the next free one").toBe(once.length);
    // 104–109 were left free on purpose while Part 9 (no Paperclip) and project members (110) were
    // built side by side; only those may be missing.
    const LEFT_FREE = new Set([104, 105, 106, 107, 108, 109]);
    const max = Math.max(...once.map(Number));
    const missing = Array.from({ length: max }, (_, i) => i + 1).filter((n) => !once.map(Number).includes(n));
    expect(missing.filter((n) => !LEFT_FREE.has(n)), "migration numbers must follow each other: take the next free one").toEqual([]);
  });

  it("Design: colours come from tokens, not hex in page CSS", () => {
    const found = ls(WEB).filter((n) => n.endsWith(".css") && /#[0-9a-fA-F]{3,8}\b/.test(read(`${WEB}/${n}`))).map((n) => `${WEB}/${n}`);
    onlyKnown(found, [], "use a var(--…) from packages/ui/src/tokens.ts; a new colour goes there first");
  });

  it("Safety rule: every file in a rule's folder is reached by that rule's tests", () => {
    const files = new Set([...sourceFiles(root), ...SAFETY_RULES.flatMap((r) => r.files)]);
    const app = `${SERVER}/app.ts`;
    const reach = (start: string[]): Set<string> => {
      const seen = new Set<string>();
      const stack = [...start];
      while (stack.length) {
        const f = stack.pop()!;
        if (seen.has(f)) continue;
        seen.add(f);
        // app.ts imports every feature, so going through it would count everything as tested.
        if (f !== app && f !== `${SERVER}/main.ts`) stack.push(...importsOf(f, read(f), files));
      }
      return seen;
    };
    const found = SAFETY_RULES.flatMap((r) => {
      const tested = reach(r.files);
      return r.dirs.flatMap((d) =>
        ls(d)
          .filter((n) => n.endsWith(".ts") && !isTest(n) && !n.endsWith(".d.ts"))
          .map((n) => `${d}/${n}`)
          // A feature's routes are reached through createApp when a rule test calls it.
          .filter((f) => !tested.has(f) && !(f.endsWith("/routes.ts") && tested.has(app)))
          .map((f) => `${r.rule}: ${f}`),
      );
    });
    expect(found, "add a test of this file to the rule's files in scripts/lib/safety.ts (owner's yes)").toEqual([]);
  });
});

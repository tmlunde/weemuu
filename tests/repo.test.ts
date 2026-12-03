import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

const manifests = ["package.json"].concat(
  ...["apps", "packages"].map((dir) =>
    readdirSync(join(root, dir))
      .map((name) => `${dir}/${name}/package.json`)
      .filter((p) => existsSync(join(root, p))),
  ),
);

// An exact version like 1.2.3, or a workspace link.
const PINNED = /^(\d+\.\d+\.\d+|workspace:\*)$/;

describe("repo rules", () => {
  it("finds every workspace manifest", () => {
    expect(manifests).toEqual(
      expect.arrayContaining([
        "package.json",
        "apps/crew-server/package.json",
        "apps/web/package.json",
        "packages/shared/package.json",
        "packages/agent-tools/package.json",
      ]),
    );
  });

  it.each(manifests)("%s pins every dependency exactly", (path) => {
    const pkg = JSON.parse(read(path));
    for (const field of ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]) {
      for (const [name, version] of Object.entries<string>(pkg[field] ?? {})) {
        expect(version, `${path} ${field} ${name}`).toMatch(PINNED);
      }
    }
  });

  it("pins pnpm and Node 24", () => {
    const pkg = JSON.parse(read("package.json"));
    expect(pkg.packageManager).toMatch(/^pnpm@\d+\.\d+\.\d+$/);
    expect(read(".nvmrc").trim()).toMatch(/^24\.\d+\.\d+$/);
  });

  it("pins every GitHub Action to a commit SHA", () => {
    const dir = ".github/workflows";
    const uses = readdirSync(join(root, dir)).flatMap((f) =>
      [...read(`${dir}/${f}`).matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]),
    );
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) expect(u).toMatch(/@[0-9a-f]{40}$/);
  });

  it("pins every container image to a digest", () => {
    const images = [...read(".github/workflows/ci.yml").matchAll(/image:\s*(\S+)/g)].map((m) => m[1]);
    for (const i of images) expect(i).toMatch(/@sha256:[0-9a-f]{64}$/);
  });

  it("keeps secrets and vendored code out of git", () => {
    const ignored = read(".gitignore").split("\n").map((l) => l.trim());
    for (const entry of [".env", "vendor/", ".spike/", "node_modules/"]) {
      expect(ignored).toContain(entry);
    }
  });
});

describe("local setup rules", () => {
  it("ships an .env.example with every secret left empty", async () => {
    const { parseEnv } = await import("../scripts/lib/env.ts");
    const env = parseEnv(read(".env.example"));
    const secrets = Object.keys(env).filter((k) => /_(SECRET|TOKEN|KEY|HASH)$/.test(k));
    expect(secrets).toContain("CREW_OWNER_PASSWORD_HASH");
    for (const k of secrets) expect(env[k], k).toBe("");
  });

  it("commits .env.example and README.md (not ignored)", () => {
    for (const f of [".env.example", "README.md"]) {
      const r = spawnSync("git", ["check-ignore", "-q", f], { cwd: root });
      expect(r.status, `${f} is git-ignored`).toBe(1);
    }
  });

  it("has no absolute home-directory paths in committed config", () => {
    for (const f of [".env.example", "package.json", "README.md"]) {
      expect(read(f), f).not.toMatch(/\/Users\/|\/home\/\w/);
    }
  });
  it("maps only paths that exist, in at most 25 words, with a split verdict", async () => {
    const { parseMapRows, MAX_WORDS, wordCount } = await import("../scripts/lib/map-file.ts");
    const { AREAS } = await import("../scripts/lib/import-graph.ts");
    const files = AREAS.map((a) => `${a}.md`);
    expect(files.filter((f) => !existsSync(join(root, "docs/map", f)))).toEqual([]);
    for (const f of files) {
      for (const row of parseMapRows(read(`docs/map/${f}`))) {
        expect(existsSync(join(root, row.path)), `${f}: ${row.path} is gone; run pnpm map`).toBe(true);
        expect(wordCount(row.what), `${f}: ${row.path}`).toBeLessThanOrEqual(MAX_WORDS);
        if (row.split) expect(row.split, `${f}: ${row.path}`).toMatch(/^(yes|no|already) — /);
      }
    }
  });
  it("has no Paperclip: no client package, no script that starts it, nothing that imports it", async () => {
    const { sourceFiles } = await import("../scripts/lib/import-graph.ts");
    expect(existsSync(join(root, "packages/paperclip-client"))).toBe(false);
    expect(existsSync(join(root, "scripts/paperclip.ts"))).toBe(false);
    expect(JSON.parse(read("package.json")).scripts.paperclip).toBeUndefined();
    const code = [...sourceFiles(root).filter((f) => f.endsWith(".ts")), ...readdirSync(join(root, "scripts")).filter((f) => /\.(ts|sh)$/.test(f)).map((f) => `scripts/${f}`)];
    expect(code.filter((f) => /@workforce\/paperclip-client|scripts\/paperclip\.ts/.test(read(f)))).toEqual([]);
  });
  it("names Paperclip nowhere but in applied migrations and the task log's old source", () => {
    // The lower-case word alone is the attachment button (a paperclip), and stays allowed.
    const named = /Paperclip|PAPERCLIP|paperclip[_-]|"paperclip"/;
    const allowed = (f: string) =>
      f.startsWith("apps/crew-server/migrations/") || f === "tests/repo.test.ts" || /^apps\/crew-server\/src\/tasklog\/(hash|hash\.test|store\.db\.test)\.ts$/.test(f);
    const files = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" }).stdout
      .split("\n")
      .filter((f) => f && !allowed(f) && /\.(ts|tsx|js|mjs|sh|md|json|html|css|sql|ya?ml|ndjson|service)$/.test(f) && existsSync(join(root, f)));
    expect(files.filter((f) => named.test(read(f)))).toEqual([]);
  });
  it("writes the agent tool names in one place: packages/agent-tools/src/names.ts", async () => {
    const { TOOL_NAMES } = await import("../packages/agent-tools/src/names.ts");
    const { sourceFiles } = await import("../scripts/lib/import-graph.ts");
    const name = `"(?:${TOOL_NAMES.join("|")})"`;
    // Two tool names side by side ("a", "b" · "a" | "b" · a|b) are a second list.
    const bare = `(?:${TOOL_NAMES.join("|")})`;
    const list = new RegExp(`${name}\\s*[,|]\\s*${name}|\\b${bare}\\|${bare}\\b`);
    const others = sourceFiles(root).filter((f) => f.endsWith(".ts") && f !== "packages/agent-tools/src/names.ts" && list.test(read(f)));
    expect(others, "keep tool names in packages/agent-tools/src/names.ts").toEqual([]);
  });
});

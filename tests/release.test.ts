// pnpm release (scripts/release.ts) and the one-line install it feeds (scripts/install-bootstrap.sh),
// tested on this machine only: a fixture server on 127.0.0.1, never weemuu.com.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEFT_OUT, release, releaseFiles } from "../scripts/release.ts";

const ROOT = join(import.meta.dirname, "..");
const BOOT = join(ROOT, "scripts/install-bootstrap.sh");
const has = (cmd: string, args = ["--version"]) => spawnSync(cmd, args).status === 0;
const sha = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");

describe("pnpm release", () => {
  it("archives the repo under weemuu-<version>/ with what the install needs, a sha256 and latest.json", () => {
    const out = mkdtempSync(join(tmpdir(), "weemuu-release-"));
    const { file, sha256 } = release("9.8.7", { out });
    expect(file).toBe(join(out, "weemuu-9.8.7.tar.gz"));
    expect(sha256).toBe(sha(file));
    const names = execFileSync("tar", ["-tzf", file], { encoding: "utf8" }).split("\n");
    for (const f of ["VERSION", "COMMIT", "package.json", "pnpm-lock.yaml", ".nvmrc", "scripts/install.sh", "scripts/install-bootstrap.sh", "apps/crew-server/src/main.ts", "apps/web/index.html"]) {
      expect(names, f).toContain(`weemuu-9.8.7/${f}`);
    }
    for (const p of LEFT_OUT) expect(names.some((n) => n.startsWith(`weemuu-9.8.7/${p}/`)), p).toBe(false);
    expect(names.some((n) => n.includes("/.git/"))).toBe(false);
    expect(execFileSync("tar", ["-xzOf", file, "weemuu-9.8.7/VERSION"], { encoding: "utf8" })).toBe("9.8.7\n");
    expect(readFileSync(`${file}.sha256`, "utf8")).toBe(`${sha256}  weemuu-9.8.7.tar.gz\n`);
    expect(JSON.parse(readFileSync(join(out, "latest.json"), "utf8"))).toEqual({ version: "9.8.7", url: "https://weemuu.com/releases/weemuu-9.8.7.tar.gz", sha256 });
  });

  it("refuses a version that isn't one, and a ref that isn't there", () => {
    expect(() => release("latest")).toThrow(/isn't a version/);
    expect(() => release("1.0.0", { ref: "no-such-ref-here", out: mkdtempSync(join(tmpdir(), "weemuu-release-")) })).toThrow(/no no-such-ref-here/);
  });

  it("writes latest.json one key per line, which the sh bootstrap reads without jq", () => {
    expect(releaseFiles("1.2.3", "a".repeat(64)).latest.split("\n")).toContain(`  "version": "1.2.3",`);
  });
});

describe.skipIf(!has("dash", ["-c", "exit 0"]))("the one-line install, under dash", () => {
  let server: Server;
  let base = "";
  let dir = "";
  const files = new Map<string, Buffer>();

  /** A release whose install.sh only says how it was run. */
  function fixtureRelease(version: string): string {
    const src = mkdtempSync(join(tmpdir(), "weemuu-fixture-"));
    mkdirSync(join(src, `weemuu-${version}`, "scripts"), { recursive: true });
    writeFileSync(
      join(src, `weemuu-${version}`, "scripts", "install.sh"),
      'echo "install.sh ran with: $*"\nif [ -t 0 ] || IFS= read -r line; then echo "stdin had input"; else echo "stdin was empty"; fi\n',
    );
    const file = join(dir, `weemuu-${version}.tar.gz`);
    execFileSync("tar", ["-czf", file, "-C", src, `weemuu-${version}`]);
    return file;
  }

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "weemuu-releases-"));
    const good = fixtureRelease("1.0.0");
    files.set("/weemuu-1.0.0.tar.gz", readFileSync(good));
    files.set("/latest.json", Buffer.from(releaseFiles("1.0.0", sha(good)).latest));
    const other = fixtureRelease("0.9.0");
    files.set("/weemuu-0.9.0.tar.gz", readFileSync(other));
    files.set("/weemuu-0.9.0.tar.gz.sha256", Buffer.from(releaseFiles("0.9.0", sha(other)).sha));
    // A release whose published sha256 is wrong.
    files.set("/bad/latest.json", Buffer.from(releaseFiles("1.0.0", "0".repeat(64)).latest));
    files.set("/bad/weemuu-1.0.0.tar.gz", readFileSync(good));
    server = createServer((req, res) => {
      const body = files.get(req.url ?? "");
      if (!body) return res.writeHead(404).end();
      res.writeHead(200).end(body);
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const a = server.address();
    base = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  /** `cat install-bootstrap.sh | dash -s -- args`, as `curl … | sh -s -- args` runs it. */
  const run = (env: Record<string, string>, args: string[] = []) =>
    new Promise<{ code: number; out: string }>((resolve) => {
      const p = spawn("dash", ["-s", "--", ...args], { env: { PATH: process.env.PATH ?? "", HOME: dir, TMPDIR: dir, ...env } });
      let out = "";
      p.stdout.on("data", (d) => (out += d));
      p.stderr.on("data", (d) => (out += d));
      p.on("close", (code) => resolve({ code: code ?? -1, out }));
      p.stdin.end(readFileSync(BOOT));
    });

  it("downloads the latest release, checks it, and runs its install.sh with the arguments and no stdin", async () => {
    const r = await run({ WEEMUU_RELEASES: base }, ["--domain", "team.example.com"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("Downloading Weemuu 1.0.0");
    expect(r.out).toMatch(/install\.sh ran with: --from-tarball \S+\/weemuu-1\.0\.0\.tar\.gz --domain team\.example\.com/);
    expect(r.out).toContain("stdin was empty");
  });

  it("takes WEEMUU_VERSION, with that release's own .sha256", async () => {
    const r = await run({ WEEMUU_RELEASES: base, WEEMUU_VERSION: "0.9.0" });
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/--from-tarball \S+\/weemuu-0\.9\.0\.tar\.gz/);
  });

  it("refuses a download whose sha256 doesn't match, and runs nothing", async () => {
    const r = await run({ WEEMUU_RELEASES: `${base}/bad` });
    expect(r.code).toBe(1);
    expect(r.out).toContain("Nothing was installed.");
    expect(r.out).not.toContain("install.sh ran");
  });

  it("refuses plain http anywhere but this machine, and a version that isn't there", async () => {
    expect((await run({ WEEMUU_RELEASES: "http://example.com/releases" })).out).toContain("must be an https address");
    expect((await run({ WEEMUU_RELEASES: base, WEEMUU_VERSION: "3.3.3" })).out).toContain("there's no Weemuu 3.3.3");
  });

  it("is POSIX sh: shellcheck -s sh passes", () => {
    if (!has("shellcheck")) return;
    const r = spawnSync("shellcheck", ["-s", "sh", BOOT], { encoding: "utf8" });
    expect(r.stdout + r.stderr).toBe("");
  });
});

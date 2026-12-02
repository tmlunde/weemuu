// pnpm owner-password without a terminal: the password comes from stdin, and only its
// scrypt hash reaches .env.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { verifyPassword } from "../../apps/crew-server/src/password.ts";

const SCRIPT = join(import.meta.dirname, "..", "owner-password.ts");
const PASSWORD = "piped horse battery staple";

let dir: string;
let env: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "crew-owner-"));
  env = join(dir, ".env");
  writeFileSync(env, "CREW_PORT=3290\nCREW_OWNER_PASSWORD_HASH=\n", { mode: 0o644 });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const run = (input: string) => spawnSync(process.execPath, [SCRIPT, "--env-file", env], { input, encoding: "utf8", timeout: 30_000 });

describe("pnpm owner-password from stdin", () => {
  it("stores only the scrypt hash of the first line, in a file only the owner can read", { timeout: 30_000 }, async () => {
    const res = run(`${PASSWORD}\nsecond line is ignored\n`);
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout + res.stderr).not.toContain(PASSWORD);
    const text = readFileSync(env, "utf8");
    expect(text).not.toContain(PASSWORD);
    expect(text).toContain("CREW_PORT=3290\n");
    const hash = /^CREW_OWNER_PASSWORD_HASH=(scrypt:.+)$/m.exec(text)?.[1];
    expect(hash).toBeDefined();
    expect(await verifyPassword(PASSWORD, hash!)).toBe(true);
    expect(statSync(env).mode & 0o777).toBe(0o600);
  });

  it("refuses a short password and changes nothing", { timeout: 30_000 }, () => {
    const res = run("short\n");
    expect(res.status).toBe(1);
    expect(res.stderr).toMatch(/at least 12/);
    expect(readFileSync(env, "utf8")).toBe("CREW_PORT=3290\nCREW_OWNER_PASSWORD_HASH=\n");
  });
});

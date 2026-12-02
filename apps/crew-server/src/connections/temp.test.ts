// Private temp folders: removed after each call, and leftovers from a killed call swept at start.
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sweepPrivateTemp, withPrivateTemp } from "./temp.ts";

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "temp-test-"));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe("private temp folders", () => {
  it("are 0700 and gone after the call, even when it throws", async () => {
    let seen = "";
    await expect(
      withPrivateTemp("weemuu-ssh-", async (dir) => {
        seen = dir;
        expect(statSync(dir).mode & 0o777).toBe(0o700);
        throw new Error("boom");
      }, base),
    ).rejects.toThrow("boom");
    expect(existsSync(seen)).toBe(false);
  });

  it("left by a killed call are swept once old, and nothing else is", async () => {
    const old = Date.now() - 60 * 60_000;
    for (const name of ["weemuu-ssh-old", "weemuu-git-old", "weemuu-ssh-fresh", "other-old"]) {
      mkdirSync(join(base, name));
      writeFileSync(join(base, name, "key"), "secret", { mode: 0o600 });
      if (name.endsWith("old")) utimesSync(join(base, name), old / 1000, old / 1000);
    }
    expect(await sweepPrivateTemp({ base })).toBe(2);
    expect(["weemuu-ssh-old", "weemuu-git-old", "weemuu-ssh-fresh", "other-old"].map((n) => existsSync(join(base, n)))).toEqual([false, false, true, true]);
  });
});

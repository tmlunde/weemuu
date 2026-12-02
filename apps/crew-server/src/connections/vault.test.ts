// The secret store's encryption: a 0600 key file made once, ciphertext bound to its row,
// and nothing readable without the key.
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createVault, KEY_FILE, loadKey, MAX_SECRET_BYTES, openVault, VaultError } from "./vault.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vault-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const code = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return e instanceof VaultError ? e.code : "other";
  }
  return "none";
};

describe("the key file", () => {
  it("is made once, 32 bytes, mode 0600, and read back the same", () => {
    const data = join(dir, "data");
    const a = loadKey(data);
    expect(a.length).toBe(32);
    const path = join(data, KEY_FILE);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(statSync(data).mode & 0o777).toBe(0o700);
    expect(loadKey(data).equals(a)).toBe(true);
    expect(readFileSync(path).equals(a)).toBe(true);
  });

  it("is refused when others can read it", () => {
    loadKey(dir);
    chmodSync(join(dir, KEY_FILE), 0o644);
    expect(code(() => loadKey(dir))).toBe("key_unsafe");
  });

  it("is refused when it is a symlink", () => {
    const real = join(dir, "elsewhere");
    writeFileSync(real, Buffer.alloc(32, 1), { mode: 0o600 });
    symlinkSync(real, join(dir, KEY_FILE));
    expect(code(() => loadKey(dir))).toBe("key_unsafe");
  });

  it("is refused when it isn't a key", () => {
    writeFileSync(join(dir, KEY_FILE), "short", { mode: 0o600 });
    expect(code(() => loadKey(dir))).toBe("key_unreadable");
  });
});

describe("sealing", () => {
  it("round-trips, and the stored text holds neither the secret nor the key", () => {
    const v = openVault(dir);
    const sealed = v.seal("ghp_supersecret123", "c1:github");
    expect(sealed).not.toContain("supersecret");
    expect(sealed).not.toContain(readFileSync(join(dir, KEY_FILE)).toString("base64url"));
    expect(sealed.split(".")[1]).toBe(v.keyId);
    expect(v.open(sealed, "c1:github").reveal()).toBe("ghp_supersecret123");
  });

  it("uses a fresh IV each time", () => {
    const v = openVault(dir);
    expect(v.seal("same", "b")).not.toBe(v.seal("same", "b"));
  });

  it("opens to a Secret that prints as [redacted]", () => {
    const v = openVault(dir);
    const s = v.open(v.seal("hunter2", "b"), "b");
    expect(String(s)).toBe("[redacted]");
    expect(JSON.stringify({ s })).not.toContain("hunter2");
    expect(inspect(s)).not.toContain("hunter2");
  });

  it("won't open under another row's id or kind", () => {
    const v = openVault(dir);
    const sealed = v.seal("x-secret", "c1:api_key");
    expect(code(() => v.open(sealed, "c2:api_key"))).toBe("unreadable");
    expect(code(() => v.open(sealed, "c1:server"))).toBe("unreadable");
  });

  it("won't open when changed", () => {
    const v = openVault(dir);
    const parts = v.seal("x-secret", "b").split(".");
    const ct = Buffer.from(parts[4]!, "base64url");
    ct[0]! ^= 1;
    parts[4] = ct.toString("base64url");
    expect(code(() => v.open(parts.join("."), "b"))).toBe("unreadable");
    expect(code(() => v.open("garbage", "b"))).toBe("unreadable");
  });

  it("says when the text was sealed under another key", () => {
    const sealed = createVault(Buffer.alloc(32, 1)).seal("x", "b");
    expect(code(() => createVault(Buffer.alloc(32, 2)).open(sealed, "b"))).toBe("other_key");
  });

  it("refuses empty and oversized secrets", () => {
    const v = openVault(dir);
    expect(code(() => v.seal("", "b"))).toBe("empty");
    expect(code(() => v.seal("a".repeat(MAX_SECRET_BYTES + 1), "b"))).toBe("too_big");
  });
});

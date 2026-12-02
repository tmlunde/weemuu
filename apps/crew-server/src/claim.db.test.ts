// Claiming a fresh Weemuu against a real database: one-time codes stored as hashes, an hour
// long, used once; a claim retires every other code; two claims at once can't both win.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CODE_TTL_MS, createClaim, newCode, normalizeCode } from "./claim.ts";
import { freshSchema, testDatabaseUrl } from "./db/testdb.ts";
import { readInstance } from "./instance.ts";

describe("setup codes", () => {
  it("look like MUU-XXXX-XXXX with no look-alike letters, and are read leniently", () => {
    for (let i = 0; i < 200; i++) expect(newCode()).toMatch(/^MUU-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    expect(normalizeCode(" muu-7q4k-2hxp ")).toBe("MUU-7Q4K-2HXP");
    expect(normalizeCode("MUU7Q4K2HXP")).toBe("MUU-7Q4K-2HXP");
    for (const bad of ["", "MUU-7Q4K-2HX", "MUU-7Q4K-2HXO", "XYZ-7Q4K-2HXP", "MUU-7Q4K-2HXPP", 42, null, "M".repeat(100)]) expect(normalizeCode(bad), String(bad)).toBeNull();
  });
});

describe.skipIf(!testDatabaseUrl)("claiming against the database", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let clock = 1_800_000_000_000;
  const now = () => clock;
  beforeEach(async () => {
    db = await freshSchema();
    clock = 1_800_000_000_000;
  });
  afterEach(() => db.drop());

  it("stores only the sha256 of a code", async () => {
    const { code, expiresAt } = await (await createClaim({ pool: db.pool, now })).issue();
    expect(expiresAt.getTime()).toBe(clock + CODE_TTL_MS);
    const { rows } = await db.pool.query("SELECT * FROM setup_code");
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(code.replace(/-/g, ""));
    expect(JSON.stringify(rows)).not.toContain(code);
  });

  it("claims with a live code, sets the owner, and retires every code", async () => {
    const claim = await createClaim({ pool: db.pool, now });
    const a = await claim.issue();
    const b = await claim.issue();
    expect(claim.passwordHash()).toBeNull();
    expect(await claim.check(a.code.toLowerCase())).toBe(true);
    clock += 1000;
    expect(await claim.claim({ code: a.code, name: "Kari", passwordHash: "scrypt:x" })).toBe("claimed");
    expect(claim.passwordHash()).toBe("scrypt:x");
    expect(claim.ownerName()).toBe("Kari");
    const instance = await readInstance(db.pool);
    expect(instance).toMatchObject({ ownerPasswordHash: "scrypt:x", ownerName: "Kari", setupProgress: { claim: { doneAt: new Date(clock).toISOString() } } });
    // Both codes are used now: the claimed one and the other.
    expect(await claim.check(a.code)).toBe(false);
    expect(await claim.check(b.code)).toBe(false);
    expect((await db.pool.query("SELECT 1 FROM setup_code WHERE used_at IS NULL")).rowCount).toBe(0);
    // A second claim, even with a fresh code, finds an owner.
    const c = await claim.issue();
    expect(await claim.claim({ code: c.code, name: "Eve", passwordHash: "scrypt:y" })).toBe("already_claimed");
    expect((await readInstance(db.pool)).ownerPasswordHash).toBe("scrypt:x");
  });

  it("refuses an expired, a used, a wrong and a malformed code", async () => {
    const claim = await createClaim({ pool: db.pool, now });
    const old = await claim.issue();
    clock += CODE_TTL_MS;
    expect(await claim.check(old.code)).toBe(false);
    expect(await claim.claim({ code: old.code, name: "Kari", passwordHash: "h" })).toBe("code_invalid");
    expect(await claim.claim({ code: newCode(), name: "Kari", passwordHash: "h" })).toBe("code_invalid");
    expect(await claim.claim({ code: "nonsense", name: "Kari", passwordHash: "h" })).toBe("code_invalid");
    await db.pool.query("UPDATE setup_code SET expires_at = $1, used_at = $2", [new Date(clock + 1000), new Date(clock)]);
    expect(await claim.claim({ code: old.code, name: "Kari", passwordHash: "h" })).toBe("code_invalid");
    expect(claim.passwordHash()).toBeNull();
  });

  it("lets only one of two claims at the same time win", async () => {
    const claim = await createClaim({ pool: db.pool, now });
    const [a, b] = [await claim.issue(), await claim.issue()];
    const results = await Promise.all([
      claim.claim({ code: a.code, name: "A", passwordHash: "ha" }),
      claim.claim({ code: b.code, name: "B", passwordHash: "hb" }),
    ]);
    expect(results.filter((r) => r === "claimed")).toHaveLength(1);
    const owner = await readInstance(db.pool);
    expect(owner.ownerPasswordHash).toBe(results[0] === "claimed" ? "ha" : "hb");
  });

  it("reads an owner a restart left behind", async () => {
    const first = await createClaim({ pool: db.pool, now });
    await first.claim({ code: (await first.issue()).code, name: "Kari", passwordHash: "scrypt:x" });
    expect((await createClaim({ pool: db.pool, now })).passwordHash()).toBe("scrypt:x");
  });
});

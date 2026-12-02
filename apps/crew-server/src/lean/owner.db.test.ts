// The owner's password hash and public address from lean.owner (migration 088): none before the row, then the row's.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSchema, testDatabaseUrl } from "../db/testdb.ts";
import { leanSchema } from "../runs/schema.ts";
import { leanOwnerHash, leanPublicUrl } from "./owner.ts";

describe.skipIf(!testDatabaseUrl)("leanOwnerHash", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
  });
  afterEach(() => db.drop());

  it("is null without an owner or a hash, then reads the row at every call", async () => {
    const hash = leanOwnerHash(db.pool, s);
    expect(await hash()).toBeNull();
    await db.pool.query(`INSERT INTO ${s}.owner (name) VALUES ('Kari')`);
    expect(await hash()).toBeNull();
    await db.pool.query(`UPDATE ${s}.owner SET password_hash = 'scrypt:1:8:1:a:b'`);
    expect(await hash()).toBe("scrypt:1:8:1:a:b");
  });
});

describe.skipIf(!testDatabaseUrl)("leanPublicUrl", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  let s: string;
  beforeEach(async () => {
    db = await freshSchema();
    s = await leanSchema(db.pool);
  });
  afterEach(() => db.drop());

  it("is null without an owner or an address, then the address setup saved", async () => {
    expect(await leanPublicUrl(db.pool, s)).toBeNull();
    await db.pool.query(`INSERT INTO ${s}.owner (name) VALUES ('Kari')`);
    expect(await leanPublicUrl(db.pool, s)).toBeNull();
    await db.pool.query(`UPDATE ${s}.owner SET public_url = 'https://team.example.com'`);
    expect(await leanPublicUrl(db.pool, s)).toBe("https://team.example.com");
  });
});

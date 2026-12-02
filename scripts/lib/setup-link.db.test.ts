// pnpm setup-link: prints one link with a fresh code, stores only its hash, and refuses
// once the Weemuu has an owner.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createClaim } from "../../apps/crew-server/src/claim.ts";
import { loadConfig } from "../../apps/crew-server/src/config.ts";
import { freshSchema, testDatabaseUrl } from "../../apps/crew-server/src/db/testdb.ts";
import { readInstance } from "../../apps/crew-server/src/instance.ts";

const SCRIPT = join(import.meta.dirname, "..", "setup-link.ts");

describe.skipIf(!testDatabaseUrl)("pnpm setup-link", () => {
  let db: Awaited<ReturnType<typeof freshSchema>>;
  beforeEach(async () => {
    db = await freshSchema();
  });
  afterEach(() => db.drop());

  // Every setting the script reads is set here, so a developer's own .env (which the script
  // reads too, under the environment) can't change what it says.
  const run = (args: string[] = [], extra: Record<string, string> = {}) => {
    const url = new URL(testDatabaseUrl!);
    url.searchParams.set("options", `-c search_path=${db.schema}`);
    return spawnSync(process.execPath, [SCRIPT, ...args], {
      encoding: "utf8",
      timeout: 30_000,
      env: { ...process.env, CREW_DATABASE_URL: url.toString(), CREW_HOST: "127.0.0.1", CREW_PORT: "3290", CREW_PUBLIC_URL: "", CREW_ALLOWED_ORIGINS: "", CREW_OWNER_PASSWORD_HASH: "", ...extra },
    });
  };

  it("prints only the link, with the code in the fragment, and stores the code's hash", { timeout: 30_000 }, async () => {
    const res = run();
    expect(res.status, res.stderr).toBe(0);
    const link = res.stdout.trim();
    expect(link).toMatch(/^http:\/\/127\.0\.0\.1:3290\/setup\.html#code=MUU-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const code = link.split("#code=")[1]!;
    expect(await (await createClaim({ pool: db.pool })).check(code)).toBe(true);
    expect(JSON.stringify((await db.pool.query("SELECT * FROM setup_code")).rows)).not.toContain(code);
    expect(run(["--base-url", "https://team.example.com/"]).stdout.trim()).toMatch(/^https:\/\/team\.example\.com\/setup\.html#code=MUU-/);
    expect(run(["--base-url", "not a url"]).status).toBe(2);
  });

  it("saves --base-url as the address before the claim, once, so the claim's origin is allowed", { timeout: 30_000 }, async () => {
    const res = run(["--base-url", "https://team.example.com/"]);
    expect(res.status, res.stderr).toBe(0);
    expect(res.stderr).toMatch(/Saved https:\/\/team\.example\.com/);
    expect((await readInstance(db.pool)).publicUrl).toBe("https://team.example.com");
    // A later link for another address leaves the saved one alone, and says where to open it.
    const other = run(["--base-url", "https://other.example.com"]);
    expect(other.status).toBe(0);
    expect(other.stderr).toMatch(/Weemuu answers at https:\/\/team\.example\.com, not https:\/\/other\.example\.com/);
    expect(run(["--base-url", "http://127.0.0.1:3290"]).stderr).not.toMatch(/would be refused/);
    expect((await readInstance(db.pool)).publicUrl).toBe("https://team.example.com");
    // The next start allows it and sets the secure cookie.
    expect(loadConfig({}, { isBuilt: () => true, root: "/srv", instance: await readInstance(db.pool) })).toMatchObject({
      allowedOrigins: ["https://team.example.com", "http://127.0.0.1:3200"],
      cookieSecure: true,
    });
  });

  it("doesn't save an address when .env sets one, or when none is given", { timeout: 30_000 }, async () => {
    expect(run().status).toBe(0);
    expect(run(["--base-url", "https://team.example.com"], { CREW_PUBLIC_URL: "https://env.example.com" }).status).toBe(0);
    expect((await readInstance(db.pool)).publicUrl).toBeNull();
  });

  it("refuses once there is an owner, and points at pnpm owner-password", { timeout: 30_000 }, async () => {
    const claim = await createClaim({ pool: db.pool });
    await claim.claim({ code: (await claim.issue()).code, name: "Kari", passwordHash: "scrypt:x" });
    const res = run();
    expect(res.status).toBe(1);
    expect(res.stdout).toBe("");
    expect(res.stderr).toMatch(/pnpm owner-password/);
  });
});

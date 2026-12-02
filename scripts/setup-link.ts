// Prints a one-time link that claims this Weemuu: whoever opens it within an hour sets the
// owner's name and password. Usage: pnpm setup-link [--base-url https://team.example.com]
// Only the code's hash is stored; the link is printed once and nowhere else.
import pg from "pg";
import { createClaim } from "../apps/crew-server/src/claim.ts";
import { migrate } from "../apps/crew-server/src/db/migrate.ts";
import { publicOrigin } from "../apps/crew-server/src/config.ts";
import { readInstance, updateInstance } from "../apps/crew-server/src/instance.ts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT, readDotEnv } from "./lib/run.ts";

// The environment wins over .env, so the install (and tests) can point it elsewhere.
const env: Record<string, string | undefined> = { ...(existsSync(join(ROOT, ".env")) ? readDotEnv() : {}), ...process.env };
const flag = process.argv.indexOf("--base-url");
const given = flag >= 0 ? process.argv[flag + 1] : undefined;
if (flag >= 0 && (!given || !/^https?:\/\/[^/\s]+\/?$/.test(given))) {
  console.error("--base-url takes an address such as https://team.example.com or http://203.0.113.24:3290");
  process.exit(2);
}
if (!env.CREW_DATABASE_URL) {
  console.error("CREW_DATABASE_URL isn't set in .env. Run pnpm bootstrap (or the install) first.");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: env.CREW_DATABASE_URL });
try {
  await migrate(pool);
  const instance = await readInstance(pool);
  if (instance.ownerPasswordHash || env.CREW_OWNER_PASSWORD_HASH) {
    console.error("This Weemuu already has an owner. To set a new password, run: pnpm owner-password");
    process.exit(1);
  }
  const host = env.CREW_HOST || "127.0.0.1";
  const base = (given ?? (env.CREW_PUBLIC_URL || instance.publicUrl || `http://${host.includes(":") ? `[${host}]` : host}:${env.CREW_PORT || "3200"}`)).replace(/\/+$/, "");
  // The address the link uses is where the owner will claim from, so crew-server must allow
  // that origin. Saved only before the claim and only when none is saved: afterwards the
  // Address step owns it. .env's CREW_PUBLIC_URL still wins.
  const origin = given ? publicOrigin(given) : null;
  if (origin && !instance.publicUrl && !env.CREW_PUBLIC_URL) {
    await updateInstance(pool, (i) => (i.publicUrl || i.ownerPasswordHash ? i : { ...i, publicUrl: origin }));
    console.error(`Saved ${origin} as this Weemuu's address. Restart crew-server if it is running, so it allows it.`);
  }
  // Say so now when crew-server won't take the link's address, rather than at the claim:
  // it allows CREW_ALLOWED_ORIGINS when set, else the saved (or .env) address and its own.
  if (origin) {
    const listed = env.CREW_ALLOWED_ORIGINS?.trim();
    const saved = env.CREW_PUBLIC_URL ? publicOrigin(env.CREW_PUBLIC_URL) : (await readInstance(pool)).publicUrl;
    const own = `http://${host.includes(":") ? `[${host}]` : host}:${env.CREW_PORT || "3200"}`;
    const allowed = listed ? listed.split(",").map((o) => o.trim()) : [saved, own].filter((o): o is string => Boolean(o));
    if (!allowed.includes(origin)) {
      console.error(`Weemuu answers at ${allowed[0]}, not ${origin}, so a claim from ${origin} would be refused. Open the link at ${allowed[0]} (an ssh tunnel to that same port works).`);
    }
  }
  const { code, expiresAt } = await (await createClaim({ pool })).issue();
  console.log(`${base}/setup.html#code=${code}`);
  console.error(`Open it within an hour (until ${expiresAt.toISOString()}). It works once.`);
} finally {
  await pool.end();
}

// Builds weemuu.com's services from its settings (main.ts and the CLI share it).
import { join } from "node:path";
import pg from "pg";
import { migrate } from "@workforce/crew-server/src/db/migrate.ts";
import { openVault } from "@workforce/crew-server/src/connections/vault.ts";
import type { AccountConfig } from "./config.ts";
import { createKeys } from "./keys.ts";
import { createStore } from "./store.ts";

export const MIGRATIONS = join(import.meta.dirname, "../migrations");

export async function openAccount(config: AccountConfig) {
  if (!config.databaseUrl) throw new Error("ACCOUNT_DATABASE_URL is not set");
  const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 8 });
  await migrate(pool, MIGRATIONS);
  const vault = openVault(config.dataDir);
  return { pool, store: createStore(pool), keys: createKeys(pool, vault) };
}

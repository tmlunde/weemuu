// weemuu.com's secrets, sealed by the same vault the installs use (crew-server's vault.ts:
// AES-256-GCM, key file secrets.key, 0600, in the data folder). The database holds only
// ciphertext: the hand-off signing key and Google's client id and secret.
import type { KeyObject } from "node:crypto";
import type pg from "pg";
import { newKeyPair, privateKeyOf } from "@workforce/shared/signed-token";
import type { Vault } from "@workforce/crew-server/src/connections/vault.ts";

const SIGNING = "account-handoff-key";

export function createKeys(pool: pg.Pool, vault: Vault) {
  let signing: KeyObject | null = null;
  return {
    /** The hand-off signing key, made on first use. */
    async signingKey(): Promise<KeyObject> {
      if (signing) return signing;
      let row = (await pool.query<{ sealed: string }>("SELECT sealed FROM signing_key")).rows[0];
      if (!row) {
        const k = newKeyPair();
        await pool.query("INSERT INTO signing_key (sealed, public_key) VALUES ($1, $2) ON CONFLICT DO NOTHING", [vault.seal(k.privatePem, SIGNING), k.publicKey]);
        row = (await pool.query<{ sealed: string }>("SELECT sealed FROM signing_key")).rows[0]!;
      }
      signing = privateKeyOf(vault.open(row.sealed, SIGNING).reveal());
      return signing;
    },
    /** The public half, for each install's CREW_ACCOUNT_KEY. */
    async publicKey(): Promise<string> {
      await this.signingKey();
      return (await pool.query<{ public_key: string }>("SELECT public_key FROM signing_key")).rows[0]!.public_key;
    },
    async setGoogle(id: string, secret: string): Promise<void> {
      for (const [name, value] of [["google_client_id", id], ["google_client_secret", secret]] as const)
        await pool.query("INSERT INTO secret (name, sealed) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET sealed = EXCLUDED.sealed, updated_at = now()", [name, vault.seal(value, name)]);
    },
    async google(): Promise<{ id: string; secret: string } | null> {
      const rows = (await pool.query<{ name: string; sealed: string }>("SELECT name, sealed FROM secret")).rows;
      const id = rows.find((r) => r.name === "google_client_id");
      const secret = rows.find((r) => r.name === "google_client_secret");
      if (!id || !secret) return null;
      return { id: vault.open(id.sealed, id.name).reveal(), secret: vault.open(secret.sealed, secret.name).reveal() };
    },
  };
}

export type Keys = ReturnType<typeof createKeys>;

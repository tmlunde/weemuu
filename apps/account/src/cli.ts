// weemuu.com's admin commands, run on its own server (pnpm account <command>):
//   key                     the public key installs check hand-offs with (their CREW_ACCOUNT_KEY)
//   team add <url> [name]   adds a team: reads <url>/api/auth/invite-key and keeps its invite key
//   secret google           asks for Google's client id and secret (hidden) and seals them in the vault
import { createInterface } from "node:readline";
import { audienceOf } from "@workforce/shared/signed-token";
import { loadAccountConfig } from "./config.ts";
import { openAccount } from "./wire.ts";

async function ask(q: string, hidden = false): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s) => void (s.includes(q) ? process.stdout.write(q) : undefined);
  const a = await new Promise<string>((r) => rl.question(q, r));
  rl.close();
  if (hidden) process.stdout.write("\n");
  return a.trim();
}

const [cmd, sub, ...rest] = process.argv.slice(2);
const { pool, store, keys } = await openAccount(loadAccountConfig());
try {
  if (cmd === "key") console.log(await keys.publicKey());
  else if (cmd === "team" && sub === "add" && rest[0]) {
    const url = audienceOf(rest[0]);
    const r = await fetch(`${url}/api/auth/invite-key`, { signal: AbortSignal.timeout(10_000) });
    const j = (await r.json()) as { iss?: string; key?: string | null };
    if (!r.ok || !j.key) throw new Error(`${url} gave no invite key (does it have a vault?)`);
    if (j.iss !== url) throw new Error(`${url} calls itself ${j.iss}: add it by that address, or set its CREW_PUBLIC_URL`);
    const t = await store.addTeam(url, rest[1] ?? new URL(url).hostname.split(".")[0]!, j.key);
    console.log(`Added ${t.name} (${t.url}), invite key ${j.key.slice(0, 12)}…`);
  } else if (cmd === "secret" && sub === "google") {
    const id = await ask("Google client ID: ");
    const secret = await ask("Google client secret: ", true);
    if (!id.endsWith(".apps.googleusercontent.com") || secret.length < 10) throw new Error("That doesn't look like a Google web client's ID and secret");
    await keys.setGoogle(id, secret);
    console.log("Sealed in the vault. Delete any client_secret_*.json you downloaded.");
  } else {
    console.log("pnpm account key | team add <url> [name] | secret google");
    process.exitCode = 1;
  }
} finally {
  await pool.end();
}

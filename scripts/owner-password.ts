// Sets the owner's sign-in password. Usage: pnpm owner-password [--env-file <path>]
// Stores only a scrypt hash in .env (CREW_OWNER_PASSWORD_HASH). Restart crew-server afterwards.
// Without a terminal, reads the password from the first line of stdin, so an install can
// script it: printf '%s\n' "$PASSWORD" | pnpm owner-password
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { hashPassword } from "../apps/crew-server/src/password.ts";
import { setEnvValue } from "./lib/env.ts";
import { ROOT } from "./lib/run.ts";

const MIN_LENGTH = 12;

function askHidden(prompt: string): Promise<string> {
  const stdin = process.stdin;
  process.stdout.write(prompt);
  return new Promise((resolve) => {
    let value = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          return resolve(value);
        }
        if (ch === "\u0003") process.exit(130);
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

async function readStdinLine(): Promise<string> {
  let text = "";
  for await (const chunk of process.stdin) text += String(chunk);
  return text.split(/\r?\n/)[0] ?? "";
}

let password: string;
if (process.stdin.isTTY) {
  password = await askHidden("New owner password: ");
  if ((await askHidden("Again: ")) !== password) {
    console.error("The two passwords don't match. Nothing changed.");
    process.exit(1);
  }
} else {
  password = await readStdinLine();
}
if (password.length < MIN_LENGTH) {
  console.error(`Use at least ${MIN_LENGTH} characters. Nothing changed.`);
  process.exit(1);
}

const flag = process.argv.indexOf("--env-file");
const envPath = flag >= 0 && process.argv[flag + 1] ? resolve(process.argv[flag + 1]!) : join(ROOT, ".env");
if (!existsSync(envPath)) {
  console.error("No .env yet. Run `pnpm bootstrap` first.");
  process.exit(1);
}
writeFileSync(envPath, setEnvValue(readFileSync(envPath, "utf8"), "CREW_OWNER_PASSWORD_HASH", await hashPassword(password)));
chmodSync(envPath, 0o600);
console.log("Owner password set in .env. Restart crew-server (pnpm dev or pnpm start) to use it.");

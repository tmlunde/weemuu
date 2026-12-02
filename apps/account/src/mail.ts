// Email from weemuu.com (part 8b): a sign-in link, or an invite an owner asked us to send. The
// sender is pluggable: "log" (dev and tests) writes each message to the data folder's outbox and
// says so on the console; no real sender is wired yet (ACCOUNT_MAIL=off on a real address).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}
export interface Sender {
  send(m: Mail): Promise<void>;
}

export function logSender(dataDir: string, log: (l: string) => void = console.log): Sender {
  return {
    async send(m) {
      const dir = join(dataDir, "outbox");
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const file = join(dir, `${Date.now()}-${m.to.replace(/[^A-Za-z0-9@._-]/g, "_")}.txt`);
      writeFileSync(file, `To: ${m.to}\nSubject: ${m.subject}\n\n${m.text}\n`, { mode: 0o600 });
      log(`account: mail to ${m.to} written to ${file}`);
    },
  };
}

/** Collects mail in memory (tests). */
export function memorySender(): Sender & { sent: Mail[] } {
  const sent: Mail[] = [];
  return { sent, send: async (m) => void sent.push(m) };
}

export const offSender: Sender = {
  send: async () => {
    throw new Error("mail is off");
  },
};

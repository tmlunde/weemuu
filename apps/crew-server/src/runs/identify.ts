// Who is calling an agent tool, without Paperclip (replace-paperclip.md: "agent API keys →
// run.token_hash, minted per run, revoked at exit"). The bearer is the run's own token; only
// its sha256 is stored, and only while the run is open. A finished, stopped or lost run, a
// paused agent and one let go are all refused. No caching, so a revoke takes effect at once.
// tools/identify.ts moves to this at the cut-over.
import { createHash, randomBytes } from "node:crypto";
import type { AgentMode } from "./mode.ts";
import type { RunStore } from "./store.ts";

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** A fresh run token: 32 random bytes, base64url. */
export function mintToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function runIdentity(store: Pick<RunStore, "byTokenHash">) {
  return async function identifyRun(bearer: string | null | undefined): Promise<{ runId: string; agentId: string; mode: AgentMode | null } | null> {
    const token = (bearer ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!TOKEN.test(token)) return null;
    try {
      return await store.byTokenHash(hashToken(token));
    } catch {
      return null;
    }
  };
}

// Hides secrets in what an agent's run shows: the values of Crew's own secret settings, and
// anything shaped like a key or token. A run's output is the agent's: an echoed key or an
// `env` dump must not reach the screen.
export const HIDDEN = "[hidden]";

const PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /-----BEGIN [A-Z ]*KEY-----[\s\S]*?(?:-----END [A-Z ]*KEY-----|$)/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bpcp_[A-Za-z0-9]{16,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /\b(Bearer)\s+[A-Za-z0-9._~+/=-]{12,}/gi,
];
/** `NAME=value` lines (as `env` prints them) whose name says secret. */
const SECRET_ASSIGN = /\b([A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_KEY|APIKEY|PRIVATE_KEY|ACCESS_KEY|CREDENTIAL|AUTH)[A-Z0-9_]*)=([^\s"']+)/g;
const SECRET_NAME = /SECRET|TOKEN|PASSWORD|HASH|API_KEY|_KEY$|CREDENTIAL/;

/** Values from an environment (Crew's .env) that are secrets and long enough to look for. */
export function secretValues(env: Record<string, string | undefined>): string[] {
  return Object.entries(env)
    .filter(([k, v]) => SECRET_NAME.test(k) && typeof v === "string" && v.trim().length >= 8)
    .map(([, v]) => v!.trim());
}

export function redact(text: string, known: string[] = []): string {
  let out = text;
  for (const v of known) if (v) out = out.split(v).join(HIDDEN);
  for (const re of PATTERNS) out = out.replace(re, (m, bearer?: string) => (typeof bearer === "string" && /^bearer$/i.test(bearer) ? `${bearer} ${HIDDEN}` : HIDDEN));
  return out.replace(SECRET_ASSIGN, (_m, name: string) => `${name}=${HIDDEN}`);
}

// What a connection is, as the Connections page sees it: the kinds, statuses, the view (never
// a secret), config parsing and the errors. The service over the tables is lean/connections.ts.
import type { LeanConnections } from "../lean/connections.ts";

export const CONNECTION_KINDS = ["github", "api_key", "server"] as const;
export type ConnectionKind = (typeof CONNECTION_KINDS)[number];
export const CONNECTION_STATUSES = ["untested", "ok", "failed", "expired"] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

/** A flat map of yes, no or unknown (a server's weakness flags). */
export type ConfigFlags = { [k: string]: boolean | null };
export type ConfigValue = string | number | boolean | string[] | ConfigFlags;

/** What the page sees. There is no secret here, on purpose. */
export interface ConnectionView {
  id: string;
  kind: ConnectionKind;
  provider: string;
  label: string;
  config: Record<string, ConfigValue>;
  /** Every role given this connection, at any level. */
  roles: string[];
  /** Each role's level. "write" only on a GitHub app: it lets Weemuu hand over that role's approved work. */
  roleLevels: Record<string, RoleLevel>;
  /** GitHub: the only repos Weemuu may see, lower case. None picked means none. */
  repos: string[];
  /**
   * GitHub: the repos where Weemuu may merge a task's pull request after the owner's Ship yes
   * (process/merge.ts, S8), with who turned it on and when. Off unless listed.
   */
  merging: Record<string, { at: string; by: string }>;
  /**
   * GitHub: the repos the owner said run no CI (M-1), with who and when. Only there may a merge
   * take "no CI on the commit" as passed; elsewhere it waits. Off unless listed.
   */
  noCi: Record<string, { at: string; by: string }>;
  /**
   * GitHub: the repos the owner opened for work on this connection ("Let the team work here",
   * connections/work-repos.ts), with who and when. Weemuu pushes a plan there only with it.
   */
  working?: Record<string, { at: string; by: string }>;
  /** The last 4 characters of a long API key or GitHub token ("Ends …x7Qa"); null otherwise. */
  secretHint: string | null;
  status: ConnectionStatus;
  statusReason: string | null;
  /** False when the secret was saved under another key file: connect it again. */
  readable: boolean;
  testedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type RoleLevel = "read" | "write";

/** A role given a connection: a plain role id means read. */
export type RoleGrant = string | { role: string; level?: RoleLevel };

/** The most repos one GitHub connection may be given. */
export const MAX_REPOS = 300;

export type ConnectionErrorCode = "bad_input" | "not_found" | "no_access" | "unreadable" | "no_cap" | "over_cap" | "key_taken";

/** The highest monthly cap the page takes, in dollars. */
export const MAX_MONTHLY_CAP_USD = 10_000;

/** The first moment of this UTC month. */
export const monthStart = (t: number): Date => {
  const d = new Date(t);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
};

export class ConnectionError extends Error {
  readonly code: ConnectionErrorCode;
  /** For bad_input: which field. */
  readonly field?: string;
  constructor(code: ConnectionErrorCode, field?: string) {
    super(field ? `${code}: ${field}` : code);
    this.name = "ConnectionError";
    this.code = code;
    if (field) this.field = field;
  }
}

export interface NewConnection {
  kind: ConnectionKind;
  provider: string;
  label: string;
  secret: string;
  config?: Record<string, ConfigValue> | undefined;
  roles?: RoleGrant[] | undefined;
}

/** Who is asking for a secret, for the role check and the log. */
export interface Use {
  role: string;
  agentId: string;
  runId?: string | null;
  taskId?: string | null;
  /** What for, in a few words: "clone", "image call". */
  purpose: string;
}

const CONFIG_KEY = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;
const MAX_CONFIG_BYTES = 4096;
// No control characters in anything the page shows.
const PLAIN = /^[^\p{Cc}]*$/u;

/** The non-secret details, checked: short plain values only, and never the secret itself. */
export function parseConfig(raw: unknown, secret?: string): Record<string, ConfigValue> {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) throw new ConnectionError("bad_input", "config");
  const out: Record<string, ConfigValue> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!CONFIG_KEY.test(k)) throw new ConnectionError("bad_input", "config");
    if (typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) out[k] = v;
    else if (typeof v === "string" && v.length <= 500 && PLAIN.test(v)) out[k] = v;
    else if (Array.isArray(v) && v.length <= 50 && v.every((x) => typeof x === "string" && x.length <= 200 && PLAIN.test(x))) out[k] = [...(v as string[])];
    else if (v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length <= 20 && Object.entries(v).every(([fk, fv]) => CONFIG_KEY.test(fk) && (typeof fv === "boolean" || fv === null)))
      out[k] = { ...(v as ConfigFlags) };
    else throw new ConnectionError("bad_input", "config");
  }
  const text = JSON.stringify(out);
  if (text.length > MAX_CONFIG_BYTES) throw new ConnectionError("bad_input", "config");
  // The secret pasted into a visible field by mistake.
  if (secret && secret.length >= 8 && text.includes(secret)) throw new ConnectionError("bad_input", "config");
  return out;
}

/** The connections service actions.ts and github-app.ts work over: lean/connections.ts. */
export type Connections = LeanConnections;

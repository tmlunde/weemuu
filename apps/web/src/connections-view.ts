// Connections (GitHub, API keys, servers): the shapes crew-server sends, checked before
// use, and what the page says about them. No answer ever carries a secret; the page only
// sends one in, with Add or "New secret". Pure: no DOM, so it's tested on its own.

import { allFlags, flagWords, unknownWords } from "./servers-view.ts";

/** A server's weaknesses on its card: each one true, then one line for what isn't seen yet. */
function serverWarnings(c: Pick<Connection, "config">): string[] {
  const f = allFlags(c.config.flags);
  const unknown = unknownWords(f);
  return [...flagWords(f).filter((x) => x.tone === "warn").map((x) => x.text), ...(unknown ? [unknown] : [])];
}

export const CONNECTION_KINDS = ["github", "api_key", "server"] as const;
export type ConnectionKind = (typeof CONNECTION_KINDS)[number];
export const CONNECTION_STATUSES = ["untested", "ok", "failed", "expired"] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];
export type ConfigValue = string | number | boolean | string[] | null | Record<string, boolean | null>;

export interface Connection {
  id: string;
  kind: ConnectionKind;
  provider: string;
  label: string;
  /** Short values that aren't secret: a login, a host, domains. */
  config: Record<string, ConfigValue>;
  roles: string[];
  status: ConnectionStatus;
  statusReason: string | null;
  /** False when the secret was saved under another key file: connect it again. */
  readable: boolean;
  testedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** GitHub only: the level of each role in roles (read, or write that asks first). */
  roleLevels?: Record<string, Level>;
  /** GitHub only: the repos Weemuu may see, owner/name in lower case. */
  repos?: string[];
  /** A server only: each Weemuu's level there (read: the read-only checks; write: any command), through the SSH broker. */
  grants?: ServerGrant[];
  /** The secret's last 4 characters, for API keys and GitHub tokens of 16 or more. */
  secretHint?: string | null;
}

export interface ConnectionsList {
  connections: Connection[];
  roles: { id: string; label: string }[];
  kinds: ConnectionKind[];
  /** False until the owner registers a GitHub app: then only the paste-a-token form shows. */
  github?: { deviceFlow?: boolean };
  /** What each paid connection (Gemini) spent this month, in US dollars, by connection id. */
  spentThisMonthUsd: Record<string, number>;
  /** Every Weemuu not let go, for a server's grants. */
  agents?: { id: string; name: string; role: string }[];
}

/** One Weemuu's level on a server. */
export interface ServerGrant {
  agentId: string;
  level: Level;
}

/** An image model a Gemini key can use, from its last Test. */
export interface Model {
  id: string;
  displayName: string;
  recommended: boolean;
}

/** A connection, and the models its Test found (Gemini only). */
export interface Tested {
  connection: Connection;
  models: Model[] | null;
}

/** A new server: Weemuu made its key; the owner adds this line to ~/.ssh/authorized_keys. */
export interface NewServer {
  connection: Connection;
  authorizedKeysLine: string;
  cleanupScript?: string;
  /** "setup": the block the owner runs as root (makes the weemuu user, the checker, the key). Null for an existing user. */
  setupScript: string | null;
}

export type Level = "read" | "write";
export interface ProjectServer {
  connection: Connection;
  roles: { role: string; level: Level }[];
  /** Weemuu runs its read-only checks on it, to map what runs where. */
  checks?: boolean;
  /** Folders whose .git/HEAD Weemuu reads for deploys (besides those the repo names). */
  deployDirs?: string[];
}
export interface ProjectServers {
  servers: ProjectServer[];
  /** Servers the repo's deploy, compose, nginx, systemd and CI files name, not linked yet. */
  suggestions: { host: string; user: string | null; sources: string[] }[];
}


export interface Repo {
  fullName: string;
  private: boolean;
  defaultBranch: string;
  description: string | null;
  /** In the connection's list of repos Weemuu may see. */
  allowed?: boolean;
  /** The project that holds it already, if one does. */
  project?: { id: string; name: string } | null;
}

/** Where a shared repo that is in no project becomes one: New project with it picked. */
export const makeProjectHref = (repo: string) => `/new-project.html?repo=${encodeURIComponent(repo)}`;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const strOrNull = (v: unknown) => v === null || isStr(v);
const isStrs = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);
/** null too: a GitHub app's installationId is null until it's installed. */
/** A server's flags are the one object: each weakness true, false or null (unknown). */
const isFlagsObject = (v: unknown) => isObj(v) && Object.keys(v).length <= 20 && Object.values(v).every((x) => x === null || typeof x === "boolean");
const isConfigValue = (v: unknown) => v === null || isStr(v) || typeof v === "number" || typeof v === "boolean" || isStrs(v) || isFlagsObject(v);
const LEVELS = ["read", "write"] as const;
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => isStr(v) && (list as readonly string[]).includes(v);

export function isConnection(v: unknown): v is Connection {
  return (
    isObj(v) &&
    isStr(v.id) &&
    oneOf(CONNECTION_KINDS, v.kind) &&
    isStr(v.provider) &&
    isStr(v.label) &&
    isObj(v.config) &&
    Object.values(v.config).every(isConfigValue) &&
    isStrs(v.roles) &&
    oneOf(CONNECTION_STATUSES, v.status) &&
    strOrNull(v.statusReason) &&
    typeof v.readable === "boolean" &&
    strOrNull(v.testedAt) &&
    strOrNull(v.lastUsedAt) &&
    isStr(v.createdAt) &&
    isStr(v.updatedAt) &&
    (v.roleLevels === undefined || (isObj(v.roleLevels) && Object.values(v.roleLevels).every((l) => oneOf(LEVELS, l)))) &&
    (v.repos === undefined || isStrs(v.repos)) &&
    (v.grants === undefined || (Array.isArray(v.grants) && v.grants.every((g) => isObj(g) && isStr(g.agentId) && oneOf(LEVELS, g.level)))) &&
    (v.secretHint === undefined || v.secretHint === null || (isStr(v.secretHint) && /^[\x21-\x7e]{1,4}$/.test(v.secretHint)))
  );
}

export function isConnectionsList(v: unknown): v is ConnectionsList {
  return (
    isObj(v) &&
    Array.isArray(v.connections) &&
    v.connections.every(isConnection) &&
    Array.isArray(v.roles) &&
    v.roles.every((r) => isObj(r) && isStr(r.id) && isStr(r.label)) &&
    Array.isArray(v.kinds) &&
    v.kinds.every((k) => oneOf(CONNECTION_KINDS, k)) &&
    // github.deviceFlow is gone from the server with the device sign-in; read it when it's there.
    (v.github === undefined || (isObj(v.github) && (v.github.deviceFlow === undefined || typeof v.github.deviceFlow === "boolean"))) &&
    isObj(v.spentThisMonthUsd) &&
    Object.values(v.spentThisMonthUsd).every((n) => typeof n === "number" && Number.isFinite(n)) &&
    (v.agents === undefined || (Array.isArray(v.agents) && v.agents.every((a) => isObj(a) && isStr(a.id) && isStr(a.name) && isStr(a.role))))
  );
}

export function isModel(v: unknown): v is Model {
  return isObj(v) && isStr(v.id) && isStr(v.displayName) && typeof v.recommended === "boolean";
}

/** {connection} or {connection, models}: models is null when the answer has none. */
export function asTested(v: unknown): Tested | null {
  if (!isObj(v) || !isConnection(v.connection)) return null;
  if (v.models === undefined) return { connection: v.connection, models: null };
  return Array.isArray(v.models) && v.models.every(isModel) ? { connection: v.connection, models: v.models } : null;
}

/**
 * The authorized_keys line Weemuu makes: exactly these options (no tunnels, no agent or X11
 * forwarding, no terminal; Weemuu only runs single commands), an ed25519 key and its
 * weemuu-<host> comment. One line; any other option, or a newline, is refused.
 */
export const KEY_OPTIONS = "no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty";
// The four no-* always; before them, only Weemuu's own checker as command= and an address as from=.
const FROM_OPT = String.raw`from="[0-9A-Fa-f.:/,*]{1,300}"`;
// Weemuu's own user: restrict (no pty, no forwarding, no ~/.ssh/rc) and only its checker. An existing
// user: the four no-*, as before.
const KEY_TAIL = String.raw` ssh-ed25519 [A-Za-z0-9+/]{68}={0,2} weemuu-[A-Za-z0-9.-]{1,253}$`;
const KEY_LINE = new RegExp(
  String.raw`^(?:restrict,command="/usr/local/lib/weemuu/check"(?:,${FROM_OPT})?|(?:${FROM_OPT},)?no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty)${KEY_TAIL}`,
);
export function isNewServer(v: unknown): v is NewServer {
  return (
    isObj(v) &&
    isConnection(v.connection) &&
    v.connection.kind === "server" &&
    isStr(v.authorizedKeysLine) &&
    KEY_LINE.test(v.authorizedKeysLine) &&
    (v.setupScript === undefined || v.setupScript === null || (isStr(v.setupScript) && v.setupScript.length < 20_000))
  );
}

export function isProjectServers(v: unknown): v is ProjectServers {
  return (
    isObj(v) &&
    Array.isArray(v.servers) &&
    v.servers.every((x) => isObj(x) && isConnection(x.connection) && Array.isArray(x.roles) && x.roles.every((r) => isObj(r) && isStr(r.role) && oneOf(LEVELS, r.level)) && (x.checks === undefined || typeof x.checks === "boolean")) &&
    Array.isArray(v.suggestions) &&
    v.suggestions.every((x) => isObj(x) && isStr(x.host) && strOrNull(x.user) && isStrs(x.sources))
  );
}

/** "$3.20 of $20.00 this month", or with no cap, that no paid calls are made. */
export function spendWords(spent: number, cap: number | null): string {
  const usd = (n: number) => `$${n.toFixed(2)}`;
  return cap === null ? `${usd(spent)} this month. No cap set, so Weemuu makes no paid calls.` : `${usd(spent)} of ${usd(cap)} this month.`;
}

/** What a role may do on a server, in words. A write still waits for the owner each time. */
export const levelWords = (l: Level) => (l === "read" ? "Can look" : "Can ask to change things (each change waits for you)");

export function isRepo(v: unknown): v is Repo {
  return isObj(v) && isStr(v.fullName) && typeof v.private === "boolean" && isStr(v.defaultBranch) && strOrNull(v.description) && (v.allowed === undefined || typeof v.allowed === "boolean");
}

// ---- words ---------------------------------------------------------------------------

/** A connection's state, for its card. "testing" is the page's own state while Test runs. */
export function statusWords(c: Pick<Connection, "status" | "statusReason" | "readable">, testing = false): { text: string; tone: "working" | "waiting" | "needs"; signInAgain: boolean } {
  if (testing) return { text: "Testing…", tone: "waiting", signInAgain: false };
  if (!c.readable) return { text: "Weemuu can't read this one any more. Connect it again.", tone: "needs", signInAgain: true };
  if (c.status === "ok") return { text: "Works", tone: "working", signInAgain: false };
  if (c.status === "untested") return { text: "Not tested yet", tone: "waiting", signInAgain: false };
  if (c.status === "expired") return { text: c.statusReason ?? "Its sign-in ran out. Sign in again.", tone: "needs", signInAgain: true };
  return { text: c.statusReason ?? "The last test didn't work.", tone: "needs", signInAgain: false };
}

/** Who may use it: "Designer and Tech Lead", "Designer", or "Nobody yet". */
/** "Tech Lead and Designer"; with levels (a GitHub app), a writer says so: "Tech Lead (write)". */
export function rolesWords(ids: string[], roles: ConnectionsList["roles"], levels?: Record<string, Level>): string {
  const names = ids.map((id) => `${roles.find((r) => r.id === id)?.label ?? id}${levels?.[id] === "write" ? " (write)" : ""}`);
  if (!names.length) return "Nobody yet";
  return names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}


const UNREACHABLE = "Weemuu can't reach its server right now. Check that Weemuu is running on the server, then try again.";

const FIELD_WORDS: Record<string, string> = {
  kind: "Pick what to connect.",
  provider: "Pick the service.",
  label: "Give it a short name.",
  secret: "Paste the key or token.",
  config: "Check the settings.",
  roles: "Pick who may use it.",
  repo: "Pick a repo.",
  connectionId: "Pick a GitHub connection.",
  model: "Pick one of the models the last test found.",
  monthlyCapUsd: "Set a cap between $0.01 and $10,000 a month, or none.",
  host: "Give the server's name or IP address.",
  user: "Give the user Weemuu signs in as on the server.",
  port: "Give the ssh port, a number from 1 to 65535.",
  servers: "Pick servers and roles from the list.",
};

const CODE_WORDS: Record<string, string> = {
  not_found: "That connection is gone. Reload the page.",
  unreadable: "Weemuu can't read this one any more. Connect it again.",
  connections_off: "Connections are off until setup is finished. Finish it in Set up.",
  github_expired: "GitHub says the token has run out or was revoked. Make a new one, or sign in again.",
  github_rejected: "GitHub turned the token down. Check it has the repo scope, then try again.",
  github_unreachable: "Weemuu can't reach GitHub right now. Try again in a minute.",
  github_not_found: "GitHub can't find that repo with this connection.",
  github_bad_repo: "That isn't a repo name like owner/name.",
  github_clone_failed: "Weemuu couldn't copy the repo from GitHub. Try again.",
  github_exists: "That repo is already here.",
  project_exists: "There's a project with that name already. Pick another name.",
  not_github: "That connection isn't a GitHub one.",
  repo_not_allowed: "That repo isn't shared with Weemuu yet. Share it in Connections › GitHub first.",
  no_company: "Make your company in Set up first.",
  no_test: "Weemuu can't test this kind of connection yet.",
  origin_not_allowed: "Open Weemuu at its usual address and try again. This one isn't allowed, which is fixed by the server's settings.",
  bad_origin: "Open Weemuu at its usual address and try again.",
  github_app_state: "That GitHub step ran out or was already used. Start again.",
  github_app_installation: "That install belongs to another app, not this Weemuu's. Start again.",
};

const SERVER_WORDS = "Weemuu couldn't reach the server over ssh. Check the address, the port and that the key line is in ~/.ssh/authorized_keys.";

/** One sentence for any Connections error, in plain words. */
export function connectionError(status: number, body: unknown): string {
  if (status === 0) return UNREACHABLE;
  if (status === 401) return "You're signed out. Sign in and try again.";
  const b = isObj(body) ? body : {};
  const code = isStr(b.error) ? b.error : null;
  if (code === "bad_input") return (isStr(b.field) && FIELD_WORDS[b.field]) || "Check what you entered.";
  if (code && CODE_WORDS[code]) return CODE_WORDS[code];
  if (code?.startsWith("server_")) return isStr(b.message) && b.message.trim() ? b.message.trim().slice(0, 300) : SERVER_WORDS;
  // spaces' folder checks send their own sentence.
  if (isStr(b.message) && b.message.trim()) return b.message.trim().slice(0, 300);
  return "That didn't work. Try again.";
}

// ---- the Connections page (Set up › Connections) ------------------------------------

/**
 * What a role may do with a GitHub connection. "write" is for a GitHub app only: it lets Weemuu
 * push that role's approved work to a weemuu/ branch and open a pull request. It merges only
 * where the repo's merge switch is on, after the owner's Ship yes (mergeRows).
 */
export type Access = "none" | "read" | "write";
/**
 * Servers only: changing things on a server waits for its approval in the gate, so until then
 * "write" is never offered or sent there. GitHub apps have their own write (mayWrite).
 */
export const WRITE_ON = false;

/** Write is offered on a GitHub app only; a pasted token, an API key and a server stay read only. */
export const mayWrite = (c: Pick<Connection, "kind" | "provider" | "config"> | null): boolean => !!c && c.kind === "github" && c.provider === "github_app";

/** What Write means, in one line, next to the choice. */
export const WRITE_MEANS = "Write: Weemuu may push that role's approved work to a weemuu/ branch and open a pull request. It merges only in projects set to Ship, after your yes.";

/** Merging is the project's access level now (Off / Read / Work / Ship), set per project. */
export const MERGE_PER_PROJECT = "Set per project: Off / Read / Work / Ship. At Ship, Weemuu may merge a task's pull request after your yes.";

/** Servers: what each level lets a Weemuu do there, through Weemuu's SSH broker (the key stays in Weemuu). */
export const SERVER_LEVELS: { value: "none" | Level; label: string }[] = [
  { value: "none", label: "No access" },
  { value: "read", label: "Read only" },
  { value: "write", label: "Read and change" },
];

/** A server's grants from the select boxes, skipping "No access". */
export function grantsBody(levels: Record<string, "none" | Level>): ServerGrant[] {
  return Object.entries(levels)
    .filter(([, l]) => l !== "none")
    .map(([agentId, level]) => ({ agentId, level: level as Level }));
}

export function accessChoices(write: boolean): readonly { value: Access; label: string }[] {
  return [{ value: "none", label: "No access" }, { value: "read", label: "Read" }, ...(write ? [{ value: "write" as const, label: "Write" }] : [])];
}
/** Before connecting: nobody, or read. Write is given once the app is connected. */
export const ACCESS_CHOICES = accessChoices(false);

export function accessOf(c: Pick<Connection, "kind" | "provider" | "config" | "roles" | "roleLevels">, role: string): Access {
  if (!c.roles.includes(role)) return "none";
  return c.roleLevels?.[role] === "write" && mayWrite(c) ? "write" : "read";
}

/** The body for PUT .../roles: every role with access, at its level; write only where it's allowed. */
export function rolesBody(levels: Record<string, Access>, write = false): { role: string; level: Level }[] {
  return Object.entries(levels)
    .filter((e): e is [string, Level] => e[1] !== "none")
    .map(([role, level]) => ({ role, level: write ? level : "read" }));
}

/**
 * A GitHub app whose install may only read (installs made before Weemuu asked for write, noted
 * by crew-server as config.canWrite = false): the one step that lets Weemuu open pull requests.
 */
export function appWriteFix(c: Pick<Connection, "kind" | "provider" | "config">): { text: string; label: string; href: string; then: string } | null {
  if (!mayWrite(c) || c.config.canWrite !== false) return null;
  const slug = c.config.slug;
  const manage = c.config.manageUrl;
  const href = isStr(slug) && /^[a-z0-9-]{1,100}$/i.test(slug) ? `https://github.com/settings/apps/${slug}/permissions` : isStr(manage) && /^https:\/\/github\.com\//.test(manage) ? manage : null;
  if (!href) return null;
  return {
    text: "This GitHub app may only read, so Weemuu can't open pull requests for approved work yet.",
    label: "Let Weemuu open pull requests",
    href,
    then: "On GitHub, set Contents and Pull requests to Read and write, and save. Then accept the new permissions on the app's installation, where GitHub asks you to.",
  };
}

/** Each role, with the Weemuus who have it: "Duuni · Tech Lead", or the role alone. */
export function roleRows(roles: ConnectionsList["roles"], members: { name: string; role: string }[]): { role: string; label: string; who: string; filled: boolean }[] {
  const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, " ");
  return roles.map((r) => {
    const names = members.filter((m) => norm(m.role) === norm(r.label) || norm(m.role) === norm(r.id)).map((m) => m.name);
    return { role: r.id, label: r.label, who: names.length ? `${names.join(", ")} · ${r.label}` : r.label, filled: names.length > 0 };
  });
}

/**
 * Who can use a connection, as the owner sees it: the roles someone on the team has, and any role that has access now (so it can be
 * taken away); the rest, for a hire to come, folded away.
 */
export function splitRoles<R extends { filled: boolean; role: string }>(rows: R[], hasAccess: (role: string) => boolean): { shown: R[]; later: R[] } {
  const shown = rows.filter((r) => r.filled || hasAccess(r.role));
  return { shown, later: rows.filter((r) => !shown.includes(r)) };
}

export type PillTone = "ok" | "testing" | "failed" | "expired" | "none";
export type RowAction = "manage" | "open" | "fix" | "replace" | "sign_in" | "reconnect" | "connect" | "connect_again";
export interface Row {
  /** Short letters for the icon: C, GH, S, G, +. */
  icon: string;
  name: string;
  detail: string;
  pill: { tone: PillTone; text: string };
  action: { kind: RowAction; label: string };
  /** Weaknesses to flag in warning style, like a token broader than it needs to be. */
  warnings?: string[];
}

const ACTION_LABELS: Record<RowAction, string> = {
  manage: "Manage",
  open: "Open",
  fix: "Fix",
  replace: "Replace key",
  sign_in: "Sign in again",
  reconnect: "Reconnect",
  connect: "Connect",
  connect_again: "Connect again",
};
const act = (kind: RowAction) => ({ kind, label: ACTION_LABELS[kind] });

const isGemini = (c: Pick<Connection, "kind" | "provider">) => c.kind === "api_key" && c.provider === "gemini";
/** earth.gl's key (coffee C5): Weemuu itself reads the owner's weather and light with it; no Weemuu uses it. */
export const isEarthgl = (c: Pick<Connection, "kind" | "provider">) => c.kind === "api_key" && c.provider === "earthgl";

/** AWS Amplify's key (crew-server lean/amplify.ts): Weemuu itself reads Amplify with it, and changes it only on the owner's answer; no Weemuu uses it. */
export const isAmplify = (c: Pick<Connection, "kind" | "provider">) => c.kind === "api_key" && c.provider === "amplify";

/** The name on a connection's row and panel. */
export function connectionName(c: Pick<Connection, "kind" | "provider" | "label" | "config">): string {
  if (c.kind === "github") return "GitHub";
  if (c.kind === "server") return c.provider === "local" ? c.label : `Server · ${c.label}`;
  return isGemini(c) ? "Gemini API key" : isEarthgl(c) ? "earth.gl light and weather" : isAmplify(c) ? "AWS Amplify" : c.label;
}

// ---- AWS Amplify (an IAM user's access key: Weemuu's own) -----------------------------------

/** The regions the add panel lists, EU first; eu-north-1 (Stockholm) by default. */
export const AMPLIFY_REGIONS: { value: string; label: string }[] = [
  { value: "eu-north-1", label: "Europe (Stockholm) · eu-north-1" },
  { value: "eu-west-1", label: "Europe (Ireland) · eu-west-1" },
  { value: "eu-west-2", label: "Europe (London) · eu-west-2" },
  { value: "eu-west-3", label: "Europe (Paris) · eu-west-3" },
  { value: "eu-central-1", label: "Europe (Frankfurt) · eu-central-1" },
  { value: "eu-south-1", label: "Europe (Milan) · eu-south-1" },
  { value: "us-east-1", label: "US East (N. Virginia) · us-east-1" },
  { value: "us-east-2", label: "US East (Ohio) · us-east-2" },
  { value: "us-west-2", label: "US West (Oregon) · us-west-2" },
];

/** The IAM policy for Weemuu's user: Amplify's reads and its two changes, nothing else (crew-server connections/amplify.ts AMPLIFY_POLICY). */
export const AMPLIFY_POLICY = JSON.stringify(
  {
    Version: "2012-10-17",
    Statement: [
      {
        Sid: "WeemuuAmplify",
        Effect: "Allow",
        Action: ["amplify:ListApps", "amplify:GetApp", "amplify:ListBranches", "amplify:GetBranch", "amplify:ListJobs", "amplify:GetJob", "amplify:ListDomainAssociations", "amplify:GetDomainAssociation", "amplify:StartJob", "amplify:CreateDomainAssociation"],
        Resource: "*",
      },
    ],
  },
  null,
  2,
);

/** Where an IAM user is made, in the region's console. */
export const IAM_USERS = "https://console.aws.amazon.com/iam/home#/users/create";

/** Why the two parts the owner pasted can't be an IAM user's access key; null when they can. */
export function awsKeyError(id: string, secret: string): { field: "id" | "secret"; text: string } | null {
  if (!/^AKIA[A-Z0-9]{12,124}$/.test(id.trim())) return { field: "id", text: id.trim().startsWith("ASIA") ? "That's a temporary key. Make an access key for an IAM user: it starts with AKIA." : "Paste the access key ID: 20 letters and digits, starting with AKIA." };
  if (!/^[A-Za-z0-9/+=]{30,128}$/.test(secret.trim())) return { field: "secret", text: "Paste the secret access key: 40 characters, shown once when the key is made." };
  return null;
}

/** An AWS key's row: what its last Test saw, else its region and key id. */
export function amplifyDetail(c: Pick<Connection, "config">): string {
  if (isStr(c.config.sees)) return c.config.sees;
  return [isStr(c.config.region) ? c.config.region : null, isStr(c.config.accessKeyId) ? `key ${c.config.accessKeyId}` : null].filter(Boolean).join(" · ") || "AWS access key";
}

/** user@host, with the port when it isn't 22. */
/** This server (provider local): the machine Weemuu runs on, checked here as Weemuu's own user. */
export const isLocalServer = (c: Pick<Connection, "kind" | "provider">): boolean => c.kind === "server" && c.provider === "local";
export const LOCAL_WHERE = "Checked here, as Weemuu's own user. No key, no ssh.";
/** Where a server is: its address, or for this server, that Weemuu checks it here. */
export const serverWhere = (c: Pick<Connection, "kind" | "provider" | "config">): string => (isLocalServer(c) ? LOCAL_WHERE : serverAddress(c.config));

/** The row in Add a connection for this server: one press, no key. */
export const THIS_SERVER_ROW: Row = { icon: "S", name: "This server", detail: "The server Weemuu runs on. No key needed", pill: { tone: "none", text: "Not added" }, action: act("connect") };

export function serverAddress(config: Connection["config"]): string {
  const user = isStr(config.user) ? config.user : "";
  const host = isStr(config.host) ? config.host : "";
  const port = typeof config.port === "number" && config.port !== 22 ? `:${config.port}` : "";
  return `${user ? `${user}@` : ""}${host}${port}`;
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** "Ends …x7Qa", or when Weemuu kept no part of it, the day it was saved. */
export function keyWords(c: Pick<Connection, "secretHint" | "updatedAt">): string {
  return c.secretHint ? `Ends …${c.secretHint}` : `Saved ${day(c.updatedAt)}`;
}

const KEY_NOT_ON = "Permission denied. The key isn't on the server yet.";

/** After a failed Test: the reason, and for a missing key what to do, said once. */
export function testFailedWords(c: Pick<Connection, "kind" | "statusReason">): string {
  const w = failedWords(c);
  return w === KEY_NOT_ON ? `${w} Add the line, then test again.` : w;
}

/** A GitHub token Weemuu couldn't save: never valid, or turned down. */
export function tokenWords(code: string | null, fallback: string): string {
  if (code !== "github_expired" && code !== "github_rejected") return fallback;
  return "GitHub didn't accept this token. Check you copied all of it, and that it has Contents read access to the repos.";
}

/** The one-line reason a test failed, in plain words. */
export function failedWords(c: Pick<Connection, "kind" | "statusReason">): string {
  const r = c.statusReason?.trim() ?? "";
  if (c.kind === "server" && /permission denied|publickey|didn't take weemuu's key/i.test(r)) return KEY_NOT_ON;
  if (c.kind === "server" && /host key/i.test(r)) return "The server's host key changed since it was first tested. Check the server before you trust it again.";
  return r || "The last test didn't work.";
}

/** One connection's row: what it is, how it is, and the one thing to do. */
export function connectionRow(c: Connection, testing = false): Row {
  const row = rowOf(c, testing);
  // This server has no key, so none of the key's weaknesses apply.
  const warnings = isLocalServer(c) ? [] : c.kind === "server" ? serverWarnings(c) : tokenWarnings(c);
  return warnings.length ? { ...row, warnings } : row;
}

function rowOf(c: Connection, testing: boolean): Row {
  const icon = c.kind === "github" ? "GH" : c.kind === "server" ? "S" : (c.label.trim()[0] ?? "K").toUpperCase();
  const name = connectionName(c);
  const base = c.kind === "github" ? githubDetail(c) : c.kind === "server" ? serverWhere(c) : isAmplify(c) ? amplifyDetail(c) : keyWords(c);
  if (testing) return { icon, name, detail: c.kind === "server" ? `${base} · checking the key` : `${base} · testing`, pill: { tone: "testing", text: "Testing…" }, action: act("open") };
  if (!c.readable) return { icon, name, detail: "Weemuu can't read this one any more.", pill: { tone: "failed", text: "Failed" }, action: act("connect_again") };
  if (isApp(c) && !appInstalled(c) && c.status !== "expired") return { icon, name, detail: base, pill: { tone: "testing", text: "Not finished" }, action: act("open") };
  if (c.status === "ok") return { icon, name, detail: base, pill: { tone: "ok", text: "Connected" }, action: act("manage") };
  if (c.status === "untested") return { icon, name, detail: `${base} · not tested yet`, pill: { tone: "testing", text: "Not tested" }, action: act("open") };
  if (c.status === "expired") {
    const why = c.statusReason?.trim() || (c.kind === "github" ? "GitHub says the sign-in ran out" : "it ran out");
    return { icon, name, detail: `${base} · ${why}`, pill: { tone: "expired", text: "Expired" }, action: act(c.kind !== "github" ? "replace" : isApp(c) ? "reconnect" : "sign_in") };
  }
  return { icon, name, detail: failedWords(c), pill: { tone: "failed", text: "Failed" }, action: act("fix") };
}

function githubDetail(c: Pick<Connection, "repos" | "config" | "provider">): string {
  const n = c.repos?.length ?? 0;
  const repos = n === 0 ? "No repos shared yet" : `${n} repo${n === 1 ? "" : "s"}`;
  if (isApp(c)) {
    if (c.config.installationId === null || c.config.installationId === undefined) return "Not installed on GitHub yet";
    const ends = isStr(c.config.expiresAt) ? ` · ends ${day(c.config.expiresAt)}` : "";
    return isStr(c.config.account) ? `${repos} · on ${c.config.account}${ends}` : `${repos}${ends}`;
  }
  return isStr(c.config.login) ? `${repos} · signed in as ${c.config.login}` : repos;
}

// ---- GitHub App (one click: GitHub makes Weemuu's own app, the owner installs it) ------

// Repos on other accounts. Weemuu's GitHub app is private to the owner's account, so it sees only their own repos.
// A classic token with the repo scope reaches every repo the owner can (collaborator and org
// member too); a fine-grained one can't reach a repo on another person's account.

/** GitHub's new classic token page, with repo ticked and a name filled in. */
export const OTHER_ACCOUNTS_TOKEN = "https://github.com/settings/tokens/new?scopes=repo&description=Weemuu%20-%20repos%20on%20other%20accounts";

export const OTHER_ACCOUNTS = {
  title: "Repos on other accounts",
  why: "Weemuu's GitHub app sees only the repos on your own account. For repos you were invited to, on someone else's account or in an organisation, connect a token too.",
  make: "Make the token on GitHub",
  steps: [
    "Make the token on GitHub: repo is ticked already. Pick an expiry date, then Generate token.",
    "For an organisation's repos: if GitHub shows Configure SSO next to the new token, authorise it for that organisation. Some organisations approve tokens first.",
    "Paste the token here. Next you tick which of its repos Weemuu may see.",
  ],
  paste: "Paste the token",
  save: "Connect the token",
  have: "You've connected a token for repos on other accounts.",
} as const;

/** The owner's GitHub token connection, when there is one (the app is the other kind). */
export function tokenConnection(list: Pick<Connection, "id" | "kind" | "provider" | "config" | "label">[] | null | undefined): { id: string; label: string } | null {
  const t = (list ?? []).find((c) => c.kind === "github" && !isApp(c));
  return t ? { id: t.id, label: t.label } : null;
}

/**
 * What a pasted GitHub token can do beyond what Weemuu needs. crew-server sets these on paste
 * and on every Test; the token is accepted either way, the owner just sees the weakness.
 */
export function tokenWarnings(c: Pick<Connection, "kind" | "provider" | "config">): string[] {
  if (c.kind !== "github" || isApp(c)) return [];
  const out: string[] = [];
  if (c.config.broadScope === true) out.push("This token can write to all your repos.");
  const n = c.config.unpickedRepos;
  if (typeof n === "number" && n > 0) out.push(`This token can also read ${n} repo${n === 1 ? "" : "s"} you didn't pick.`);
  return out;
}

/** A GitHub connection made with "Connect GitHub" (the app), not a pasted token. */
export function isApp(c: Pick<Connection, "provider" | "config">): boolean {
  return c.provider === "github_app" || c.config.method === "app";
}

/** Installed on GitHub: the app exists and the owner picked its repos there. */
export function appInstalled(c: Pick<Connection, "provider" | "config">): boolean {
  return isApp(c) && c.config.installationId !== null && c.config.installationId !== undefined && c.config.installationId !== "";
}

/** Where GitHub sends the owner back: #github-app=created&code&state, or =installed&installation_id[&state]. */
export type AppReturn = ({ step: "created"; code: string; state: string } | { step: "installed"; installationId: string; state: string | null }) & { back?: "setup:github" };
export function readAppReturn(hash: string): AppReturn | null {
  const q = new URLSearchParams(hash.replace(/^#/, ""));
  const step = q.get("github-app");
  // Onboarding's GitHub step, when the app was made from there (plan, step 5).
  const back = q.get("back") === "setup:github" ? { back: "setup:github" as const } : {};
  if (step === "created") {
    const code = q.get("code")?.trim();
    const state = q.get("state")?.trim();
    return code && state ? { step, code, state, ...back } : null;
  }
  if (step === "installed") {
    const id = q.get("installation_id")?.trim();
    return id && /^\d{1,20}$/.test(id) ? { step, installationId: id, state: q.get("state")?.trim() || null, ...back } : null;
  }
  return null;
}

/** "Connected, can read: crew-sandbox", short names, at most three then "and N more". */
export function canReadWords(repos: string[] | undefined): string {
  const names = (repos ?? []).map((r) => r.split("/").pop() ?? r);
  if (!names.length) return "Connected, but GitHub shares no repos with Weemuu yet.";
  const shown = names.slice(0, 3).join(", ");
  return `Connected, can read: ${shown}${names.length > 3 ? ` and ${names.length - 3} more` : ""}`;
}

/** Where to finish a removal on GitHub: uninstall, then delete the app. */
export function appRemoveLinks(c: Pick<Connection, "config">): { label: string; href: string }[] {
  const out: { label: string; href: string }[] = [];
  const manage = c.config.manageUrl;
  if (isStr(manage) && /^https:\/\/github\.com\//.test(manage)) out.push({ label: "Uninstall it on GitHub", href: manage });
  const slug = c.config.slug;
  if (isStr(slug) && /^[a-z0-9-]{1,100}$/i.test(slug)) out.push({ label: "Delete the app on GitHub", href: `https://github.com/settings/apps/${slug}/advanced` });
  return out;
}

export interface ClaudeState {
  installed: boolean;
  signedIn: boolean;
  ranOut: boolean;
  plan: string | null;
}

/** Claude's state from GET /api/setup/state, which probes the sign-in for real; null if it didn't say. */
export function claudeState(status: number, body: unknown): ClaudeState | null {
  if (status !== 200 || !isObj(body) || !isObj(body.claude)) return null;
  const c = body.claude;
  if (typeof c.signedIn !== "boolean") return null;
  return { installed: c.installed !== false, signedIn: c.signedIn, ranOut: c.ranOut === true, plan: isStr(c.plan) && c.plan.trim() ? c.plan.trim() : null };
}

const planName = (p: string) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();

export function claudeRow(c: ClaudeState): Row {
  const name = "Claude";
  if (!c.installed) return { icon: "C", name, detail: "Not on this server yet. Set up installs it.", pill: { tone: "none", text: "Not connected" }, action: act("connect") };
  if (!c.signedIn)
    return { icon: "C", name, detail: c.ranOut ? "Its sign-in ran out. Chats are paused." : "Signed out. Chats are paused.", pill: { tone: "failed", text: "Signed out" }, action: act("sign_in") };
  return { icon: "C", name, detail: `Thinking for every Weemuu${c.plan ? ` · ${planName(c.plan)} account` : ""}`, pill: { tone: "ok", text: "Connected" }, action: act("manage") };
}

/** The last row: any other service's key. */
export const ANOTHER_KEY_ROW: Row = { icon: "+", name: "Another API key", detail: "OpenAI, Mapbox, Stripe…", pill: { tone: "none", text: "Not connected" }, action: act("connect") };
export const GITHUB_ROW: Row = { icon: "GH", name: "GitHub", detail: "Repos your Weemuus may read", pill: { tone: "none", text: "Not connected" }, action: act("connect") };
export const SERVER_ROW: Row = { icon: "S", name: "A server", detail: "Weemuu makes the key; you add one line", pill: { tone: "none", text: "Not connected" }, action: act("connect") };
export const EARTHGL_ROW: Row = { icon: "E", name: "earth.gl light and weather", detail: "Your city's weather and light, for the coffee machine", pill: { tone: "none", text: "Not connected" }, action: act("connect") };
export const AMPLIFY_ROW: Row = { icon: "A", name: "AWS Amplify", detail: "Follow builds after Ship, add a site's domain", pill: { tone: "none", text: "Not connected" }, action: act("connect") };
export const GEMINI_ROW: Row = { icon: "G", name: "Gemini API key", detail: "Images for your Designer", pill: { tone: "none", text: "Not connected" }, action: act("connect") };

/** A server's address without a user: "203.0.113.40", "host.example.org:2222", "[2001:db8::1]:22". */
export function parseHost(raw: string): { ok: true; host: string; port?: number } | { ok: false; error: string } {
  const s = raw.trim();
  if (s.includes("@")) return { ok: false, error: "Just the server's name or IP; Weemuu makes its own user. To use an existing user, open Use an existing user below." };
  const m = /^([A-Za-z0-9.-]{1,253}|\[[0-9a-fA-F:]+\])(?::(\d{1,5}))?$/.exec(s);
  if (!m) return { ok: false, error: "Write the server's name or IP, like 203.0.113.40. Add :port if it isn't 22." };
  const host = m[1]!.replace(/^\[|\]$/g, "");
  if (m[2] === undefined) return { ok: true, host };
  const port = Number(m[2]);
  if (port < 1 || port > 65535) return { ok: false, error: "The port is a number from 1 to 65535." };
  return { ok: true, host, port };
}

/** A user name for an existing user, as sshd allows it. */
export const isUserName = (s: string) => /^[a-z_][a-z0-9_.-]{0,31}$/.test(s);

/** An IP or CIDR for from="…": IPv4 or IPv6, with an optional /bits. */
export const isFromAddress = (s: string) => /^(?:\d{1,3}(?:\.\d{1,3}){3}(?:\/\d{1,2})?|[0-9a-fA-F:]{2,39}(?:\/\d{1,3})?)$/.test(s);

/** "deploy@203.0.113.40", "deploy@host:2222", or the reason it isn't an address. */
export function parseAddress(raw: string): { ok: true; user: string; host: string; port?: number } | { ok: false; error: string } {
  const s = raw.trim();
  const m = /^([a-z_][a-z0-9_.-]{0,31})@([A-Za-z0-9.-]{1,253}|\[[0-9a-fA-F:]+\])(?::(\d{1,5}))?$/.exec(s);
  if (!m) return { ok: false, error: "Write it as user@host, like deploy@203.0.113.40. Add :port if it isn't 22." };
  const host = m[2]!.replace(/^\[|\]$/g, "");
  if (m[3] === undefined) return { ok: true, user: m[1]!, host };
  const port = Number(m[3]);
  if (port < 1 || port > 65535) return { ok: false, error: "The port is a number from 1 to 65535." };
  return { ok: true, user: m[1]!, host, port };
}


/** After Test and save. */
export function savedWords(t: Tested): string {
  const c = t.connection;
  const as = c.secretHint ? ` as …${c.secretHint}` : "";
  if (c.status === "ok" && isAmplify(c) && isStr(c.config.sees)) return `Works. ${c.config.sees.replace(/\.$/, "")}.`;
  if (c.status === "ok") return `Works. Saved${as}.`;
  if (c.status === "untested") return `Saved${as}. Weemuu can't test this kind of key itself, so it shows as Not tested.`;
  return `Saved${as}, but the test didn't work: ${failedWords(c)}`;
}

/** A server's setup, always as crew-server builds it: the browser never makes a key line. */
export interface ServerSetup {
  /** Weemuu's own user: the root block. Null for an existing user. */
  setupScript: string | null;
  authorizedKeysLine: string;
  /** The block that takes Weemuu off the server again, shown on Remove. */
  cleanupScript: string;
}
export function isServerSetup(v: unknown): v is ServerSetup {
  return (
    isObj(v) &&
    isStr(v.authorizedKeysLine) &&
    KEY_LINE.test(v.authorizedKeysLine) &&
    (v.setupScript === null || (isStr(v.setupScript) && v.setupScript.length < 20_000)) &&
    isStr(v.cleanupScript) &&
    v.cleanupScript.length < 20_000
  );
}

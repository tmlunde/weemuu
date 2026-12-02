// The .env of a server install (scripts/install.sh): .env.example filled in as
// `pnpm bootstrap` does, then the settings a server needs. Keys the owner added are kept,
// and so are an earlier install's PAPERCLIP_* lines: unused now, and harmless.
import { fillEnv, parseEnv, removeEnvValue, setEnvValue } from "./env.ts";

export type ServerEnvOptions = {
  crewPort: number;
  /** Crew's data folder (~/.local/share/crew): the read-only repos and the weemuu command. */
  dataDir: string;
  /** Set the database URL: on a fresh .env, or when the install was given --db-*. */
  databases: { host: string; crew: string } | null;
};

const NAME = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * A database URL: a socket folder (/var/run/postgresql, peer sign-in, no password) or a host.
 * A socket folder goes in PGHOST, not in the URL: postgres.js ignores `?host=` (it falls
 * back to TCP on localhost) and, with PGHOST set too, sends `host` to Postgres as a
 * setting, which fails. Both node-pg and postgres.js read PGHOST for a URL without a host.
 */
export function databaseUrl(host: string, name: string): string {
  if (!NAME.test(name)) throw new Error(`Unsafe database name "${name}"`);
  if (host.startsWith("/")) return `postgres:///${name}`;
  if (!/^[A-Za-z0-9.-]+(:\d+)?$/.test(host)) throw new Error(`Bad database host "${host}"`);
  return `postgres://${host.includes(":") ? host : `${host}:5432`}/${name}`;
}

const SOCKET_URL = /^postgres(?:ql)?:\/\/\/([^?/]+)\?host=([^&]+)$/;

/** An earlier install's `postgres:///name?host=/socket` URL, rewritten to `postgres:///name` plus PGHOST. */
function moveSocketToPghost(text: string): string {
  const env = parseEnv(text);
  const m = SOCKET_URL.exec(env.CREW_DATABASE_URL ?? "");
  if (!m) return text;
  const socket = decodeURIComponent(m[2]!);
  if (env.PGHOST && env.PGHOST !== socket) throw new Error(`CREW_DATABASE_URL names the socket folder ${socket}, but PGHOST in .env is ${env.PGHOST}. Fix one by hand.`);
  return setEnvValue(setEnvValue(text, "CREW_DATABASE_URL", `postgres:///${m[1]}`), "PGHOST", socket);
}

export function serverEnv(example: string, existing: string, random: () => string, o: ServerEnvOptions): string {
  let text = moveSocketToPghost(fillEnv(example, existing, random));
  const had = parseEnv(existing);
  const set: [string, string][] = [
    ["CREW_HOST", "127.0.0.1"],
    ["CREW_PORT", String(o.crewPort)],
    // Empty means the one origin crew-server serves the built app on (http://CREW_HOST:CREW_PORT).
    // .env.example's value is Vite's dev origin, which would block sign-in here.
    ["CREW_ALLOWED_ORIGINS", ""],
    ["CREW_WEB_DIR", "apps/web/dist"],
    ["CREW_REPOS_DIR", `${o.dataDir}/repos`],
    ["CREW_CLI", `${o.dataDir}/bin/weemuu`],
  ];
  // Empty: secure exactly when the public address saved in setup is https. A value set by
  // hand is kept.
  if (!had.CREW_COOKIE_SECURE) set.push(["CREW_COOKIE_SECURE", ""]);
  if (o.databases) {
    set.push(["CREW_DATABASE_URL", databaseUrl(o.databases.host, o.databases.crew)]);
  }
  for (const [k, v] of set) text = setEnvValue(text, k, v);
  if (o.databases) text = o.databases.host.startsWith("/") ? setEnvValue(text, "PGHOST", o.databases.host) : removeEnvValue(text, "PGHOST");
  return text;
}

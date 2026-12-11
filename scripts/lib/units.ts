// The systemd user unit a server install runs (scripts/install.sh writes it to
// ~/.config/systemd/user). deploy/ holds the default render, so the Crew project's
// architecture view shows how Crew is deployed; units.test.ts keeps the two the same.
//
// Settings and secrets come from the app's .env (EnvironmentFile=), never from the unit.
// The port is repeated as Environment= so the unit says where it listens; .env wins
// over Environment= in systemd, and install.sh writes the same number to both.
import { isAbsolute, relative } from "node:path";

export type UnitOptions = {
  home: string;
  /** The clone crew-server runs from. */
  appDir: string;
  /** The folder holding node (and corepack's pnpm). */
  nodeBin: string;
  crewPort: number;
  /** A systemd size, for example 1400M or 1G. */
  crewMemory: string;
};

export const DEFAULTS = { crewPort: 3290, crewMemory: "2G" } as const;
export const defaultPaths = (home: string) => ({ appDir: `${home}/crew/app`, nodeBin: `${home}/.local/share/crew/node/bin` });

const SIZE = /^\d+[KMG]$/;

/** A path as a unit writes it: %h for the home folder, so the default render fits any user. */
function unitPath(home: string, p: string): string {
  if (!isAbsolute(p)) throw new Error(`${p} must be a full path`);
  if (/[\s%"'\\]/.test(p)) throw new Error(`${p} can't contain spaces, quotes, % or backslashes`);
  const rel = relative(home, p);
  return rel && !rel.startsWith("..") && !isAbsolute(rel) ? `%h/${rel}` : p;
}

/** /api/health answers, the memory cap fits the box; see the plan doc's Deploy log. */
export function units(o: UnitOptions): { name: string; text: string }[] {
  if (!SIZE.test(o.crewMemory)) throw new Error(`crewMemory must be a size like 1400M or 1G, not "${o.crewMemory}"`);
  if (!Number.isInteger(o.crewPort) || o.crewPort < 1024 || o.crewPort > 65535) throw new Error(`bad port ${o.crewPort}`);
  const app = unitPath(o.home, o.appDir);
  const bin = unitPath(o.home, o.nodeBin);
  return [
    {
      name: "crew-server.service",
      text: [
        "# crew-server: Weemuu's API and its built web app on one port. Written by scripts/install.sh (scripts/lib/units.ts); deploy/ holds the default render.",
        "# Settings and secrets come from the app's .env (EnvironmentFile=), never from this file.",
        "# Postgres is a system service, which a user unit can't order itself after (After= on it",
        "# does nothing here), so a start before Postgres is up fails and Restart= tries again.",
        "# X-Crew-Needs= is ignored by systemd; it tells Crew's architecture view what this needs.",
        "[Unit]",
        "Description=crew-server, Crew's API and web app (127.0.0.1 only)",
        "X-Crew-Needs=postgresql.service",
        "",
        "[Service]",
        "Type=simple",
        `WorkingDirectory=${app}`,
        `EnvironmentFile=${app}/.env`,
        `Environment=PATH=${bin}:%h/.local/bin:/usr/local/bin:/usr/bin:/bin`,
        `Environment=CREW_HOST=127.0.0.1 CREW_PORT=${o.crewPort}`,
        // serve.ts restarts crew-server when setup saves a setting that needs it (exit 75).
        `ExecStart=${bin}/node scripts/serve.ts`,
        "Restart=on-failure",
        "RestartSec=5",
        "TimeoutStopSec=30",
        `MemoryMax=${o.crewMemory}`,
        // A run's program (a test's Chrome, say) killed for memory ends only that run, not crew-server and every other run.
        "OOMPolicy=continue",
        "",
        "[Install]",
        "WantedBy=default.target",
        "",
      ].join("\n"),
    },
  ];
}

/** The render committed in deploy/: default paths and sizes, for any user's home. */
export const defaultUnits = () => units({ home: "/home/crew", ...defaultPaths("/home/crew"), ...DEFAULTS });

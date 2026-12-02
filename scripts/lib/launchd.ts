// The launchd user agent a Mac install runs (scripts/install.sh writes it to
// ~/Library/LaunchAgents): the same service as the Linux unit (units.ts), without
// systemd's memory cap, which launchd doesn't have. Settings and secrets come from the
// app's .env, which serve.ts reads itself.
import { isAbsolute } from "node:path";

export type AgentOptions = {
  /** The user's home: Claude's installer puts claude in <home>/.local/bin. */
  home: string;
  appDir: string;
  /** The folder holding node (and corepack's pnpm). */
  nodeBin: string;
  /** Crew's data folder: logs go to <dataDir>/logs. */
  dataDir: string;
  crewPort: number;
};

export const LABELS = { server: "com.weemuu.crew-server" } as const;

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function plist(label: string, args: string[], o: AgentOptions, env: Record<string, string>, log: string): string {
  const kv = Object.entries(env)
    .map(([k, v]) => `      <key>${xml(k)}</key><string>${xml(v)}</string>`)
    .join("\n");
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    "<!-- Written by scripts/install.sh (scripts/lib/launchd.ts). Settings and secrets are in the app's .env. -->",
    '<plist version="1.0">',
    "  <dict>",
    `    <key>Label</key><string>${label}</string>`,
    "    <key>ProgramArguments</key>",
    "    <array>",
    ...args.map((a) => `      <string>${xml(a)}</string>`),
    "    </array>",
    `    <key>WorkingDirectory</key><string>${xml(o.appDir)}</string>`,
    "    <key>EnvironmentVariables</key>",
    "    <dict>",
    kv,
    "    </dict>",
    "    <key>RunAtLoad</key><true/>",
    // Start it again when it stops by itself; a clean stop (launchctl bootout) stays stopped.
    "    <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>",
    "    <key>ThrottleInterval</key><integer>5</integer>",
    `    <key>StandardOutPath</key><string>${xml(`${o.dataDir}/logs/${log}.log`)}</string>`,
    `    <key>StandardErrorPath</key><string>${xml(`${o.dataDir}/logs/${log}.log`)}</string>`,
    "  </dict>",
    "</plist>",
    "",
  ].join("\n");
}

export function agents(o: AgentOptions): { label: string; file: string; text: string }[] {
  for (const p of [o.home, o.appDir, o.nodeBin, o.dataDir]) if (!isAbsolute(p)) throw new Error(`${p} must be a full path`);
  if (!Number.isInteger(o.crewPort) || o.crewPort < 1024 || o.crewPort > 65535) throw new Error(`bad port ${o.crewPort}`);
  const node = `${o.nodeBin}/node`;
  const PATH = `${o.nodeBin}:${o.home}/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin`;
  return [
    // serve.ts restarts crew-server when setup saves a setting that needs it (exit 75).
    { label: LABELS.server, file: `${LABELS.server}.plist`, text: plist(LABELS.server, [node, "scripts/serve.ts"], o, { PATH, CREW_HOST: "127.0.0.1", CREW_PORT: String(o.crewPort) }, "crew-server") },
  ];
}

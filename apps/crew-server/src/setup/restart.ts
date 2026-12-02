// Settings that need a fresh start (the public address) are applied by restarting crew-server:
// exit code 75, which scripts/serve.ts answers with a new start.

/** The exit code that asks scripts/serve.ts for a restart. */
export const RESTART_EXIT_CODE = 75;

export interface Restart {
  /** "supervised": crew-server restarts itself (pnpm start, the services); "manual": pnpm dev, restart it by hand. */
  mode: "supervised" | "manual";
  /** Stops crew-server with RESTART_EXIT_CODE. Only called in supervised mode. */
  request: () => void;
}

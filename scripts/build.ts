// Builds what production runs: the web app (apps/web/dist, which crew-server serves).
// Usage: pnpm build, then pnpm start.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT, readDotEnv, run } from "./lib/run.ts";

const env = existsSync(join(ROOT, ".env")) ? readDotEnv() : {};
run("pnpm", ["--filter", "@workforce/web", "build"]);
console.log(`
Built. Start it in a terminal or as a service:
  pnpm start              # crew-server with the web app on http://${env.CREW_HOST ?? "127.0.0.1"}:${env.CREW_PORT ?? "3200"}`);

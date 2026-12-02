// crew-server under a small supervisor: setup saves settings that need a fresh start, and
// crew-server then exits with code 75; this starts it again. Used by pnpm start and the
// services (scripts/lib/units.ts). Any other exit stops this too, with the same code.
import { join } from "node:path";
import { supervise } from "./lib/supervise.ts";
import { ROOT } from "./lib/run.ts";

const code = await supervise({
  cmd: process.execPath,
  args: ["--env-file-if-exists=../../.env", "src/main.ts"],
  cwd: join(ROOT, "apps", "crew-server"),
  env: { ...process.env, CREW_SUPERVISED: "1" },
});
process.exit(code);

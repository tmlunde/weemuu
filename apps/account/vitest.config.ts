import { defineProject } from "vitest/config";

// The same guard as crew-server's: tests never reach the internet.
export default defineProject({ test: { name: "account", setupFiles: ["../crew-server/src/test-setup.ts"] } });

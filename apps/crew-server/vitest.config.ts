import { defineProject } from "vitest/config";

// test-setup.ts keeps tests off the internet.
export default defineProject({ test: { name: "crew-server", setupFiles: ["src/test-setup.ts"] } });

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "repo", include: ["tests/**/*.test.ts", "scripts/**/*.test.ts"] } },
      "apps/*",
      "packages/*",
    ],
  },
});

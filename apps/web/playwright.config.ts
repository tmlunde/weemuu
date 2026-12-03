import { defineConfig, devices } from "@playwright/test";

// The accessibility check: builds the web app, serves the build, and runs
// e2e/*.e2e.ts against it at three sizes: phone (390 × 844, touch), touch (1024 × 768, a
// tablet or touch laptop: pointer: coarse, so 48 px hit areas) and desktop (1440 × 900, mouse).
// Port: A11Y_PORT from the environment, or 4173.
const port = Number(process.env.A11Y_PORT ?? 4173);
export const DOCS_PORT = Number(process.env.DOCS_PORT ?? 4175);
export const SITE_PORT = Number(process.env.SITE_PORT ?? 4176);

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: { baseURL: `http://127.0.0.1:${port}` },
  projects: [
    { name: "phone", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
    { name: "touch", use: { ...devices["Desktop Chrome"], viewport: { width: 1024, height: 768 }, hasTouch: true } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
  ],
  webServer: [
    {
      command: `pnpm build && pnpm exec vite preview --host 127.0.0.1 --port ${port} --strictPort`,
      url: `http://127.0.0.1:${port}/gallery.html`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    // docs.weemuu.com, built and served for e2e/docs.e2e.ts (DOCS_PORT, or 4175).
    {
      command: "node ../../scripts/docs.ts serve",
      env: { DOCS_PORT: String(DOCS_PORT) },
      url: `http://127.0.0.1:${DOCS_PORT}/`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    // weemuu.com from apps/site/public, for e2e/site.e2e.ts (SITE_PORT, or 4176).
    {
      command: "node ../../scripts/site.ts serve",
      env: { SITE_PORT: String(SITE_PORT) },
      url: `http://127.0.0.1:${SITE_PORT}/`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});

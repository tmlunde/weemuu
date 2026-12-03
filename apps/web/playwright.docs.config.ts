import { defineConfig, devices } from "@playwright/test";

// Screenshots for docs.weemuu.com: builds the web app, serves the build, and runs
// ../docs/shots/*.shots.ts against it with every API call faked (made-up data only). Each spec
// saves PNGs into ../docs/public/shots/. Run: pnpm docs:shots
// Port: DOCS_SHOTS_PORT from the environment, or 4174. DOCS_SHOTS_REUSE=1 uses a preview already
// serving there instead of building.
const port = Number(process.env.DOCS_SHOTS_PORT ?? 4174);

export default defineConfig({
  testDir: "../docs/shots",
  testMatch: "**/*.shots.ts",
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: "list",
  use: { baseURL: `http://127.0.0.1:${port}`, timezoneId: "Europe/Oslo", locale: "en-GB" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  ],
  webServer: {
    command: `pnpm build && pnpm exec vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}/gallery.html`,
    reuseExistingServer: process.env.DOCS_SHOTS_REUSE === "1",
    timeout: 120_000,
  },
});

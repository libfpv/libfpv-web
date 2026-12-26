import { defineConfig } from "@playwright/test";

/**
 * The layout test (tests/layout.spec.ts): see "Fits every screen" in AGENTS.md.
 * Locally it reuses a running `npm run dev` on PORT (default 3000), or starts
 * one; in CI (`CI` set) it serves the production build with `npm start`.
 */
const port = Number(process.env.PORT ?? 3000);

export default defineConfig({
  testDir: "tests",
  timeout: 120_000,
  fullyParallel: true,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${port}`,
    reducedMotion: "reduce",
  },
  webServer: {
    command: process.env.CI ? `npm start -- -p ${port}` : `npx next dev -p ${port}`,
    url: `http://localhost:${port}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: { NEXT_TELEMETRY_DISABLED: "1" },
  },
});

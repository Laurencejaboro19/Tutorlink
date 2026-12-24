import { defineConfig } from "@playwright/test";
import { E2E_ENV } from "./e2e/env";

/** Runs against a production build on a local database: npm run e2e (see docs/SAFEGUARDS.md). */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  reporter: [["line"]],
  use: {
    baseURL: E2E_ENV.NEXT_PUBLIC_APP_URL,
    // Lets a machine with its own Chromium be used instead of the downloaded one.
    launchOptions: process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM, args: ["--no-sandbox", "--disable-gpu", "--headless=shell"] } : {},
  },
  webServer: { command: "npx next start -p 3100", url: "http://localhost:3100/api/health", reuseExistingServer: !process.env.CI, env: E2E_ENV, timeout: 60_000 },
});

import { defineConfig, devices } from "@playwright/test";

/** Browser tests. How to start the servers they need: docs/MENTAL-MODEL.md, "Running it". */
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  fullyParallel: false,
  reporter: "list",
  use: { actionTimeout: 8_000, baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000", trace: "retain-on-failure", launchOptions: { executablePath: process.env.E2E_BROWSER || undefined } },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
});

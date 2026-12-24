import { defineConfig, devices } from "@playwright/test";

// E2E_PORT lets several runs share a machine; the API listens on E2E_PORT + 1.
const PORT = Number(process.env.E2E_PORT || 8080);

// E2E runs the dev server in test mode: email and Twilio stay sandboxed, rate limits are lifted.
// Fixtures live in a throwaway `po-e2e-*` tenant with @example.test users, purged on teardown.
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: `e2e-report/${PORT}` }]],
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  outputDir: `test-results/${PORT}`,
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] }, grep: /@mobile/ },
  ],
  webServer: {
    command: `VITEST=true NOTIFY_SANDBOX=true API_PORT=${PORT + 1} npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/api/health`,
    stdout: "ignore",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});

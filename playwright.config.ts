import { defineConfig, devices } from "@playwright/test";
import { config } from "dotenv";

config({ quiet: true });
const PORT = 3100;

// E2E tests run their own app on port 3100 against the TEST database (reset + seeded each run).
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  globalSetup: "./e2e/global-setup.ts",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1400, height: 900 },
        // A fake microphone, so voice-message recording can be tested
        permissions: ["microphone"],
        launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
      },
    },
  ],
  webServer: {
    // Production build: pages are compiled once up front, so tests are fast and realistic.
    command: `npx next build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 600_000, // includes the production build
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
      DRY_RUN_SEND: "true",
      NEXT_DIST_DIR: ".next-e2e",
    },
  },
});

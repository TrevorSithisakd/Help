import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  snapshotPathTemplate: "{testDir}/screens/{arg}{ext}",
  outputDir: "../test-results",
  timeout: 30_000,
  expect: { timeout: 4_000 },
  retries: 0,
  forbidOnly: true,
  fullyParallel: true,
  use: { actionTimeout: 5_000, baseURL: "http://localhost:5198", viewport: { width: 1280, height: 800 }, trace: "off", timezoneId: "Australia/Sydney", locale: "en-AU" },
  webServer: { command: "npx vite preview --outDir dist-checks --port 5198 --strictPort", cwd: "..", port: 5198, reuseExistingServer: false },
});

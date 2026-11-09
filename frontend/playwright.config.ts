import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:3000",
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROME_PATH },
  },
  webServer: {
    command: "npm run preview",
    url: "http://127.0.0.1:3000",
    reuseExistingServer: true,
  },
});

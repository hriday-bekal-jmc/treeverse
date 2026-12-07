import { defineConfig, devices } from "@playwright/test";

const port = 3200;
export default defineConfig({
  testDir: "tests/e2e",
  use: { baseURL: `http://localhost:${port}` },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], launchOptions: { args: ["--enable-unsafe-swiftshader"] } } },
    { name: "mobile", use: { ...devices["Pixel 7"], launchOptions: { args: ["--enable-unsafe-swiftshader"] } } },
  ],
  webServer: { command: `pnpm start --port ${port}`, port, reuseExistingServer: !process.env.CI },
});

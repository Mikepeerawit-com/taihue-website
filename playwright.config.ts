import { defineConfig, devices } from "@playwright/test";

const port = 41730;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: process.env.CI ? "100%" : undefined,
  timeout: 20_000,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    serviceWorkers: "block",
    contextOptions: { reducedMotion: "reduce" }, // the site turns its animations off for this: faster and steadier
    // Second lock behind the request blocking in tests/fixtures.ts: no outside name resolves at all.
    launchOptions: { args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] },
  },
  webServer: {
    command: "node tests/serve.mjs",
    env: { PORT: String(port) },
    port, // not a url: that check would follow redirects, even to an outside address
    reuseExistingServer: false,
  },
});

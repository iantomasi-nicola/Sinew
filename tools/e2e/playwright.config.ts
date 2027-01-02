import { defineConfig } from "@playwright/test";

/** E2E_PORT lets two worktrees run the suite at once; a busy port fails loudly instead of testing another build. */
const PORT = Number(process.env["E2E_PORT"] ?? 4180);

/**
 * Runs against the production build served by `vite preview`: what users get, service worker included.
 * It never builds: `vite preview` only serves apps/web/dist, so in CI each shard downloads the artifact
 * made once by the `build` job into that folder (locally: run `pnpm build` first).
 */
export default defineConfig({
  testDir: "./tests",
  // Makes the pictures the fake camera plays and the photo tests choose (see tests/support/fake-camera.ts).
  globalSetup: "./tests/support/fake-camera.ts",
  fullyParallel: true,
  // The default 30 s test / 5 s expect limits are tuned for an idle laptop: a test with several axe runs takes 8 s there and
  // 28 s on a CPU 2x slower, which is what a shared CI runner is. These leave room for 3-4x without hiding a hang (a
  // wait on something that never happens still fails, only later). E2E_CPU=3 reproduces the slow machine locally.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: 0,
  // On CI the HTML report is written too; the workflow uploads it only when a shard fails.
  reporter: process.env["CI"] ? [["list"], ["html", { open: "never" }]] : [["list"]],
  // `channel: "chromium"` is the full Chromium in its new headless mode, the one closest to the Chrome people run. The default
  // headless shell segfaulted on the CI runner in the walk over every screen ("Page crashed", signal 11 inside the browser).
  use: { baseURL: `http://localhost:${PORT}`, locale: "it-IT", serviceWorkers: "allow", channel: "chromium" },
  projects: [
    { name: "phone", use: { viewport: { width: 390, height: 844 } } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
  ],
  webServer: {
    command: `pnpm --filter @sinew/web exec vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: process.env["E2E_REUSE"] === "1",
    timeout: 60_000,
  },
});

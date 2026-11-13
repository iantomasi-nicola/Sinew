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
  retries: 0,
  // On CI the HTML report is written too; the workflow uploads it only when a shard fails.
  reporter: process.env["CI"] ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: { baseURL: `http://localhost:${PORT}`, locale: "it-IT", serviceWorkers: "allow" },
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

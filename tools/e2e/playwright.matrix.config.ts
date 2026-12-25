import { defineConfig, devices } from "@playwright/test";

/** Own port range (E2E_PORT), so the matrix and the ordinary suite can run side by side. */
const PORT = Number(process.env["E2E_PORT"] ?? 4190);

/**
 * Device matrix (SNW-2101): the same smoke on the main routes across engines and device profiles.
 * MATRIX_ENGINES picks the engines (default "chromium"; CI sets "chromium,firefox,webkit" after `playwright install`):
 * Firefox and WebKit need system libraries that not every machine has, so they are opt-in, never silently skipped.
 * Profiles: phone 390, Pixel 9a (412 x 915, 2.625x), iPad Air 4 (820 x 1180) in portrait and landscape, desktop 1440.
 * Firefox has no mobile emulation: it runs the three widths (390, 820, 1440) as plain viewports.
 */
const engines = (process.env["MATRIX_ENGINES"] ?? "chromium").split(",").map((e) => e.trim());

const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true };
const pixel9a = { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, hasTouch: true, isMobile: true };
const ipad = { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };
const ipadLandscape = { ...ipad, viewport: { width: 1180, height: 820 } };
const pixel9aLandscape = { ...pixel9a, viewport: { width: 915, height: 412 } };
const desktop = { viewport: { width: 1440, height: 900 } };

const chromium = devices["Desktop Chrome"];
const webkit = devices["Desktop Safari"];
const firefox = devices["Desktop Firefox"];

export default defineConfig({
  testDir: "./matrix",
  fullyParallel: true,
  // Firefox and WebKit load the app slower than Chromium, and a busy machine slower still: 30 s was a false-failure source.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: 0,
  reporter: process.env["CI"] ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: { baseURL: `http://localhost:${PORT}`, locale: "it-IT", serviceWorkers: "allow" },
  projects: [
    ...(engines.includes("chromium")
      ? [
          { name: "chromium-phone-390", use: { ...chromium, ...phone } },
          { name: "chromium-pixel9a", use: { ...chromium, ...pixel9a } },
          { name: "chromium-pixel9a-landscape", use: { ...chromium, ...pixel9aLandscape } },
          { name: "chromium-ipad-820", use: { ...chromium, ...ipad } },
          { name: "chromium-ipad-landscape", use: { ...chromium, ...ipadLandscape } },
          { name: "chromium-desktop-1440", use: { ...chromium, ...desktop } },
        ]
      : []),
    ...(engines.includes("webkit")
      ? [
          { name: "webkit-phone-390", use: { ...webkit, ...phone } },
          { name: "webkit-ipad-820", use: { ...webkit, ...ipad } },
          { name: "webkit-desktop-1440", use: { ...webkit, ...desktop } },
        ]
      : []),
    ...(engines.includes("firefox")
      ? [
          // No isMobile / hasTouch in Firefox: the narrow viewports check layout only, not touch behaviour.
          { name: "firefox-phone-390", use: { ...firefox, viewport: phone.viewport } },
          { name: "firefox-ipad-820", use: { ...firefox, viewport: ipad.viewport } },
          { name: "firefox-desktop-1440", use: { ...firefox, ...desktop } },
        ]
      : []),
  ],
  webServer: {
    command: `pnpm --filter @sinew/web exec vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: process.env["E2E_REUSE"] === "1",
    timeout: 60_000,
  },
});

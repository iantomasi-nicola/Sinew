import { test as base, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from "@playwright/test";
import { fixedNow } from "./clock";

export * from "@playwright/test";

/** E2E_CPU=4 slows the browser's CPU 4 times (Chrome DevTools throttling): the quickest way to find a test that only passes on a fast machine. */
const CPU = Number(process.env["E2E_CPU"] ?? 1);

async function throttle(page: Page): Promise<void> {
  // A page that is already closed (a popup, the end of a test) has nothing left to slow down.
  await page.context().newCDPSession(page).then((session) => session.send("Emulation.setCPUThrottlingRate", { rate: CPU })).catch(() => undefined);
}

/** A second browser context (another device) on the same clock as the suite's own: a bare `browser.newContext()` would run on the real day. */
export async function newDeviceContext(browser: Browser, options: BrowserContextOptions = {}): Promise<BrowserContext> {
  const context = await browser.newContext(options);
  const now = fixedNow();
  if (now !== null) await context.clock.install({ time: now });
  return context;
}

/**
 * `test` with the suite's two switches, both off by default (then it is plain Playwright):
 *  - E2E_TODAY=YYYY-MM-DD: the browser's time starts at that day (see support/clock.ts); time then flows, so timers still run.
 *  - E2E_CPU=n: every page runs on a CPU n times slower.
 */
export const test = base.extend({
  context: async ({ context }, use) => {
    const now = fixedNow();
    if (now !== null) await context.clock.install({ time: now });
    if (CPU > 1) {
      for (const page of context.pages()) await throttle(page);
      context.on("page", (page) => void throttle(page));
    }
    await use(context);
  },
});

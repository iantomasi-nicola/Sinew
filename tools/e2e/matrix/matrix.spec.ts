import { expect, test, type Page } from "../tests/support/test";
import { axeViolations } from "../tests/support/axe";
import { noSidewaysScroll, smallTargets, watchErrors } from "../tests/support/page-checks";

/*
  Device matrix (SNW-2101). The same checks on every main route, on every engine and device profile of
  playwright.matrix.config.ts: no console error, no sideways scroll, no accessibility violation (axe, colour contrast
  included), every touch target at least 44 px, and the app still opens offline once it has loaded. What a browser
  cannot prove (Web Bluetooth, a real camera, installing the PWA on iOS) is listed in docs/PRODUCTION.md.
*/

const ROUTES = [
  ["Oggi", "/"],
  ["Piano", "/meals"],
  ["Spesa", "/shopping"],
  ["Dispensa", "/pantry"],
  ["Check-in", "/checkin"],
  ["Corpo", "/progress"],
  ["Allenati", "/training"],
  ["Impostazioni", "/settings"],
  ["Bilancia", "/settings/scale"],
] as const;

/** The page is drawn: a level-1 heading is on screen and the loading placeholder is gone. */
async function ready(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(page.getByRole("main")).toBeVisible();
}

for (const [name, path] of ROUTES) {
  test(`${name} (${path}): clean console, no sideways scroll, accessible, 44 px targets`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(path);
    await ready(page);
    expect(await noSidewaysScroll(page), "sideways scroll").toBe(true);
    expect(await axeViolations(page), "axe").toEqual([]);
    expect(await smallTargets(page, { allowInlineLinks: true }), "touch targets").toEqual([]);
    expect(errors).toEqual([]);
  });
}

test("every main route opens offline after the first load", async ({ page, context, browserName }) => {
  // WebKit's offline emulation refuses every navigation ("WebKit encountered an internal error") before the service worker
  // can answer, so it cannot prove offline start-up: that is a manual check on the iPad (docs/ACCEPTANCE.md, SNW-4501).
  test.skip(browserName === "webkit", "Playwright WebKit offline emulation blocks service-worker navigations");
  const errors = watchErrors(page);
  await page.goto("/");
  await ready(page);
  // The service worker must control the page before the network goes away, or there is nothing to serve offline.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // A first visit is not controlled until the worker claims it or the page is opened again, as a returning user does.
  await page.reload();
  await ready(page);
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await context.setOffline(true);
  for (const [name, path] of ROUTES) {
    await page.goto(path);
    await ready(page);
    expect(await noSidewaysScroll(page), `${name} sideways scroll offline`).toBe(true);
  }
  await context.setOffline(false);
  // Going offline makes the browser log failed fetches (e.g. a refused update check): only the app's own errors count.
  // Firefox also reports the startup chunks (sync, reminders) a goto aborted before they finished as a page error; a
  // route left to settle for 8 s offline, and the same flow online, are clean (SNW-4502), so that abort is not an app error.
  const abortedByGoto = browserName === "firefox" ? /error loading dynamically imported module|ServiceWorker intercepted/ : /(?!)/;
  expect(
    errors.filter((e) => !/net::ERR_INTERNET_DISCONNECTED|Failed to load resource|NetworkError|offline/i.test(e) && !abortedByGoto.test(e)),
  ).toEqual([]);
});

test("the bottom bar and the sheets respect the notch and the home indicator", async ({ page, browserName }, info) => {
  test.skip(browserName !== "chromium", "safe-area emulation exists only in Chromium (CDP)");
  test.skip(!info.project.name.includes("phone") && !info.project.name.includes("pixel9a-") && info.project.name !== "chromium-pixel9a", "phones only");
  const session = await page.context().newCDPSession(page);
  const inset = { top: 47, bottom: 34, left: 0, right: 0 };
  await session.send("Emulation.setSafeAreaInsetsOverride", { insets: inset });
  await page.goto("/");
  await ready(page);
  const nav = page.getByRole("navigation", { name: "Navigazione principale" });
  const box = await nav.boundingBox();
  const height = page.viewportSize()!.height;
  expect(box).not.toBeNull();
  // In portrait the capsule floats above the home indicator; in landscape the bar may sit at the side.
  if (height > 600) expect(box!.y + box!.height, "bottom bar over the home indicator").toBeLessThanOrEqual(height - inset.bottom + 0.5);
  const header = await page.locator("header").first().boundingBox();
  if (header !== null) expect(header.y + header.height, "header has room under the notch").toBeGreaterThan(inset.top);
  expect(await noSidewaysScroll(page)).toBe(true);
});

test("rotating the device keeps the screen usable", async ({ page }, info) => {
  test.skip(!/phone|pixel9a|ipad/.test(info.project.name), "touch profiles only");
  await page.goto("/shopping");
  await ready(page);
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize({ width: height, height: width });
  await ready(page);
  // A resize reflows over a few frames (WebKit measures once before the layout settles): the settled state is what counts.
  await expect.poll(() => noSidewaysScroll(page)).toBe(true);
  await page.setViewportSize({ width, height });
  await ready(page);
  // A resize reflows over a few frames (WebKit measures once before the layout settles): the settled state is what counts.
  await expect.poll(() => noSidewaysScroll(page)).toBe(true);
});

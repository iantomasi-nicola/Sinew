import { writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "./support/test";
import { importBackup, noSidewaysScroll } from "./support/page-checks";
import { kitchenBackup } from "./support/kitchen-backup";

/*
  The virtual keyboard (SNW-7400). A phone keyboard takes about 55% of the screen; the page must keep working in what is left:
  the search bar stays where it was, the first results and the main action are in the visible part, the navigation does not sit
  on top of the field, and nothing scrolls sideways. The keyboard is simulated like Chrome Android with `interactive-widget=resizes-content`
  does it: the browser's visible height drops to 45% (CDP device metrics) after the field has the focus. Nothing here reads the clock.
  A real keyboard on a Pixel or an iPad is not provable here: docs/ACCEPTANCE.md lists the manual checks.
*/
const WIDTH = 390;
const FULL = 844;
const KEYBOARD_OPEN = Math.round(FULL * 0.45);

async function setVisibleHeight(page: Page, height: number): Promise<void> {
  const session = await page.context().newCDPSession(page);
  await session.send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height, deviceScaleFactor: 1, mobile: true });
}

const FIELD = 'input:visible:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="range"]), textarea:visible';

interface Screen {
  readonly name: string;
  readonly url: string;
  readonly open?: (page: Page) => Promise<void>;
  /** What must be visible above the keyboard besides the field: the first result, or the main action. */
  readonly primary: (page: Page) => Locator;
  /** The field is high on the page at rest, so focusing it must not move it. */
  readonly stays?: boolean;
  /** What to type in the search field (every synthetic food and recipe has an «a»); omitted for a form. */
  readonly type?: string;
}

const inSheet = (page: Page): Locator => page.locator("dialog[open]");

const SCREENS: readonly Screen[] = [
  { name: "foods search", url: "/foods", stays: true, type: "a", primary: (p) => p.locator("main li").first() },
  { name: "recipes search", url: "/recipes", stays: true, type: "a", primary: (p) => p.locator("main li").first() },
  // The search is the first thing on the page (the day to project to waits in a closed section below it): it does not move either.
  { name: "pantry search", url: "/pantry", stays: true, type: "a", primary: (p) => p.locator("main li").first() },
  { name: "global search", url: "/go", stays: true, type: "a", primary: (p) => p.locator("main [role=option]").first() },
  { name: "shopping add sheet", url: "/shopping?sheet=add", type: "a", primary: (p) => inSheet(p).locator("footer button").first() },
  { name: "food editor", url: "/foods/new", primary: (p) => p.locator("[data-sticky-bar] button").last() },
  { name: "recipe editor", url: "/recipes/new", primary: (p) => p.locator("[data-sticky-bar] button").last() },
  // A long form: the field in use is the thing that must be in view.
  { name: "check-in", url: "/checkin", primary: (p) => p.locator(FIELD).first() },
];

for (const screen of SCREENS) {
  test(`keyboard open: ${screen.name}`, async ({ page }) => {
    test.skip(test.info().project.name !== "phone", "the virtual keyboard is a phone case");
    const palette = process.env["E2E_PALETTE"];
    if (palette !== undefined) await page.addInitScript((id) => localStorage.setItem("sinew.palette", id), palette);
    await importBackup(page, kitchenBackup());
    await page.goto(screen.url);
    // The keyboard watch is its own small file, started after the page has loaded.
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue("--visual-viewport-height") !== "");
    await screen.open?.(page);
    const field = page.locator(screen.type === undefined ? FIELD : "input[type=search]:visible, input[role=combobox]:visible").first();
    await expect(field).toBeVisible();
    const before = await field.boundingBox();

    // The person taps the field, the keyboard rises.
    await field.click();
    await setVisibleHeight(page, KEYBOARD_OPEN);
    await expect(page.locator("html")).toHaveAttribute("data-keyboard", "open");
    if (screen.type !== undefined) await field.fill(screen.type);

    const visible = await page.evaluate(() => window.visualViewport?.height ?? window.innerHeight);
    expect(visible, "the visible height is what the keyboard left").toBeLessThanOrEqual(KEYBOARD_OPEN + 1);
    await expect.poll(async () => (await field.boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(0);
    const after = await field.boundingBox();
    expect(after, "the field exists").not.toBeNull();
    if (before !== null && after !== null) {
      expect(after.y + after.height, "the field is in the visible part").toBeLessThanOrEqual(visible);
      if (screen.stays) expect(Math.abs(after.y - before.y), "the search bar does not move").toBeLessThanOrEqual(2);
    }
    // The first result or the main action is above the keyboard.
    const primary = screen.primary(page);
    await expect(primary).toBeVisible();
    await expect.poll(async () => {
      const box = await primary.boundingBox();
      return box === null ? "none" : box.y >= 0 && box.y + box.height <= visible + 1 ? "inside" : `outside (${String(Math.round(box.y))}+${String(Math.round(box.height))} of ${String(visible)})`;
    }).toBe("inside");
    // The navigation capsule is out of the way while writing: it covers neither the field nor the main action.
    const nav = page.locator("nav:visible").last();
    if ((await nav.count()) > 0 && (await nav.evaluate((el) => getComputedStyle(el).position)) === "fixed") {
      const box = await nav.boundingBox();
      expect(box, "no fixed navigation while the keyboard is open").toBeNull();
    }
    expect(await noSidewaysScroll(page), "no sideways scroll").toBe(true);

    // What the person sees above the keyboard, for looking at by eye (E2E_SHOTS=dir, E2E_PALETTE=vivid|minimal|forest).
    const dir = process.env["E2E_SHOTS"];
    if (dir !== undefined) {
      // Straight from the browser: Playwright's own screenshot would undo the simulated keyboard first.
      const session = await page.context().newCDPSession(page);
      const { data } = await session.send("Page.captureScreenshot", { format: "png" });
      writeFileSync(`${dir}/${process.env["E2E_PALETTE"] ?? "default"}-${screen.name.replace(/ /g, "-")}.png`, Buffer.from(data, "base64"));
    }
    // The keyboard goes away: the flag goes with it and the navigation is back.
    await setVisibleHeight(page, FULL);
    await field.evaluate((el) => (el as HTMLElement).blur());
    await expect(page.locator("html")).not.toHaveAttribute("data-keyboard", "open");
    if (screen.name === "foods search") await expect(page.locator("nav:visible").last()).toBeVisible();
  });
}

import { expect, test, type Page } from "./support/test";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup } from "./support/page-checks";

/*
  Today's layout shift on the first visit, measured the way the Lighthouse audit does (CPU 4x slower, a slow mobile network), which is what
  makes the parts arrive one after the other. Lighthouse weighs shift at a quarter of the score: 0.07 here cost about 0.015 of it, and an
  empty first visit is exactly what the audit loads. Each part of Today keeps the room of its empty state, or the height it had last time
  on the device (`features/today/reserved.ts`), so nothing below it moves when its data arrives.
*/
const EMPTY_LIMIT = 0.01;
const REMEMBERED_LIMIT = 0.02;

async function slowDevice(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  await page.addInitScript(() => {
    const w = window as unknown as { __shifts: string[] };
    w.__shifts = [];
    type Source = { node: Element | null; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly };
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean; sources: Source[] }[]) {
        if (e.hadRecentInput) continue;
        const where = e.sources.map((s) => `${s.node?.nodeName ?? "?"}.${String(s.node?.className ?? "").slice(0, 24)} y ${Math.round(s.previousRect.y)}→${Math.round(s.currentRect.y)} h ${Math.round(s.previousRect.height)}→${Math.round(s.currentRect.height)}`);
        w.__shifts.push(`${e.value.toFixed(4)} ${where.join("; ")}`);
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
}

/** The shifts of the page, each with its value and what moved (so a failure says where). */
async function today(page: Page): Promise<string[]> {
  await page.goto("/");
  // On the slow device the parts arrive over about four seconds; the placeholders carry no marker, so the page gets the time they need.
  await expect(page.locator("main section").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(9000);
  return page.evaluate(() => (window as unknown as { __shifts: string[] }).__shifts);
}

const total = (shifts: readonly string[]): number => shifts.reduce((sum, line) => sum + Number.parseFloat(line), 0);

test.describe("Today's layout shift on a slow device", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "CPU and network emulation is a Chromium feature");

  test("an empty first visit does not move anything", async ({ page }) => {
    test.setTimeout(120_000);
    await slowDevice(page);
    expect(total(await today(page))).toBeLessThan(EMPTY_LIMIT);
  });

  test("with data, the second visit keeps each part where the first left it", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto("/");
    await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
    await page.goto("/");
    await page.waitForTimeout(1500);
    await slowDevice(page);
    const found = await today(page);
    expect(total(found), found.join("\n")).toBeLessThan(REMEMBERED_LIMIT);
  });

  test("the first visit with a full plan, after an empty one, moves nothing (the room kept was the empty state's)", async ({ page }) => {
    test.setTimeout(180_000);
    // The device has seen Today empty (it remembers that height), then receives a plan, and Today is opened with it for the first time.
    await page.goto("/");
    await expect(page.getByText("Niente in programma oggi")).toBeVisible();
    await page.waitForTimeout(500);
    await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
    await slowDevice(page);
    const found = await today(page);
    expect(total(found), found.join("\n")).toBeLessThan(REMEMBERED_LIMIT);
  });
});

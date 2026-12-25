import { expect, test, type Page } from "./support/test";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup } from "./support/page-checks";

/*
  Motion and layout stability, permanently:
   - reduced motion: no animation runs and every transition/animation duration computes to about zero;
   - layout shift (CLS) on the main routes stays under a declared threshold, on a phone, with data and empty.
  Threshold 0.1 is the «good» limit of Core Web Vitals; the routes below measure well under it, so a regression shows up as a failure.
*/
const CLS_LIMIT = 0.1;
const ROUTES = ["/", "/meals", "/foods", "/pantry", "/shopping", "/checkin", "/progress", "/energy", "/training", "/calendar", "/more", "/settings"];

async function trackShifts(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __cls: number };
    w.__cls = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.__cls += e.value;
    }).observe({ type: "layout-shift", buffered: true });
  });
}

async function settle(page: Page): Promise<void> {
  await expect(page.locator("#main:not([aria-busy])")).toBeVisible();
  await page.waitForTimeout(700);
}

async function shifts(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __cls: number }).__cls);
}

test.describe("layout shift", () => {
  test("main routes stay under the CLS limit, empty and with data", async ({ page }) => {
    test.setTimeout(240_000);
    await trackShifts(page);
    const over: string[] = [];
    const measure = async (label: string) => {
      for (const route of ROUTES) {
        await page.goto(route);
        await settle(page);
        const value = await shifts(page);
        if (value > CLS_LIMIT) over.push(`${label} ${route}: ${value.toFixed(3)}`);
      }
    };
    await measure("empty");
    await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
    await measure("data");
    expect(over).toEqual([]);
  });
});

test.describe("reduced motion", () => {
  test("nothing animates and every duration is about zero", async ({ page }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
    const slow: string[] = [];
    for (const route of ["/", "/meals", "/shopping", "/checkin", "/training", "/settings", "/style"]) {
      await page.goto(route);
      await settle(page);
      const found = await page.evaluate(() => {
        const out: string[] = [];
        const seconds = (v: string) => v.split(",").map((p) => (p.trim().endsWith("ms") ? parseFloat(p) / 1000 : parseFloat(p)));
        for (const el of Array.from(document.querySelectorAll("*"))) {
          const s = getComputedStyle(el);
          const tag = `${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0] ?? ""}`;
          if (seconds(s.transitionDuration).some((d) => d > 0.001)) out.push(`${tag} transition ${s.transitionDuration}`);
          if (s.animationName !== "none" && seconds(s.animationDuration).some((d) => d > 0.001)) out.push(`${tag} animation ${s.animationDuration}`);
        }
        const running = document.getAnimations().filter((a) => a.playState === "running" && a.effect?.getComputedTiming().iterations === Infinity).length;
        if (running > 0) out.push(`${running} endless animation(s) running`);
        return out;
      });
      for (const f of found) slow.push(`${route}: ${f}`);
    }
    expect(slow).toEqual([]);
  });

  test("the motion token itself is zero", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/style");
    await settle(page);
    const durations = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--motion-base").trim());
    expect(parseFloat(durations)).toBe(0);
  });
});

import { expect, test } from "./support/test";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup } from "./support/page-checks";

/*
  SNW-5901: at 320 px with the text at 200% the bottom navigation scrolls sideways; while something is hidden past its end it fades there (a
  scroll-driven mask), and at 390 px / 100% text, where all five fit, it neither scrolls nor fades.

    E2E_PORT=5801 pnpm --filter @sinew/e2e test nav-scroll-hint --trace off --project phone --workers 1
*/

const state = (page: import("@playwright/test").Page) =>
  page.evaluate(() => {
    const list = document.querySelector<HTMLElement>("nav ul");
    if (list === null) return null;
    const style = getComputedStyle(list);
    return { overflows: list.scrollWidth > list.clientWidth + 1, mask: style.maskImage, animation: style.animationName, supported: CSS.supports("animation-timeline", "scroll()") };
  });

test("the bottom navigation fades at its end only when there is more to scroll", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "the width is set here");
  await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator("#main:not([aria-busy])")).toBeVisible();
  const roomy = await state(page);
  expect(roomy?.overflows).toBe(false);
  expect(roomy?.animation).not.toMatch(/fadeEdges/);

  await page.setViewportSize({ width: 320, height: 844 });
  await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  await page.waitForTimeout(150);
  const narrow = await state(page);
  expect(narrow?.overflows).toBe(true);
  if (narrow?.supported === true) {
    expect(narrow.animation).toMatch(/fadeEdges/);
    expect(narrow.mask).toMatch(/linear-gradient/);
  }
});

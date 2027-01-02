import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup } from "./support/page-checks";
import { todayBackup } from "./support/today-backup";
import { expect, test } from "./support/test";

test("today: the kcal bars stay on screen once scrolled past (SNW-8300)", async ({ page }, info) => {
  test.skip(info.project.name === "desktop", "the meals column is already sticky on a desktop");
  await importBackup(page, todayBackup());
  await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 600 });
  await page.goto("/");
  await expect(page.getByRole("meter").first()).toBeVisible();
  const compact = page.getByTestId("day-compact");
  await expect(compact).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(compact).toBeVisible();
  const box = (await compact.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.height).toBeLessThan(140);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(compact).toHaveCount(0);
});

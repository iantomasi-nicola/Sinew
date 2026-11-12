import { expect, test, type Page } from "@playwright/test";
import { EXTRA } from "./support/fill-limits-data";
import { importBackup } from "./support/page-checks";
import { todayBackup } from "./support/today-backup";

/*
  Pictures (E2E_SHOTS=<folder>) and measures of the redesigned Today and Meal Plan. The viewport is made tall for the picture so
  the fixed bars sit at the edges instead of in the middle of a full-page capture.

    E2E_SHOTS=/path E2E_PORT=5490 pnpm --filter @sinew/e2e test redesign-today-plan --trace off
*/
const DIR = process.env["E2E_SHOTS"];
const TALL: Record<string, number> = { phone: 1500, tablet: 1500, desktop: 1100 };

const SCREENS: readonly (readonly [string, string])[] = [
  ["today", "/"],
  ["mp-day", "/meals?view=day"],
  ["mp-week", "/meals?view=week"],
  ["mp-meal", "/meals?view=day&sheet=meal&slot=lunch"],
];

async function shoot(page: Page, mode: string): Promise<void> {
  const project = test.info().project.name;
  const width = page.viewportSize()?.width ?? 390;
  await page.setViewportSize({ width, height: TALL[project] ?? 1200 });
  for (const [name, path] of SCREENS) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).or(page.getByRole("dialog")).first()).toBeVisible();
    await page.waitForTimeout(400);
    if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${mode}-${project}-${name}.png` });
  }
}

test("pictures without limits", async ({ page }) => {
  test.skip(DIR === undefined);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, todayBackup());
  await shoot(page, "nolimits");
});

test("pictures with limits", async ({ page }) => {
  test.skip(DIR === undefined);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, todayBackup({ extra: EXTRA }));
  await shoot(page, "limits");
});

import { expect, test } from "@playwright/test";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup } from "./support/page-checks";

/*
  Screenshots of the Meal Plan, Pantry and Shopping screens and sheets for the design review. It runs only when E2E_SHOTS
  names a folder:

    E2E_SHOTS=/path/to/folder E2E_PORT=4910 pnpm --filter @sinew/e2e test design-shots-food
*/
const DIR = process.env["E2E_SHOTS"];
const PALETTES = (process.env["E2E_PALETTES"] ?? "forest").split(",");
const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const PASTA = "00000000-0000-4000-8000-000000000001";

const SCREENS: readonly (readonly [string, string])[] = [
  ["mp-day", "/meals?view=day"],
  ["mp-week", "/meals?view=week&library=1"],
  ["mp-add", "/meals?view=day&sheet=add&slot=dinner"],
  ["mp-item", `/meals?view=day&sheet=item&item=${uuid(30)}`],
  ["mp-eat", `/meals?view=day&sheet=eat&item=${uuid(30)}`],
  ["mp-daysheet", "/meals?view=day&sheet=day"],
  ["mp-other", "/meals?view=day&sheet=other"],
  ["mp-fill", "/meals?view=week&sheet=fill"],
  ["mp-targets", "/meals?view=day&sheet=targets"],
  ["pantry", "/pantry"],
  ["pantry-food", `/pantry/${PASTA}`],
  ["pantry-used", `/pantry/${PASTA}?sheet=used`],
  ["shopping", "/shopping"],
  ["shop-row", `/shopping?sheet=row&food=${PASTA}`],
  ["shop-add", "/shopping?sheet=add"],
];

test("design screenshots of meal plan, pantry and shopping", async ({ page }, info) => {
  test.skip(DIR === undefined, "set E2E_SHOTS to take the design screenshots");
  test.setTimeout(240_000);
  await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    for (const [name, path] of SCREENS) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${DIR}/${info.project.name}-${palette}-${name}.png` });
    }
  }
});

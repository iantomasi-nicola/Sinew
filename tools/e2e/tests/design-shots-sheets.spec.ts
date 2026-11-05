import { expect, test } from "@playwright/test";
import { importBackup } from "./support/page-checks";
import { ids, trainingBackup, weekDay } from "./support/training-backup";

/*
  Screenshots of the sheets of the training area for the design review (a workout from intervals.icu, a local one, a day),
  in each palette. It runs only when E2E_SHOTS names a folder:

    E2E_SHOTS=/path/to/folder E2E_PORT=4650 pnpm --filter @sinew/e2e test design-shots-sheets
*/
const DIR = process.env["E2E_SHOTS"];
const PALETTES = (process.env["E2E_PALETTES"] ?? "forest,minimal,vivid").split(",");

test("design screenshots of the training sheets", async ({ page }, info) => {
  test.skip(DIR === undefined, "set E2E_SHOTS to take the design screenshots");
  test.setTimeout(120_000);
  await importBackup(page, trainingBackup({ withIntervals: true }));
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    for (const [name, path] of [
      ["workout-sheet", `/training?sheet=workout&id=${ids.calis}`],
      ["workout-sheet-local", `/training?sheet=workout&id=${ids.lungo}`],
      ["day-sheet", `/training?sheet=day&date=${weekDay(0)}`],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForTimeout(500);
      const file = `${DIR}/${info.project.name}-${palette}-${name}`;
      await page.screenshot({ path: `${file}.png` });
      if (name === "workout-sheet") {
        // The state the person is in after choosing: the day, the time and the button that says what will happen.
        await page.getByRole("radio", { name: /ven/ }).check({ force: true });
        await page.getByLabel("Orario (facoltativo)").fill("1830");
        await page.getByLabel("Orario (facoltativo)").blur();
        await page.screenshot({ path: `${file}-chosen.png` });
        await page.getByRole("button", { name: "Elimina" }).click();
        await page.screenshot({ path: `${file}-confirm.png` });
      }
    }
  }
});

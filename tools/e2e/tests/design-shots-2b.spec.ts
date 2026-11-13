import { expect, test, type Page } from "@playwright/test";
import { importBackup } from "./support/page-checks";
import { trainingBackup } from "./support/training-backup";
import { kitchenBackup } from "./support/kitchen-backup";

/*
  Screenshots of the body and settings screens for the second design pass (SNW-1110): Report, Calendar, Progress photos, Race, Workout
  (choose and live), Check-in, Energy, the settings screens and More. It runs only when E2E_SHOTS names a folder:

    E2E_SHOTS=/path/to/folder E2E_PORT=5520 pnpm --filter @sinew/e2e test design-shots-2b --trace off
*/
const DIR = process.env["E2E_SHOTS"];
const PALETTES = (process.env["E2E_PALETTES"] ?? "forest").split(",");
const ONLY = process.env["E2E_SCREENS"]?.split(",");

const SCREENS: readonly (readonly [string, string])[] = [
  ["report", "/report"],
  ["calendar", "/calendar"],
  ["calendar-week", "/calendar?view=week"],
  ["photos", "/progress/photos"],
  ["race", "/training/race"],
  ["workout-script", "/workout"],
  ["settings", "/settings"],
  ["account", "/account"],
  ["restore", "/settings/restore"],
  ["quarantine", "/settings/import/quarantine"],
  ["icu", "/intervals"],
  ["icu-connect", "/intervals/connect"],
  ["scale", "/settings/scale"],
  ["more", "/more"],
  ["checkin", "/checkin"],
  ["energy", "/energy"],
  ["progress", "/progress"],
  ["records", "/training/records"],
];

async function look(page: Page, name: string, palette: string, project: string): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${DIR}/${project}-${palette}-${name}.png` });
}

test("design screenshots of the body and settings screens, second pass", async ({ page }, info) => {
  test.skip(DIR === undefined, "set E2E_SHOTS to take the design screenshots");
  test.setTimeout(240_000);
  await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
  await importBackup(page, trainingBackup({ withRecords: true, withIntervals: true }));
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    for (const [name, path] of SCREENS) {
      if (ONLY !== undefined && !ONLY.includes(name)) continue;
      await page.goto(path);
      await look(page, name, palette, info.project.name);
    }
    if (ONLY === undefined || ONLY.includes("workout-live")) {
      await page.goto("/workout");
      await page.getByRole("radio", { name: "Script", exact: true }).check({ force: true });
      await page.getByLabel("Script dell'allenamento").fill("# Forza\n3x8 Pull-up +10kg rest 90s\n10m Z1");
      await page.getByRole("button", { name: "Avvia" }).click();
      await look(page, "workout-live", palette, info.project.name);
    }
  }
});

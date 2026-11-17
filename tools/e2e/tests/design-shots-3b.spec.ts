import { expect, test, type Page } from "@playwright/test";
import { importBackup } from "./support/page-checks";
import { trainingBackup } from "./support/training-backup";
import { kitchenBackup } from "./support/kitchen-backup";

/*
  Screenshots of the body screens for the third design pass (SNW-1110): the workout in progress (set, timed phase, rest, pause, end
  confirmation, summary), the calendar (month, day sheet), the goal form and the settings screens. It runs only when E2E_SHOTS names a folder:

    E2E_SHOTS=/path/to/folder E2E_PORT=5570 pnpm --filter @sinew/e2e test design-shots-3b --trace off
*/
const DIR = process.env["E2E_SHOTS"];
const PALETTES = (process.env["E2E_PALETTES"] ?? "forest").split(",");
const ONLY = process.env["E2E_SCREENS"]?.split(",");

const SCREENS: readonly (readonly [string, string])[] = [
  ["calendar", "/calendar"],
  ["calendar-day", "/calendar?day=2026-11-09"],
  ["photos", "/progress/photos"],
  ["race", "/training/race"],
  ["settings", "/settings"],
  ["account", "/account"],
  ["restore", "/settings/restore"],
  ["quarantine", "/settings/import/quarantine"],
  ["icu", "/intervals"],
  ["icu-connect", "/intervals/connect"],
  ["scale", "/settings/scale"],
  ["more", "/more"],
  ["checkin", "/checkin"],
  ["progress", "/progress"],
];

async function look(page: Page, name: string, palette: string, project: string): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${DIR}/${project}-${palette}-${name}.png` });
}

test("design screenshots of the body screens, third pass", async ({ page }, info) => {
  test.skip(DIR === undefined, "set E2E_SHOTS to take the design screenshots");
  test.setTimeout(300_000);
  await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
  await importBackup(page, trainingBackup({ withRecords: true, withIntervals: true }));
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    for (const [name, path] of SCREENS) {
      if (ONLY !== undefined && !ONLY.includes(name)) continue;
      await page.goto(path);
      await look(page, name, palette, info.project.name);
    }
    if (ONLY === undefined || ONLY.includes("goal-form")) {
      await page.goto("/progress");
      await page.getByText("Nuovo obiettivo", { exact: true }).click();
      await look(page, "goal-form", palette, info.project.name);
    }
    if (ONLY === undefined || ONLY.includes("live")) {
      await page.goto("/workout");
      await page.getByRole("radio", { name: "Script", exact: true }).check({ force: true });
      await page.getByLabel("Script dell'allenamento").fill("# Forza\n3x8 Pull-up +10kg rest 90s\n10m Z1");
      await page.getByRole("button", { name: "Avvia" }).click();
      await page.getByRole("button", { name: "Inizia" }).click();
      await look(page, "live-set", palette, info.project.name);
      await page.getByRole("button", { name: "Fatto" }).click();
      await look(page, "live-rest", palette, info.project.name);
      await page.getByRole("button", { name: "Pausa" }).click();
      await look(page, "live-paused", palette, info.project.name);
      await page.getByRole("button", { name: "Riprendi" }).click();
      await page.getByRole("button", { name: "Termina" }).click();
      await look(page, "live-end", palette, info.project.name);
      await page.getByRole("button", { name: /Sì|Termina/ }).last().click();
      await look(page, "live-summary", palette, info.project.name);
    }
  }
});

import { expect, test } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { layoutProblems, liveTrayProblems } from "./support/layout-checks";
import { importBackup, noSidewaysScroll, smallTargets } from "./support/page-checks";
import { kitchenBackup } from "./support/kitchen-backup";

/*
  Third design pass of the Body area (SNW-1110): the workout in progress, the goal form and the check-in skip row, measured at 390 / 820 / 1440.
  The pictures are made by design-shots-3b.spec.ts; the measures live in support/layout-checks.ts.
*/

async function startLive(page: import("@playwright/test").Page): Promise<void> {
  await page.goto("/workout");
  await page.getByRole("radio", { name: "Script", exact: true }).check({ force: true });
  await page.getByLabel("Script dell'allenamento").fill("# Forza\n3x8 Pull-up +10kg rest 90s\n10m Z1");
  await page.getByRole("button", { name: "Avvia", exact: true }).click();
  await page.getByRole("button", { name: "Inizia", exact: true }).click();
  await expect(page.getByText("Serie 1 di 3", { exact: true })).toBeVisible();
}

test("the workout in progress: one big gesture inside the viewport, navigation aside on a phone, no loose measures", async ({ page }) => {
  test.setTimeout(120_000);
  await startLive(page);
  const where = test.info().project.name;
  expect(await liveTrayProblems(page, "Fatto"), `${where} set`).toEqual([]);
  expect(await layoutProblems(page, { typeScale: false, largeControls: true }), `${where} set layout`).toEqual([]);
  expect(await axeViolations(page), `${where} set axe`).toEqual([]);
  expect(await smallTargets(page), `${where} set targets`).toEqual([]);
  expect(await noSidewaysScroll(page), `${where} set scroll`).toBe(true);
  await page.getByRole("button", { name: "Fatto", exact: true }).click();
  await expect(page.getByText("Rimanente", { exact: true })).toBeVisible();
  expect(await liveTrayProblems(page, "Pausa"), `${where} rest`).toEqual([]);
  expect(await layoutProblems(page, { typeScale: false, largeControls: true }), `${where} rest layout`).toEqual([]);
  expect(await axeViolations(page), `${where} rest axe`).toEqual([]);
  await page.getByRole("button", { name: "Pausa", exact: true }).click();
  expect(await liveTrayProblems(page, "Riprendi"), `${where} paused`).toEqual([]);
});

test("the new goal form picks the deadline with the day strip, not a native date field", async ({ page }) => {
  await importBackup(page, kitchenBackup({}));
  await page.goto("/progress");
  await page.getByText("Nuovo obiettivo", { exact: true }).click();
  await expect(page.locator("input[type=date]")).toHaveCount(0);
  await expect(page.getByRole("radiogroup", { name: "Entro il giorno" })).toBeVisible();
  await page.getByRole("button", { name: "4 settimane" }).click();
  await expect(page.getByRole("button", { name: "4 settimane" })).toHaveAttribute("aria-pressed", "true");
  expect(await noSidewaysScroll(page)).toBe(true);
});

test("check-in: the skip row sits below Save, so Save is the first thing under the form", async ({ page }) => {
  await page.goto("/checkin");
  const save = await page.getByRole("button", { name: "Salva", exact: true }).boundingBox();
  const skip = await page.getByRole("button", { name: "Salta oggi" }).boundingBox();
  expect(save).not.toBeNull();
  expect(skip).not.toBeNull();
  expect((save?.y ?? 0) < (skip?.y ?? 0)).toBe(true);
  if (page.viewportSize()?.width === 390) expect((save?.y ?? 9999) + (save?.height ?? 0) <= (page.viewportSize()?.height ?? 0) - 76, "Save is above the bottom navigation without scrolling").toBe(true);
});

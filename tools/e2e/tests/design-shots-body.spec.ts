import { expect, test, type Page } from "@playwright/test";
import { pickDay } from "./support/pick-day";
import { importBackup } from "./support/page-checks";
import { trainingBackup } from "./support/training-backup";
import { kitchenBackup } from "./support/kitchen-backup";

/*
  Screenshots of the day-to-day screens (Today, Check-in, Progress, Energy, Training, Race, Workout, Settings, More) for the design
  review, in each palette. It runs only when E2E_SHOTS names a folder; E2E_ONE_POINT=1 keeps a single weigh-in (the empty chart):

    E2E_SHOTS=/path/to/folder E2E_PORT=4950 pnpm --filter @sinew/e2e test design-shots-body
*/
const DIR = process.env["E2E_SHOTS"];
const PALETTES = (process.env["E2E_PALETTES"] ?? "forest,minimal,vivid").split(",");
const ONLY = process.env["E2E_SCREENS"]?.split(",");
const ONE_POINT = process.env["E2E_ONE_POINT"] === "1";

const SCREENS: readonly (readonly [string, string])[] = [
  ["today", "/"],
  ["checkin", "/checkin"],
  ["progress", "/progress"],
  ["energy", "/energy"],
  ["profile", "/energy/profile"],
  ["training", "/training"],
  ["log", "/training/log"],
  ["records", "/training/records"],
  ["race", "/training/race"],
  ["workout", "/workout"],
  ["race-form", "/training/race?sheet=add"],
  ["records-form", "/training/records?sheet=add"],
  ["log-form", "/training/log?sheet=add"],
  ["more", "/more"],
  ["settings", "/settings"],
];

function day(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function weigh(page: Page, points: readonly (readonly [number, string])[]): Promise<void> {
  await page.goto("/checkin");
  for (const [offset, weight] of points) {
    await pickDay(page.getByRole("main"), day(offset));
    await page.getByLabel("Peso (kg)").fill(weight);
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await expect(page.getByText("Pesata salvata.")).toBeVisible();
  }
}

test("design screenshots of the day-to-day screens", async ({ page }, info) => {
  test.skip(DIR === undefined, "set E2E_SHOTS to take the design screenshots");
  test.setTimeout(240_000);
  await importBackup(page, kitchenBackup({ withPlan: true, withPrices: true }));
  await importBackup(page, trainingBackup({ withRecords: true, withIntervals: true }));
  await weigh(page, ONE_POINT ? [[0, "72,2"]] : [[-13, "73"], [-10, "72,8"], [-8, "72,6"], [-6, "72,4"], [-3, "72,2"], [-1, "72"], [0, "72,2"]]);
  await page.goto("/progress");
  await page.getByText("Nuovo obiettivo").click();
  await page.getByLabel("Peso obiettivo (kg)").fill("70");
  await page.getByRole("button", { name: "Salva obiettivo" }).click();
  await expect(page.getByText("Obiettivo salvato.")).toBeVisible();
  await page.goto("/training/race?sheet=add");
  await page.getByRole("textbox", { name: "Nome" }).fill("StraMilano");
  await page.getByLabel("Data").fill(day(21));
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByText("21 giorni")).toBeVisible();
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    for (const [name, path] of SCREENS) {
      if (ONLY !== undefined && !ONLY.includes(name)) continue;
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForTimeout(300);
      const file = `${DIR}/${info.project.name}-${palette}-${name}`;
      await page.screenshot({ path: `${file}.png` });
      await page.screenshot({ path: `${file}-full.png`, fullPage: true });
    }
  }
});

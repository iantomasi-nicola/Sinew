import { expect, test } from "@playwright/test";
import type { Json } from "@sinew/data";
import { axeViolations } from "./support/axe";
import { backupWith } from "./support/backup-file";
import { dayAt } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  Race preparation in a real browser. The synthetic data is plain JSON, worked out by hand (the test never calls the domain):
    one run, 5 km in 21:30 (1290 s) three days ago  ->  10 km: 1290 * 2^1.07 = 2708.3 s = 45:08, band 2^1.06 -> 44:50, 2^1.08 -> 45:27
    target 45:00 over 10 km = 4:30 /km; negative split 4:35 /km (first 5 km) then 4:25 /km (last 5 km)
    plan: one running workout of 50 min in two days, one strength workout without duration in five days -> «almeno 50 min»
*/

const noise = (errors: string[]): string[] => errors.filter((e) => !e.includes("net::ERR_INTERNET_DISCONNECTED") && !e.includes("Failed to load resource"));
const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

let sequence = 0;
const record = (collection: string, id: string, data: Json): Json => {
  sequence += 1;
  return { collection, id, data, hlc: `${String(Date.now() - 120_000 + sequence).padStart(15, "0")}:000000:e2e`, deleted: false };
};

function raceBackup(withRun: boolean): Buffer {
  sequence = 0;
  const records: Json[] = [
    record("planned_workouts", uuid(2), { id: uuid(2), day: dayAt(2), title: "Corsa di prova", sport: "running", script: "50m Z2\n", durationSeconds: 3000, source: "local", sync: "local-only" }),
    record("planned_workouts", uuid(3), { id: uuid(3), day: dayAt(5), title: "Forza di prova", sport: "strength", script: "3x8 Pull-up rest 90s\n", source: "local", sync: "local-only" }),
  ];
  if (withRun) records.push(record("activities", uuid(1), { id: uuid(1), source: "manual", sport: "running", day: dayAt(-3), startMinute: 600, durationSeconds: 1290, distanceMeters: 5000 }));
  return backupWith([], records);
}

// The bottom bar slides its marker when a screen opens; axe must not sample a colour mid-slide, so these tests run with reduced motion (which the app honours).
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

async function checks(page: import("@playwright/test").Page): Promise<void> {
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
}

test("adds the race, sees countdown, forecast with range, pace table and plan; survives reload and offline", async ({ page, context }) => {
  const errors = watchErrors(page);
  await importBackup(page, raceBackup(true));
  await page.goto("/training/race");
  await expect(page.getByRole("heading", { level: 1, name: "Preparazione gara" })).toBeVisible();
  await expect(page.getByText("Nessuna gara in programma")).toBeVisible();
  await shot(page, "race-empty");
  await checks(page);

  await page.getByRole("link", { name: "Aggiungi gara" }).click();
  await page.getByRole("textbox", { name: "Nome" }).fill("StraMilano Sotto Zero");
  await page.getByLabel("Data").fill(dayAt(21));
  await shot(page, "race-form");
  await checks(page);
  await page.getByRole("button", { name: "Salva" }).click();

  await expect(page.getByRole("heading", { name: "StraMilano Sotto Zero" })).toBeVisible();
  await expect(page.getByText("21 giorni")).toBeVisible();
  await expect(page.getByText("3 settimane intere")).toBeVisible();
  await expect(page.getByText("45:08", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/Tra 44:50 e 45:27/)).toBeVisible();
  await expect(page.getByText("Stimato")).toBeVisible();
  await expect(page.getByText("Allenamenti da oggi alla gara: 2, di cui 1 di corsa")).toBeVisible();
  await expect(page.getByText("Tempo previsto: almeno 50 min")).toBeVisible();
  const table = page.getByRole("list", { name: "Passi e frazioni" });
  await expect(table.getByRole("listitem")).toHaveCount(10);
  // Even pace: the mean pace is said once, the rows give the running total.
  await expect(page.getByText("4:31 /km")).toHaveCount(1);
  await expect(table.getByText("45:08")).toHaveCount(1);
  await shot(page, "race-forecast");
  await checks(page);

  // A target time replaces the forecast for the pace: 45:00 is 4:30 /km, a negative split 4:35 then 4:25.
  await page.getByRole("link", { name: "Modifica" }).click();
  await page.getByRole("textbox", { name: /Tempo obiettivo/ }).fill("45:00");
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByText("4:30 /km")).toHaveCount(1);
  await expect(table.getByText("45:00")).toHaveCount(1);
  await page.getByRole("radio", { name: "Negative split" }).click();
  await expect(page).toHaveURL(/pace=negative/);
  await expect(table.getByText("4:35 /km")).toHaveCount(5);
  await expect(table.getByText("4:25 /km")).toHaveCount(5);
  await shot(page, "race-negative");
  await checks(page);

  // The same after a reload, and offline from the installed app.
  await page.reload();
  await expect(table.getByText("4:25 /km")).toHaveCount(5);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/training/race");
  await expect(page.getByText("21 giorni")).toBeVisible();
  await context.setOffline(false);

  // Delete with undo.
  await page.getByRole("button", { name: "Elimina la gara StraMilano Sotto Zero" }).click();
  await expect(page.getByText("Nessuna gara in programma")).toBeVisible();
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(page.getByRole("heading", { name: "StraMilano Sotto Zero" })).toBeVisible();
  expect(noise(errors)).toEqual([]);
});

test("without a recent effort there is no forecast number: it asks for a test", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, raceBackup(false));
  await page.goto("/training/race?sheet=add");
  await page.getByRole("textbox", { name: "Nome" }).fill("Gara senza dati");
  await page.getByLabel("Data").fill(dayAt(14));
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByText("Dati non sufficienti per una previsione")).toBeVisible();
  await expect(page.getByRole("link", { name: "Registra un tempo" })).toBeVisible();
  await expect(page.getByText(/Imposta un tempo obiettivo/)).toBeVisible();
  await shot(page, "race-no-data");
  // The fixed bottom bar is glass: axe reads its labels against whatever is behind it, so look at the page from the bottom, where plain text sits under the bar.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await checks(page);
  expect(noise(errors)).toEqual([]);
});

test("in English", async ({ page }) => {
  await importBackup(page, raceBackup(true));
  await page.evaluate(() => localStorage.setItem("sinew.locale", "en"));
  await page.goto("/training/race?sheet=add");
  await expect(page.getByRole("heading", { level: 1, name: "Race preparation" })).toBeVisible();
});

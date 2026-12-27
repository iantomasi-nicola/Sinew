import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { weekdayIndex } from "./support/clock";
import { dayAt, ids, kitchenBackup, record } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  The extra parts of the weekly report (lot 8), on the WEEK BEFORE the current one so the numbers hold on any weekday and day of the month: every
  day of that week is over. Days are offsets from today (support/clock.ts); the week shown is the one that contains day -7.
    training   planned run on Monday with nothing done that day -> «Pianificati e non fatti (1)»; one ride done on Tuesday
    wellbeing  rMSSD 40, 50, 80 ms on Monday to Wednesday -> geometric mean 54,3 ms; soreness 4 and 2 -> mean 3
    habits     the 4- and 12-week series as plain counts
*/

// Monday of the previous week, as an offset from today: the whole week is over, whatever today is.
const MON = -weekdayIndex() - 7;
const uuid = (n: number): string => `00000000-0000-4000-8000-${(0xf000 + n).toString(16).padStart(12, "0")}`;
const user = (value: number) => ({ value, source: "user" });
const rmssd = (value: number) => ({ value, source: "user", method: "rmssd" });

function weekBackup(): Buffer {
  return kitchenBackup({
    withPlan: false,
    withPrices: false,
    extra: [
      record("planned_workouts", uuid(1), { id: uuid(1), day: dayAt(MON), title: "Corsa facile", sport: "running", script: "", source: "local", sync: "local-only" }),
      record("activities", uuid(2), { id: uuid(2), source: "manual", sport: "cycling", day: dayAt(MON + 1), durationSeconds: 3600, distanceMeters: 25000 }),
      record("daily_wellness", uuid(3), { id: uuid(3), day: dayAt(MON), hrv: rmssd(40), doms: user(4) }),
      record("daily_wellness", uuid(4), { id: uuid(4), day: dayAt(MON + 1), hrv: rmssd(50), doms: user(2) }),
      record("daily_wellness", uuid(5), { id: uuid(5), day: dayAt(MON + 2), hrv: rmssd(80) }),
      record("meal_log", uuid(6), { id: uuid(6), day: dayAt(MON), slot: "lunch", ref: { kind: "food", foodId: ids.pasta, quantity: { amount: 100, unit: "g" } } }),
    ],
  });
}

const part = (page: Page, name: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name, exact: true }) }).last();

test("the report of a past week names the workouts not done, the wellbeing by method, the series, and downloads a CSV", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, weekBackup());
  await page.goto(`/report?week=${dayAt(MON)}`);
  await expect(page.getByRole("heading", { level: 1, name: "Report settimanale" })).toBeVisible();

  const training = part(page, "Allenamento");
  await expect(training).toContainText("Sedute fatte");
  await training.getByText(/Pianificati e non fatti \(1\)/).click();
  await expect(training).toContainText("Corsa facile");

  const body = part(page, "Corpo");
  await body.getByText("Altro benessere").click();
  await expect(body).toContainText("HRV (rMSSD), media geometrica");
  await expect(body).toContainText("54,3 ms");
  await expect(body).toContainText("Dolori muscolari (0–10), media");

  const habits = part(page, "Abitudini");
  await habits.getByText("Ultime 4 e 12 settimane").click();
  await expect(habits).toContainText("Ultime 4 settimane");
  await expect(habits).toContainText("su 28");

  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "report-week-extras");

  await page.getByRole("link", { name: "Condividi" }).click();
  const sheet = page.getByRole("dialog", { name: "Riepilogo da condividere" });
  const download = page.waitForEvent("download");
  await sheet.getByRole("button", { name: "Scarica CSV" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^sinew-report-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(errors).toEqual([]);
});

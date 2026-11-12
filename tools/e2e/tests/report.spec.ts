import { expect, test, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { dayAt, ids, kitchenBackup, record } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  The weekly report in a real browser, on a synthetic day worked out by hand. Every record is dated today, so the numbers
  hold on any weekday (today is always in the current week). All foods have 100 kcal, 5 g protein, 10 g carbs, 3 g fat per 100.
    eaten      200 g pasta + 100 ml milk = 300 kcal, 15 g protein, 30 g carbs, 9 g fat -> 300 kcal on the only logged day
    limits     energy at most 2500, protein at least 120
    weight     one weigh-in, 80 kg -> mean 80 kg
    training   one run, 3600 s, 10 000 m -> 1 h 0 min, 10 km
    spending   pasta bought for 4,50 euro, sauce bought without a price -> 4,50 euro and one missing price
*/

const uuid = (n: number): string => `00000000-0000-4000-8000-${(0xe000 + n).toString(16).padStart(12, "0")}`;

function reportBackup(): Buffer {
  const today = dayAt(0);
  return kitchenBackup({
    withPlan: false,
    withPrices: false,
    extra: [
      record("meal_log", uuid(1), { id: uuid(1), day: today, slot: "lunch", ref: { kind: "food", foodId: ids.pasta, quantity: { amount: 200, unit: "g" } } }),
      record("meal_log", uuid(2), { id: uuid(2), day: today, slot: "snack", ref: { kind: "food", foodId: ids.milk, quantity: { amount: 100, unit: "ml" } } }),
      record("nutrition_targets", "5e1f0000-0000-4000-8000-000000000002", { kcal: { max: 2500 }, protein: { min: 120 } }),
      record("weigh_ins", uuid(3), { id: uuid(3), day: today, weightKg: 80, source: "manual" }),
      record("activities", uuid(4), { id: uuid(4), source: "manual", sport: "running", day: today, durationSeconds: 3600, distanceMeters: 10000 }),
      record("stock_movements", uuid(5), { id: uuid(5), foodId: ids.pasta, day: today, kind: "purchase", quantity: { amount: 500, unit: "g" }, paid: { minor: 450, currency: "EUR" } }),
      record("stock_movements", uuid(6), { id: uuid(6), foodId: ids.sauce, day: today, kind: "purchase", quantity: { amount: 400, unit: "g" } }),
    ],
  });
}

const part = (page: Page, name: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name, exact: true }) }).last();

test("the weekly report shows the real numbers with unknown kept unknown, shares a summary, survives a reload and works offline", async ({ page, context }) => {
  const errors = watchErrors(page);
  await importBackup(page, reportBackup());
  await page.goto("/report");
  await expect(page.getByRole("heading", { level: 1, name: "Report della settimana" })).toBeVisible();

  const nutrition = part(page, "Nutrizione");
  await expect(nutrition).toContainText("300");
  await expect(nutrition).toContainText("Limite: al massimo 2500 kcal");
  await expect(nutrition).toContainText("noto il 100 %");
  await expect(nutrition).toContainText("15 g/giorno");
  await expect(nutrition).toContainText("limite min 120 g");
  await expect(nutrition).toContainText("Voci fuori piano");

  const training = part(page, "Allenamento");
  await expect(training).toContainText("Sedute fatte");
  await expect(training).toContainText("1 h 0 min");
  await expect(training).toContainText("10 km");
  await expect(training).toContainText("n.d.");

  const body = part(page, "Corpo");
  await expect(body).toContainText("80");
  await expect(body).toContainText("calcolato");

  const spending = part(page, "Spesa");
  await expect(spending).toContainText(/4,50\s*€/);
  await expect(spending).toContainText("Prezzi mancanti: 1");

  const habits = part(page, "Abitudini");
  await expect(habits.getByRole("img")).toHaveCount(3);

  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "report");

  // The previous week is empty here: an invitation, not zeros.
  await page.getByRole("button", { name: "Settimana precedente" }).click();
  await expect(page.getByText("Questa settimana è ancora vuota")).toBeVisible();
  await page.getByRole("link", { name: "Questa settimana" }).click();
  await expect(part(page, "Nutrizione")).toContainText("300");

  // The summary as text, in a sheet that is a route.
  await page.getByRole("link", { name: "Condividi" }).click();
  const sheet = page.getByRole("dialog", { name: "Riepilogo da condividere" });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("Energia: 300 kcal/giorno");
  await expect(sheet).toContainText("Allenamento: sedute fatte 1");
  await expect(sheet).toContainText(/Spesa: 4,50\s*€ \(prezzi mancanti: 1\)/);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "report-share");
  await page.getByRole("button", { name: "Chiudi" }).click();
  await expect(sheet).toBeHidden();

  // Reload and offline: the same numbers from the local records.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await expect(part(page, "Nutrizione")).toContainText("300");
  await context.setOffline(true);
  await page.reload();
  await expect(part(page, "Spesa")).toContainText("Prezzi mancanti: 1");
  await context.setOffline(false);

  expect(errors).toEqual([]);
});

test("an empty week invites to record and a Corpo tab leads to the report", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/checkin");
  await page.getByRole("link", { name: "Report" }).first().click();
  await expect(page).toHaveURL(/\/report$/);
  await expect(page.getByText("Questa settimana è ancora vuota")).toBeVisible();
  await expect(page.getByRole("link", { name: "Vai al piano pasti" })).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  await shot(page, "report-empty");
  expect(errors).toEqual([]);
});

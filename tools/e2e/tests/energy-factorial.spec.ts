import { expect, test } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { dayAt, kitchenBackup, record } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  The factorial need in a real browser, on synthetic days worked out by hand (registry SCI-EN-06 factorial, SCI-EN-04/05/07).
  Profile: male, 30 y, 178 cm, weigh-in 72 kg today -> RMR 1881.963 kcal/d (SCI-EN-01 vector). No diary: TDEE = (RMR + NEAT + EAT) / 0.9.
    yesterday  15 000 steps; a 10 km run in 50 min (intervals.icu, watch kcal 700, shown beside, not added)
               EAT = 0.179 * 10000 * 72 / 210 = 613.714; its steps 50 * 180 = 9000 leave NEAT: 6000 steps = 60 min
               NEAT = 3 * 72 * 1 - 1881.963 / 1440 * 60 = 137.585; TDEE = 2925.847
    2 days ago 8000 steps; a strength session from the watch with no kcal: not counted, steps kept
               NEAT = 3 * 72 * 80/60 - 1881.963 / 1440 * 80 = 183.447; TDEE = 2294.899
    mean       2610 kcal/day; NEAT 161, exercise 307, digestion 261
*/

const uuid = (n: number): string => `00000000-0000-4000-8000-${(0xf340 + n).toString(16).padStart(12, "0")}`;

function factorialBackup(): Buffer {
  const today = dayAt(0);
  const born = today.replace(/^\d{4}/, String(Number(today.slice(0, 4)) - 30));
  return kitchenBackup({
    withPlan: false,
    withPrices: false,
    extra: [
      record("profile", "5e1f0000-0000-4000-8000-000000000001", { sex: "male", birthDate: born.endsWith("-02-29") ? born.replace("-29", "-28") : born, heightCm: 178 }),
      record("weigh_ins", uuid(1), { id: uuid(1), day: today, weightKg: 72, source: "manual" }),
      record("daily_steps", uuid(2), { id: uuid(2), day: dayAt(-1), steps: 15000, source: "intervals", provenance: "measured", scope: "whole-day" }),
      record("daily_steps", uuid(3), { id: uuid(3), day: dayAt(-2), steps: 8000, source: "intervals", provenance: "measured", scope: "whole-day" }),
      record("activities", uuid(4), { id: uuid(4), source: "intervals", sport: "running", day: dayAt(-1), startMinute: 420, durationSeconds: 3000, distanceMeters: 10000, energyKcal: 700 }),
      record("activities", uuid(5), { id: uuid(5), source: "watch", sport: "strength", day: dayAt(-2), startMinute: 1080, durationSeconds: 3600 }),
    ],
  });
}

const card = (page: import("@playwright/test").Page, name: string) => page.locator("section", { has: page.getByRole("heading", { level: 2, name, exact: true }) }).last();

test("energy: the factorial need from steps and sessions, with provenance, after a reload and offline", async ({ page, context }) => {
  const errors = watchErrors(page);
  await importBackup(page, factorialBackup());
  await page.goto("/energy");
  await expect(page.getByRole("heading", { level: 1, name: "Energia" })).toBeVisible();

  const resting = card(page, "A riposo (RMR)");
  await expect(resting).toContainText("1882 kcal/giorno");
  const factorial = card(page, "Fabbisogno fattoriale");
  await expect(factorial).toContainText("2610 kcal/giorno");
  await expect(factorial).toContainText("Derivato");
  await expect(factorial).toContainText("Media di 2 giorni su 7 con i passi: movimento quotidiano 161, esercizio 307, digestione 261 kcal/giorno");
  await expect(factorial).toContainText("Esercizio, corse stimate dalla distanza: 1; sessioni dalle kcal dell'orologio: 0");
  await expect(factorial).toContainText("Sessioni senza stima: 1");
  // The observed need still waits for its 14 days: the factorial one does not replace it.
  await expect(card(page, "Fabbisogno giornaliero osservato (TDEE)")).toContainText("Servono almeno 14 giorni di dati");

  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "energy-factorial");

  // "How it is calculated" lists the running model with its source, closed by default.
  await expect(page.locator("details", { hasText: "Come è calcolato" }).first()).not.toHaveAttribute("open", "");
  await page.getByText("Come è calcolato", { exact: true }).click();
  await expect(page.getByRole("heading", { level: 3, name: /SCI-EN-07/ })).toBeVisible();
  await expect(page.getByText(/PMID 3732253/)).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  await shot(page, "energy-factorial-how");

  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await expect(card(page, "Fabbisogno fattoriale")).toContainText("2610 kcal/giorno");
  await context.setOffline(true);
  await page.reload();
  await expect(card(page, "Fabbisogno fattoriale")).toContainText("2610 kcal/giorno");
  await context.setOffline(false);
  expect(errors).toEqual([]);
});

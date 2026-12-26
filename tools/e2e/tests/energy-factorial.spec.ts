import { expect, test } from "./support/test";
import { axeViolations } from "./support/axe";
import { dayAt, kitchenBackup, record } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  The factorial need in a real browser, on synthetic days worked out by hand (registry SCI-EN-06 factorial, SCI-EN-04/05/07,
  Compendium 2024 table of SCI-EN-04).
  Profile: male, 30 y, 178 cm, weigh-in 72 kg today -> RMR 1881.963 kcal/d (SCI-EN-01 vector). No diary: TDEE = (RMR + NEAT + EAT) / 0.9.
    yesterday  15 000 steps; a 10 km run in 50 min (intervals.icu, watch kcal 700, shown beside, not added)
               EAT = 0.179 * 10000 * 72 / 210 = 613.714; its steps 50 * 180 = 9000 leave NEAT: 6000 steps = 60 min
               NEAT = 3 * 72 * 1 - 1881.963 / 1440 * 60 = 137.585; TDEE = 2925.847
    2 days ago 8000 steps; a strength session from the watch with no kcal: Compendium 02054 (3.5 MET), 1 h, no steps removed
               EAT = 3.5 * 72 * 1 - 1881.963 / 24 = 173.585 (hardest strength code 02050, 6.0 MET: +180)
               a 25 km ride in 60 min, no kcal: 15.5 mph -> 01040 (10.0 MET), EAT = 10 * 72 - 1881.963 / 24 = 641.585
               NEAT = 3 * 72 * 80/60 - 1881.963 / 1440 * 80 = 183.447; TDEE = (1881.963 + 183.447 + 815.170) / 0.9 = 3200.644
               (before the table both sessions were "without an estimate": TDEE 2294.899, mean 2610)
    mean       3063 kcal/day; NEAT 161, exercise 714, digestion 306; effort range of the exercise 714-804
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
      record("activities", uuid(6), { id: uuid(6), source: "intervals", sport: "cycling", day: dayAt(-2), startMinute: 420, durationSeconds: 3600, distanceMeters: 25000 }),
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
  await expect(factorial).toContainText("3063 kcal/giorno");
  await expect(factorial).toContainText("Derivato");
  await expect(factorial).toContainText("Media dei giorni con i passi (2 su 7)");
  // The four components are tiles with one number each (rest, movement, exercise, digestion), not figures inside a sentence.
  const tile = (label: string) => factorial.locator("dl > div", { has: page.getByText(label, { exact: true }) }).first();
  // The rest is the figure of the «At rest» card above: the tile points to it instead of repeating the number.
  await expect(tile("Riposo")).toHaveText("RiposoCome «A riposo»");
  await expect(tile("Movimento")).toHaveText("Movimento161");
  await expect(tile("Esercizio")).toHaveText("Esercizio714");
  await expect(tile("Digestione")).toHaveText("Digestione306");
  // The source of each estimate (the Compendium names its codes), its caveat and the uncertainty of the unrecorded effort are in a closed section.
  await expect(factorial.locator("details")).not.toHaveAttribute("open", "");
  await expect(factorial).toContainText("Dalla distanza (corsa)");
  await expect(factorial).toContainText(/Dal Compendium 2024\s*2\s*(02054\s·\s3,5\sMET, 01040\s·\s10,0\sMET|01040\s·\s10,0\sMET, 02054\s·\s3,5\sMET)/);
  await expect(factorial).not.toContainText("kcal dell'orologio");
  await expect(factorial).toContainText("I MET del Compendium sono medie di popolazione: l'errore sul singolo è ampio e il recupero dopo l'esercizio non è incluso.");
  await expect(factorial).toContainText("Sforzo non registrato: con i codici più leggeri o più intensi della stessa attività l'esercizio medio andrebbe da 714 a 804 kcal/giorno.");
  await expect(factorial).not.toContainText("Sessioni senza stima");
  // The observed need still waits for its 14 days: the factorial one does not replace it.
  // (it is one line of the quiet «waiting» list now, not a card of its own).
  await expect(page.getByRole("link", { name: "Fabbisogno giornaliero osservato (TDEE)" })).toBeVisible();
  await expect(page.getByText(/Servono almeno 14 giorni di dati/)).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Fabbisogno giornaliero osservato (TDEE)" })).toHaveCount(0);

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
  await expect(card(page, "Fabbisogno fattoriale")).toContainText("3063 kcal/giorno");
  await context.setOffline(true);
  await page.reload();
  await expect(card(page, "Fabbisogno fattoriale")).toContainText("3063 kcal/giorno");
  await context.setOffline(false);
  expect(errors).toEqual([]);
});

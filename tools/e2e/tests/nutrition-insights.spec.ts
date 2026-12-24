import type { Json } from "@sinew/data";
import { axeViolations } from "./support/axe";
import { dayAt } from "./support/clock";
import { EXTRA, ignorable, uuid } from "./support/fill-limits-data";
import { ids, record } from "./support/kitchen-backup";
import { layoutProblems } from "./support/layout-checks";
import { importBackup, noSidewaysScroll, smallTargets, watchErrors } from "./support/page-checks";
import { expect, test, type Page } from "./support/test";
import { todayBackup } from "./support/today-backup";

/*
  The nutrition screens under /meals/ in a real browser, on synthetic data. On top of the kitchen week and the fill library:

    purchases today   1000 g pasta paid 2,40 euro, 1 l milk with no price  -> spent «2,40 €», at least, 1 purchase without a price
    log               yesterday 500 ml milk with 120 mg calcium per 100 ml -> 600 mg
    profile           male, born 1990; weight 80 kg yesterday

    E2E_SHOTS=/path/to/folder E2E_PORT=5220 pnpm --filter @sinew/e2e exec playwright test nutrition-insights --trace off
*/

const price = (n: number, foodId: string, minor: number): Json => record("food_prices", uuid(n), { id: uuid(n), foodId, money: { minor, currency: "EUR" }, per: { amount: 1, unit: "kg" }, source: "user", asOf: dayAt(-3), confirmed: true });

function backup(): Buffer {
  return todayBackup({
    extra: [
      ...EXTRA,
      price(300, uuid(200), 990),
      price(301, uuid(201), 250),
      price(302, uuid(202), 280),
      price(303, uuid(203), 900),
      price(304, uuid(205), 180),
      record("stock_movements", uuid(310), { id: uuid(310), foodId: ids.pasta, day: dayAt(0), kind: "purchase", quantity: { amount: 1000, unit: "g" }, paid: { minor: 240, currency: "EUR" } }),
      record("stock_movements", uuid(311), { id: uuid(311), foodId: ids.milk, day: dayAt(0), kind: "purchase", quantity: { amount: 1, unit: "l" } }),
      record("meal_log", uuid(320), { id: uuid(320), day: dayAt(-1), slot: "breakfast", ref: { kind: "food", foodId: ids.milk, quantity: { amount: 500, unit: "ml" } }, provenance: "logged" }),
      record("food_micros", uuid(330), { foodId: ids.milk, per100: { calcium: { value: 120, source: "label" }, vitaminD: { value: 0.05, source: "reference" } } }),
      record("profile", "5e1f0000-0000-4000-8000-000000000001", { sex: "male", birthDate: "1990-05-05", heightCm: 178 }),
      record("supplements", uuid(340), { id: uuid(340), name: "Creatina", dose: "5 g", times: ["23:58"], days: [], withFood: false, active: true, since: dayAt(-30) }),
    ],
  });
}

async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env["E2E_SHOTS"];
  if (dir === undefined) return;
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${dir}/${test.info().project.name}-${name}.png`, fullPage: true });
}

/** Every measure on one screen, then its picture, so a failing measure still names every other one. */
async function measure(page: Page, label: string): Promise<void> {
  await page.waitForTimeout(250);
  await shot(page, label);
  expect.soft(await axeViolations(page), `${label}: axe`).toEqual([]);
  expect.soft(await smallTargets(page, { allowInlineLinks: true }), `${label}: targets under 44 px`).toEqual([]);
  expect.soft(await noSidewaysScroll(page), `${label}: sideways scroll`).toBe(true);
  expect.soft(await layoutProblems(page), `${label}: layout`).toEqual([]);
}

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

test("spending and prices: what was paid, a budget that survives offline, observed prices", async ({ page, context }) => {
  const errors = watchErrors(page);
  const asked: string[] = [];
  await context.route("https://prices.openfoodfacts.org/**", (route) => {
    asked.push(route.request().url());
    return route.fulfill({ json: { items: [] }, headers: { "access-control-allow-origin": "*" } });
  });
  await importBackup(page, backup());
  await page.goto("/shopping");
  await page.getByRole("link", { name: "Spese, budget e prezzi" }).click();
  await expect(page).toHaveURL(/\/meals\/spending$/);
  await expect(heading(page, "Spese")).toBeVisible();
  await expect(page.getByText("2,40 €").first()).toBeVisible();
  await expect(page.getByText("almeno: 1 acquisto senza prezzo")).toBeVisible();
  await measure(page, "spending");

  await page.getByRole("link", { name: "Imposta un budget" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Importo in euro").fill("60");
  await measure(page, "spending-budget");
  await sheet.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByText(/57,60.€ su 60,00.€/)).toBeVisible();
  // Offline needs the service worker in charge of the page.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(/57,60.€ su 60,00.€/)).toBeVisible();
  await context.setOffline(false);
  await measure(page, "spending-with-budget");

  await page.goto("/meals/prices");
  await expect(heading(page, "Prezzi degli alimenti")).toBeVisible();
  await measure(page, "prices");
  await page.getByRole("link", { name: /Pasta di prova/ }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await measure(page, "prices-sheet");
  expect(asked, "nothing is asked to Open Prices without a tap").toEqual([]);
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

test("vitamins and minerals: the logged days against the reference, and the values of a food", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, backup());
  await page.goto("/more");
  await page.getByRole("link", { name: "Vitamine e minerali" }).click();
  await expect(heading(page, "Vitamine e minerali")).toBeVisible();
  await expect(page.getByText(/600/).first()).toBeVisible();
  await measure(page, "micros");
  await page.locator("summary", { hasText: "Dati insufficienti" }).click();
  await expect(page.getByText("Magnesio", { exact: true })).toBeVisible();
  await page.goto(`/meals/micros/${ids.milk}`);
  await expect(page.getByLabel(/^Calcio/)).toHaveValue("120");
  await measure(page, "micros-food");
  expect(errors).toEqual([]);
});

test("fuelling and supplement evidence: ranges for the session and the weight", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, backup());
  await page.goto("/meals/fueling");
  await expect(heading(page, "Prima e durante lo sforzo")).toBeVisible();
  await expect(page.getByLabel("Peso (kg)")).toHaveValue("80");
  await measure(page, "fueling");
  await page.goto("/meals/supplements");
  await expect(heading(page, "Integratori e prove")).toBeVisible();
  await measure(page, "evidence");
  expect(errors).toEqual([]);
});

test("reminders: off until turned on, the choice is kept, the calendar file carries them", async ({ page, context }) => {
  const errors = watchErrors(page);
  await context.grantPermissions(["notifications"]);
  await importBackup(page, backup());
  await page.goto("/meals/reminders");
  await expect(heading(page, "Promemoria")).toBeVisible();
  const supplements = page.getByRole("switch", { name: /^Integratori/ });
  await expect(supplements).not.toBeChecked();
  await supplements.click();
  await expect(supplements).toBeChecked();
  await page.reload();
  await expect(supplements).toBeChecked();
  await measure(page, "reminders");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Scarica il file .ics" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.ics$/);
  expect(errors).toEqual([]);
});

test("optimiser: proposals within the limits, nothing written until one is added, undo", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, backup());
  await page.goto(`/meals/optimize?day=${dayAt(1)}`);
  await expect(heading(page, "Ottimizza i pasti")).toBeVisible();
  await measure(page, "optimize-start");
  await page.getByRole("radio", { name: "Più economico" }).click();
  await page.getByRole("button", { name: "Cerca proposte" }).click();
  await expect(page.getByRole("heading", { name: "Proposta 1" })).toBeVisible();
  await expect(page).toHaveURL(/by=cost/);
  await measure(page, "optimize");
  // 2200 kcal is the most of the day: the day with the proposal never passes it.
  for (const text of await page.getByText(/^Totale del giorno/).allTextContents()) expect(Number((/([\d.]+) kcal/.exec(text)?.[1] ?? "NaN").replace(".", ""))).toBeLessThanOrEqual(2200);
  await page.getByRole("button", { name: "Aggiungi al piano la proposta 1" }).click();
  await expect(page.getByText(/^Aggiunti al piano: \d+$/)).toBeVisible();
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(page.getByText("Piano ripristinato")).toBeVisible();
  expect(errors).toEqual([]);
});

test("nutrition screens in every palette and in English", async ({ page }) => {
  test.skip(test.info().project.name !== "phone", "the palette does not depend on the width");
  await importBackup(page, backup());
  for (const palette of ["vivid", "minimal", "forest"]) {
    await page.evaluate((id) => localStorage.setItem("sinew.palette", id), palette);
    for (const screen of ["spending", "micros", "optimize"]) {
      await page.goto(`/meals/${screen}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForTimeout(250);
      await shot(page, `${palette}-${screen}`);
      expect.soft(await axeViolations(page), `palette ${palette}, ${screen}`).toEqual([]);
    }
  }
  await page.evaluate(() => localStorage.setItem("sinew.locale", "en"));
  for (const screen of ["spending", "prices", "micros", "fueling", "supplements", "reminders", "optimize"]) {
    await page.goto(`/meals/${screen}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForTimeout(250);
    await shot(page, `en-${screen}`);
    expect.soft(await layoutProblems(page), `en ${screen}`).toEqual([]);
    expect.soft(await noSidewaysScroll(page), `en ${screen}`).toBe(true);
  }
});

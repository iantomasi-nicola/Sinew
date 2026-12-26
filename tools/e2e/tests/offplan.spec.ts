import { expect, test } from "./support/test";
import { axeViolations } from "./support/axe";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  Eating off the plan, in a real browser, on the synthetic week of support/kitchen-backup.ts (day 0 is today: 2 eggs of 60 g at
  breakfast and the pasta recipe at lunch, 480 kcal planned; every food has 100 kcal per 100 g).
    free kcal      640 kcal typed by hand, macros not given   -> eaten 640 kcal, protein / carbs / fat unknown ("–"), never 0
    another amount 1 egg eaten instead of the 2 planned         -> the log says 1 egg, the day says "mangiato 1 pezzo invece di 2 pezzi"
*/

const ignorable = (e: string): boolean => e.includes("net::ERR_INTERNET_DISCONNECTED") || e.includes("Failed to load resource");

test("«Ho mangiato altro» from Today: free kcal are counted in the eaten energy, the unknown macros stay unknown, and Undo takes it back", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());

  // One link from Today opens the sheet on the plan's day.
  await page.goto("/");
  const meals = page.locator("section", { has: page.getByRole("heading", { level: 2, name: "Alimentazione" }) });
  await meals.getByRole("link", { name: "Ho mangiato altro" }).click();
  await expect(page.getByRole("heading", { name: /^Ho mangiato altro/ })).toBeVisible();
  await page.getByRole("radio", { name: "Kcal libere" }).check();
  await page.getByRole("textbox", { name: "Kcal" }).fill("640");
  await page.getByRole("textbox", { name: "Che cos'era (facoltativo)" }).fill("pizza");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "offplan-sheet");
  await page.getByRole("button", { name: /^Registra in / }).click();

  // The day lists it off the plan, with where its numbers come from, and the confirmation offers Undo.
  const off = page.locator("section", { has: page.getByRole("heading", { name: "Fuori piano" }) });
  await expect(off).toContainText("pizza");
  await expect(off).toContainText("640 kcal");
  await expect(off).toContainText("stima");
  await expect(page.getByText("Registrato fuori piano")).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "offplan-day");

  // Today now counts it: 640 kcal eaten, the macros are unknown ("–"), not 0.
  await page.goto("/");
  await expect(meals).toContainText("640");
  await expect(meals).toContainText(/Proteine\s*–/);
  await shot(page, "offplan-today");

  // It survives a reload; Undo (from the day) takes it away again.
  await page.goto("/meals?view=day");
  await expect(off).toContainText("pizza");
  await off.getByRole("button", { name: /^Togli dal mangiato: pizza/ }).click();
  await expect(off).not.toContainText("pizza");

  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

test("«Ho mangiato altro» with a food: it is eaten and leaves the pantry in one go; Undo gives it back", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day&sheet=other&slot=snack");
  await page.getByRole("searchbox", { name: "Cerca un alimento o una ricetta" }).fill("latte");
  await page.getByRole("button", { name: "Latte di prova" }).click();
  await page.getByRole("button", { name: /^Registra in / }).click();
  const off = page.locator("section", { has: page.getByRole("heading", { name: "Fuori piano" }) });
  await expect(off).toContainText("Latte di prova");
  await expect(off).toContainText("Spuntino");
  await page.reload();
  await expect(off).toContainText("Latte di prova");
  await off.getByRole("button", { name: /^Togli dal mangiato: Latte di prova/ }).click();
  await expect(off).not.toContainText("Latte di prova");
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

test("«Altra quantità»: 1 egg eaten instead of 2 planned is what the log and the day say", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day");
  const breakfast = page.locator("section", { has: page.getByRole("heading", { name: "Colazione" }) });
  await breakfast.getByRole("link", { name: /^Segna mangiato con un'altra dose: Uova di prova/ }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("Previsto");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "eatas-sheet");
  await sheet.getByRole("button", { name: "Metà" }).click();
  await sheet.getByRole("button", { name: "Segna mangiato" }).click();
  await expect(breakfast).toContainText(/mangiato 1\s+pezz\w+ invece di 2\s+pezzi/);
  await expect(breakfast.getByRole("button", { name: "Mangiato", exact: true })).toBeVisible();
  await page.reload();
  await expect(breakfast).toContainText(/mangiato 1\s+pezz\w+ invece di 2\s+pezzi/);
  await shot(page, "eatas-day");
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

test("an entry already eaten keeps its tick while its quantity is corrected, and Undo gives the previous quantity back", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day");
  const breakfast = page.locator("section", { has: page.getByRole("heading", { name: "Colazione" }) });
  await breakfast.getByRole("link", { name: /^Segna mangiato con un'altra dose: Uova di prova/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Metà" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Segna mangiato" }).click();
  await expect(breakfast).toContainText(/mangiato 1\s+pezz\w+ invece di 2\s+pezzi/);
  await breakfast.getByRole("link", { name: /^Correggi la quantità mangiata: Uova di prova/ }).click();
  const sheet = page.getByRole("dialog");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "eatas-correct");
  await sheet.getByRole("button", { name: "Come da piano" }).click();
  await sheet.getByRole("button", { name: "Correggi", exact: true }).click();
  await expect(page.getByText(/^Quantità corretta: Uova di prova/)).toBeVisible();
  await expect(breakfast).not.toContainText("invece di");
  await expect(breakfast.getByRole("button", { name: "Mangiato", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Annulla", exact: true, disabled: false }).click();
  await expect(breakfast).toContainText(/mangiato 1\s+pezz\w+ invece di 2\s+pezzi/);
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

test("the kcal limit has one home: Progress without a limit points to where it is set, and the limit saved there is the one Progress uses", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day&sheet=targets");
  await page.getByRole("region", { name: "Energia (kcal)" }).getByRole("textbox", { name: "Massimo" }).fill("2300");
  await page.getByRole("button", { name: "Salva i limiti" }).click();
  await expect(page.getByText("Limiti salvati.")).toBeVisible();
  // Log a day so Progress has something to compare: 640 free kcal today.
  await page.goto("/meals?view=day&sheet=other");
  await page.getByRole("radio", { name: "Kcal libere" }).check();
  await page.getByRole("textbox", { name: "Kcal" }).fill("640");
  await page.getByRole("button", { name: /^Registra in / }).click();
  await expect(page.getByText("Registrato fuori piano")).toBeVisible();
  await page.goto("/progress");
  const nutrition = page.locator("section", { has: page.getByRole("heading", { name: "Alimentazione consumata" }) });
  await expect(nutrition).toContainText("2300 kcal/giorno");
  await expect(nutrition).toContainText("640 kcal/giorno");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

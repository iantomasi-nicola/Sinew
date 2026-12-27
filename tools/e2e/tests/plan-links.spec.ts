import { expect, test } from "./support/test";
import { axeViolations } from "./support/axe";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  Links of the Meal Plan, in a real browser, on the synthetic week of support/kitchen-backup.ts (day 0 is today: 480 kcal planned).
    treat      800 kcal planned for dinner, macros not given -> the day is 1.280 kcal, the treat is declared, macros stay unknown
    as recipe  Monday lunch (the pasta recipe) -> a new recipe whose ingredients are the foods of the meal
*/

const ignorable = (e: string): boolean => e.includes("net::ERR_INTERNET_DISCONNECTED") || e.includes("Failed to load resource");

test("«Sgarro a kcal» in the plan: counted in the day and in the limits, declared, kept after a reload, and eaten with one tap", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day&sheet=targets");
  await page.getByRole("region", { name: "Energia (kcal)" }).getByRole("textbox", { name: "Massimo" }).fill("1000");
  await page.getByRole("button", { name: "Salva i limiti" }).click();
  await expect(page.getByText("Limiti salvati.")).toBeVisible();

  await page.goto("/meals?view=day&sheet=add&slot=dinner");
  await page.getByRole("radio", { name: "Sgarro a kcal" }).check();
  await page.getByRole("button", { name: "800", exact: true }).click();
  await page.getByRole("textbox", { name: "Che cos'era (facoltativo)" }).fill("pizza");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "plan-treat-sheet");
  await page.getByRole("button", { name: /^Aggiungi a / }).click();

  const dinner = page.locator("section", { has: page.getByRole("heading", { name: "Cena" }) });
  await expect(dinner).toContainText("pizza");
  await expect(dinner).toContainText("800 kcal");
  const declared = page.getByTestId("treat-declared");
  await expect(declared).toContainText("800 kcal");
  // 480 + 800 = 1.280 against 1.000: over by 280, said with number and word (the gap is in the details of the day).
  await page.getByRole("radio", { name: "Dettagli" }).click();
  await expect(page.getByRole("main")).toContainText(/\+280\s*kcal/);
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "plan-treat-day");

  await page.reload();
  await expect(page.getByTestId("treat-declared")).toContainText("800 kcal");
  await dinner.getByRole("button", { name: "Segna mangiato" }).click();
  await expect(dinner.getByRole("button", { name: "Mangiato", exact: true })).toBeVisible();
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

test("«Salva questo pasto come ricetta»: the foods of the meal become the ingredients of a new recipe, saved only on request", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto("/meals?view=day");
  const lunch = page.locator("section", { has: page.getByRole("heading", { name: "Pranzo" }) });
  await lunch.getByRole("link", { name: "Pasta al sugo di prova", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  // Locking, saving as a recipe and removing live in one folded section of the entry's sheet.
  await page.getByText("Altre azioni", { exact: true }).click();
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "plan-recipe-sheet");
  await page.getByRole("button", { name: "Salva questo pasto come ricetta" }).click();

  await expect(page).toHaveURL(/\/recipes\/new$/);
  await expect(page.getByRole("textbox", { name: "Nome", exact: true })).toHaveValue("Pranzo");
  expect(await page.getByLabel("Quantità").count()).toBeGreaterThanOrEqual(2);
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "plan-recipe-editor");

  // The seed survives a reload (it is in the history state), and nothing is saved until the person saves.
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Nome", exact: true })).toHaveValue("Pranzo");
  expect(await page.getByLabel("Quantità").count()).toBeGreaterThanOrEqual(2);
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByText(/^Salvato «Pranzo»/)).toBeVisible();
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

import { expect, test } from "./support/test";
import { axeViolations } from "./support/axe";
import { EXTRA, ignorable, uuid } from "./support/fill-limits-data";
import { kitchenBackup, record } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  Favourite and excluded foods (SNW-3101, SNW-1011) and «ignore the pantry» (SNW-1012) in a real browser, on the library of
  support/fill-limits-data.ts. A mark is a toggle that is its own undo, so the specs set it and take it away again.
*/

test("a food marked as excluded is left out of the filling and can be allowed again; favourites are found with one tap", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup({ extra: EXTRA }));

  await page.goto("/meals?view=day&sheet=add");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("searchbox", { name: "Cerca un alimento o una ricetta" }).fill("Pollo");
  await dialog.getByRole("button", { name: "Pollo di prova" }).click();
  const favourite = dialog.getByRole("button", { name: "Preferito" });
  const exclude = dialog.getByRole("button", { name: "Escludi dal riempimento" });
  await favourite.click();
  await expect(favourite).toHaveAttribute("aria-pressed", "true");
  await shot(page, "marks-picker");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await smallTargets(page)).toEqual([]);

  // «Only favourites» keeps only the marked food.
  await dialog.getByRole("searchbox", { name: "Cerca un alimento o una ricetta" }).fill("");
  await dialog.getByRole("button", { name: "Solo preferiti" }).click();
  await expect(dialog.getByRole("group", { name: "Alimento" }).getByRole("button")).toHaveCount(1);

  // Excluding replaces the favourite (one thing cannot be both), after a reload too.
  await dialog.getByRole("button", { name: "Pollo di prova" }).click();
  await exclude.click();
  await expect(exclude).toHaveAttribute("aria-pressed", "true");
  await expect(favourite).toHaveAttribute("aria-pressed", "false");

  await page.goto("/meals?view=day&sheet=fill&from=limits");
  const fillDialog = page.getByRole("dialog");
  const left = fillDialog.getByRole("list", { name: "Esclusi dal riempimento" });
  await expect(left).toContainText("Pollo di prova");
  await expect(fillDialog.getByRole("list", { name: "Voci proposte" })).not.toContainText("Pollo di prova");
  expect(await axeViolations(page)).toEqual([]);
  await left.scrollIntoViewIfNeeded();
  await shot(page, "marks-fill");
  await fillDialog.getByRole("button", { name: "Riammetti" }).click();
  await expect(fillDialog.getByRole("list", { name: "Esclusi dal riempimento" })).toHaveCount(0);
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

test("a recipe with no role made of foods with two roles is a whole meal and the sheet says so (SNW-1010)", async ({ page }) => {
  const errors = watchErrors(page);
  const whole = record("recipes", uuid(230), { id: uuid(230), name: "Riso e zucchine di prova", servings: 2, ingredients: [{ foodId: uuid(201), quantity: { amount: 160, unit: "g" } }, { foodId: uuid(202), quantity: { amount: 200, unit: "g" } }] });
  await importBackup(page, kitchenBackup({ extra: [...EXTRA, whole] }));
  await page.goto("/meals?view=day&sheet=fill&from=limits");
  await expect(page.getByRole("dialog").getByText("Ricette «pasto intero»: Riso e zucchine di prova")).toBeVisible();
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

test("the pantry is preferred by default and the person can ignore it, and the choice stays after a reload", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup({ extra: EXTRA }));
  await page.goto("/meals?view=day&sheet=fill&from=limits");
  const dialog = page.getByRole("dialog");
  const prefer = dialog.getByRole("switch", { name: "Preferisci ciò che hai in dispensa" });
  await prefer.scrollIntoViewIfNeeded();
  await expect(prefer).toBeChecked();
  await prefer.click();
  await expect(prefer).not.toBeChecked();
  await expect(dialog.getByText("Dispensa ignorata")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("dialog").getByRole("switch", { name: "Preferisci ciò che hai in dispensa" })).not.toBeChecked();
  await shot(page, "marks-pantry");
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

test("a meal the person does not want filled stays empty, with the number of days in a row, kept after a reload (SNW-941)", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup({ extra: EXTRA }));
  await page.goto("/meals?view=week&sheet=fill&from=limits");
  const proposal = page.getByRole("dialog").getByRole("list", { name: "Voci proposte" });
  await expect(proposal).toContainText("Spuntino");

  await page.goto("/meals?view=week&sheet=shares&from=limits");
  const dialog = page.getByRole("dialog");
  const snack = dialog.getByRole("switch", { name: "Riempi Spuntino" });
  await snack.scrollIntoViewIfNeeded();
  await snack.click();
  await dialog.getByRole("textbox", { name: "Giorni di fila al massimo" }).fill("9");
  await dialog.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("da 1 a 7");
  await shot(page, "marks-meals");
  expect(await smallTargets(page)).toEqual([]);
  await dialog.getByRole("textbox", { name: "Giorni di fila al massimo" }).fill("2");
  await dialog.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page).toHaveURL(/sheet=fill/);

  await page.reload();
  await expect(page.getByRole("dialog").getByRole("list", { name: "Voci proposte" })).not.toContainText("Spuntino");
  await page.goto("/meals?view=week&sheet=shares&from=limits");
  await expect(page.getByRole("dialog").getByRole("switch", { name: "Riempi Spuntino" })).not.toBeChecked();
  await expect(page.getByRole("dialog").getByRole("textbox", { name: "Giorni di fila al massimo" })).toHaveValue("2");
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

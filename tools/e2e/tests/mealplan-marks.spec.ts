import { expect, test } from "./support/test";
import { axeViolations } from "./support/axe";
import { EXTRA, ignorable } from "./support/fill-limits-data";
import { kitchenBackup } from "./support/kitchen-backup";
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

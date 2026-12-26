import { expect, test } from "./support/test";
import { axeViolations } from "./support/axe";
import { dayAt } from "./support/clock";
import { EXTRA, ignorable, uuid } from "./support/fill-limits-data";
import { kitchenBackup, record } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  «The usual» off the plan (SNW-640): the sheet «Ho mangiato altro» offers what was logged off the plan in that meal and the favourite
  foods, one tap each. Synthetic data: a snack of 250 kcal logged twice and a favourite chicken.
*/
const free = (n: number, offset: number) =>
  record("meal_log", uuid(n), { id: uuid(n), day: dayAt(offset), slot: "snack", free: { kcal: 250, protein: null, carbs: null, fat: null, source: "estimated", label: "Il solito spuntino" } });

test("the usual of a meal and the favourites are logged with one tap, and the tap is undone from the snackbar", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup({ extra: [...EXTRA, free(500, -3), free(501, -5), record("food_marks", uuid(200), { kind: "food", mark: "favourite" })] }));
  await page.goto("/meals?view=day&sheet=other&slot=snack");
  const dialog = page.getByRole("dialog");
  const usual = dialog.getByRole("list", { name: "I soliti per Spuntino" });
  await expect(usual.getByRole("listitem")).toHaveCount(2);
  await expect(usual.getByRole("listitem").first()).toContainText("Il solito spuntino");
  await expect(usual.getByRole("listitem").first()).toContainText("250 kcal");
  await expect(usual.getByRole("listitem").first()).toContainText("2 volte");
  await expect(usual.getByRole("listitem").nth(1)).toContainText("Pollo di prova");
  await expect(usual.getByRole("listitem").nth(1)).toContainText("Preferito");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "usual");

  await usual.getByRole("listitem").first().getByRole("button", { name: "Registra" }).click();
  await expect(dialog).toHaveCount(0);
  const off = page.locator("section", { has: page.getByRole("heading", { name: "Fuori piano" }) });
  await expect(off).toContainText("Il solito spuntino");
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(off).not.toContainText("Il solito spuntino");
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

test("another meal has no usual of its own: the list is not shown", async ({ page }) => {
  await importBackup(page, kitchenBackup({ extra: [...EXTRA, free(500, -3)] }));
  await page.goto("/meals?view=day&sheet=other&slot=dinner");
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Ho mangiato altro" })).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("list", { name: /I soliti/ })).toHaveCount(0);
});

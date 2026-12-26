import { expect, test } from "./support/test";
import { axeViolations } from "./support/axe";
import { dayAt } from "./support/clock";
import { EXTRA, ignorable, roled, uuid } from "./support/fill-limits-data";
import { kitchenBackup, record } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  «Sostituisci con…» (SNW-1460) on the library of support/fill-limits-data.ts plus a turkey (same role and macros as the chicken)
  and a tofu (same role, other macros): 150 g of chicken planned at lunch today, the turkey in the pantry.
*/
const CHICKEN = uuid(200);
const TURKEY = uuid(210);
const extra = [
  ...EXTRA,
  roled(210, "Tacchino di prova", { kcal: 150, protein: 30, carbs: 0, fat: 2.5 }, "P"),
  roled(211, "Tofu di prova", { kcal: 144, protein: 15, carbs: 3, fat: 9 }, "P"),
  record("stock_movements", uuid(212), { id: uuid(212), foodId: TURKEY, day: dayAt(-1), kind: "correction-add", quantity: { amount: 500, unit: "g" } }),
  record("plan_items", uuid(213), { id: uuid(213), day: dayAt(0), slot: "dinner", ref: { kind: "food", foodId: CHICKEN, quantity: { amount: 150, unit: "g" } } }),
];

test("an entry is replaced by an equivalent food of the same role, the pantry first, and the replacement is undone from the snackbar", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup({ extra }));
  await page.goto(`/meals?view=day&sheet=item&item=${uuid(213)}`);
  await page.getByRole("dialog").getByRole("link", { name: "Sostituisci con…" }).click();
  const dialog = page.getByRole("dialog");
  const list = dialog.getByRole("list", { name: "Alternative" });
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list).toContainText("Tacchino di prova");
  await expect(list).toContainText("165 g");
  await expect(list).toContainText("in dispensa");
  await expect(list).not.toContainText("Tofu di prova");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "swap");

  await dialog.getByRole("button", { name: "Sostituisci", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("sostituito con Tacchino di prova", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "Tacchino di prova", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Annulla" }).first().click();
  await expect(page.getByRole("link", { name: "Pollo di prova", exact: true })).toBeVisible();
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

test("an entry with no equivalent says so", async ({ page }) => {
  await importBackup(page, kitchenBackup({ extra: [...EXTRA, record("plan_items", uuid(213), { id: uuid(213), day: dayAt(0), slot: "dinner", ref: { kind: "food", foodId: CHICKEN, quantity: { amount: 150, unit: "g" } } })] }));
  await page.goto(`/meals?view=day&sheet=swap&item=${uuid(213)}`);
  await expect(page.getByRole("dialog").getByText("Nessuna alternativa")).toBeVisible();
});

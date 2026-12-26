import { expect, test } from "./support/test";
import { axeViolations } from "./support/axe";
import { ids as foodIds, kitchenBackup, record } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";
import { uuid } from "./support/fill-limits-data";

/*
  The week view of the Meal Plan: recurring meals proposed for the whole week (SNW-4205). The rule repeats every day, so the specs
  do not depend on the weekday they run on; only the days from today on get a proposal.
*/
const DAILY = record("recurring_meals", uuid(700), { id: uuid(700), name: "Cena fissa", slot: "dinner", weekdays: [0, 1, 2, 3, 4, 5, 6], refs: [{ kind: "food", foodId: foodIds.pasta, quantity: { amount: 80, unit: "g" } }], paused: false, skipped: [] });

test("the recurring meals are proposed for the days of the week, all added in one tap and undone in one tap", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup({ extra: [DAILY] }));
  await page.goto("/meals?view=week");
  const list = page.getByRole("list", { name: "Ricorrenti della settimana" });
  const rows = list.getByRole("listitem");
  await expect(rows.first()).toBeVisible();
  const n = await rows.count();
  expect(n).toBeGreaterThan(0);
  await expect(rows.first()).toContainText("Cena fissa");
  await expect(rows.first()).toContainText("Cena");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "week-recurring");

  await page.getByRole("button", { name: /^Aggiungi (tutti \(\d+\)|al piano: Cena fissa)/ }).first().click();
  await expect(page.getByRole("list", { name: "Ricorrenti della settimana" })).toHaveCount(0);
  await page.getByRole("button", { name: "Annulla", exact: true }).first().click();
  await expect(page.getByRole("list", { name: "Ricorrenti della settimana" }).getByRole("listitem")).toHaveCount(n);
  expect(errors.filter((e) => e.includes("pageerror"))).toEqual([]);
});

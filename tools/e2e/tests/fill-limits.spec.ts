import { expect, test } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { EXTRA, ignorable, kcalOf } from "./support/fill-limits-data";
import { ids, kitchenBackup } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  «Riempi i buchi» towards the LIMITS of the day (SNW-601), in a real browser, on the synthetic week of support/kitchen-backup.ts
  and the library of support/fill-limits-data.ts. Today's empty meals (dinner, snack) are filled, never above 2200 kcal (the ranges
  of the foods keep the day lower: the sheet says how much, and why, in fill-followups.spec.ts).
*/

test("the food sheet sets the role in the plan and the portion range, kept after a reload", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup());
  await page.goto(`/foods/${ids.pasta}`);
  await expect(page.getByLabel("Ruolo nel piano")).toBeVisible();
  // The range belongs to a role: without one it is not shown (the editor stays as short as before).
  await expect(page.getByLabel("Porzione min")).toHaveCount(0);
  await page.getByLabel("Ruolo nel piano").selectOption({ label: "Carboidrati" });
  await expect(page.getByLabel("Porzione min")).toBeVisible();
  await page.getByLabel("Porzione min").fill("60");
  await page.getByLabel("Porzione max").fill("40");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("il minimo non sopra il massimo")).toBeVisible();
  await page.getByLabel("Porzione max").fill("120");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  await shot(page, "fill-limits-food");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText(/^Salvato/)).toBeVisible();

  await page.goto(`/foods/${ids.pasta}`);
  await expect(page.getByLabel("Ruolo nel piano")).toHaveValue("C");
  await expect(page.getByLabel("Porzione min")).toHaveValue("60");
  await expect(page.getByLabel("Porzione max")).toHaveValue("120");
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

test("«Verso i limiti del giorno»: a preview to choose from, never above the limit, one undo, kept after a reload and offline", async ({ page, context }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup({ extra: EXTRA }));
  await page.goto("/meals?view=day&sheet=fill");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("radio", { name: "Dalle abitudini" })).toBeChecked();
  await dialog.getByRole("radio", { name: "Verso i limiti del giorno" }).click({ force: true });
  await expect(page).toHaveURL(/from=limits/);
  await expect(dialog.getByRole("radio", { name: "Verso i limiti del giorno" })).toBeChecked();
  await expect(dialog.getByText(/nessun massimo viene superato/)).toBeVisible();

  const entries = dialog.getByRole("list", { name: "Voci proposte" }).getByRole("listitem");
  await expect(entries.first()).toBeVisible();
  const total = await entries.count();
  expect(total).toBeGreaterThan(0);
  // The foods with no role are never proposed, and the sheet says the range of the role was assumed.
  await expect(dialog.getByRole("list", { name: "Voci proposte" })).not.toContainText("Latte di prova");
  await expect(dialog.getByText(/uso l'intervallo prudente del ruolo/)).toBeVisible();
  const after = dialog.getByRole("list", { name: "Dopo" }).getByRole("listitem").first();
  await expect(after).toContainText(/su 2\.?200/);
  expect(kcalOf(await after.innerText())).toBeLessThanOrEqual(2200);

  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "fill-limits-sheet");

  // The source is a place: a reload lands on the same proposal.
  await page.reload();
  await expect(dialog.getByRole("radio", { name: "Verso i limiti del giorno" })).toBeChecked();
  await expect(entries).toHaveCount(total);

  // Leave one out: the count and the button follow.
  const kept = (await entries.nth(1).innerText()).split("\n")[0] ?? "";
  await entries.first().getByRole("switch").uncheck({ force: true });
  await expect(dialog.getByText(`${String(total - 1)} di ${String(total)}`)).toBeVisible();
  await dialog.getByRole("button", { name: `Aggiungi ${String(total - 1)}` }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(`Aggiunte ${String(total - 1)} voci al piano.`)).toBeVisible();
  const main = page.getByRole("main");
  await expect(main).toContainText(kept);
  await shot(page, "fill-limits-day");

  // One undo takes the whole filling back: the proposal is whole again.
  await page.getByRole("button", { name: /^Annulla: riempi i buchi/ }).first().click();
  await expect(main).not.toContainText(kept);
  await page.goto("/meals?view=day&sheet=fill&from=limits");
  await expect(entries).toHaveCount(total);
  await dialog.getByRole("button", { name: `Aggiungi ${String(total)}` }).click();
  await expect(dialog).toBeHidden();
  await expect(main).toContainText(kept);

  // Filled once, there is nothing more to add (the filling is idempotent), after a reload and offline too.
  await page.goto("/meals?view=day&sheet=fill&from=limits");
  await expect(dialog.getByText(/Niente da aggiungere/)).toBeVisible();
  await dialog.getByRole("button", { name: "Chiudi" }).click();
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await page.getByRole("link", { name: "Riempi i buchi" }).click();
  await dialog.getByRole("radio", { name: "Verso i limiti del giorno" }).click({ force: true });
  await expect(dialog.getByText(/Niente da aggiungere/)).toBeVisible();
  await dialog.getByRole("button", { name: "Chiudi" }).click();
  await expect(main).toContainText(kept);
  await context.setOffline(false);
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

import type { Json } from "@sinew/data";
import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { EXTRA, ignorable, kcalOf, roled, uuid } from "./support/fill-limits-data";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  The follow-ups of «Riempi i buchi» towards the limits, in a real browser, on the library of support/fill-limits-data.ts:
  why the day stops under its limit and the gesture that gets closer (SNW-985), recipes as candidates (SNW-980), the shares of the
  meals the person chooses (SNW-981), and «another proposal» (SNW-982). The first spec of the library shows the day at 1410 of 2200 kcal.
*/

/** The text of every proposed entry, in order: two proposals are the same when these are. */
const proposedText = async (page: Page): Promise<string> => (await page.getByRole("dialog").getByRole("list", { name: "Voci proposte" }).innerText()).trim();
const sheetOf = (n: number): string => `/foods/${uuid(n)}`;
const RECIPE = uuid(20);
/** Opens the shares sheet from the row at the foot of the proposal. */
const openShares = async (page: Page): Promise<void> => {
  await page.getByRole("dialog").getByRole("link", { name: "Cambia le quote dei pasti" }).click();
};

test("the sheet says why the day stops under the limit, and the gesture it points to gets closer", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup({ extra: EXTRA }));
  await page.goto("/meals?view=day&sheet=fill&from=limits");
  const dialog = page.getByRole("dialog");
  const after = dialog.getByRole("list", { name: "Dopo" }).getByRole("listitem").first();
  await expect(after).toContainText(/su 2\.?200/);
  const before = kcalOf((await after.textContent()) ?? "");
  // The ranges of the foods keep the day well under its minimum: the sheet names the foods already at the top of their range.
  expect(before).toBeLessThan(1800);
  await expect(dialog.getByRole("heading", { name: "Perché non arrivo al limite" })).toBeVisible();
  const reason = dialog.getByRole("link", { name: "Pollo di prova è già alla porzione massima" });
  await expect(reason).toBeVisible();
  await expect(reason).toHaveAttribute("href", sheetOf(200));
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await reason.scrollIntoViewIfNeeded();
  await shot(page, "fill-limits-why");

  // The gesture: widen the maximum of the food in its own sheet; the day then gets closer to the limit.
  await reason.click();
  await expect(page).toHaveURL(new RegExp(`${sheetOf(200)}$`));
  await page.getByLabel("Porzione max").fill("400");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText(/^Salvato/)).toBeVisible();
  await page.goto("/meals?view=day&sheet=fill&from=limits");
  await expect(after).toContainText(/su 2\.?200/);
  const closer = kcalOf((await after.textContent()) ?? "");
  expect(closer).toBeGreaterThan(before);
  expect(closer).toBeLessThanOrEqual(2200);
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

test("a recipe with a role in the plan is proposed too, and the role is kept after a reload", async ({ page }) => {
  const errors = watchErrors(page);
  // No food has the protein role here: only the recipe can be the protein of a meal.
  await importBackup(page, kitchenBackup({ extra: EXTRA.slice(1) }));
  await page.goto(`/recipes/${RECIPE}`);
  await page.getByText("Tempo, procedimento e ruolo nel piano").click();
  await page.getByLabel("Ruolo nel piano").selectOption({ label: "Proteine" });
  await page.getByLabel("Porzioni min").fill("1");
  await page.getByLabel("Porzioni max").fill("2");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  await shot(page, "fill-limits-recipe");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page).toHaveURL(/\/recipes$/);

  await page.goto("/meals?view=week&sheet=fill&from=limits");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("list", { name: "Voci proposte" })).toContainText("Pasta al sugo di prova");
  // Servings, not grams, and never above a limit.
  await expect(dialog.getByRole("list", { name: "Voci proposte" })).toContainText(/porz/);
  for (const text of await dialog.getByRole("list", { name: "Dopo" }).getByRole("listitem").allTextContents()) expect(kcalOf(text)).toBeLessThanOrEqual(2200);

  await page.goto(`/recipes/${RECIPE}`);
  await page.getByText("Tempo, procedimento e ruolo nel piano").click();
  await expect(page.getByLabel("Ruolo nel piano")).toHaveValue("P");
  await expect(page.getByLabel("Porzioni max")).toHaveValue("2");
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

test("the shares of the meals can be chosen, are kept after a reload, and go back to the defaults", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup({ extra: EXTRA }));
  await page.goto("/meals?view=day&sheet=fill&from=limits");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/Quote dei pasti dalle kcal pianificate/)).toBeVisible();
  await openShares(page);
  await expect(page).toHaveURL(/sheet=shares/);
  await expect(dialog.getByRole("heading", { name: "Quote dei pasti" }).first()).toBeVisible();
  // Each meal shows the share it has now; an empty field keeps it.
  await expect(dialog.getByText(/^ora \d+ %$/).first()).toBeVisible();
  await dialog.getByLabel("Cena (%)").fill("60");
  await dialog.getByLabel("Spuntino (%)").fill("abc");
  await dialog.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(dialog.getByText(/Scrivi per ogni quota un numero da 1 a 100/)).toBeVisible();
  await dialog.getByLabel("Spuntino (%)").fill("5");
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "fill-limits-shares");
  await dialog.getByRole("button", { name: "Salva", exact: true }).click();
  // Back on the fill sheet, which says the shares are the person's.
  await expect(page).toHaveURL(/sheet=fill/);
  await expect(dialog.getByText(/Quote dei pasti scelte da te/)).toBeVisible();
  await page.reload();
  await expect(dialog.getByText(/Quote dei pasti scelte da te/)).toBeVisible();

  await openShares(page);
  await expect(dialog.getByLabel("Cena (%)")).toHaveValue("60");
  await expect(dialog.getByLabel("Spuntino (%)")).toHaveValue("5");
  await dialog.getByRole("button", { name: "Ripristina predefinite" }).click();
  // The sheets leave so that the «Annulla» of the snackbar is within reach; it gives the choice back.
  await expect(page.getByText("Quote dei pasti ripristinate.")).toBeVisible();
  await expect(page).not.toHaveURL(/sheet=/);
  await page.getByRole("button", { name: "Annulla", exact: true, disabled: false }).click();
  await expect(page.getByText("Quote dei pasti rimesse come prima.")).toBeVisible();
  await page.goto("/meals?view=day&sheet=fill&from=limits");
  await expect(dialog.getByText(/Quote dei pasti scelte da te/)).toBeVisible();
  await openShares(page);
  await dialog.getByRole("button", { name: "Ripristina predefinite" }).click();
  await expect(page.getByText("Quote dei pasti ripristinate.")).toBeVisible();
  await page.goto("/meals?view=day&sheet=fill&from=limits");
  await expect(dialog.getByText(/Quote dei pasti dalle kcal pianificate/)).toBeVisible();
  await page.reload();
  await expect(dialog.getByText(/Quote dei pasti dalle kcal pianificate/)).toBeVisible();
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

test("«Altra proposta» is another numbered proposal that can be undone, and the number is in the URL", async ({ page }) => {
  const errors = watchErrors(page);
  // More than one food for some roles, so that there is something to choose between.
  const more: readonly Json[] = [
    roled(210, "Tofu di prova", { kcal: 144, protein: 15, carbs: 3, fat: 9 }, "P"),
    roled(211, "Pasta integrale di prova", { kcal: 158, protein: 5.8, carbs: 31, fat: 0.9 }, "C"),
    roled(212, "Broccoli di prova", { kcal: 34, protein: 2.8, carbs: 7, fat: 0.4 }, "V"),
    roled(213, "Mela di prova", { kcal: 52, protein: 0.3, carbs: 14, fat: 0.2 }, "R"),
  ];
  await importBackup(page, kitchenBackup({ extra: [...EXTRA, ...more] }));
  await page.goto("/meals?view=week&sheet=fill&from=limits");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("list", { name: "Voci proposte" })).toBeVisible();
  const first = await proposedText(page);
  await expect(dialog.getByRole("link", { name: "Proposta precedente" })).toHaveCount(0);

  await dialog.getByRole("link", { name: "Altra proposta" }).click();
  await expect(page).toHaveURL(/seed=2/);
  await expect(dialog.getByText("Proposta 2")).toBeVisible();
  const second = await proposedText(page);
  // The number is a place: a reload lands on the same proposal.
  await page.reload();
  await expect(dialog.getByText("Proposta 2")).toBeVisible();
  expect(await proposedText(page)).toBe(second);
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, "fill-limits-another");

  // Going back is the first proposal again, exactly, and no proposal ever passes a limit.
  await dialog.getByRole("link", { name: "Proposta precedente" }).click();
  await expect(page).not.toHaveURL(/seed=/);
  await expect.poll(() => proposedText(page)).toBe(first);
  const seen = new Set<string>([first, second]);
  for (const seed of [3, 4, 5, 6]) {
    await page.goto(`/meals?view=week&sheet=fill&from=limits&seed=${String(seed)}`);
    await expect(dialog.getByRole("list", { name: "Voci proposte" })).toBeVisible();
    seen.add(await proposedText(page));
    for (const text of await dialog.getByRole("list", { name: "Dopo" }).getByRole("listitem").allTextContents()) expect(kcalOf(text)).toBeLessThanOrEqual(2200);
  }
  expect(seen.size).toBeGreaterThan(1);
  expect(errors.filter((e) => !ignorable(e))).toEqual([]);
});

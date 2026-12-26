import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { kitchenBackup } from "./support/kitchen-backup";

/*
  Lot 1 flows in a real browser, on the synthetic week of support/kitchen-backup.ts: the order of the aisles (one order for the list and the
  supermarket mode), the editing of an extra, the projection of the pantry to a chosen day, and the Delete key on a pantry row.
  Nothing here depends on the day it runs: the days come from the app's own «today», and the projection day is typed relative to it.
*/

async function importBackup(page: Page, file: Buffer): Promise<void> {
  await page.goto("/settings/restore");
  await page.locator('input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: file });
  await expect(page.getByText("Record nel file")).toBeVisible();
  await page.getByRole("button", { name: "Unisci", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Fatto" })).toBeVisible();
}

async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env["E2E_SHOTS"];
  if (dir === undefined) return;
  await page.screenshot({ path: `${dir}/${test.info().project.name}-${name}.png`, fullPage: true });
}

const noSidewaysScroll = (page: Page): Promise<boolean> => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

const sectionTitles = (page: Page): Promise<string[]> => page.getByRole("heading", { level: 2 }).allTextContents();

test("the aisles follow the order the person sets, in the supermarket mode and in the list", async ({ page }) => {
  await importBackup(page, kitchenBackup());
  await page.goto("/shopping/store");
  await expect(page.getByRole("button", { name: "Pasta di prova" })).toBeVisible();
  const before = await sectionTitles(page);
  expect(before.findIndex((h) => h.includes("Latticini e uova"))).toBeLessThan(before.findIndex((h) => h.includes("Scatolame e secco")));

  await page.getByRole("link", { name: "Ordina le corsie" }).click();
  await expect(page).toHaveURL(/sheet=aisles/);
  const sheet = page.getByRole("dialog", { name: "Ordine delle corsie" });
  for (let i = 0; i < 3; i += 1) await sheet.getByRole("button", { name: "Sposta su: Scatolame e secco" }).click();
  expect(await axeViolations(page)).toEqual([]);
  expect(await noSidewaysScroll(page)).toBe(true);
  await shot(page, "aisle-order");
  await sheet.getByRole("button", { name: "Fatto" }).click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  const after = await sectionTitles(page);
  expect(after.findIndex((h) => h.includes("Scatolame e secco"))).toBeLessThan(after.findIndex((h) => h.includes("Latticini e uova")));

  // It is kept, and the list reads the same order after a reload.
  await page.goto("/shopping");
  await expect(page.getByRole("link", { name: "Pasta di prova" })).toBeVisible();
  const list = await sectionTitles(page);
  expect(list.findIndex((h) => h.includes("Scatolame e secco"))).toBeLessThan(list.findIndex((h) => h.includes("Latticini e uova")));
  await shot(page, "list-ordered");
});

test("an extra is edited from the list and its new price shows", async ({ page }) => {
  await importBackup(page, kitchenBackup());
  await page.goto("/shopping?sheet=add");
  await page.getByRole("radio", { name: "Prodotto non alimentare" }).click();
  const add = page.getByRole("dialog");
  await add.getByLabel(/Nome/).fill("Detersivo");
  await add.getByLabel(/Prezzo previsto/).fill("3");
  await add.getByRole("button", { name: "Aggiungi prodotto" }).click();
  await expect(page.getByRole("link", { name: "Detersivo" })).toBeVisible();

  await page.getByRole("link", { name: "Detersivo" }).click();
  await expect(page).toHaveURL(/sheet=extra/);
  const sheet = page.getByRole("dialog", { name: "Modifica prodotto" });
  await sheet.getByLabel(/Prezzo previsto/).fill("3,20");
  await sheet.getByLabel(/Ripeti ogni/).fill("14");
  expect(await axeViolations(page)).toEqual([]);
  await shot(page, "extra-edit");
  await sheet.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const row = page.getByRole("listitem").filter({ hasText: "Detersivo" });
  await expect(row).toContainText("3,20");
  await expect(row).toContainText("Ogni 14 giorni");
});

test("the pantry can be projected to a day and the Delete key finishes a food, with Annulla", async ({ page }) => {
  await importBackup(page, kitchenBackup());
  await page.goto("/pantry");
  const field = page.getByLabel("Proiezione al giorno");
  // The day to project to is in a closed section («Cosa avrò il…»): the search is what the page opens on.
  await expect(field).toBeHidden();
  await page.getByText("Cosa avrò il…", { exact: true }).click();
  await expect(field).toBeVisible();
  const target = await page.evaluate(() => {
    const d = new Date();
    d.setDate(d.getDate() + 20);
    return `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
  await field.fill(target);
  await expect(page.getByText(/prossimi 21 giorni/)).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);
  await shot(page, "pantry-projection");
  // SNW-8008: with the typed day still in the field, the first tap on «Torna a 7 giorni» is lost (already so before Q4, on the base 25f1a5a); the field is left first.
  await field.blur();
  await page.getByRole("button", { name: "Torna a 7 giorni" }).click();
  // Back to the usual week: the section closes by itself, and opened again it says 7 days.
  await expect(page.getByText(/prossimi 21 giorni/)).toBeHidden();
  await page.getByText("Cosa avrò il…", { exact: true }).click();
  await expect(page.getByText(/prossimi 7 giorni/)).toBeVisible();

  await page.getByRole("link", { name: "Latte di prova" }).focus();
  await page.keyboard.press("Delete");
  await expect(page.getByText("Latte di prova: finito, scorta a zero.")).toBeVisible();
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByText("Annullato")).toBeVisible();
});

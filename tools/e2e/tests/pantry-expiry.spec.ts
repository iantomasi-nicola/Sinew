import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { dayAt } from "./support/clock";
import { ids, kitchenBackup } from "./support/kitchen-backup";

/*
  Expiry and lots in the Pantry, in a real browser. The expiry days are typed relative to the suite's «today» (dayAt), so the test never
  depends on the day it runs: one purchase that expires tomorrow (shows «Scade domani»), then «Scarta» with «Annulla».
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

test("a purchase with a date shows up in «Scade presto» and can be discarded, then taken back", async ({ page }) => {
  await importBackup(page, kitchenBackup());
  await page.goto(`/pantry/${ids.pasta}?sheet=bought`);
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Quantità").fill("300");
  await sheet.getByLabel(/Scade il/).fill(dayAt(1));
  expect(await axeViolations(page)).toEqual([]);
  await shot(page, "expiry-sheet");
  await sheet.getByRole("button", { name: "Registra l'acquisto" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.goto("/pantry");
  await expect(page.getByRole("heading", { name: "Scade presto" })).toBeVisible();
  await expect(page.getByText("Scade domani").first()).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  expect(await noSidewaysScroll(page)).toBe(true);
  await shot(page, "expiry-list");

  await page.getByRole("button", { name: "Scarta Pasta di prova" }).click();
  await expect(page.getByText("Pasta di prova: scartato.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Scade presto" })).toHaveCount(0);

  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByRole("heading", { name: "Scade presto" })).toBeVisible();

  // The same after a reload: the lot is stored in the ledger, not in the screen.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Scade presto" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Usa nel piano: Pasta di prova" })).toHaveAttribute("href", "/meals");
});

import { expect, test, type Page } from "@playwright/test";
import { backupWith, note } from "./support/backup-file";
import { axeViolations } from "./support/axe";
import { layoutProblems } from "./support/layout-checks";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  V1.6, data trust: the change history (`/settings/history`) and the preview of an import, on synthetic data, on the three widths.
  Pictures only when E2E_SHOTS names a folder; the measures always run:

    E2E_SHOTS=/path/to/folder E2E_PORT=5371 pnpm --filter @sinew/e2e test history --trace off
*/

async function look(page: Page, name: string): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(200);
  const where = `${test.info().project.name} ${name}`;
  expect(await noSidewaysScroll(page), `${where} scroll`).toBe(true);
  expect(await smallTargets(page), `${where} targets`).toEqual([]);
  expect(await layoutProblems(page, { typeScale: false }), `${where} layout`).toEqual([]);
  expect(await axeViolations(page), `${where} axe`).toEqual([]);
  await shot(page, name);
}

test("a changed record keeps its old version, which comes back with one tap; the import preview says what it would do", async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await page.goto("/settings");
  await importBackup(page, backupWith([note(1, "prima versione"), note(2, "altro dato")]));

  // The second file carries a newer version of the first note: the preview says «1 replaces», the merge keeps the old one.
  await page.goto("/settings/restore");
  await page.locator('input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: backupWith([note(1, "seconda versione")], [], 30_000) });
  await expect(page.getByText("Sostituirebbero una versione più vecchia")).toBeVisible();
  await page.getByText("Collezioni nel file").click();
  await look(page, "restore-preview-v16");
  await page.getByRole("button", { name: "Unisci", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Fatto" })).toBeVisible();

  await page.goto("/settings/history");
  await expect(page.getByRole("link", { name: "seconda versione" })).toBeVisible();
  await look(page, "history-list");
  await page.getByRole("link", { name: "seconda versione" }).click();
  await expect(page).toHaveURL(/\/settings\/history\/sandbox\//);
  await expect(page.getByText("Versione del")).toBeVisible();
  await look(page, "history-detail");
  await page.getByRole("button", { name: "Ripristina" }).click();
  await expect(page.getByText(/Versione ripristinata/)).toBeVisible();
  await look(page, "history-restored");

  // Reload: the restored version and the history are both still there.
  await page.reload();
  await expect(page.getByText(/Campi diversi da ora|Uguale a quella in uso/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("the history is empty and says so on a fresh device", async ({ page }) => {
  await page.goto("/settings/history");
  await expect(page.getByText("Ancora nessuna modifica salvata")).toBeVisible();
  await look(page, "history-empty");
});

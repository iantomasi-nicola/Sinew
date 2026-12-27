import { expect, test, type Page } from "./support/test";
import { nowMs } from "./support/clock";
import { axeViolations } from "./support/axe";
import { layoutProblems } from "./support/layout-checks";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";
import { todayBackup } from "./support/today-backup";

/*
  Data safety seen by the person (SNW-2105, SNW-2112), in a real browser, on synthetic data:
    - the device runs out of space (IndexedDB refuses the write with QuotaExceededError): every screen says the change was NOT
      saved, offers backup / free space / retry, and the notice stays until a write goes through again;
    - the backup reminder: a quiet line on Today (never made, old with changes since, snooze), the age in Settings › Data.
  Pictures only when E2E_SHOTS names a folder; the measures always run.
*/
const PALETTES = (process.env["E2E_PALETTES"] ?? "forest,minimal,vivid").split(",");
const DAY = 86_400_000;

/** From now on every IndexedDB write fails like a browser whose quota is used up, until `window.__quota` is false again. */
async function simulateQuota(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __quota: boolean };
    w.__quota = true;
    for (const name of ["put", "add"] as const) {
      const original = IDBObjectStore.prototype[name];
      IDBObjectStore.prototype[name] = function (this: IDBObjectStore, ...args: Parameters<typeof original>) {
        if (w.__quota) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
        return original.apply(this, args);
      } as typeof original;
    }
  });
}

async function look(page: Page, name: string, palette: string): Promise<void> {
  await page.waitForTimeout(200);
  const where = `${test.info().project.name} ${palette} ${name}`;
  expect(await noSidewaysScroll(page), `${where} scroll`).toBe(true);
  expect(await smallTargets(page), `${where} targets`).toEqual([]);
  expect(await axeViolations(page), `${where} axe`).toEqual([]);
  expect(await layoutProblems(page, { typeScale: false }), `${where} layout`).toEqual([]);
  await shot(page, `${palette}-${name}`);
}

const notice = (page: Page) => page.locator("[role=alert]", { hasText: "questa modifica NON è stata salvata" });

test("a write refused for lack of space is told on screen, keeps the data safe, and the notice goes away once there is room", async ({ page }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  await page.goto("/checkin");
  await expect(page.getByLabel("Peso (kg)")).toBeVisible();
  await simulateQuota(page);
  await page.getByLabel("Peso (kg)").fill("79,5");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(notice(page)).toBeVisible();
  await expect(page.getByText("Pesata salvata.")).toHaveCount(0);

  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await page.reload();
    await simulateQuotaIfNeeded(page);
    await page.getByLabel("Peso (kg)").fill("79,5");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await expect(notice(page)).toBeVisible();
    // The notice sits on the content column: same left edge as the page title, inside the viewport.
    const box = await notice(page).boundingBox();
    const title = await page.getByRole("heading", { level: 1 }).first().boundingBox();
    expect(box !== null && title !== null && Math.abs(box.x - title.x) < 2, `${palette} notice aligned with the title`).toBe(true);
    await look(page, "space-full", palette);
  }

  // Backup works with the disk full: it only reads.
  const downloading = page.waitForEvent("download");
  await notice(page).getByRole("button", { name: "Esporta backup" }).click();
  expect((await downloading).suggestedFilename()).toMatch(/^sinew-backup-\d{4}-\d{2}-\d{2}\.json$/);
  await expect(page.getByText(/Backup scaricato/)).toBeVisible();

  // «Riprova» while still full keeps the notice and says so.
  await notice(page).getByRole("button", { name: "Riprova" }).click();
  await expect(page.getByText(/Lo spazio non basta ancora/)).toBeVisible();
  await expect(notice(page)).toBeVisible();

  // Space is back: «Riprova» removes the notice, and the same change now saves.
  await page.evaluate(() => ((window as unknown as { __quota: boolean }).__quota = false));
  await notice(page).getByRole("button", { name: "Riprova" }).click();
  await expect(notice(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Pesata salvata.")).toBeVisible();
  expect(errors.filter((e) => !/quota/i.test(e))).toEqual([]);
});

async function simulateQuotaIfNeeded(page: Page): Promise<void> {
  await expect(page.getByLabel("Peso (kg)")).toBeVisible();
  await simulateQuota(page);
}

test("the backup reminder on Today is quiet, one tap away, and goes away for good once the backup exists", async ({ page }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  await importBackup(page, todayBackup());
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await page.goto("/");
    await expect(page.getByText("Nessun backup fatto finora")).toBeVisible();
    await look(page, "backup-never", palette);
  }
  // Snoozed: gone, and still gone after a reload.
  await page.getByRole("button", { name: "Non ora" }).click();
  await expect(page.getByText("Nessun backup fatto finora")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByText("Nessun backup fatto finora")).toHaveCount(0);

  // An old backup: the age in days, then one tap.
  await page.evaluate((old) => localStorage.setItem("sinew.backup", JSON.stringify({ lastBackupAt: old, snoozedUntil: null })), nowMs() - 20 * DAY);
  await page.goto("/");
  await expect(page.getByText("Ultimo backup: 20 giorni fa")).toBeVisible();
  await look(page, "backup-stale", "forest");
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Esporta backup completo" }).click();
  expect((await downloading).suggestedFilename()).toMatch(/^sinew-backup-completo-\d{4}-\d{2}-\d{2}\.json\.gz$/);
  await expect(page.getByText("Backup completo scaricato.")).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByRole("button", { name: "Esporta backup completo" })).toHaveCount(0);

  // Settings › Data says how old the last backup is.
  await page.goto("/settings");
  await page.getByText("Dati", { exact: true }).first().click();
  await expect(page.getByText("Ultimo backup: oggi")).toBeVisible();
  await look(page, "settings-data", "forest");
  expect(errors).toEqual([]);
});

import { expect, test, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { legacyBackup } from "./support/legacy-backup";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  The whole migration flow on a SYNTHETIC backup with synthetic progress photos (a 1x1 picture; nothing of a real person):
  load, preview, confirm, import, report, reload, import again. Worked out by hand: 12 records (two are quick adds kept as free energy) + 4 photo entries: one is not an image (quarantined in the
  preview), one has a broken image (found out when the thumbnail is made), so 2 thumbnails and 1 failure with a reason.
*/

const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
// Another picture: two equal ones are kept once, under one name (ADR 0009).
const OTHER_PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNQOOAAAAIkASFmwmXkAAAAAElFTkSuQmCC";

function withPhotos(): Buffer {
  const backup = JSON.parse(legacyBackup().toString("utf8")) as Record<string, unknown>;
  // The exact format of the old Engine (read on its source): `photos` = { id: data URL } and `body.photos` = [{ id, date, pose, w }].
  backup["photos"] = { ph1: PIXEL, ph2: OTHER_PIXEL, ph3: "data:image/png;base64,@@@@", ph4: "not an image" };
  const body = (backup["body"] ?? {}) as Record<string, unknown>;
  backup["body"] = {
    ...body,
    photos: [
      { id: "ph1", date: "2026-10-01", pose: "front", w: 71.2 },
      { id: "ph2", date: "2026-10-01", pose: "side", w: 71.2 },
      { id: "ph3", date: "2026-10-08", pose: "back", w: null },
      { id: "ph4", date: "2026-10-09", pose: "front", w: null },
    ],
  };
  return Buffer.from(JSON.stringify(backup));
}

const choose = async (page: Page) => page.locator('input[type="file"]').setInputFiles({ name: "engine-backup-2026-10-05.json", mimeType: "application/json", buffer: withPhotos() });
const fact = (page: Page, label: string) => page.getByText(label, { exact: true }).locator("xpath=following-sibling::*[1]");

async function checkPage(page: Page, name: string): Promise<void> {
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, name);
}

const thumbnails = (page: Page): Promise<number> =>
  page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open("sinew-photos");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const count = open.result.transaction("blobs", "readonly").objectStore("blobs").count();
          count.onsuccess = () => resolve(count.result);
        };
      }),
  );

test("the full migration: photos become thumbnails, a bad image is explained, a second import changes nothing", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/import");
  await choose(page);
  await expect(page).toHaveURL(/\/import\/preview$/);
  await expect(page.getByText("Foto dei progressi", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Foto dei progressi non leggibile")).toBeVisible();
  await expect(page.getByText(/Cosa fare: Riesporta il backup/)).toBeVisible();
  await checkPage(page, "migration-1-preview");

  await page.getByRole("link", { name: "Continua" }).click();
  await expect(page.getByText(/Il tuo file di backup non viene mai modificato/)).toBeVisible();
  await expect(page.getByText(/Le foto dei progressi \(3\)/)).toBeVisible();
  await checkPage(page, "migration-2-confirm");

  await page.getByRole("button", { name: "Importa 12 record" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Importazione completata" })).toBeVisible();
  await expect(fact(page, "Miniature create")).toHaveText("2");
  await expect(fact(page, "Non riuscite (in quarantena)")).toHaveText("1");
  await expect(page.getByText("Per famiglia di dati")).toBeVisible();
  await checkPage(page, "migration-3-report");
  expect(await thumbnails(page)).toBe(2);

  // After a reload the thumbnails are still on the device; a second import of the same file makes none, and retries the failed one.
  await page.reload();
  expect(await thumbnails(page)).toBe(2);
  await page.goto("/import");
  await choose(page);
  await page.getByRole("link", { name: "Continua" }).click();
  await page.getByRole("button", { name: /^Importa \d+ record$/ }).click();
  await expect(fact(page, "Miniature create")).toHaveText("0");
  await expect(fact(page, "Già presenti").last()).toHaveText("2");
  await expect(fact(page, "Non riuscite (in quarantena)")).toHaveText("1");
  expect(await thumbnails(page)).toBe(2);
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});

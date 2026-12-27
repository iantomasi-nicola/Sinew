import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  Data safety in a real browser: the full backup (records plus photo thumbnails, ADR 0010) and a database on disk that is
  newer than the code (a rolled-back build). Synthetic data only; the thumbnail is a few bytes made here.
*/

async function checkPage(page: Page, name: string): Promise<void> {
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, name);
}

test("Settings: the full backup downloads a versioned file, and Restore previews and merges it without touching the network", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/settings");
  await page.getByText("Dati", { exact: true }).first().click();
  const full = page.getByRole("button", { name: "Backup completo (con foto)" });
  await expect(full).toBeVisible();
  await expect(page.getByText(/senza chiavi segrete né foto/)).toBeVisible();
  await checkPage(page, "storage-1-settings");

  const downloading = page.waitForEvent("download");
  await full.click();
  const file = await downloading;
  expect(file.suggestedFilename()).toMatch(/^sinew-backup-completo-\d{4}-\d{2}-\d{2}\.json\.gz$/);
  await expect(page.getByText(/File scaricato\. Foto incluse: 0/)).toBeVisible();
  const path = await file.path();
  const { readFileSync } = await import("node:fs");
  const { gunzipSync } = await import("node:zlib");
  const content = JSON.parse(gunzipSync(readFileSync(path)).toString("utf8")) as { format: string; version: number; images: unknown[]; manifest: string; archive: { format: string; checksum: string } };
  expect(content).toMatchObject({ format: "sinew-full-backup", version: 1, images: [], archive: { format: "sinew-backup" } });
  expect(content.manifest).toMatch(/^sha256:[0-9a-f]{64}$/);

  const outgoing: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" || (request.postData() ?? "") !== "") outgoing.push(`${request.method()} ${request.url()}`);
  });
  await page.goto("/settings/restore");
  await page.locator('input[type="file"]').setInputFiles({ name: "completo.json.gz", mimeType: "application/gzip", buffer: readFileSync(path) });
  await expect(page.getByText("Foto nel file", { exact: true })).toBeVisible();
  await expect(page.getByText(/una foto del file non sostituisce mai/)).toBeVisible();
  await checkPage(page, "storage-2-preview");
  await page.getByRole("button", { name: "Unisci", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Fatto" })).toBeVisible();
  await expect(page.getByText(/Foto aggiunte 0/)).toBeVisible();
  await checkPage(page, "storage-3-done");
  expect(outgoing).toEqual([]);

  // A full backup whose list of photos was altered is refused before anything is offered.
  const altered = gunzipSync(readFileSync(path)).toString("utf8").replace('"images":[]', '"images":[null]');
  await page.goto("/settings/restore");
  await page.locator('input[type="file"]').setInputFiles({ name: "alterato.json", mimeType: "application/json", buffer: Buffer.from(altered) });
  await expect(page.getByText(/modificato o danneggiato/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Unisci", exact: true })).toHaveCount(0);
  await checkPage(page, "storage-4-refused");
  expect(errors).toEqual([]);
});

test("a database written by a newer build is protected: this build does not open it, does not call the data unsaved, and says what to do", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  // Another build (or tab) asks for version 99 of the database: this tab lets go and reloads, and the reload meets a database it cannot read.
  // The request comes from a second tab on a plain file of the same origin, which does not reload itself.
  const other = await context.newPage();
  await other.goto("/manifest.webmanifest");
  await other.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("sinew", 99);
        request.onsuccess = () => {
          request.result.close();
          resolve();
        };
        request.onerror = () => reject(request.error);
      }),
  );
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("I tuoi dati sono di una versione più recente");
  await expect(alert).toContainText("al sicuro");
  await expect(page.getByText("Solo in memoria")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Ricarica" })).toBeVisible();
  await checkPage(page, "storage-5-newer");
});

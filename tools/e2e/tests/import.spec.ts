import { expect, test, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { FAKE_KEY, legacyBackup } from "./support/legacy-backup";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  The import from the old Engine in a real browser, on the synthetic file of support/legacy-backup.ts. Worked out by hand:
  2 foods + 1 recipe + 4 plan items (one a free treat) + 2 meal log + 1 opening stock + 1 weigh-in + 1 goal = 12 records; 3 rows go to the quarantine
  (half-portion recipe, weight without origin, profile and preferences).
*/

const choose = async (page: Page, buffer: Buffer = legacyBackup(), name = "engine-backup-2026-10-05.json") =>
  page.locator('input[type="file"]').setInputFiles({ name, mimeType: "application/json", buffer });

const fact = (page: Page, label: string) => page.getByText(label, { exact: true }).locator("xpath=following-sibling::*[1]");

async function checkPage(page: Page, name: string): Promise<void> {
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  await shot(page, name);
}

test("choose, preview, confirm, import, report; it persists, repeats without duplicates and never uses the network for the file", async ({ page, context }) => {
  const errors = watchErrors(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const outgoing: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET" || (request.postData() ?? "") !== "") outgoing.push(`${request.method()} ${request.url()}`);
  });

  await page.goto("/import");
  await expect(page.getByRole("heading", { level: 1, name: "Importa da Engine" })).toBeVisible();
  await expect(page.getByText(/non viene mai inviato in rete/)).toBeVisible();
  await checkPage(page, "import-1-choose");

  await choose(page);
  await expect(page).toHaveURL(/\/import\/preview$/);
  await expect(page.getByText("Record da importare", { exact: true })).toBeVisible();
  await expect(page.getByText("12 in totale")).toBeVisible();
  await expect(page.getByText("Ricetta con porzioni non intere")).toBeVisible();
  await expect(fact(page, "Nuovi")).toHaveText("12");
  await checkPage(page, "import-2-preview");

  await page.getByRole("link", { name: "Continua" }).click();
  await expect(page).toHaveURL(/\/import\/confirm$/);
  await expect(page.getByRole("heading", { name: "Vuoi importare?" })).toBeVisible();
  await checkPage(page, "import-3-confirm");

  await page.getByRole("button", { name: "Importa 12 record" }).click();
  await expect(page).toHaveURL(/\/import\/report$/);
  await expect(page.getByRole("status").filter({ hasText: "Importazione completata" })).toBeVisible();
  await expect(fact(page, "Nuovi")).toHaveText("12");
  await expect(fact(page, "Nuove righe in quarantena")).toHaveText("3");
  await checkPage(page, "import-4-report");

  // The report to share: counts and codes only.
  await page.getByRole("button", { name: "Copia il rapporto" }).click();
  await expect(page.getByText("Rapporto copiato.")).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Scarica il rapporto" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^sinew-import-report-\d{4}-\d{2}-\d{2}\.json$/);
  for (const text of [copied]) {
    const report = JSON.parse(text) as { kind: string; apply: { created: number; quarantined: number } };
    expect(report.kind).toBe("sinew-legacy-import-report");
    expect(report.apply).toMatchObject({ created: 12, quarantined: 3 });
    for (const leak of [FAKE_KEY, "Riso", "Pollo", "Pizza", "Taglio", "t-rice", "2026-10-01", "80.4"]) expect(text).not.toContain(leak);
  }

  // It is on the device after a reload.
  await page.goto("/foods");
  await expect(page.getByText("Riso di prova", { exact: true })).toBeVisible();
  await expect(page.getByText("Pollo di prova", { exact: true })).toBeVisible();

  // Importing the same file again changes nothing.
  await page.goto("/import");
  await choose(page);
  await expect(fact(page, "Già presenti")).toHaveText("12");
  await expect(fact(page, "Nuovi")).toHaveText("0");
  await page.getByRole("link", { name: "Continua" }).click();
  await page.getByRole("button", { name: /^Importa \d+ record$/ }).click();
  await expect(fact(page, "Nuovi")).toHaveText("0");
  await expect(fact(page, "Già presenti")).toHaveText("12");
  await expect(fact(page, "Nuove righe in quarantena")).toHaveText("0");

  // The file itself never left the device: the only requests were plain GETs of the app.
  expect(outgoing).toEqual([]);
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});

test("works offline once the app is installed", async ({ page, context }) => {
  await page.goto("/import");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/import");
  await choose(page);
  await expect(page.getByText("12 in totale")).toBeVisible();
  await page.getByRole("link", { name: "Continua" }).click();
  await page.getByRole("button", { name: "Importa 12 record" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Importazione completata" })).toBeVisible();
  await context.setOffline(false);
});

test("a bad file gives a readable message, writes nothing and never leaves a blank page", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/import");
  await choose(page, Buffer.from("not json {"), "broken.json");
  await expect(page.getByText(/Il file non è un JSON valido\./)).toBeVisible();
  await choose(page, Buffer.from(JSON.stringify({ hello: 1 })), "other.json");
  await expect(page.getByText(/Non sembra un backup di Engine\./)).toBeVisible();
  await expect(page).toHaveURL(/\/import$/);
  await checkPage(page, "import-error");
  await page.goto("/foods");
  await expect(page.getByText("Riso di prova")).toHaveCount(0);
  expect(errors.filter((e) => !e.includes("Failed to load resource"))).toEqual([]);
});

test("a step opened without the file goes back to the start", async ({ page }) => {
  await page.goto("/import/report");
  await expect(page).toHaveURL(/\/import$/);
  await expect(page.getByText("Per sicurezza il file non viene ricordato: scegli di nuovo il file.")).toBeVisible();
  await page.goto("/import/confirm");
  await expect(page).toHaveURL(/\/import$/);
});

import { expect, test, type Page } from "./support/test";
import { liveNowMs } from "./support/clock";
import { FakeCloud } from "../../../apps/web/src/test-support/fake-cloud";
import { backupWith, note } from "./support/backup-file";
import { addKey } from "./support/fake-capture";
import { ACCOUNT, installFakeSupabase } from "./support/fake-supabase";
import { legacyBackupWithSettings } from "./support/legacy-backup";
import { ATHLETE, fakeIcu, KEY } from "./support/fake-icu";
import { layoutProblems } from "./support/layout-checks";
import { noSidewaysScroll, smallTargets } from "./support/page-checks";

/*
  The Settings area seen by eye and measured (SNW-1202, SNW-1153): Account, the link-the-device screen, Restore, the import
  quarantine and the data section, on synthetic data, in three palettes. Pictures only when E2E_SHOTS names a folder; the
  measures always run:

    E2E_SHOTS=/path/to/folder E2E_PORT=5001 pnpm --filter @sinew/e2e test design-shots-settings
*/
const DIR = process.env["E2E_SHOTS"];
const PALETTES = (process.env["E2E_PALETTES"] ?? "forest,minimal,vivid").split(",");

async function look(page: Page, name: string, palette: string, measure = true): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(200);
  const where = `${test.info().project.name} ${palette} ${name}`;
  expect(await noSidewaysScroll(page), `${where} scroll`).toBe(true);
  expect(await smallTargets(page), `${where} targets`).toEqual([]);
  if (measure) expect(await layoutProblems(page, { typeScale: false }), `${where} layout`).toEqual([]);
  if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${test.info().project.name}-${palette}-${name}.png`, fullPage: true });
}

test("settings screens: account, link, restore, quarantine, data", async ({ page, context }) => {
  test.setTimeout(240_000);
  const cloud = new FakeCloud(liveNowMs);
  await installFakeSupabase(context, cloud);
  const choose = async (): Promise<void> => {
    await page.goto("/settings/restore");
    await page.locator('input[type="file"]').setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: backupWith([note(1, "uno"), note(2, "due")]) });
    await expect(page.getByText("Record nel file")).toBeVisible();
  };
  for (const palette of PALETTES) {
    await page.goto("/settings");
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await choose();
    await look(page, "restore-preview", palette);
  }
  await page.getByRole("button", { name: "Unisci", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Fatto" })).toBeVisible();
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await page.goto("/account");
    await look(page, "account-out", palette);
  }
  await page.getByLabel("E-mail").fill(ACCOUNT.email);
  await page.getByLabel("Password").fill(ACCOUNT.password);
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Collega questo dispositivo" })).toBeVisible();
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await page.goto("/account");
    await look(page, "account-in", palette);
  }
  await page.getByRole("button", { name: "Controlla i dati" }).click();
  await expect(page.getByText("Dati trovati")).toBeVisible();
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await page.reload();
    await look(page, "account-link", palette);
  }
  await page.getByRole("button", { name: "Unisci", exact: true }).click();
  await expect(page).toHaveURL("/account");
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await page.goto("/account");
    await look(page, "account-linked", palette);
    await page.goto("/settings");
    await look(page, "settings", palette);
    for (const summary of await page.locator("summary").all()) await summary.click();
    await look(page, "settings-open", palette, false);
  }
});

test("quarantine with conflicts and rows", async ({ page }) => {
  await page.goto("/meals?view=day&sheet=targets");
  await page.getByRole("region", { name: "Energia (kcal)" }).getByRole("textbox", { name: "Massimo" }).fill("2000");
  await page.getByRole("button", { name: "Salva i limiti" }).click();
  await expect(page.getByText("Limiti salvati.")).toBeVisible();
  await page.goto("/import");
  await page.locator('input[type="file"]').setInputFiles({ name: "engine.json", mimeType: "application/json", buffer: legacyBackupWithSettings() });
  await page.getByRole("link", { name: "Continua" }).click();
  await page.getByRole("button", { name: /^Importa \d+ record$/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Importazione completata" })).toBeVisible();
  for (const palette of PALETTES) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await page.goto("/settings/import/quarantine");
    await expect(page.getByRole("heading", { name: "Conflitti" })).toBeVisible();
    await look(page, "quarantine", palette);
    // Opened, rows differ by what they hold: the pictures show it, the measures were taken closed.
    for (const summary of await page.locator("summary").all()) await summary.click();
    await look(page, "quarantine-open", palette, false);
  }
});

test("settings opened: no filled button competes, the key links stand on the text edge, the storage value is one short word, import is a quiet row", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByText("Bilancia", { exact: true })).toBeVisible();
  await expect(page.getByText("Chiavi AI", { exact: true })).toBeVisible();
  for (const summary of await page.locator("summary").all()) await summary.click();
  const filled = await page.evaluate(() => {
    const alpha = (el: HTMLElement): number => {
      const parts = (/rgba?\(([^)]+)\)/.exec(getComputedStyle(el).backgroundColor)?.[1] ?? "0,0,0,0").split(/[ ,/]+/).filter((p) => p !== "");
      return parts.length >= 4 ? Number(parts[3]) : 1;
    };
    // A filled button is the one with the primary colour behind it: its fill is the most opaque of the page's buttons.
    return Array.from(document.querySelectorAll<HTMLElement>("main button, main a")).filter((el) => el.className.includes("filled") && alpha(el) > 0).map((el) => (el.textContent ?? "").trim());
  });
  expect(filled.length, `filled buttons: ${filled.join(", ")}`).toBeLessThanOrEqual(1);
  const link = page.getByRole("link", { name: "Ottieni una chiave Gemini", exact: true });
  const note = page.getByText("Nessuna chiave salvata.").first();
  const linkBox = await link.boundingBox();
  const noteBox = await note.boundingBox();
  // The words of the link (its box minus the 12 px padding of a text button) start where the text below starts.
  expect(Math.abs((linkBox?.x ?? 0) + 12 - (noteBox?.x ?? 99)), "key link on the text edge").toBeLessThanOrEqual(1);
  const row = page.getByText("Archiviazione", { exact: true }).locator("xpath=following-sibling::*[1]");
  expect((await row.textContent())?.length ?? 99, "storage value is a short word").toBeLessThanOrEqual(16);
  await expect(page.getByRole("link", { name: "Importa o ripristina un backup" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Importa o ripristina un backup" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Apri intervals.icu" })).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await smallTargets(page)).toEqual([]);
});

test("intervals.icu connection: «Scollega» and the key facts share the text edge of the panel", async ({ page }) => {
  await fakeIcu(page);
  await page.goto("/intervals/connect");
  await page.getByLabel("ID atleta").fill(ATHLETE);
  await page.getByLabel("Chiave API").fill(KEY);
  await page.getByRole("button", { name: "Salva e collega" }).click();
  await expect(page.getByText(/Ultimo aggiornamento/)).toBeVisible();
  await page.goto("/intervals/connect");
  const remove = page.getByRole("button", { name: "Scollega da questo dispositivo" });
  await expect(remove).toBeVisible();
  const note = await page.getByText(/^Collegato come/).boundingBox();
  const box = await remove.boundingBox();
  expect(Math.abs((box?.x ?? 0) + 12 - (note?.x ?? 99)), "«Scollega» words on the text edge").toBeLessThanOrEqual(1);
  expect(await layoutProblems(page, { typeScale: false })).toEqual([]);
});

test("the top bar fits every width after an update check: the result word never pushes the row out (SNW-1743)", async ({ page }) => {
  await page.goto("/settings");
  const check = page.getByRole("button", { name: /^(Controlla aggiornamenti|Sei aggiornato|Controllo non riuscito)$/ });
  await check.click();
  await expect(page.getByRole("status", { includeHidden: true }).filter({ hasText: /Sei aggiornato|Controllo non riuscito/ })).toBeAttached({ timeout: 30_000 });
  const problems = await page.evaluate(() => {
    const out: string[] = [];
    const width = document.documentElement.clientWidth;
    const header = document.querySelector("header");
    if (header === null) return ["no header"];
    if (header.scrollWidth > header.clientWidth) out.push("header scrolls sideways");
    for (const el of Array.from(header.querySelectorAll<HTMLElement>("a, button"))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0) continue;
      if (r.right > width || r.left < 0) out.push(`«${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim()}» leaves the viewport (${String(Math.round(r.right))} > ${String(width)})`);
      if (r.height < 44 && r.width < 44) out.push(`«${(el.getAttribute("aria-label") ?? "").trim()}» is under 44 px`);
    }
    return out;
  });
  expect(problems).toEqual([]);
});

test("the saved key's «Elimina» stays one word on one line at the text edge", async ({ page }) => {
  await addKey(page);
  const remove = page.getByRole("button", { name: "Elimina", exact: true }).first();
  await expect(remove).toBeVisible();
  const box = await remove.boundingBox();
  // One line of label: a button split into «Elimi / na» is two lines tall.
  expect(box?.height ?? 999, "one line").toBeLessThanOrEqual(48);
});

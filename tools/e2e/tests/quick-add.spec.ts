import { expect, test, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";

/*
  The quick «Add a food» buttons at the top of Foods, at 390, 820 and 1440 px. Synthetic data only; no network is used
  (the AI sheet is only opened, nothing is sent).
*/

const SHOTS = process.env["QUICK_ADD_SHOTS"];
const NAMES = ["Scansiona codice", "Scrivi il codice", "Foto con AI", "Descrivi con AI", "Open Food Facts", "Manuale"] as const;

async function tiles(page: Page) {
  const root = page.getByRole("region", { name: "Aggiungi alimento" });
  await expect(root).toBeVisible();
  return NAMES.map((name) => root.getByText(name, { exact: true }).locator("xpath=ancestor-or-self::*[self::a or self::button][1]"));
}

test("six quick buttons: 44 px high, two per row on a phone and one row on wider screens, no sideways scroll", async ({ page }, info) => {
  await page.goto("/foods");
  const all = await tiles(page);
  const boxes = [];
  for (const tile of all) {
    await expect(tile).toBeVisible();
    const box = await tile.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    boxes.push(box);
  }
  const tops = new Set(boxes.map((b) => Math.round(b?.y ?? 0)));
  if ((page.viewportSize()?.width ?? 0) < 600) expect(tops.size).toBe(3);
  else expect(tops.size).toBe(1);
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sideways).toBeLessThanOrEqual(0);
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/quick-${info.project.name}.png` });
});

test("every button leads to its own address", async ({ page }) => {
  for (const [name, url] of [
    ["Scansiona codice", "/foods/scan"],
    ["Foto con AI", "/foods/photo"],
    ["Open Food Facts", "/foods/off"],
    ["Manuale", "/foods/new"],
  ] as const) {
    await page.goto("/foods");
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(url);
  }
});

test("typing a code checks the digit and opens Open Food Facts; describing opens the editor with the AI sheet", async ({ page }, info) => {
  await page.goto("/foods");
  await page.getByRole("button", { name: "Scrivi il codice" }).click();
  await page.getByLabel("Codice a barre (EAN o UPC)").fill("8001234567890");
  await page.getByRole("button", { name: "Cerca", exact: true }).click();
  await expect(page.getByText(/L'ultima cifra non torna/)).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/quick-type-${info.project.name}.png` });
  await page.getByLabel("Codice a barre (EAN o UPC)").fill("8001234567897");
  await page.getByRole("button", { name: "Cerca", exact: true }).click();
  await expect(page).toHaveURL("/foods/off/8001234567897");

  await page.goto("/foods");
  await page.getByRole("button", { name: "Descrivi con AI" }).click();
  await page.getByLabel("Descrivi l'alimento").fill("yogurt greco 0% da 170 g");
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/quick-describe-${info.project.name}.png` });
  await page.getByRole("button", { name: "Compila con AI" }).click();
  await expect(page).toHaveURL("/foods/new#ai-fill");
  await expect(page.getByRole("dialog")).toBeVisible();
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/quick-sheet-${info.project.name}.png` });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL("/foods/new");
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("yogurt greco 0% da 170 g");
});

test("axe finds no violation on the Foods page with the quick buttons", async ({ page }) => {
  await page.goto("/foods");
  await page.waitForLoadState("networkidle");
  expect(await axeViolations(page)).toEqual([]);
});

import { expect, test, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";

/*
  The ways in to a new food, at 390, 820 and 1440 px: «Add a food» and the one-tap «Photo» on the list, and the strip at the
  top of the editor (Photo or gallery, type the code, describe with AI, fill in with AI). Synthetic data only; no network is
  used (the AI sheet is only opened, nothing is sent).
*/

const SHOTS = process.env["QUICK_ADD_SHOTS"];
const STRIP = ["Foto o galleria", "Scrivi il codice", "Descrivi con AI", "Compila con AI"] as const;

async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sideways).toBeLessThanOrEqual(0);
}

test("the list has only «Add a food» and a one-tap «Photo», 44 px high, no grid of buttons", async ({ page }, info) => {
  await page.goto("/foods");
  const add = page.getByRole("link", { name: "Aggiungi alimento" });
  const photo = page.getByRole("link", { name: "Foto", exact: true });
  for (const target of [add, photo]) {
    await expect(target).toBeVisible();
    expect((await target.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  for (const gone of ["Scansiona codice", "Foto con AI", "Manuale"]) await expect(page.getByRole("link", { name: gone })).toHaveCount(0);
  await expectNoSidewaysScroll(page);
  expect(await axeViolations(page)).toEqual([]);
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/list-${info.project.name}.png` });
  await photo.click();
  await expect(page).toHaveURL("/foods/photo");
  await page.goto("/foods");
  await add.click();
  await expect(page).toHaveURL("/foods/new");
});

test("the editor of a new food starts with one strip: Photo first, the other ways beside it, all 44 px high", async ({ page }, info) => {
  await page.goto("/foods/new");
  const strip = page.getByRole("region", { name: "Aggiungi alimento da" });
  await expect(strip).toBeVisible();
  const boxes = [];
  for (const name of STRIP) {
    const button = strip.getByRole("button", { name });
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box?.height ?? 0, name).toBeGreaterThanOrEqual(44);
    boxes.push(box);
  }
  // The strip comes before the first field, and Photo is the first of its buttons.
  const name = await page.getByLabel("Nome", { exact: true }).boundingBox();
  expect((boxes[0]?.y ?? 0) + (boxes[0]?.height ?? 0)).toBeLessThanOrEqual(name?.y ?? 0);
  for (const box of boxes.slice(1)) expect(box?.y ?? 0).toBeGreaterThanOrEqual(boxes[0]?.y ?? 0);
  await expectNoSidewaysScroll(page);
  expect(await axeViolations(page)).toEqual([]);
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/editor-${info.project.name}.png` });
  await strip.getByRole("button", { name: "Foto o galleria" }).click();
  await expect(page).toHaveURL("/foods/photo");
});

test("the editor of a stored food only offers what updates it", async ({ page }) => {
  await page.goto("/foods/new");
  await page.getByLabel("Nome", { exact: true }).fill("Riso finto");
  await page.getByLabel("Energia (kcal)").fill("350");
  await page.getByLabel("Proteine (g)").fill("7");
  await page.getByLabel("Carboidrati (g)").fill("78");
  await page.getByLabel("Grassi (g)", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Salvato «Riso finto»")).toBeVisible();
  await page.getByRole("link", { name: /Riso finto/ }).click();
  const strip = page.getByRole("region", { name: "Aggiorna da" });
  await expect(strip.getByRole("button", { name: "Foto o galleria" })).toBeVisible();
  await expect(strip.getByRole("button", { name: "Compila con AI" })).toBeVisible();
  await expect(strip.getByRole("button", { name: "Scrivi il codice" })).toHaveCount(0);
  await expect(strip.getByRole("button", { name: "Descrivi con AI" })).toHaveCount(0);
});

test("typing a code checks the digit and opens Open Food Facts; describing opens the AI sheet over the editor", async ({ page }, info) => {
  await page.goto("/foods/new");
  await page.getByRole("button", { name: "Scrivi il codice" }).click();
  await page.getByLabel("Codice a barre (EAN o UPC)").fill("8001234567890");
  await page.getByRole("button", { name: "Cerca", exact: true }).click();
  await expect(page.getByText(/L'ultima cifra non torna/)).toBeVisible();
  expect(await axeViolations(page)).toEqual([]);
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/editor-type-${info.project.name}.png` });
  await page.getByLabel("Codice a barre (EAN o UPC)").fill("8001234567897");
  await page.getByRole("button", { name: "Cerca", exact: true }).click();
  await expect(page).toHaveURL("/foods/off/8001234567897");

  await page.goto("/foods/new");
  await page.getByRole("button", { name: "Descrivi con AI" }).click();
  await page.getByLabel("Descrivi l'alimento").fill("yogurt greco 0% da 170 g");
  if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/editor-describe-${info.project.name}.png` });
  await page.getByLabel("Descrivi l'alimento").press("Enter");
  await expect(page).toHaveURL("/foods/new#ai-fill");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL("/foods/new");
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("yogurt greco 0% da 170 g");
});

test("the strip works with the keyboard alone", async ({ page }) => {
  await page.goto("/foods/new");
  await page.getByRole("button", { name: "Scrivi il codice" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Codice a barre (EAN o UPC)")).toBeFocused();
});

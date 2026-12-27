import { expect, test } from "./support/test";
import { fillOf, insidePanel, stickyHolds } from "./support/layout-checks";
import { importBackup } from "./support/page-checks";
import { todayBackup } from "./support/today-backup";

/*
  Measures of the third redesign pass (Food, what the second pass left): the limits are one table with one header (SNW-1141), the
  food editor groups its photo entries and keeps the sentence about deleting inside a panel (SNW-1142), a floating tray carries
  the save alone, «Templates» has its own glyph (SNW-1143), the Plan toolbar is one row on a tablet (SNW-1140), and the sheets
  open on the destination they already know.
*/
const PASTA = "00000000-0000-4000-8000-000000000001";

test("limits: «Minimo» and «Massimo» are written once, and the four nutrients take one short row each", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/meals?view=day&sheet=targets");
  const dialog = page.getByRole("dialog");
  // The labels of the fields stay for assistive technology but are not drawn: one visible «Minimo» and one «Massimo» (the header).
  const drawn = (word: string) => dialog.getByText(word, { exact: true }).evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().width > 4).length);
  await expect.poll(() => drawn("Minimo")).toBe(1);
  await expect.poll(() => drawn("Massimo")).toBe(1);
  const rows = await dialog.getByRole("region").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)));
  expect(rows).toHaveLength(4);
  for (const height of rows) expect(height, "a row of the table is one field tall").toBeLessThanOrEqual(56);
  // The fields keep their names for assistive technology.
  await expect(dialog.getByRole("region", { name: "Energia (kcal)" }).getByRole("textbox", { name: "Massimo" })).toBeVisible();
});

test("the plan toolbar is one row from a tablet width: view, dates and tools share a line", async ({ page }) => {
  await importBackup(page, todayBackup());
  const width = page.viewportSize()?.width ?? 0;
  // The day keeps its dates inside the diary card (the day, its arrows and its goal bars are one block); the week keeps them on the toolbar.
  await page.goto("/meals?view=week");
  const view = await page.getByRole("radiogroup", { name: "Vista", exact: true }).boundingBox();
  const fill = await page.getByRole("link", { name: "Riempi i buchi" }).boundingBox();
  const models = await page.getByRole("link", { name: "Modelli" }).boundingBox();
  const next = await page.getByRole("button", { name: "Successivo" }).boundingBox();
  if (width >= 640) {
    for (const [name, box] of [["fill", fill], ["models", models], ["dates", next]] as const) {
      expect(Math.abs((box?.y ?? 0) + (box?.height ?? 0) / 2 - ((view?.y ?? 0) + (view?.height ?? 0) / 2)), `${name} on the line of the view`).toBeLessThanOrEqual(12);
    }
  }
  expect(models?.width ?? 0, "«Modelli» is a 44 px target").toBeGreaterThanOrEqual(44);
  await page.goto("/meals?view=day");
  const dayView = await page.getByRole("radiogroup", { name: "Vista", exact: true }).boundingBox();
  const dayFill = await page.getByRole("link", { name: "Riempi i buchi" }).boundingBox();
  if (width >= 640) expect(Math.abs((dayFill?.y ?? 0) + (dayFill?.height ?? 0) / 2 - ((dayView?.y ?? 0) + (dayView?.height ?? 0) / 2)), "fill on the line of the view, in the day").toBeLessThanOrEqual(12);
});

test("the plan toolbar stays one row when Undo and Redo appear (SNW-1192): they are 44 px glyphs on the same line", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/meals?view=day");
  await page.getByRole("link", { name: "Aggiungi alimento a Cena" }).click();
  await page.getByRole("searchbox", { name: "Cerca un alimento o una ricetta" }).fill("latte");
  await page.getByRole("button", { name: "Latte di prova" }).click();
  await page.getByRole("button", { name: "Aggiungi a Cena" }).click();
  const undo = page.getByRole("button", { name: /^Annulla: aggiungi Latte di prova/ }).first();
  await expect(undo).toBeVisible();
  await undo.click();
  const redo = page.getByRole("button", { name: /^Ripeti: / }).first();
  await expect(redo).toBeVisible();
  const view = await page.getByRole("radiogroup", { name: "Vista", exact: true }).boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  const redoBox = await redo.boundingBox();
  expect(redoBox?.width ?? 0, "«Ripeti» is a 44 px target").toBeGreaterThanOrEqual(44);
  if (width >= 640) {
    const line = (view?.y ?? 0) + (view?.height ?? 0) / 2;
    expect(Math.abs((redoBox?.y ?? 0) + (redoBox?.height ?? 0) / 2 - line), "«Ripeti» on the line of the view").toBeLessThanOrEqual(12);
  }
});

test("camera refused: «Riprova» is inside the problem card and the floating tray keeps clear of the glass navigation", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
  });
  await page.goto("/foods/photo");
  const card = page.getByRole("status").filter({ hasText: "Permesso per la fotocamera negato" });
  await expect(card).toBeVisible();
  await expect(card.getByRole("button", { name: "Riprova" })).toBeVisible();
  if ((page.viewportSize()?.width ?? 0) < 600) {
    await page.getByLabel("Scrivi il codice").fill("8001234567890");
    const tray = await page.getByRole("button", { name: "Cerca il codice" }).boundingBox();
    const nav = await page.getByRole("navigation", { name: "Navigazione principale" }).boundingBox();
    expect((tray?.y ?? 0) + (tray?.height ?? 0), "the tray ends above the navigation").toBeLessThanOrEqual((nav?.y ?? 0) - 4);
  }
});

test("food editor: one quiet photo entry per place, the sentence about deleting lives in its own panel, the tray carries only Save", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto(`/foods/${PASTA}`);
  await expect(page.getByRole("button", { name: "Salva", exact: true })).toBeVisible();
  expect(await fillOf(page, "Foto dell'etichetta"), "label photo is a quiet action").toBe(0);
  expect(await fillOf(page, "Aggiungi foto"), "add photo is a quiet action").toBe(0);
  expect(await insidePanel(page, "L'eliminazione si può annullare")).toBe(true);
  expect(await stickyHolds(page, "Salva", "Elimina"), "the floating tray never holds the removal").toBe(false);
  await expect(page.getByRole("button", { name: "Elimina", exact: true })).toBeVisible();
});

test("recipe editor: the removal and the duplicate sit in their own panel, not in the floating tray", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/recipes");
  await page.getByRole("link", { name: /Pasta al sugo di prova/ }).first().click();
  await expect(page.getByRole("button", { name: "Salva", exact: true })).toBeVisible();
  expect(await stickyHolds(page, "Salva", "Elimina ricetta")).toBe(false);
  expect(await insidePanel(page, "L'eliminazione si può annullare")).toBe(true);
});

test("«Aggiungi al piano» opens on its destination: day and meal stay folded until asked for", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/meals?view=day&sheet=add&slot=dinner");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Cambia giorno o pasto")).toBeVisible();
  await expect(dialog.getByRole("radiogroup", { name: "Pasto" })).toBeHidden();
  await dialog.getByText("Cambia giorno o pasto").click();
  await expect(dialog.getByRole("radiogroup", { name: "Pasto" })).toBeVisible();
});

test("«Riempi i buchi» towards limits that are not set offers the one thing to do: set them", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/meals?view=day&sheet=fill&from=limits");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("link", { name: "Imposta i limiti" })).toHaveCount(1);
  expect(await dialog.getByRole("link", { name: "Imposta i limiti" }).evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
});

test("photo screen: one column as wide as the camera, never a button across a desktop", async ({ page }) => {
  await page.goto("/foods/photo");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const gallery = await page.getByRole("button", { name: "Dalla galleria" }).boundingBox();
  expect(gallery?.width ?? 0).toBeLessThanOrEqual(760);
});

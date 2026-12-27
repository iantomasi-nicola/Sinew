import { expect, test } from "./support/test";
import { listBarShape, quietGesture } from "./support/layout-checks";
import { importBackup } from "./support/page-checks";
import { todayBackup } from "./support/today-backup";

/*
  Measures of the second redesign pass (Food): the three searchable lists share one bar (SNW-1051), the Pantry has no panel of
  filters of its own on a desktop (SNW-1056), the Meal Plan toolbar is two rows on a phone (SNW-1050), and the secondary
  gestures are quiet rows (SNW-1121).
*/

test("Foods, Recipes and Pantry share one list bar: same field, same edges, the order at the list's right edge", async ({ page }) => {
  await importBackup(page, todayBackup());
  const shapes = [];
  const width = page.viewportSize()?.width ?? 0;
  for (const path of ["/foods", "/recipes", "/pantry"]) {
    await page.goto(path);
    await expect(page.getByRole("searchbox")).toBeVisible();
    shapes.push({ path, ...(await listBarShape(page)) });
  }
  const [first, ...others] = shapes;
  for (const other of others) {
    expect(other.left, `${other.path} field left`).toBe(first?.left);
    // From 90rem Foods and Recipes are a list beside the detail (a narrow column); the Pantry has no detail and keeps the full width.
    if (!(width >= 1440 && other.path === "/pantry")) expect(other.width, `${other.path} field width`).toBe(first?.width);
    expect(other.height, `${other.path} field height`).toBe(first?.height);
  }
  for (const shape of shapes) {
    expect(shape.sortRight, `${shape.path} has the order`).not.toBeNull();
    expect((shape.listRight ?? 0) - (shape.sortRight ?? 0), `${shape.path}: the order ends at the list's right edge`).toBeLessThanOrEqual(12);
  }
});

test("Pantry: the search, the filters and the order are one bar over the list, not a panel beside it", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/pantry");
  const search = await page.getByRole("searchbox").boundingBox();
  const filters = await page.getByRole("group", { name: "Mostra solo" }).boundingBox();
  const list = await page.locator("main ul").first().boundingBox();
  expect(filters?.y ?? 0).toBeGreaterThan((search?.y ?? 0) + (search?.height ?? 0) - 1);
  expect(list?.y ?? 0).toBeGreaterThan((filters?.y ?? 0) + (filters?.height ?? 0));
  expect(list?.x ?? -1).toBe(search?.x);
});

test("Meal Plan toolbar: two rows on a phone (view and tools, then the dates), the tools never wrap", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/meals?view=day");
  const view = await page.getByRole("radiogroup", { name: "Vista", exact: true }).boundingBox();
  const next = await page.getByRole("button", { name: "Successivo" }).boundingBox();
  const fill = await page.getByRole("link", { name: "Riempi i buchi" }).boundingBox();
  const models = await page.getByRole("link", { name: "Modelli" }).boundingBox();
  const width = page.viewportSize()?.width ?? 0;
  if (width < 640) {
    expect(Math.abs((models?.y ?? 0) - (fill?.y ?? 0)), "the two tools share a row").toBeLessThan(12);
    expect(next?.y ?? 0, "the dates are under the tools").toBeGreaterThan((view?.y ?? 0) + (view?.height ?? 0));
    expect(next?.y ?? 0, "…and the toolbar is two rows, not three").toBeLessThan((view?.y ?? 0) + (view?.height ?? 0) + 70);
  }
});

test("«Ho mangiato altro» is a quiet row with a chevron in the Plan, like in Oggi: regular weight, at the section's edge, 44 px", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/meals?view=day");
  await expect(page.getByRole("link", { name: "Ho mangiato altro" })).toBeVisible();
  const row = await quietGesture(page, "Ho mangiato altro");
  expect(row.weight).toBeLessThanOrEqual(500);
  expect(row.left).toBe(row.sectionLeft);
  expect(row.height).toBeGreaterThanOrEqual(44);
});

test("an empty day says so once, with no dashes standing for figures", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/meals?view=day&date=2099-01-01");
  await expect(page.getByText("Niente in programma")).toHaveCount(1);
  await expect(page.locator("main dl dd", { hasText: /^–/ })).toHaveCount(0);
});

test("Oggi › Peso: the mean is a labelled fact, not a dense line of figures", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/");
  const weight = page.locator("section", { has: page.getByRole("heading", { level: 2, name: "Peso", exact: true }) }).last();
  await expect(weight.locator("dt", { hasText: "Media 7 giorni" })).toBeVisible();
  await expect(weight.locator("dd", { hasText: "80,5 kg" })).toBeVisible();
});

test("Foods: the two actions of the header have a gap between them and sit on one line", async ({ page }) => {
  await importBackup(page, todayBackup());
  await page.goto("/foods");
  const camera = await page.getByRole("link", { name: "Scansiona un prodotto", exact: true }).boundingBox();
  const add = await page.getByRole("link", { name: "Aggiungi alimento" }).boundingBox();
  expect(camera, "photo action drawn").not.toBeNull();
  expect(add, "add action drawn").not.toBeNull();
  if (camera === null || add === null) return;
  expect(add.x - (camera.x + camera.width), "gap between the two actions").toBeGreaterThanOrEqual(8);
  expect(Math.abs(camera.y + camera.height / 2 - (add.y + add.height / 2)), "same centre line").toBeLessThanOrEqual(1);
});

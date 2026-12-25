import { expect, test, type BrowserContext, type Page } from "./support/test";
import type { Json } from "@sinew/data";
import { axeViolations } from "./support/axe";
import { dayAt, kitchenBackup, record } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  Carbohydrates without fibre: a US label from Open Food Facts (SNW-2901) and the foods saved from USDA before the correction (SNW-2904).
  Both services are answered by Playwright; no real key, no personal data. The records have the shape of the official USDA specification.
*/

const CORS = { "access-control-allow-origin": "*", "content-type": "application/json" };

async function checkScreen(page: Page, where: string): Promise<void> {
  expect(await axeViolations(page), `${where}: axe`).toEqual([]);
  expect(await noSidewaysScroll(page), `${where}: the page scrolls sideways`).toBe(true);
  expect(await smallTargets(page, { allowInlineLinks: true }), `${where}: targets under 44 px`).toEqual([]);
}

const US_CEREAL = {
  code: "8001234567897",
  product_name: "Cereali americani finti",
  brands: "Marca Finta",
  countries_tags: ["en:united-states"],
  nutriments: { "energy-kcal_100g": 368, proteins_100g: 13, "carbohydrates-total_100g": 73, fat_100g: 6, fiber_100g: 10, sugars_100g: 4, "saturated-fat_100g": 1, salt_100g: 1.2 },
};

test("a US label from Open Food Facts gives the carbohydrates without the fibre, and says so", async ({ page, context }) => {
  const errors = watchErrors(page);
  let asked = "";
  await context.route(/^https:\/\/world\.openfoodfacts\.org\//, async (route) => {
    asked = route.request().url();
    await route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ status: 1, code: US_CEREAL.code, product: US_CEREAL }) });
  });
  await page.goto(`/foods/off/${US_CEREAL.code}`);
  await expect(page.getByText("63 g", { exact: true })).toBeVisible();
  await expect(page.getByText("Carboidrati senza fibra: quelli totali dell'etichetta meno la fibra")).toBeVisible();
  expect(asked).toContain("countries_tags");
  await shot(page, "netcarbs-off");
  await checkScreen(page, "OFF preview");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText(/368\u00a0kcal · P\u00a013 · C\u00a063 · G\u00a06/)).toBeVisible();
  expect(errors).toEqual([]);
});

const id = (n: number): string => `00000000-0000-4000-8000-0000000009${String(n).padStart(2, "0")}`;
const OLD_DAY = "2026-11-05";
function usdaFood(n: number, name: string, fdcId: string, per100: Json): Json {
  return record("foods", id(n), {
    id: id(n), name, brand: null, basis: "g", per100, barcode: null, source: "reference", confirmed: false,
    reference: { provider: "usda-fdc", id: fdcId, name: `${name} (scheda)`, dataType: "SR Legacy", accessedAt: OLD_DAY },
  });
}
const row = (number: string, amount: number): object => ({ number, name: "x", amount, unitName: "G" });
const RECORDS = [
  { fdcId: 172420, dataType: "SR Legacy", description: "Lentils", foodNutrients: [row("205", 63.4), row("291", 10.7)] },
  { fdcId: 173756, dataType: "SR Legacy", description: "Chickpeas", foodNutrients: [row("205", 62.95), row("291", 12.2)] },
  { fdcId: 169705, dataType: "SR Legacy", description: "Oats", foodNutrients: [row("205", 66.27), row("291", 10.6)] },
];

async function fakeUsda(context: BrowserContext): Promise<{ readonly asked: string[]; status: number }> {
  const fake = { asked: [] as string[], status: 200 };
  await context.route(/^https:\/\/api\.nal\.usda\.gov\//, async (route) => {
    fake.asked.push(route.request().url());
    await route.fulfill({ status: fake.status, headers: CORS, body: JSON.stringify(fake.status === 200 ? RECORDS : { error: { code: "OVER_RATE_LIMIT" } }) });
  });
  return fake;
}

test("foods saved from USDA with the fibre inside: checked with one tap, written only when confirmed, undone", async ({ page, context }) => {
  const errors = watchErrors(page);
  const usda = await fakeUsda(context);
  await importBackup(page, kitchenBackup({
    extra: [
      usdaFood(1, "Lenticchie secche", "172420", { kcal: 352, protein: 24.6, carbs: 63.4, fat: 1.06, fibre: 10.7 }),
      usdaFood(2, "Ceci secchi", "173756", { kcal: 378, protein: 20.5, carbs: 62.95, fat: 6.04, fibre: 12.2 }),
      usdaFood(3, "Fiocchi d'avena", "169705", { kcal: 389, protein: 16.9, carbs: 60, fat: 6.9, fibre: 10.6 }),
      record("plan_items", id(50), { id: id(50), day: dayAt(0), slot: "dinner", ref: { kind: "food", foodId: id(1), quantity: { amount: 100, unit: "g" } } }),
    ],
  }));

  await page.goto("/foods");
  const proposal = page.getByRole("link", { name: "Controlla i carboidrati di 3 alimenti da controllare" });
  await expect(proposal).toBeVisible();
  await shot(page, "netcarbs-list");
  await checkScreen(page, "list");
  expect(usda.asked).toEqual([]);

  await proposal.click();
  await expect(page).toHaveURL(/\/foods\/usda$/);
  await expect(page.getByRole("checkbox")).toHaveCount(2);
  await expect(page.getByText("63,4 g")).toBeVisible();
  await expect(page.getByText("52,7 g")).toBeVisible();
  await expect(page.getByText("50,75 g")).toBeVisible();
  // One request for the three records, with the two nutrients only.
  expect(usda.asked).toHaveLength(1);
  expect(usda.asked[0]).toContain("fdcIds=169705,172420,173756&nutrients=205,291");
  await page.getByText("1 alimento resta com'è").click();
  await expect(page.getByText(/Fiocchi d'avena: valore diverso dalla scheda/)).toBeVisible();
  // The two blocks of the page share both edges, on every width.
  const kept = await page.locator("details", { hasText: "Fiocchi d'avena" }).boundingBox();
  const list = await page.getByRole("region", { name: "Carboidrati per 100 g" }).boundingBox();
  expect([kept?.x, kept?.width]).toEqual([list?.x, list?.width]);
  await shot(page, "netcarbs-reread");
  await checkScreen(page, "reread");

  await page.getByRole("button", { name: "Aggiorna", exact: true }).click();
  await expect(page.getByText("Carboidrati aggiornati in 2 alimenti")).toBeVisible();
  await expect(page.getByText(/352\u00a0kcal · P\u00a024,6 · C\u00a052,7 · G\u00a01,1/)).toBeVisible();
  await expect(proposal).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Controlla i carboidrati/ })).toHaveCount(0);
  await shot(page, "netcarbs-done");
  await checkScreen(page, "done");

  // The way back survives a reload, and brings the proposal back with the numbers.
  await page.reload();
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByText(/352\u00a0kcal · P\u00a024,6 · C\u00a063,4 · G\u00a01,1/)).toBeVisible();
  await expect(proposal).toBeVisible();
  expect(usda.asked).toHaveLength(1);
  expect(errors).toEqual([]);
});

test("when USDA does not answer, the page says why and nothing changes", async ({ page, context }) => {
  const usda = await fakeUsda(context);
  usda.status = 429;
  await importBackup(page, kitchenBackup({ withPlan: false, withPrices: false, extra: [usdaFood(1, "Lenticchie secche", "172420", { kcal: 352, protein: 24.6, carbs: 63.4, fat: 1.06, fibre: 10.7 })] }));
  await page.goto("/foods/usda");
  await expect(page.getByText(/Il limite della chiave condivisa di prova/)).toBeVisible();
  await shot(page, "netcarbs-failed");
  await checkScreen(page, "failed");
  usda.status = 200;
  await page.getByRole("button", { name: "Riprova" }).click();
  await expect(page.getByText("52,7 g")).toBeVisible();
});

test("foods saved from Open Food Facts with the fibre inside: the product is read again, shown before and after, written only when confirmed (SNW-6204)", async ({ page, context }) => {
  const errors = watchErrors(page);
  const asked: string[] = [];
  await context.route(/^https:\/\/world\.openfoodfacts\.org\//, async (route) => {
    asked.push(route.request().url());
    await route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ status: 1, code: US_CEREAL.code, product: { ...US_CEREAL, nutriments: { ...US_CEREAL.nutriments, carbohydrates_100g: 73 } } }) });
  });
  // Saved before the correction: the record keeps its old moment of writing, as a synced one does.
  const old = { ...(record("foods", id(70), { id: id(70), name: "Cereali americani finti", brand: "Marca Finta", basis: "g", per100: { kcal: 368, protein: 13, carbs: 73, fat: 6, fibre: 10 }, barcode: US_CEREAL.code, source: "open-food-facts", confirmed: true }) as Record<string, unknown>), hlc: "001790000000000:000000:e2e" };
  await importBackup(page, kitchenBackup({ withPlan: false, withPrices: false, extra: [old] }));
  await page.goto("/foods");
  await page.getByRole("link", { name: "Controlla i carboidrati di 1 alimento da controllare" }).click();
  await expect(page).toHaveURL(/\/foods\/usda$/);
  await expect(page.getByText("73 g")).toBeVisible();
  await expect(page.getByText("63 g")).toBeVisible();
  expect(asked).toHaveLength(1);
  await shot(page, "netcarbs-reread-off");
  await checkScreen(page, "reread OFF");
  await page.getByRole("button", { name: "Aggiorna", exact: true }).click();
  await expect(page.getByText("Carboidrati aggiornati in 1 alimento")).toBeVisible();
  await expect(page.getByText(/368\s+kcal · P\s+13 · C\s+63 · G\s+6/)).toBeVisible();
  expect(errors).toEqual([]);
});

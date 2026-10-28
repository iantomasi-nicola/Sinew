import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createRequire } from "node:module";

/*
  Foods, recipes and Open Food Facts in a real browser at 390, 820 and 1440 px. The network is never real: the
  OFF hosts are answered by Playwright from invented products. No personal data anywhere.
*/

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  return errors;
}

// ---------------------------------------------------------------- invented Open Food Facts

/** Energy only in kJ, sodium instead of salt, no fibre/sugars/saturated: so the import has derived and missing values. */
const PASTA_OFF = {
  code: "8001234567897",
  product_name: "Pasta di semola finta",
  brands: "Marca Finta, Altra",
  nutriments: { "energy-kj_100g": 1464, proteins_100g: 12, carbohydrates_100g: 72, fat_100g: 1.5, sodium_100g: 0.004 },
  product_quantity: 500,
  serving_quantity: 80,
};

interface FakeOff {
  /** Hosts and paths asked, in order. */
  readonly seen: string[];
  /** While true every request fails like a lost connection. */
  down: boolean;
}

async function installFakeOff(context: BrowserContext): Promise<FakeOff> {
  const fake: FakeOff = { seen: [], down: false };
  await context.route(/^https:\/\/(world|search)\.openfoodfacts\.org\//, async (route) => {
    const url = new URL(route.request().url());
    fake.seen.push(`${url.hostname}${url.pathname}`);
    if (fake.down) return route.abort("internetdisconnected");
    const headers = { "access-control-allow-origin": "*", "content-type": "application/json" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.hostname === "search.openfoodfacts.org") {
      return route.fulfill({ status: 200, headers, body: JSON.stringify({ hits: url.searchParams.get("q")?.toLowerCase().includes("pasta") ? [PASTA_OFF] : [] }) });
    }
    const code = /\/api\/v2\/product\/(\d+)\.json$/.exec(url.pathname)?.[1];
    if (code === PASTA_OFF.code) return route.fulfill({ status: 200, headers, body: JSON.stringify({ status: 1, code, product: PASTA_OFF }) });
    return route.fulfill({ status: 404, headers, body: JSON.stringify({ status: 0, status_verbose: "product not found" }) });
  });
  return fake;
}

// ---------------------------------------------------------------- helpers

interface NewFood {
  readonly name: string;
  readonly kcal: string;
  readonly protein: string;
  readonly carbs: string;
  readonly fat: string;
}

async function createFood(page: Page, food: NewFood): Promise<void> {
  await page.goto("/foods/new");
  await page.getByLabel("Nome", { exact: true }).fill(food.name);
  await page.getByLabel("Energia (kcal)").fill(food.kcal);
  await page.getByLabel("Proteine (g)").fill(food.protein);
  await page.getByLabel("Carboidrati (g)").fill(food.carbs);
  await page.getByLabel("Grassi (g)", { exact: true }).fill(food.fat);
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText(`Salvato «${food.name}»`)).toBeVisible();
}

async function expectNoSidewaysScroll(page: Page, where: string): Promise<void> {
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sideways, `${where}: the page scrolls sideways by ${sideways}px`).toBeLessThanOrEqual(0);
}

async function openAllSections(page: Page): Promise<void> {
  const closed = page.locator("main details:not([open]) > summary");
  while ((await closed.count()) > 0) await closed.first().click();
}

const it = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 });
const it0 = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0 });

// ---------------------------------------------------------------- foods

test("creates a food, finds it after a reload, and keeps working offline", async ({ page, context }) => {
  const errors = watchErrors(page);
  await createFood(page, { name: "Riso basmati finto", kcal: "350", protein: "8,5", carbs: "78", fat: "0.6" });
  await expect(page).toHaveURL("/foods");
  await expect(page.getByRole("link", { name: /Riso basmati finto/ })).toContainText("350 kcal · P 8,5 · C 78 · G 0,6");

  await page.reload();
  await expect(page.getByRole("link", { name: /Riso basmati finto/ })).toBeVisible();
  await expect(page.getByText("Salvato «Riso basmati finto»")).toHaveCount(0);

  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto("/foods");
  await expect(page.getByRole("link", { name: /Riso basmati finto/ })).toBeVisible();
  await page.getByRole("link", { name: /Riso basmati finto/ }).click();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Riso basmati finto");
  expect(errors.filter((e) => !e.includes("net::ERR_INTERNET_DISCONNECTED"))).toEqual([]);
});

test("an unfinished food survives leaving the page and is forgotten only when discarded", async ({ page }) => {
  await page.goto("/foods/new");
  await page.getByLabel("Nome", { exact: true }).fill("Bozza di prova");
  await page.getByLabel("Energia (kcal)").fill("123");
  await page.goto("/foods");
  await page.goto("/foods/new");
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Bozza di prova");
  await expect(page.getByText(/Bozza ripristinata/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("123");
  await page.getByRole("button", { name: "Scarta le modifiche" }).click();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("");
  await page.reload();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("");
});

test("deleting a food can be undone", async ({ page }) => {
  await createFood(page, { name: "Mela finta", kcal: "52", protein: "0,3", carbs: "14", fat: "0,2" });
  await page.getByRole("link", { name: /Mela finta/ }).click();
  await page.getByRole("button", { name: "Elimina", exact: true }).click();
  await expect(page.getByText("Eliminato «Mela finta»")).toBeVisible();
  await expect(page.getByRole("link", { name: /Mela finta/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(page.getByRole("link", { name: /Mela finta/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("link", { name: /Mela finta/ })).toBeVisible();
});

test("the keyboard alone can fill and save a food", async ({ page }) => {
  await page.goto("/foods/new");
  await page.getByLabel("Nome", { exact: true }).focus();
  await page.keyboard.type("Pane finto");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Marca Finta");
  let focused = "";
  for (let i = 0; i < 60 && focused !== "Salva"; i++) {
    await page.keyboard.press("Tab");
    focused = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.textContent?.trim() ?? "");
  }
  expect(focused).toBe("Salva");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Salvato «Pane finto»")).toBeVisible();
});

// ---------------------------------------------------------------- Open Food Facts

test("imports a product found on Open Food Facts: preview, missing data, one tap to save", async ({ page, context }) => {
  const errors = watchErrors(page);
  const off = await installFakeOff(context);
  await page.goto("/foods/off");
  await page.getByLabel("Nome o codice a barre").fill("pasta");
  await page.getByRole("button", { name: "Cerca", exact: true }).click();
  await expect(page.getByRole("link", { name: /Pasta di semola finta/ })).toBeVisible();
  await expect(page.getByText(/licenza ODbL/)).toBeVisible();
  await page.getByRole("link", { name: /Pasta di semola finta/ }).click();

  await expect(page).toHaveURL("/foods/off/8001234567897");
  await expect(page.getByRole("heading", { level: 2, name: /Pasta di semola finta/ })).toBeVisible();
  await expect(page.getByText("Energia calcolata dai kJ")).toBeVisible();
  await expect(page.getByText("Sale calcolato dal sodio")).toBeVisible();
  await expect(page.locator("dt", { hasText: "Fibre" }).locator("+ dd")).toHaveText("Mancante");
  await page.getByRole("button", { name: "Importa", exact: true }).click();

  await expect(page).toHaveURL("/foods/new?off=8001234567897");
  await expect(page.getByText(/Importato da Open Food Facts/)).toBeVisible();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Pasta di semola finta");
  await expect(page.getByLabel("Marca")).toHaveValue("Marca Finta");
  await expect(page.getByLabel("Codice a barre")).toHaveValue("8001234567897");
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("349.9");
  await expect(page.getByLabel("Fibre (g)")).toHaveValue("");
  await expect(page.getByText("Mancante nella fonte: resta vuoto, non zero.").first()).toBeVisible();

  // The draft survives a reload before it is saved.
  await page.reload();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Pasta di semola finta");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Salvato «Pasta di semola finta»")).toBeVisible();
  await expect(page.getByRole("link", { name: /Pasta di semola finta/ })).toContainText("349,9 kcal");

  // Looking the same barcode up again now warns about the duplicate.
  await page.goto("/foods/off?q=8001234567897");
  await page.getByRole("link", { name: /Pasta di semola finta/ }).click();
  await expect(page.getByText("Potrebbe esistere già:")).toBeVisible();
  await expect(page.getByText(/stesso codice a barre/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Importa comunque" })).toBeVisible();
  expect(off.seen.length).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test("a mistyped barcode, an unknown barcode and a lost connection are each explained", async ({ page, context }) => {
  const off = await installFakeOff(context);
  await page.goto("/foods/off?q=8001234567890");
  await expect(page.getByText("L'ultima cifra non torna: controlla di aver scritto bene il codice.")).toBeVisible();
  expect(off.seen).toEqual([]);

  await page.goto("/foods/off?q=4006381333931");
  await expect(page.getByRole("heading", { name: "Prodotto non trovato" })).toBeVisible();
  await page.getByRole("link", { name: "Crea a mano" }).click();
  await expect(page).toHaveURL("/foods/new?barcode=4006381333931");
  await expect(page.getByLabel("Codice a barre")).toHaveValue("4006381333931");

  off.down = true;
  await page.goto("/foods/off?q=pasta");
  await expect(page.getByRole("heading", { name: "Open Food Facts non è raggiungibile" })).toBeVisible();
  off.down = false;
  await page.getByRole("button", { name: "Riprova" }).click();
  await expect(page.getByRole("link", { name: /Pasta di semola finta/ })).toBeVisible();
});

// ---------------------------------------------------------------- recipes

test("a recipe counts nutrients with an independent calculation and survives a reload", async ({ page }) => {
  await createFood(page, { name: "Pasta finta", kcal: "350", protein: "12", carbs: "72", fat: "1,5" });
  await createFood(page, { name: "Olio finto", kcal: "884", protein: "0", carbs: "0", fat: "100" });

  await page.goto("/recipes/new");
  await page.getByLabel("Nome", { exact: true }).fill("Pasta all'olio finta");
  await page.getByLabel("Porzioni").fill("2");
  for (const name of ["Pasta finta", "Olio finto"]) {
    await page.getByLabel("Aggiungi un ingrediente").fill(name);
    await page.getByRole("button", { name: new RegExp(name) }).click();
  }
  const rows = page.locator("li", { has: page.getByLabel("Quantità") });
  await rows.filter({ hasText: "Pasta finta" }).getByLabel("Quantità").fill("200");
  await rows.filter({ hasText: "Olio finto" }).getByLabel("Quantità").fill("10");

  // The expected values come from here, not from the app: grams x per-100 / 100, then / servings.
  const servings = 2;
  const perServing = (per100Pasta: number, per100Oil: number) => (200 * per100Pasta + 10 * per100Oil) / 100 / servings;
  const kcal = perServing(350, 884);
  const protein = perServing(12, 0);
  const carbs = perServing(72, 0);
  const fat = perServing(1.5, 100);
  const total = (label: string) => page.locator("dt", { hasText: label }).first().locator("+ dd");
  await expect(total("Energia")).toHaveText(`${it0.format(kcal)} kcal`);
  await expect(total("Proteine")).toHaveText(`${it.format(protein)} g`);
  await expect(total("Carboidrati")).toHaveText(`${it.format(carbs)} g`);
  await expect(total("Grassi")).toHaveText(`${it.format(fat)} g`);

  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Salvato «Pasta all'olio finta»")).toBeVisible();
  await expect(page.getByRole("link", { name: /Pasta all'olio finta/ })).toContainText(`${it0.format(kcal)} kcal`);
  await page.reload();
  await expect(page.getByRole("link", { name: /Pasta all'olio finta/ })).toContainText("2 porzioni · 2 ingredienti");

  await page.getByRole("link", { name: /Pasta all'olio finta/ }).click();
  await expect(page.getByLabel("Porzioni")).toHaveValue("2");
  await expect(page.locator("li", { hasText: "Pasta finta" }).getByLabel("Quantità")).toHaveValue("200");
  await expect(total("Energia")).toHaveText(`${it0.format(kcal)} kcal`);
});

test("a food without an energy value is reported missing in the recipe and never counted as zero", async ({ page }) => {
  await page.goto("/foods/new");
  await page.getByLabel("Nome", { exact: true }).fill("Mistero finto");
  await page.getByLabel("Proteine (g)").fill("10");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Salvato «Mistero finto»")).toBeVisible();
  await page.goto("/recipes/new");
  await page.getByLabel("Aggiungi un ingrediente").fill("Mistero");
  await page.getByRole("button", { name: /Mistero finto/ }).click();
  await expect(page.locator("dt", { hasText: "Energia" }).first().locator("+ dd")).toContainText("n.d.");
  await expect(page.getByText(/Dati mancanti, non contati come zero: Mistero finto \(Energia, Carboidrati, Grassi\)/)).toBeVisible();
});

// ---------------------------------------------------------------- layout, targets, accessibility

const PAGES = ["/foods", "/foods/new", "/foods/off", "/recipes", "/recipes/new"] as const;

test("no page scrolls sideways, with the sections closed or open", async ({ page }) => {
  await createFood(page, { name: "Pagina lunga con un nome molto molto lungo per provare il ritorno a capo senza uscire dallo schermo", kcal: "100", protein: "1", carbs: "1", fat: "1" });
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expectNoSidewaysScroll(page, path);
    await openAllSections(page);
    await expectNoSidewaysScroll(page, `${path} (sections open)`);
  }
});

test("every control is at least 44 px high and every section starts closed", async ({ page }) => {
  await createFood(page, { name: "Controllo finto", kcal: "100", protein: "1", carbs: "1", fat: "1" });
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await page.locator("main details[open]").count(), `${path}: sections open by default`).toBe(0);
    await openAllSections(page);
    const small: string[] = [];
    const controls = page.locator('main button, main input:not([type="hidden"]), main select, main textarea, main summary, main a[class*="linkButton"], main a[class*="item"], main a[class*="tab"], main a[class*="plainLink"]');
    for (const control of await controls.all()) {
      if (!(await control.isVisible())) continue;
      const box = await control.boundingBox();
      if (box !== null && box.height < 43.5) small.push(`${(await control.evaluate((el) => el.outerHTML)).slice(0, 80)} → ${box.height}px`);
    }
    expect(small, `${path}: controls below 44 px`).toEqual([]);
  }
});

interface AxeResult {
  readonly violations: readonly { readonly id: string; readonly help: string; readonly nodes: readonly { readonly target: readonly unknown[] }[] }[];
}

test("axe finds no violation on the foods and recipes screens", async ({ page }) => {
  const axePath = createRequire(import.meta.url).resolve("axe-core");
  await createFood(page, { name: "Accessibile finto", kcal: "100", protein: "1", carbs: "1", fat: "1" });
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await openAllSections(page);
    await page.addScriptTag({ path: axePath });
    const result = await page.evaluate(() => (globalThis as unknown as { axe: { run: () => Promise<AxeResult> } }).axe.run());
    const found = result.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(" | ")})`);
    expect(found, path).toEqual([]);
  }
});

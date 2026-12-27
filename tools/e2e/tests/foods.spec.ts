import { expect, test, type BrowserContext, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { expectLevel } from "./support/page-checks";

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
  await expect(page.getByRole("listitem").filter({ has: page.getByRole("link", { name: /Riso basmati finto/ }) })).toContainText("P\u00a08,5 · C\u00a078 · G\u00a00,6");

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

/** What has the focus, as a person would name it: its label or its text. */
async function focusedName(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLInputElement | null;
    const label = el?.labels?.[0]?.textContent?.trim();
    return label ?? el?.getAttribute("aria-label") ?? el?.textContent?.trim() ?? "";
  });
}

test("the keyboard alone can fill and save a food, in the order the screen is read", async ({ page }) => {
  await page.goto("/foods/new");
  await page.getByLabel("Nome", { exact: true }).focus();
  await page.keyboard.type("Pane finto");
  const order: string[] = [];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Tab");
    order.push(await focusedName(page));
  }
  // Name, then the barcode and the Scan button beside it, then the brand and the aisle.
  expect(order).toEqual(["Codice a barre", "Scansiona", "Marca", "Corsia"]);
  await page.getByLabel("Marca", { exact: true }).focus();
  await page.keyboard.type("Marca Finta");
  let focused = "";
  for (let i = 0; i < 60 && focused !== "Salva"; i++) {
    await page.keyboard.press("Tab");
    focused = await focusedName(page);
  }
  expect(focused).toBe("Salva");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Salvato «Pane finto»")).toBeVisible();
});

test("the action bar of a stored food is reached in the order discard, save, delete, with delete last", async ({ page }) => {
  await createFood(page, { name: "Ordine finto", kcal: "100", protein: "1", carbs: "1", fat: "1" });
  await page.getByRole("link", { name: /Ordine finto/ }).click();
  await page.getByLabel("Marca", { exact: true }).fill("Una marca");
  await page.getByLabel("Note", { exact: true }).focus();
  const order: string[] = [];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Tab");
    order.push(await focusedName(page));
  }
  // The merge of a duplicate sits between save and delete: delete is still the last of the bar.
  expect(order).toEqual(["Scarta le modifiche", "Salva", "Unisci un doppione…", "Elimina"]);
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
  await page.getByRole("button", { name: "Modifica", exact: true }).click();

  await expect(page).toHaveURL("/foods/new?off=8001234567897");
  await expect(page.getByText(/Importato da Open Food Facts/)).toBeVisible();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Pasta di semola finta");
  await expect(page.getByLabel("Marca")).toHaveValue("Marca Finta");
  await expect(page.getByLabel("Codice a barre")).toHaveValue("8001234567897");
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("349.9");
  await expect(page.getByLabel("Fibre (g)")).toHaveValue("");
  await expect(page.getByText("Mancante nella fonte", { exact: true }).first()).toBeVisible();

  // The draft survives a reload before it is saved.
  await page.reload();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Pasta di semola finta");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Salvato «Pasta di semola finta»")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ has: page.getByRole("link", { name: /Pasta di semola finta/ }) })).toContainText("349,9 kcal");

  // Looking the same barcode up again now warns about the duplicate.
  await page.goto("/foods/off?q=8001234567897");
  await page.getByRole("link", { name: /Pasta di semola finta/ }).click();
  await expect(page.getByText("Potrebbe esistere già:")).toBeVisible();
  await expect(page.getByText(/stesso codice a barre/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Salva comunque" })).toBeVisible();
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
  await expect(page.getByRole("listitem").filter({ has: page.getByRole("link", { name: /Pasta all'olio finta/ }) })).toContainText(`${it0.format(kcal)} kcal`);
  await page.reload();
  await expect(page.getByRole("listitem").filter({ has: page.getByRole("link", { name: /Pasta all'olio finta/ }) })).toContainText("Porzioni: 2 · ingredienti: 2");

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

const EDITOR_FIELDS = ["Nome", "Codice a barre", "Marca", "Corsia", "Energia (kcal)", "Proteine (g)", "Carboidrati (g)", "Grassi (g)", "Fibre (g)", "Zuccheri (g)", "Grassi saturi (g)", "Sale (g)", "Un pezzo", "Una confezione", "Prezzo (EUR)", "Riferito a", "Note"] as const;

test("the food editor has no collapsible section: every field and the actions are in view at once", async ({ page }) => {
  await createFood(page, { name: "Tutto in vista finto", kcal: "100", protein: "1", carbs: "1", fat: "1" });
  await page.getByRole("link", { name: /Tutto in vista finto/ }).click();
  for (const path of ["/foods/new", page.url()]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.locator("main details, main summary").count(), `${path}: collapsible sections`).toBe(0);
    // From 90rem the list of foods is beside the editor and has its own «Corsia» filter: the editor's one is in the «Alimento» panel.
    for (const label of EDITOR_FIELDS) await expect(label === "Corsia" ? page.getByRole("region", { name: "Alimento", exact: true }).getByLabel(label, { exact: true }) : page.getByLabel(label, { exact: true }), `${path}: ${label}`).toBeVisible();
    await expect(page.getByRole("button", { name: "Salva", exact: true })).toBeVisible();
    await expect(page.getByRole("radio", { name: "100 g" })).toBeChecked();
    await expectNoSidewaysScroll(page, path);
  }
});

test("on a phone the whole food editor takes about two screens, and a tablet needs no scrolling and a desktop, with the list beside it, at most 1.4 screens", async ({ page }, info) => {
  await page.goto("/foods/new");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // The heading shows with the loading placeholder too: measure only once the form (its last action) is there.
  await expect(page.getByRole("button", { name: "Salva", exact: true })).toBeVisible();
  const { content, viewport } = await page.evaluate(() => ({ content: document.documentElement.scrollHeight, viewport: window.innerHeight }));
  // A phone scrolls (2 screens). A tablet shows the editor alone: 1 screen. From 90rem the list and the editor are side by side and each
  // scrolls on its own (user decision Q6 a, 27/12/2026): there the editor may take up to 1.4 screens, in one column (two columns squeezed the fields).
  const limit = { phone: 2, tablet: 1, desktop: 1.4 }[info.project.name] ?? 1;
  expect(content, `the page is ${String(content)} px tall for a ${String(viewport)} px screen`).toBeLessThanOrEqual(viewport * limit);
});

test("the button beside a field is level with the input, not with its label, at every width", async ({ page }) => {
  await createFood(page, { name: "Allineato finto", kcal: "100", protein: "1", carbs: "1", fat: "1" });

  await page.goto("/foods/new");
  await expect(page.getByRole("textbox", { name: "Codice a barre", exact: true })).toBeVisible();
  await expectLevel(page.getByRole("textbox", { name: "Codice a barre", exact: true }), page.getByRole("button", { name: "Scansiona" }), "barcode and Scan");
  // With an error under the pair the button stays level with the input.
  await page.getByRole("textbox", { name: "Codice a barre", exact: true }).fill("8001234567890");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("L'ultima cifra non torna")).toBeVisible();
  await expectLevel(page.getByRole("textbox", { name: "Codice a barre", exact: true }), page.getByRole("button", { name: "Scansiona" }), "barcode and Scan with an error");

  // A hint under the field (the Open Food Facts search) does not pull the button down either.
  await page.goto("/foods/off");
  await expectLevel(page.getByLabel("Nome o codice a barre"), page.getByRole("button", { name: "Cerca", exact: true }), "Open Food Facts search");

  // The search of the foods has no button beside it (the list bar is the same on every list): Open Food Facts is the last row, under the list.
  await page.goto("/foods");
  const search = page.getByLabel("Cerca per nome, marca o codice a barre");
  const toOff = page.getByRole("link", { name: "Cerca su Open Food Facts" });
  const field = await search.boundingBox();
  const link = await toOff.boundingBox();
  expect(field?.height ?? 0, "the search field is one touch target tall").toBeGreaterThanOrEqual(44);
  expect(link?.y ?? 0, "Open Food Facts is a row under the list, not beside the search").toBeGreaterThan((field?.y ?? 0) + (field?.height ?? 0));
});

test("axe finds no violation on the foods and recipes screens", async ({ page }) => {
  await createFood(page, { name: "Accessibile finto", kcal: "100", protein: "1", carbs: "1", fat: "1" });
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await openAllSections(page);
    expect(await axeViolations(page), path).toEqual([]);
  }
});

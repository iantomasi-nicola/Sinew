import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { FAKE_BARCODE_JPEG, FAKE_CAMERA_ARGS, FAKE_CODE, FAKE_FRONT_JPEG } from "./support/fake-camera";

/*
  Scan and photo in a real browser at 390, 820 and 1440 px. The camera is Chromium's fake device playing a picture of an
  invented bar code; the network never is real: Open Food Facts and the AI are answered by Playwright from invented data,
  and the key typed in Settings is invented. No personal data anywhere.
*/

test.use({ launchOptions: { args: FAKE_CAMERA_ARGS } });

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  return errors;
}

const KEY = "test-key-not-real-0123456789";

const PASTA_OFF = {
  code: FAKE_CODE,
  product_name: "Pasta di semola finta",
  brands: "Marca Finta",
  nutriments: { "energy-kcal_100g": 350, proteins_100g: 12, carbohydrates_100g: 72, fat_100g: 1.5 },
  product_quantity: 500,
};

async function installFakeOff(context: BrowserContext, known: boolean): Promise<string[]> {
  const seen: string[] = [];
  await context.route(/^https:\/\/(world|search)\.openfoodfacts\.org\//, async (route) => {
    const url = new URL(route.request().url());
    seen.push(`${url.hostname}${url.pathname}`);
    const headers = { "access-control-allow-origin": "*", "content-type": "application/json" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const code = /\/api\/v2\/product\/(\d+)\.json$/.exec(url.pathname)?.[1];
    if (known && code === FAKE_CODE) return route.fulfill({ status: 200, headers, body: JSON.stringify({ status: 1, code, product: PASTA_OFF }) });
    return route.fulfill({ status: 404, headers, body: JSON.stringify({ status: 0, status_verbose: "product not found" }) });
  });
  return seen;
}

const LABEL_ANSWER = {
  visibility: { nutritionTable: "full", barcode: "unreadable", front: "visible" },
  name: { value: "Biscotti Frollini Finti", state: "read" },
  brand: { value: "Marca Finta", state: "read" },
  // A code the model got wrong: the one decoded on the device (the bars in the picture) must win.
  barcode: { value: "4006381333931", state: "read" },
  basis: { value: "g", state: "read" },
  packAmount: { value: 350, state: "read" },
  per100: {
    kcal: { value: 452, state: "read" },
    protein: { value: 7.1, state: "read" },
    carbs: { value: 71, state: "read" },
    fat: { value: 15.2, state: "read" },
    sugars: { value: 22, state: "read" },
    salt: { value: 0.5, state: "read" },
    fibre: { value: 2.1, state: "estimated" },
  },
  aisle: { value: "snacks", state: "estimated" },
  confidence: "high",
  reason: "the table is visible",
};

interface FakeAi {
  /** The bodies of the requests the AI received. */
  readonly bodies: string[];
  /** The headers of the requests. */
  readonly keys: string[];
  /** While true the AI does not answer (to see the wait). */
  hold: boolean;
}

async function installFakeAi(context: BrowserContext, answer: object = LABEL_ANSWER): Promise<FakeAi> {
  const fake: FakeAi = { bodies: [], keys: [], hold: false };
  await context.route(/^https:\/\/generativelanguage\.googleapis\.com\//, async (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "x-goog-api-key, content-type", "content-type": "application/json" };
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() === "GET") return route.fulfill({ status: 200, headers, body: JSON.stringify({ models: [] }) });
    fake.bodies.push(request.postData() ?? "");
    fake.keys.push(request.headers()["x-goog-api-key"] ?? "");
    while (fake.hold) await new Promise((resolve) => setTimeout(resolve, 50));
    return route.fulfill({ status: 200, headers, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: `Ecco:\n\`\`\`json\n${JSON.stringify(answer)}\n\`\`\`` }] } }], modelVersion: "gemini-fake-001" }) });
  });
  return fake;
}

async function addKey(page: Page): Promise<void> {
  await page.goto("/settings");
  await page.getByText("Chiavi AI", { exact: true }).click();
  await page.getByLabel("Chiave", { exact: true }).fill(KEY);
  await page.getByRole("button", { name: "Salva la chiave" }).click();
  await expect(page.getByText("Chiave salvata su questo dispositivo.")).toBeVisible();
}

async function expectNoSidewaysScroll(page: Page, where: string): Promise<void> {
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sideways, `${where}: the page scrolls sideways by ${sideways}px`).toBeLessThanOrEqual(0);
}

/** Every button and link that is visible is at least 44 px high and wide (hidden file inputs are not buttons). */
async function expectTouchTargets(page: Page, where: string): Promise<void> {
  const small = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("main button, main a[href], main summary"))
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== "hidden";
      })
      .filter((el) => {
        const box = el.getBoundingClientRect();
        // A link inside a sentence is not a target of its own.
        return (box.height < 44 || box.width < 44) && !(el.tagName === "A" && el.closest("p, li, dd") !== null && getComputedStyle(el).display === "inline");
      })
      .map((el) => `${el.tagName} "${el.textContent?.trim().slice(0, 30)}" ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`),
  );
  expect(small, `${where}: targets under 44 px`).toEqual([]);
}

async function checkScreen(page: Page, where: string): Promise<void> {
  expect(await axeViolations(page), `${where}: axe`).toEqual([]);
  await expectNoSidewaysScroll(page, where);
  await expectTouchTargets(page, where);
}

// ---------------------------------------------------------------- scan

test("scans a bar code with the camera, finds the product on Open Food Facts and imports it", async ({ page, context }, info) => {
  const errors = watchErrors(page);
  await installFakeOff(context, true);
  await page.goto("/foods/new");
  await page.getByRole("button", { name: "Scansiona" }).click();
  await expect(page).toHaveURL("/foods/scan");
  await expect(page.getByRole("heading", { level: 1, name: "Scansiona un codice" })).toBeVisible();
  await expect(page.locator("video")).toBeVisible();
  await page.screenshot({ path: info.outputPath(`scan-${info.project.name}.png`) });
  await checkScreen(page, "scan screen");

  // The decoder reads the code by itself and the preview opens.
  await expect(page).toHaveURL(`/foods/off/${FAKE_CODE}`, { timeout: 20_000 });
  await expect(page.getByRole("heading", { level: 2, name: /Pasta di semola finta/ })).toBeVisible();
  await page.getByRole("button", { name: "Importa", exact: true }).click();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Pasta di semola finta");
  await expect(page.getByLabel("Codice a barre")).toHaveValue(FAKE_CODE);
  // The camera is off once the code is read.
  const live = await page.evaluate(() => navigator.mediaDevices.enumerateDevices().then(() => document.querySelectorAll("video").length));
  expect(live).toBe(0);
  expect(errors).toEqual([]);
});

test("a code Open Food Facts does not know offers the photo of the label, or just the code", async ({ page, context }, info) => {
  const errors = watchErrors(page);
  await installFakeOff(context, false);
  await page.goto("/foods/new");
  await page.getByLabel("Nome", { exact: true }).fill("Prodotto senza dati");
  await page.getByRole("button", { name: "Scansiona" }).click();
  await expect(page.getByText("Open Food Facts non conosce questo codice")).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: info.outputPath(`scan-notfound-${info.project.name}.png`) });
  await checkScreen(page, "scan not found");
  await expect(page.getByRole("button", { name: "Fotografa l'etichetta" })).toBeVisible();
  await page.getByRole("button", { name: "Usa solo il codice" }).click();
  await expect(page).toHaveURL("/foods/new");
  await expect(page.getByText(`Codice a barre inserito: ${FAKE_CODE}.`)).toBeVisible();
  await expect(page.getByLabel("Codice a barre")).toHaveValue(FAKE_CODE);
  // What was typed before is still there.
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Prodotto senza dati");
  await page.reload();
  await expect(page.getByLabel("Codice a barre")).toHaveValue(FAKE_CODE);
  // (the browser logs the 404 that the invented Open Food Facts answers on purpose)
  expect(errors.filter((e) => !e.includes("404"))).toEqual([]);
});

test("without the camera permission it says so and the code can be typed", async ({ page, context }, info) => {
  await installFakeOff(context, true);
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
  });
  await page.goto("/foods/scan");
  await expect(page.getByText("Permesso per la fotocamera negato")).toBeVisible();
  await page.screenshot({ path: info.outputPath(`scan-denied-${info.project.name}.png`) });
  await checkScreen(page, "camera denied");
  await page.getByLabel("Codice a barre").fill("8001234567890");
  await page.getByRole("button", { name: "Cerca", exact: true }).click();
  await expect(page.getByText("L'ultima cifra non torna: controlla di aver scritto bene il codice.")).toBeVisible();
  await page.getByLabel("Codice a barre").fill(FAKE_CODE);
  await page.getByRole("button", { name: "Cerca", exact: true }).click();
  await expect(page).toHaveURL(`/foods/off/${FAKE_CODE}`);
});

// ---------------------------------------------------------------- photo

test("without a key the photo screen says how to add one and the link opens the section", async ({ page }, info) => {
  await page.goto("/foods/new");
  await page.getByRole("button", { name: "Foto" }).click();
  await expect(page.getByText("Serve una chiave AI")).toBeVisible();
  await page.screenshot({ path: info.outputPath(`photo-nokey-${info.project.name}.png`) });
  await checkScreen(page, "photo without key");
  await page.getByRole("link", { name: "Aggiungi la chiave nelle Impostazioni" }).click();
  await expect(page).toHaveURL("/settings#ai-keys");
  await expect(page.getByLabel("Chiave", { exact: true })).toBeVisible();
});

test("photos → AI → review with read and estimated values → editor, the code from the bars wins, and it saves", async ({ page, context }, info) => {
  const errors = watchErrors(page);
  const ai = await installFakeAi(context);
  await addKey(page);

  await page.goto("/foods/new");
  await page.getByText("Corsia e note", { exact: true }).click();
  await page.getByLabel("Descrizione").fill("Frollini al burro");
  await page.getByRole("button", { name: "Foto" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Foto del prodotto" })).toBeVisible();
  await page.locator('input[data-testid="photo-gallery"]').setInputFiles([FAKE_FRONT_JPEG, FAKE_BARCODE_JPEG]);
  await expect(page.getByText("2 foto pronte")).toBeVisible();
  await expect(page.getByText(new RegExp(`Codice a barre letto sul dispositivo: ${FAKE_CODE}`))).toBeVisible();
  await page.screenshot({ path: info.outputPath(`photo-ready-${info.project.name}.png`) });
  await checkScreen(page, "photo ready");

  ai.hold = true;
  await page.getByRole("button", { name: "Fine: leggi con l'AI" }).click();
  await expect(page.getByText(/Leggo le foto con l'AI/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Annulla" })).toBeVisible();
  await page.screenshot({ path: info.outputPath(`photo-sending-${info.project.name}.png`) });
  ai.hold = false;

  await expect(page.getByRole("heading", { level: 1, name: "Controlla cosa ho letto" })).toBeVisible();
  await expect(page).toHaveURL("/foods/photo/review");
  // The key went in a header, the two pictures in one request, the typed words as data.
  expect(ai.keys).toEqual([KEY]);
  expect(ai.bodies).toHaveLength(1);
  expect(ai.bodies[0]).toContain("Frollini al burro");
  expect((ai.bodies[0]?.match(/inline_data/g) ?? []).length).toBe(2);
  expect(page.url()).not.toContain(KEY);

  await expect(page.getByText("Letto dalla foto · da verificare").first()).toBeVisible();
  const review = page.getByRole("region", { name: "Proposte dalle foto" });
  await expect(review.getByText("Stimato").first()).toBeVisible();
  await expect(review.getByText("Scansionato")).toBeVisible();
  await expect(page.getByText("L'AI ha letto un codice diverso da quello scansionato: vale quello scansionato.")).toBeVisible();
  await page.screenshot({ path: info.outputPath(`photo-review-${info.project.name}.png`), fullPage: true });
  await checkScreen(page, "review");

  await page.getByRole("button", { name: "Applica le scelte" }).click();
  await expect(page).toHaveURL("/foods/new");
  await expect(page.getByText(/Applicate \d+ modifiche dalla foto/)).toBeVisible();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Biscotti Frollini Finti");
  await expect(page.getByLabel("Codice a barre")).toHaveValue(FAKE_CODE);
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("452");
  await expect(page.getByLabel("Fibre (g)")).toHaveValue("2.1");
  await expect(page.getByText("Valori dall'etichetta")).toBeVisible();
  await expect(page.getByRole("switch", { name: "Valori verificati" })).toHaveAttribute("aria-checked", "false");
  await page.screenshot({ path: info.outputPath(`photo-applied-${info.project.name}.png`), fullPage: true });

  // The result survives a reload (it is the draft of the form), then it saves like any food.
  await page.reload();
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("452");
  await expect(page.getByText(/Applicate \d+ modifiche dalla foto/)).toHaveCount(0);
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Salvato «Biscotti Frollini Finti»")).toBeVisible();
  expect(errors).toEqual([]);
});

test("stopping the AI keeps the photos; offline they wait on the device and go out when the connection is back", async ({ page, context }, info) => {
  const ai = await installFakeAi(context);
  await addKey(page);
  await page.goto("/foods/new");
  await page.getByRole("button", { name: "Foto" }).click();
  await page.locator('input[data-testid="photo-gallery"]').setInputFiles([FAKE_BARCODE_JPEG]);
  await expect(page.getByText("1 foto pronta")).toBeVisible();

  ai.hold = true;
  await page.getByRole("button", { name: "Fine: leggi con l'AI" }).click();
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByText("Interrotto. Le foto sono ancora qui.")).toBeVisible();
  await expect(page.getByText("1 foto pronta")).toBeVisible();
  ai.hold = false;

  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await page.getByRole("button", { name: "Fine: leggi con l'AI" }).click();
  await expect(page.getByText("In attesa di connessione")).toBeVisible();
  await page.screenshot({ path: info.outputPath(`photo-waiting-${info.project.name}.png`) });
  await checkScreen(page, "waiting");
  const before = ai.bodies.length;

  await context.setOffline(false);
  await expect(page.getByRole("heading", { level: 1, name: "Controlla cosa ho letto" })).toBeVisible({ timeout: 20_000 });
  expect(ai.bodies.length).toBe(before + 1);
});

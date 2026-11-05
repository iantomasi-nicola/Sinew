import { readFileSync } from "node:fs";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { addKey } from "./support/fake-capture";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  «Generate from USDA» and the two-model «Generate with Gemini AI» in a real browser at 390, 820 and 1440 px. The network is
  never real: FoodData Central answers from a reduced copy of a real answer (5/11/2026), Gemini from invented answers. The keys
  typed in Settings are invented. No personal data anywhere.
*/

const FDC = readFileSync(new URL("../../../apps/web/src/features/foods/reference/fixtures/search-greek-yogurt.json", import.meta.url), "utf8");
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "x-goog-api-key, content-type", "content-type": "application/json" };

interface Fakes {
  /** Addresses asked of the reference database. */
  readonly fdc: string[];
  /** Request bodies received by Gemini, with the model in the address. */
  readonly gemini: { readonly model: string; readonly body: string }[];
  /** What FoodData Central answers, by status. */
  fdcStatus: number;
}

/** Gemini by what is asked: the search words, the choice of a record, or the estimate (by model, so the two can disagree). */
async function installFakes(context: BrowserContext, estimate: (model: string) => object): Promise<Fakes> {
  const fakes: Fakes = { fdc: [], gemini: [], fdcStatus: 200 };
  await context.route(/^https:\/\/api\.nal\.usda\.gov\//, async (route) => {
    fakes.fdc.push(route.request().url());
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (fakes.fdcStatus !== 200) return route.fulfill({ status: fakes.fdcStatus, headers: CORS, body: JSON.stringify({ error: { code: "OVER_RATE_LIMIT" } }) });
    return route.fulfill({ status: 200, headers: CORS, body: FDC });
  });
  await context.route(/^https:\/\/generativelanguage\.googleapis\.com\//, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (request.method() === "GET") return route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ models: [] }) });
    const model = /models\/([^:]+):/.exec(request.url())?.[1] ?? "";
    const body = request.postData() ?? "";
    fakes.gemini.push({ model, body });
    const system = (JSON.parse(body) as { systemInstruction: { parts: { text: string }[] } }).systemInstruction.parts[0]?.text ?? "";
    const answer = system.includes("look up") ? { queries: ["yogurt, Greek, plain, nonfat"] } : system.includes("pick") ? { fdcId: 330137, reason: "yogurt greco bianco senza grassi" } : estimate(model);
    return route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }], modelVersion: `${model}-fake` }) });
  });
  return fakes;
}

const AGREE = (): object => ({ kcal: 120, protein: 6.5, carbs: 20, fat: 1.2, corrections: {}, confidence: "medium", reason: "yogurt greco intero" });
const sheet = (page: Page) => page.getByRole("dialog", { name: "Compila con AI" });

async function checkScreen(page: Page, where: string): Promise<void> {
  expect(await axeViolations(page), `${where}: axe`).toEqual([]);
  expect(await noSidewaysScroll(page), `${where}: the page scrolls sideways`).toBe(true);
  expect(await smallTargets(page), `${where}: targets under 44 px`).toEqual([]);
}

async function openSheet(page: Page): Promise<void> {
  await page.goto("/foods/new");
  await page.getByLabel("Nome", { exact: true }).fill("Yogurt greco 0%");
  await page.getByRole("button", { name: "Compila con AI" }).click();
  await expect(sheet(page)).toBeVisible();
}

test("Generate from USDA: the record is the source, every number is its own, applying and saving keeps the record", async ({ page, context }) => {
  const errors = watchErrors(page);
  const fakes = await installFakes(context, AGREE);
  await addKey(page);

  await openSheet(page);
  // Both ways are on the first screen; the shared trial key is declared with its limit.
  await expect(sheet(page).getByRole("button", { name: "Genera da USDA" })).toBeEnabled();
  await expect(sheet(page).getByRole("button", { name: "Genera con IA Gemini" })).toBeEnabled();
  await expect(sheet(page).getByText(/chiave di prova condivisa di USDA \(30 richieste all'ora, 50 al giorno\)/)).toBeVisible();
  await shot(page, "reference-ask");
  await checkScreen(page, "ask");

  await sheet(page).getByRole("button", { name: "Genera da USDA" }).click();
  await expect(sheet(page).getByText(/Scheda cercata e scelta da .* in [\d,.]+ s/)).toBeVisible();

  // The database was asked once, for English words, only for the generic data types, with the trial key.
  expect(fakes.fdc.filter((u) => u.includes("/foods/search"))).toHaveLength(1);
  const asked = fakes.fdc[0] ?? "";
  expect(asked).toContain("api_key=DEMO_KEY");
  expect(asked).toContain("dataType=Foundation,SR%20Legacy");
  expect(decodeURIComponent(asked)).toContain("query=yogurt, Greek, plain, nonfat");
  // The question to choose a record carried no nutrient value.
  expect(fakes.gemini[1]?.body).not.toContain("10.3");

  await expect(page.getByRole("checkbox")).toHaveCount(7);
  await expect(sheet(page).getByText("da fonte di riferimento")).toHaveCount(7);
  await expect(sheet(page).getByText(/USDA FoodData Central · analisi di laboratorio · «Yogurt, Greek, plain, nonfat» · fdcId 330137/)).toBeVisible();
  await expect(sheet(page).getByRole("link", { name: "Apri la scheda su FoodData Central" })).toHaveAttribute("href", /\/330137\//);
  await expect(sheet(page).getByText(/non del tuo prodotto/)).toBeVisible();
  await shot(page, "reference-review");
  await checkScreen(page, "review");

  await page.getByRole("button", { name: "Applica" }).click();
  await expect(page.getByText(/Applicate 7 modifiche/)).toBeVisible();
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("61");
  await expect(page.getByLabel("Proteine (g)")).toHaveValue("10.3");
  await expect(page.getByLabel("Carboidrati (g)")).toHaveValue("3.64");
  await expect(page.getByLabel("Grassi (g)")).toHaveValue("0.37");
  await expect(page.getByLabel("Sale (g)")).toHaveValue("0.09");
  await expect(page.getByLabel("Fibre (g)")).toHaveValue("");
  await expect(page.getByText("Valori da fonte di riferimento")).toBeVisible();
  await expect(page.getByRole("switch", { name: "Valori verificati" })).toHaveAttribute("aria-checked", "false");
  await shot(page, "reference-applied");
  await checkScreen(page, "editor after applying");

  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Salvato «Yogurt greco 0%»")).toBeVisible();
  await page.getByRole("link", { name: /Yogurt greco 0%/ }).first().click();
  await page.reload();
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("61");
  await expect(page.getByText("Valori da fonte di riferimento")).toBeVisible();
  await expect(page.getByText(/fdcId 330137/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Apri la scheda su FoodData Central" })).toHaveAttribute("href", /\/330137\//);
  await shot(page, "reference-saved");
  expect(errors).toEqual([]);
});

test("the person's own USDA key is used instead of the trial key, and the limit of the trial key is explained", async ({ page, context }) => {
  const errors = watchErrors(page);
  const fakes = await installFakes(context, AGREE);
  await addKey(page);
  fakes.fdcStatus = 429;
  await openSheet(page);
  await sheet(page).getByRole("button", { name: "Genera da USDA" }).click();
  await expect(sheet(page).getByText(/Il limite della chiave condivisa di prova \(DEMO_KEY: 30 richieste all'ora, 50 al giorno\) è finito/)).toBeVisible();
  await shot(page, "reference-limit");
  await checkScreen(page, "limit");

  // The free key goes in Settings; the next lookup uses it.
  await page.goto("/settings");
  await page.getByText("Chiavi AI", { exact: true }).click();
  await page.getByLabel("Chiave USDA", { exact: true }).fill("usda-key-not-real-0123456789");
  await page.getByRole("button", { name: "Memorizza la chiave USDA" }).click();
  await expect(page.getByText("Chiave salvata su questo dispositivo.")).toBeVisible();
  fakes.fdcStatus = 200;
  await openSheet(page);
  await expect(sheet(page).getByText(/chiave di prova condivisa di USDA/)).toBeHidden();
  await sheet(page).getByRole("button", { name: "Genera da USDA" }).click();
  await expect(sheet(page).getByText(/Scheda cercata e scelta da/)).toBeVisible();
  expect(fakes.fdc.at(-1)).toContain("api_key=usda-key-not-real-0123456789");
  expect(page.url()).not.toContain("usda-key");
  expect(errors.filter((e) => !e.includes("429"))).toEqual([]);
});

test("Generate with Gemini AI: two models are compared; a value they disagree on is shown with both and not selected", async ({ page, context }) => {
  const errors = watchErrors(page);
  const fakes = await installFakes(context, (model) => (model.includes("lite") ? { kcal: 60, protein: 6, carbs: 5, fat: 1, corrections: {}, confidence: "high" } : { kcal: 80, protein: 6.4, carbs: 5, fat: 1, corrections: {}, confidence: "high" }));
  await addKey(page);
  await openSheet(page);
  await sheet(page).getByRole("button", { name: "Genera con IA Gemini" }).click();
  await expect(sheet(page).getByText(/Risposta di .* e .* in [\d,.]+ s/)).toBeVisible();

  // Two pinned models, asked together: the light one with the least thinking, the other with a little.
  expect(fakes.gemini.map((g) => g.model).sort()).toEqual(["gemini-3.5-flash", "gemini-flash-lite-latest"]);
  const bodies = fakes.gemini.map((g) => JSON.parse(g.body) as { generationConfig: { temperature: number; thinkingConfig?: { thinkingLevel: string } } });
  expect(bodies.every((b) => b.generationConfig.temperature === 0)).toBe(true);
  expect(bodies.map((b) => b.generationConfig.thinkingConfig?.thinkingLevel).sort()).toEqual(["low", "minimal"]);

  await expect(page.getByRole("checkbox", { name: /Energia/ })).not.toBeChecked();
  await expect(sheet(page).getByText("Stime discordanti: 60 kcal contro 80 kcal. Confidenza bassa.")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Proteine/ })).toBeChecked();
  await expect(sheet(page).getByText("Confronto fra due modelli: dove concordano uso il valore intermedio.")).toBeVisible();
  await shot(page, "reference-gemini-discord");
  await checkScreen(page, "gemini review");
  expect(errors).toEqual([]);
});

test("Generate from USDA says so when no record matches, and offers the Gemini estimate", async ({ page, context }) => {
  await installFakes(context, AGREE);
  await context.route(/^https:\/\/generativelanguage\.googleapis\.com\//, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const body = request.postData() ?? "";
    const system = (JSON.parse(body) as { systemInstruction: { parts: { text: string }[] } }).systemInstruction.parts[0]?.text ?? "";
    const answer = system.includes("look up") ? { queries: ["x"] } : { fdcId: null, reason: "sono tutti aromatizzati" };
    return route.fulfill({ status: 200, headers: CORS, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }], modelVersion: "gemini-fake" }) });
  });
  await addKey(page);
  await openSheet(page);
  await sheet(page).getByRole("button", { name: "Genera da USDA" }).click();
  await expect(sheet(page).getByText("Nessuna scheda adatta")).toBeVisible({ timeout: 15_000 });
  await expect(sheet(page).getByText(/Motivo: sono tutti aromatizzati/)).toBeVisible();
  await expect(sheet(page).getByRole("button", { name: "Stima con Gemini" })).toBeVisible();
  await shot(page, "reference-nomatch");
  await checkScreen(page, "no match");
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("");
});

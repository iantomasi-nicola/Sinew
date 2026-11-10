import { expect, test, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { FAKE_CAMERA_ARGS, FAKE_FRONT_JPEG } from "./support/fake-camera";
import { addKey, installFakeAi, KEY } from "./support/fake-capture";
import { kitchenBackup } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  Importing a recipe in a real browser at 390, 820 and 1440 px: from a pasted text, from photos (the fake camera and the
  gallery) and from a link. The AI and the pages are answered by Playwright from invented data; the key is invented. The foods
  are those of the synthetic week (support/kitchen-backup.ts). No personal data anywhere.
*/

test.use({ launchOptions: { args: FAKE_CAMERA_ARGS } });

const ANSWER = {
  title: { value: "Pasta e uova di prova", state: "read" },
  servings: { value: 2, state: "read" },
  timeMinutes: { value: 15, state: "read" },
  ingredients: [
    { text: "160 g di pasta di prova", name: "pasta di prova", amount: 160, unit: "g", state: "read" },
    { text: "2 uova di prova", name: "uova di prova", amount: 2, unit: "piece", state: "read" },
    { text: "1 cucchiaio di olio", name: "olio", amount: 15, unit: "ml", state: "estimated" },
    { text: "basilico q.b.", name: "basilico", toTaste: true, state: "read" },
  ],
  steps: ["Cuoci la pasta.", "Aggiungi le uova."],
  confidence: "high",
  reason: "testo chiaro",
};

async function checkScreen(page: Page, where: string): Promise<void> {
  expect(await axeViolations(page), `${where}: axe`).toEqual([]);
  expect(await noSidewaysScroll(page), `${where}: the page scrolls sideways`).toBe(true);
  expect(await smallTargets(page), `${where}: targets under 44 px`).toEqual([]);
}

async function start(page: Page): Promise<void> {
  await importBackup(page, kitchenBackup({ withPlan: false, withPrices: false }));
  await addKey(page);
  await page.goto("/recipes");
  await page.getByRole("link", { name: "Importa", exact: true }).click();
  await expect(page).toHaveURL("/recipes/import");
}

const TEXT = "Pasta e uova per 2: 160 g di pasta di prova, 2 uova di prova, 1 cucchiaio di olio, basilico q.b. Cuoci la pasta, aggiungi le uova.";

test("pasted text: read, check line by line — the foods you have are matched, the missing oil is a new food with no values; discarding saves nothing", async ({ page, context }) => {
  const errors = watchErrors(page);
  const ai = await installFakeAi(context, ANSWER);
  await start(page);
  await expect(page.getByRole("heading", { level: 1, name: "Importa ricetta" })).toBeVisible();
  await shot(page, "recipes-import-text");
  await checkScreen(page, "import (text)");

  await page.getByLabel("Testo della ricetta").fill(TEXT);
  ai.hold = true;
  await page.getByRole("button", { name: "Leggi la ricetta" }).click();
  await expect(page.getByText(/Chiedo all'AI… \d+ s/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Annulla" })).toBeVisible();
  await shot(page, "recipes-import-sending");
  ai.hold = false;

  await expect(page.getByText(/Risposta di .* in [\d,.]+ s/)).toBeVisible();
  expect(ai.keys.every((k) => k === KEY)).toBe(true);
  expect(ai.bodies[0]).toContain("Pasta e uova per 2");
  expect(ai.bodies[0]).not.toContain("inline_data");
  expect(page.url()).not.toContain(KEY);
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Pasta e uova di prova");
  await expect(page.getByLabel("Porzioni", { exact: true })).toHaveValue("2");
  await expect(page.getByText("Nuovo, senza valori")).toHaveCount(1);
  await expect(page.getByText(/quantità stimata dall'AI/)).toHaveCount(1);
  await expect(page.getByText(/q\.b\.: nessuna quantità/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Crea la ricetta" })).toBeEnabled();
  await shot(page, "recipes-import-review");
  await checkScreen(page, "review");

  // Discard: asked twice, and nothing is saved.
  await page.getByRole("button", { name: "Scarta", exact: true }).click();
  await page.getByRole("button", { name: "Scarta", exact: true }).click();
  await expect(page).toHaveURL("/recipes");
  await expect(page.getByText("Pasta al sugo di prova")).toBeVisible();
  await expect(page.getByText("Pasta e uova di prova")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("create from the review, it survives a reload, and the recipe can be scaled, duplicated and arranged in the list", async ({ page, context }) => {
  const errors = watchErrors(page);
  await installFakeAi(context, ANSWER);
  await start(page);
  await page.getByLabel("Testo della ricetta").fill(TEXT);
  await page.getByRole("button", { name: "Leggi la ricetta" }).click();
  await expect(page.getByText(/Risposta di/)).toBeVisible();
  // Leave the oil out: the person decides line by line.
  const oil = page.getByRole("listitem").filter({ hasText: "1 cucchiaio di olio" });
  await oil.getByRole("switch", { name: "Includi" }).click();
  await page.getByRole("button", { name: "Crea la ricetta" }).click();
  await expect(page).toHaveURL("/recipes");
  await expect(page.getByText("Salvato «Pasta e uova di prova»")).toBeVisible();
  await shot(page, "recipes-list");

  await page.reload();
  await page.getByRole("link", { name: /Pasta e uova di prova/ }).click();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Pasta e uova di prova");

  // Scale: 2 -> 4 servings doubles the quantities.
  await page.getByText("Cambia le porzioni").click();
  await page.getByLabel("Scala a").fill("4");
  await page.getByRole("button", { name: "Scala gli ingredienti" }).click();
  await expect(page.getByLabel("Porzioni", { exact: true })).toHaveValue("4");
  await expect(page.getByLabel("Quantità").first()).toHaveValue("320");
  await shot(page, "recipes-scaled");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Salvato «Pasta e uova di prova»")).toBeVisible();

  // Duplicate.
  await page.getByRole("link", { name: /Pasta e uova di prova/ }).click();
  await page.getByRole("link", { name: "Duplica ricetta" }).click();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Pasta e uova di prova (copia)");
  await checkScreen(page, "duplicate");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Salvato «Pasta e uova di prova (copia)»")).toBeVisible();

  // Order and filter.
  await page.getByText("Ordina e filtra").click();
  await page.getByLabel("Ordine").selectOption("recent");
  await shot(page, "recipes-arranged");
  await checkScreen(page, "recipes list");
  expect(errors).toEqual([]);
});

test("photos: the camera and the gallery add pages, all go to the AI, and the review opens", async ({ page, context }) => {
  const errors = watchErrors(page);
  const ai = await installFakeAi(context, ANSWER);
  await start(page);
  await page.getByRole("radio", { name: "Foto" }).click();
  await expect(page.locator("video")).toBeVisible();
  await expect(page.getByRole("button", { name: "Leggi le foto" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Scatta" })).toBeEnabled();
  await page.getByRole("button", { name: "Scatta" }).click();
  await expect(page.getByText("1 foto")).toBeVisible();
  await page.getByTestId("recipe-gallery").setInputFiles(FAKE_FRONT_JPEG);
  await expect(page.getByText("2 foto")).toBeVisible();
  await shot(page, "recipes-import-photo");
  await checkScreen(page, "import (photo)");
  await page.getByRole("button", { name: "Leggi le foto" }).click();
  await expect(page.getByText(/Risposta di/)).toBeVisible();
  expect((ai.bodies[0]?.match(/inline_data/g) ?? []).length).toBe(2);
  expect(errors).toEqual([]);
});

test("link: reads the schema.org recipe of the page; a page that blocks the browser asks for the text", async ({ page, context }) => {
  const errors = watchErrors(page);
  const ai = await installFakeAi(context, ANSWER);
  const html = `<html><head><script type="application/ld+json">${JSON.stringify({ "@type": "Recipe", name: "Torta di prova", recipeIngredient: ["200 g farina"], recipeInstructions: ["Mescola."] })}</script></head><body>pagina</body></html>`;
  await context.route("https://ricette.example.org/**", (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "text/html" }, body: html }));
  await context.route("https://chiuso.example.org/**", (route) => route.abort());
  await start(page);
  await page.getByRole("radio", { name: "Link" }).click();
  await shot(page, "recipes-import-link");
  await checkScreen(page, "import (link)");

  await page.getByLabel("Indirizzo della pagina").fill("https://chiuso.example.org/torta");
  await page.getByRole("button", { name: "Leggi la pagina" }).click();
  await expect(page.getByText(/non si lascia leggere da questo browser/)).toBeVisible();
  await shot(page, "recipes-import-blocked");
  await checkScreen(page, "link blocked");
  expect(ai.bodies).toHaveLength(0);
  await page.getByRole("button", { name: "Incolla il testo" }).click();
  await expect(page.getByLabel("Testo della ricetta")).toBeVisible();

  await page.getByRole("radio", { name: "Link" }).click();
  await page.getByLabel("Indirizzo della pagina").fill("https://ricette.example.org/torta?utm_source=x");
  await page.getByRole("button", { name: "Leggi la pagina" }).click();
  await expect(page.getByText(/Risposta di/)).toBeVisible();
  expect(ai.bodies[0]).toContain("Torta di prova");
  expect(ai.bodies[0]).not.toContain("ricette.example.org");
  expect(errors.filter((e) => !e.includes("chiuso.example.org") && !e.includes("ERR_FAILED"))).toEqual([]);
});

import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { addKey, installFakeAi, KEY } from "./support/fake-capture";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  «Fill in with AI» in a real browser at 390, 820 and 1440 px. The network is never real: the AI is answered by Playwright
  from an invented answer, and the key typed in Settings is invented. No personal data anywhere.
*/

/** A yogurt: six proposals (five nutrients and the aisle) plus a price, all as fills for an empty form. */
const YOGURT = {
  kcal: 120,
  protein: 6.5,
  carbs: 20,
  fat: 1.2,
  aisle: "dairy",
  corrections: {},
  price: { price: 2.3, currency: "EUR", per: "1 kg" },
  confidence: "medium",
  reason: "yogurt greco intero",
};

async function checkScreen(page: Page, where: string): Promise<void> {
  expect(await axeViolations(page), `${where}: axe`).toEqual([]);
  expect(await noSidewaysScroll(page), `${where}: the page scrolls sideways`).toBe(true);
  expect(await smallTargets(page), `${where}: targets under 44 px`).toEqual([]);
}

/** The editor of a new food with a name and a note, opened as a person would. */
async function startNewFood(page: Page, name = "Yogurt greco"): Promise<void> {
  await page.goto("/foods/new");
  await page.getByLabel("Nome", { exact: true }).fill(name);
  await page.getByLabel("Note", { exact: true }).fill("intero, vasetto da 150 g");
}

/** The sheet «Compila con AI», over the editor: it has an address of its own (the editor's with #ai-fill). */
const sheet = (page: Page) => page.getByRole("dialog", { name: "Compila con AI" });
const reviewShown = (page: Page) => expect(sheet(page).getByText(/Risposta di .* in [\d,.]+ s/)).toBeVisible();

async function ask(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Compila con AI" }).click();
  await expect(page).toHaveURL("/foods/new#ai-fill");
  await page.getByRole("button", { name: "Genera con IA Gemini" }).click();
  await reviewShown(page);
}

test("fills the empty fields: ask, choose which to take, apply, save, reload — it is there, marked as estimated", async ({ page, context }) => {
  const errors = watchErrors(page);
  const ai = await installFakeAi(context, YOGURT);
  await addKey(page);

  await startNewFood(page);
  // The button is secondary (not the one filled action of the view) and is in the first panel.
  await expect(page.getByRole("button", { name: "Compila con AI" })).toBeVisible();
  await shot(page, "aifill-editor");
  await page.getByRole("button", { name: "Compila con AI" }).click();
  await expect(sheet(page)).toBeVisible();
  await expect(page).toHaveURL("/foods/new#ai-fill");
  await expect(sheet(page).getByText("intero, vasetto da 150 g")).toBeVisible();
  await expect(sheet(page).getByText(/Nessun altro dato personale e nessuna foto/)).toBeVisible();
  await shot(page, "aifill-ask");
  await checkScreen(page, "ask");

  ai.hold = true;
  await page.getByRole("button", { name: "Genera con IA Gemini" }).click();
  await expect(page.getByText(/Chiedo all'AI…/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Annulla" })).toBeVisible();
  await shot(page, "aifill-sending");
  ai.hold = false;

  await reviewShown(page);
  // The key went in a header, the typed words as data, no picture.
  expect(ai.keys).toEqual([KEY, KEY]);
  // Two pinned models are asked at the same time.
  expect(ai.bodies).toHaveLength(2);
  expect(ai.bodies[0]).toContain("Yogurt greco");
  expect(ai.bodies[0]).toContain("intero, vasetto da 150 g");
  expect(ai.bodies[0]).not.toContain("inline_data");
  expect(page.url()).not.toContain(KEY);

  await expect(page.getByText("6 di 6 selezionati")).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(6);
  await expect(page.getByText("stimato dall'AI")).toHaveCount(6);
  await shot(page, "aifill-review");
  await checkScreen(page, "review");

  // Choose per field: reject two of the six (protein and the aisle).
  await page.getByRole("checkbox", { name: /Proteine/ }).uncheck();
  await page.getByRole("checkbox", { name: /Corsia/ }).uncheck();
  await expect(page.getByText("4 di 6 selezionati")).toBeVisible();
  await shot(page, "aifill-review-two-rejected");
  await page.getByRole("button", { name: "Applica" }).click();

  await expect(page).toHaveURL("/foods/new");
  await expect(page.getByText(/Applicate 4 modifiche dall'AI/)).toBeVisible();
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("120");
  await expect(page.getByLabel("Carboidrati (g)")).toHaveValue("20");
  await expect(page.getByLabel("Grassi (g)")).toHaveValue("1.2");
  await expect(page.getByLabel("Proteine (g)")).toHaveValue("");
  await expect(page.getByRole("region", { name: "Alimento" }).getByLabel("Corsia")).toHaveValue("");
  await expect(page.getByLabel("Prezzo (EUR)")).toHaveValue("2.30");
  await expect(page.getByText("Valori stimati dall'AI")).toBeVisible();
  await expect(page.getByRole("switch", { name: "Valori verificati" })).toHaveAttribute("aria-checked", "false");
  await expect(page.getByText(/Stimato/)).toBeVisible();
  await expect(sheet(page)).toBeHidden();
  await shot(page, "aifill-applied");

  // Applying wrote the draft, not the food: it survives a reload and nothing is saved until the person saves.
  await page.reload();
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("120");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Salvato «Yogurt greco»")).toBeVisible();

  await page.getByRole("link", { name: /Yogurt greco/ }).first().click();
  await page.reload();
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("120");
  await expect(page.getByLabel("Carboidrati (g)")).toHaveValue("20");
  await expect(page.getByLabel("Grassi (g)")).toHaveValue("1.2");
  await expect(page.getByLabel("Proteine (g)")).toHaveValue("");
  await expect(page.getByRole("region", { name: "Alimento" }).getByLabel("Corsia")).toHaveValue("");
  await expect(page.getByLabel("Prezzo (EUR)")).toHaveValue("2.30");
  await expect(page.getByText("Valori stimati dall'AI")).toBeVisible();
  await expect(page.getByRole("switch", { name: "Valori verificati" })).toHaveAttribute("aria-checked", "false");
  await expect(page.getByText(/Stimato/)).toBeVisible();
  await shot(page, "aifill-saved");
  expect(errors).toEqual([]);
});

test("the sheet is a route over an editor that stays: Back, Escape and a reload lose nothing, the page does not move", async ({ page, context }) => {
  const errors = watchErrors(page);
  await installFakeAi(context, YOGURT);
  await addKey(page);
  await startNewFood(page);
  await page.getByLabel("Energia (kcal)").fill("77");
  const scrolled = await page.evaluate(() => {
    window.scrollTo(0, 120);
    return window.scrollY;
  });
  // The capture strip is at the top of the editor: on a desktop it is above the scrolled page, and a click of Playwright would scroll it into view
  // first (that is the test moving the page, not the sheet). Press it with the keyboard, without scrolling to it.
  await page.getByRole("button", { name: "Compila con AI" }).evaluate((button) => (button as HTMLElement).focus({ preventScroll: true }));
  await page.keyboard.press("Enter");
  await expect(sheet(page)).toBeVisible();
  await expect(page).toHaveURL("/foods/new#ai-fill");
  expect(await page.evaluate(() => window.scrollY), "the page below did not scroll").toBe(scrolled);
  await checkScreen(page, "ask sheet");
  await shot(page, "aifill-sheet-ask");

  // Back (the browser's own) closes the sheet and the form is as it was; the focus returns to the button.
  await page.goBack();
  await expect(sheet(page)).toBeHidden();
  await expect(page).toHaveURL("/foods/new");
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("77");
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Yogurt greco");
  await expect(page.getByRole("button", { name: "Compila con AI" })).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);

  // Forward opens it again; Escape closes it.
  await page.goForward();
  await expect(sheet(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toBeHidden();
  await expect(page).toHaveURL("/foods/new");

  // Reloaded on the sheet's address: the draft comes back and the sheet is open over it.
  await page.getByRole("button", { name: "Compila con AI" }).click();
  await page.reload();
  await expect(sheet(page)).toBeVisible();
  await sheet(page).getByRole("button", { name: "Chiudi", exact: true }).click();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("77");
  expect(errors).toEqual([]);
});

test("the review works with the keyboard, accept all and reject all, and Apply needs one", async ({ page, context }) => {
  await installFakeAi(context, YOGURT);
  await addKey(page);
  await startNewFood(page);
  await ask(page);

  const rejectAll = page.getByRole("button", { name: "Rifiuta tutti" });
  const acceptAll = page.getByRole("button", { name: "Accetta tutti" });
  await rejectAll.click();
  await expect(page.getByText("0 di 6 selezionati")).toBeVisible();
  await expect(page.getByRole("button", { name: "Applica" })).toBeDisabled();
  // Space on a focused row toggles it, like any checkbox.
  const energy = page.getByRole("checkbox", { name: /Energia/ });
  await energy.focus();
  await page.keyboard.press("Space");
  await expect(page.getByText("1 di 6 selezionati")).toBeVisible();
  await expect(page.getByRole("button", { name: "Applica" })).toBeEnabled();
  await acceptAll.click();
  await expect(page.getByText("6 di 6 selezionati")).toBeVisible();
  await expect(acceptAll).toBeDisabled();

  // Only the energy: the other fields stay empty.
  await rejectAll.click();
  await energy.check();
  await page.getByRole("button", { name: "Applica" }).click();
  await expect(page.getByText(/Applicate 1 modifiche dall'AI/)).toBeVisible();
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("120");
  await expect(page.getByLabel("Carboidrati (g)")).toHaveValue("");
  await expect(page.getByLabel("Prezzo (EUR)")).toHaveValue("");
});

test("Discard leaves the form exactly as it was", async ({ page, context }) => {
  await installFakeAi(context, YOGURT);
  await addKey(page);
  await startNewFood(page);
  await ask(page);
  await sheet(page).getByRole("button", { name: "Scarta", exact: true }).click();
  await expect(sheet(page)).toBeHidden();
  await expect(page).toHaveURL("/foods/new");
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("");
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue("Yogurt greco");
});

test("values the person confirmed by hand are never offered: they are only mentioned", async ({ page, context }) => {
  await installFakeAi(context, { corrections: { kcal: { value: 130, reason: "dato più realistico" } }, confidence: "high" });
  await addKey(page);
  await startNewFood(page);
  await page.getByLabel("Energia (kcal)").fill("100");
  await page.getByLabel("Proteine (g)").fill("20");
  await page.getByRole("button", { name: "Compila con AI" }).click();
  await page.getByRole("switch", { name: "Compila i campi vuoti" }).click();
  await page.getByRole("switch", { name: "Stima il prezzo" }).click();
  await page.getByRole("button", { name: "Genera con IA Gemini" }).click();
  await reviewShown(page);
  await expect(sheet(page).getByText("Nessuna proposta")).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByText("Energia: 100 kcal → 130 kcal")).toBeVisible();
  await shot(page, "aifill-confirmed");
  await checkScreen(page, "review with a confirmed value");
  await sheet(page).getByRole("button", { name: "Chiudi", exact: true }).click();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("100");
});

test("a correction of a value not confirmed is offered as «corregge un valore», with the value it replaces", async ({ page, context }) => {
  await installFakeAi(context, { corrections: { kcal: { value: 130, reason: "dato più realistico" } }, confidence: "high" });
  await addKey(page);
  await startNewFood(page);
  await page.getByLabel("Energia (kcal)").fill("100");
  await page.getByLabel("Proteine (g)").fill("20");
  await page.getByRole("switch", { name: "Valori verificati" }).click();
  await page.getByRole("button", { name: "Compila con AI" }).click();
  await page.getByRole("switch", { name: "Compila i campi vuoti" }).click();
  await page.getByRole("switch", { name: "Stima il prezzo" }).click();
  await page.getByRole("button", { name: "Genera con IA Gemini" }).click();
  const row = page.getByRole("checkbox", { name: /Energia/ }).locator("xpath=ancestor::label");
  await expect(row).toContainText("corregge un valore");
  await expect(row).toContainText("100 kcal");
  await expect(row).toContainText("130 kcal");
  await shot(page, "aifill-correction");
  await page.getByRole("button", { name: "Applica" }).click();
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("130");
  await expect(page.getByLabel("Proteine (g)")).toHaveValue("20");
});

test("without a key it says why and the link opens the AI keys", async ({ page }) => {
  await startNewFood(page);
  await page.getByRole("button", { name: "Compila con AI" }).click();
  await expect(page.getByText("Serve una chiave AI")).toBeVisible();
  await shot(page, "aifill-nokey");
  await checkScreen(page, "no key");
  await page.getByRole("link", { name: "Aggiungi la chiave nelle Impostazioni" }).click();
  await expect(page).toHaveURL("/settings/ai");
  await expect(page.getByLabel("Chiave", { exact: true })).toBeVisible();
});

test("a quota error is one readable line with Retry; stopping the wait changes nothing", async ({ page, context }) => {
  await addKey(page);
  let calls = 0;
  await context.route(/^https:\/\/generativelanguage\.googleapis\.com\//, async (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "x-goog-api-key, content-type", "content-type": "application/json" };
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    calls++;
    if (calls <= 4) return route.fulfill({ status: 429, headers, body: JSON.stringify({ error: { message: "quota" } }) });
    return route.fulfill({ status: 200, headers, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(YOGURT) }] } }], modelVersion: "gemini-fake-001" }) });
  });
  await startNewFood(page);
  await page.getByRole("button", { name: "Compila con AI" }).click();
  await page.getByRole("button", { name: "Genera con IA Gemini" }).click();
  await expect(page.getByText("Non sono riuscito a compilare")).toBeVisible();
  await expect(page.getByText(/Il servizio AI ha finito la quota/)).toBeVisible();
  await shot(page, "aifill-error");
  await checkScreen(page, "error");
  await page.getByRole("button", { name: "Riprova" }).click();
  await reviewShown(page);
});

test("a malformed answer is put aside with a message and nothing is applied", async ({ page, context }) => {
  await addKey(page);
  await context.route(/^https:\/\/generativelanguage\.googleapis\.com\//, async (route) => {
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "x-goog-api-key, content-type", "content-type": "application/json" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    return route.fulfill({ status: 200, headers, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: "Mi dispiace, non posso aiutarti." }] } }], modelVersion: "gemini-fake-001" }) });
  });
  await startNewFood(page);
  await page.getByRole("button", { name: "Compila con AI" }).click();
  await page.getByRole("button", { name: "Genera con IA Gemini" }).click();
  await expect(page.getByText("La risposta del servizio AI non è leggibile.")).toBeVisible();
  await page.getByRole("button", { name: "Cambia cosa chiedere" }).click();
  await sheet(page).getByRole("button", { name: "Chiudi", exact: true }).click();
  await expect(page.getByLabel("Energia (kcal)")).toHaveValue("");
});

test("offline it says so and asks nothing; back online it works", async ({ page, context }) => {
  const ai = await installFakeAi(context, YOGURT);
  await addKey(page);
  await startNewFood(page);
  await page.getByRole("button", { name: "Compila con AI" }).click();
  await expect(page.getByRole("button", { name: "Genera con IA Gemini" })).toBeEnabled();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Genera con IA Gemini" }).click();
  await expect(page.getByText(/Sei offline/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Genera con IA Gemini" })).toBeDisabled();
  await shot(page, "aifill-offline");
  expect(ai.bodies).toHaveLength(0);
  await context.setOffline(false);
  await expect(page.getByRole("button", { name: "Genera con IA Gemini" })).toBeEnabled();
  await page.getByRole("button", { name: "Genera con IA Gemini" }).click();
  await reviewShown(page);
});

test("the review and the form in every palette (for looking at by eye: runs only when E2E_SHOTS is set)", async ({ page, context }) => {
  test.skip(process.env["E2E_SHOTS"] === undefined, "screenshots only");
  await installFakeAi(context, YOGURT);
  await addKey(page);
  for (const palette of ["forest", "minimal", "vivid"]) {
    await page.evaluate(([p]) => {
      localStorage.setItem("sinew.palette", p ?? "forest");
      localStorage.removeItem("sinew.draft./foods/new");
    }, [palette]);
    await startNewFood(page);
    await ask(page);
    await page.getByRole("checkbox", { name: /Proteine/ }).uncheck();
    await shot(page, `${palette}-aifill-review`);
    expect(await axeViolations(page), `${palette}: axe`).toEqual([]);
    await page.getByRole("button", { name: "Applica" }).click();
    await expect(page.getByText(/Applicate 5 modifiche dall'AI/)).toBeVisible();
    await shot(page, `${palette}-aifill-applied`);
  }
});

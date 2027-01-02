import { expect, test, type Page } from "./support/test";
import { pickDay } from "./support/pick-day";
import { axeViolations } from "./support/axe";
import { ATHLETE, dayAt, GRANA, installFakeIcu, installFakeOff, KEY, PASTA, SUGO, type OffProduct } from "./support/chain-fakes";
import { ids, kitchenBackup } from "./support/kitchen-backup";
import { importBackup, openChartTable, noSidewaysScroll, shot, watchErrors } from "./support/page-checks";
import { weekdayIndex as todayWeekdayIndex } from "./support/clock";

/*
  THE CHAIN of the person who uses the app every day, through the real screens and nothing seeded between the steps:
  Open Food Facts -> Foods -> a Recipe -> the Meal Plan -> Pantry -> Shopping list -> a purchase (undone and done again) ->
  what was eaten -> Check-in and intervals.icu -> Progress. SNW-284.

  Every expected number below is worked out BY HAND from the invented data here, never read back from the app or from the
  domain. The working is written next to each step. All food values are per 100 g:

    pasta   350 kcal   P 12    C 72     F 1,5    fibre NOT KNOWN (null)     pack 500 g   (Open Food Facts)
    sauce    50 kcal   P 1,5   C 8      F 1,5                               pack 400 g
    grana   400 kcal   P 33    C 0,5    F NOT KNOWN (null)                  pack 150 g

  Recipe "Pasta al sugo finta", 2 servings: 160 g pasta + 200 g sauce.
    kcal  160 x 3,5 + 200 x 0,5   = 560 + 100   = 660   -> 330 a serving
    P     160 x 0,12 + 200 x 0,015 = 19,2 + 3    = 22,2  -> 11,1
    C     160 x 0,72 + 200 x 0,08  = 115,2 + 16  = 131,2 -> 65,6
    F     160 x 0,015 + 200 x 0,015 = 2,4 + 3    = 5,4   -> 2,7

  The plan (today is D0; the shopping list reads D0 to D+6):
    D0  lunch   1 serving of the recipe        pasta 80 g,  sauce 100 g
    D0  snack   grana 40 g                     (160 kcal, P 13,2, C 0,2, F unknown)
    D+1 lunch   2 servings of the recipe       pasta 160 g, sauce 200 g
    D+2 dinner  pasta 100 g
    To buy, 7 days: pasta 80 + 160 + 100 = 340 g, sauce 100 + 200 = 300 g, grana 40 g.

  At home, counted ("ho contato"): pasta 100 g. So the list is:
    pasta   340 - 100 = 240 g missing -> 1 pack of 500 g;   sauce 300 g -> 1 pack of 400 g;   grana 40 g -> 1 pack of 150 g.
  Pasta priced 1,20 a pack by hand: total 1,20 and two rows without a price (the total is a lower bound).
  Buying the pasta: 100 + 500 = 600 g at home. Undone: 100 g again. Done again: 600 g.
*/

const SERVINGS = 2;
const RECIPE = "Pasta al sugo finta";


const rowOf = (page: Page, name: string) => page.getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) }).first();

/** The test fails on any request that leaves for a host that is not ours, Open Food Facts or intervals.icu. */
function watchHosts(page: Page): string[] {
  const strangers: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol === "data:" || url.protocol === "blob:") return;
    if (url.hostname === "localhost" || url.hostname.endsWith("openfoodfacts.org") || url.hostname === "intervals.icu") return;
    strangers.push(`${request.method()} ${request.url()}`);
  });
  return strangers;
}

type Slot = "Colazione" | "Pranzo" | "Cena" | "Spuntino";

/** Adds a food (with a quantity in grams) or a recipe (with servings) to a meal of a day, through the day view and its "add" sheet. */
async function addToPlan(page: Page, what: { readonly offset: number; readonly slot: Slot; readonly name: string; readonly grams?: string; readonly servings?: string }): Promise<void> {
  await page.goto(`/meals?view=day&date=${dayAt(what.offset)}`);
  await expect(page.getByRole("heading", { level: 1, name: "Piano pasti" })).toBeVisible();
  await page.getByRole("link", { name: `Aggiungi alimento a ${what.slot}` }).click();
  await page.getByRole("searchbox", { name: "Cerca un alimento o una ricetta" }).fill(what.name);
  await page.getByRole("button", { name: what.name, exact: true }).click();
  if (what.grams !== undefined) await page.getByLabel("Quantità").fill(what.grams);
  if (what.servings !== undefined) await page.getByLabel("Porzioni").fill(what.servings);
  await page.getByRole("button", { name: /^Aggiungi a / }).click();
  await expect(page.getByText(`Aggiunto: ${what.name}.`)).toBeVisible();
}

/** The meal (section) of the day view with this name. */
/** One bar of the day view's goal bars (what was eaten): `kcal` is the big energy figure, the others are the macros. */
const eatenOf = (page: Page, key: "kcal" | "protein" | "carbs" | "fat") => page.getByRole("region", { name: "Obiettivi del giorno" }).locator(`[data-key="${key}"]`);
const meal = (page: Page, slot: Slot) => page.locator("section", { has: page.getByRole("heading", { name: slot, exact: true }) });

/** The weight card of Progress, with the 7-day mean, the change from the week before and the days that have a weight. */
async function expectProgress(page: Page, expected: { readonly average: string; readonly change: string; readonly days: string }): Promise<void> {
  await expect(page.getByRole("heading", { level: 1, name: "Progressi" })).toBeVisible();
  const weight = page.getByRole("heading", { name: "Peso", exact: true }).locator("xpath=ancestor::section[1]");
  await expect(weight.locator("dt", { hasText: "Media degli ultimi 7 giorni" }).locator("+ dd")).toContainText(expected.average);
  await expect(weight.locator("dt", { hasText: "Sulla settimana prima" }).locator("+ dd")).toHaveText(expected.change);
  await expect(weight.locator("dt", { hasText: "Giorni con una pesata" }).locator("+ dd")).toHaveText(expected.days);
}

/**
 * What was eaten, over the two logged days (D0 490 kcal, D-1 510 kcal):
 *   kcal   (490 + 510) / 2 = 500
 *   P      D0 11,1 + 13,2 = 24,3;  D-1 12 + 13,2 = 25,2;  mean 24,75 -> 25
 *   C      D0 65,6 + 0,2 = 65,8;   D-1 72 + 0,2 = 72,2;   mean 69
 *   F      the grana's fat is unknown, so only the known part: D0 2,7, D-1 1,5, mean 2,1 -> 2, and said to be incomplete
 *          (known share of the energy: D0 330/490 = 0,67, D-1 350/510 = 0,69, both under 0,8).
 */
async function expectEaten(page: Page): Promise<void> {
  const eaten = page.getByRole("heading", { name: "Alimentazione consumata" }).locator("xpath=ancestor::section[1]");
  await expect(eaten.locator("dt", { hasText: "Giorni con pasti registrati" }).locator("+ dd")).toHaveText("2 su 30");
  await expect(eaten).toContainText("500 kcal/giorno");
  await expect(eaten).not.toContainText("500 kcal/giorno · dato incompleto");
  await expect(eaten).toContainText("25 g/giorno");
  await expect(eaten).toContainText("69 g/giorno");
  await expect(eaten).toContainText("2 g/giorno · dato incompleto");
}

/** Types weigh-ins in the Check-in form, one by one, like a person: [days from today, weight as typed]. */
async function typeWeights(page: Page, weights: readonly (readonly [number, string])[]): Promise<void> {
  await page.goto("/checkin");
  await expect(page.getByRole("heading", { level: 1, name: "Check-in" })).toBeVisible();
  const history = page.getByRole("region", { name: "Pesate precedenti" });
  /** Every weigh-in the history holds: the recent rows, or the total the folded section announces when there are older ones. */
  const stored = async (): Promise<number> => {
    const all = await history.getByText(/^Tutte le pesate \(\d+\)$/).allInnerTexts();
    if (all.length > 0) return Number(/\((\d+)\)/.exec(all[0] ?? "")?.[1]);
    return history.getByRole("list").first().locator(":scope > li").count();
  };
  for (const [offset, text] of weights) {
    // The count right after a page load can be read while the list is still being drawn: take it once it has stopped changing.
    let before = await stored();
    for (let steady = 0; steady < 3; ) {
      await page.waitForTimeout(150);
      const now = await stored();
      steady = now === before ? steady + 1 : 0;
      before = now;
    }
    await pickDay(page.getByRole("main"), dayAt(offset));
    await page.getByLabel("Peso (kg)").fill(text);
    await page.locator("form").getByRole("button", { name: "Salva", exact: true }).click();
    // Each weigh-in is on a new day, so the history grows by one: that, and not a message that may still be on screen, says it was written.
    await expect.poll(stored).toBe(before + 1);
  }
}

/** Finds a product on Open Food Facts (by name, like a person), looks at the preview and imports it. Returns after the save. */
async function importFromOff(page: Page, product: OffProduct): Promise<void> {
  await page.goto("/foods/off");
  await page.getByLabel("Nome o codice a barre").fill(product.query);
  await page.getByRole("button", { name: "Cerca", exact: true }).click();
  await page.getByRole("link", { name: new RegExp(product.name) }).click();
  await expect(page).toHaveURL(`/foods/off/${product.code}`);
  await page.getByRole("button", { name: "Modifica", exact: true }).click();
  await expect(page).toHaveURL(`/foods/new?off=${product.code}`);
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText(`Salvato «${product.name}»`)).toBeVisible();
}

test("the whole chain, from Open Food Facts to Progress, keeps every quantity and survives reloads and the lack of a network", async ({ page, context }) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  const strangers = watchHosts(page);
  const off = await installFakeOff(context);
  const icu = await installFakeIcu(page);

  // ================================================================ 1. Open Food Facts -> Foods
  await test.step("Open Food Facts: three products are previewed and imported into Foods", async () => {
    await page.goto("/foods/off");
    await page.getByLabel("Nome o codice a barre").fill(PASTA.query);
    await page.getByRole("button", { name: "Cerca", exact: true }).click();
    await page.getByRole("link", { name: new RegExp(PASTA.name) }).click();
    await expect(page).toHaveURL(`/foods/off/${PASTA.code}`);
    // The preview says what the source does not know, and the pack it knows.
    await expect(page.locator("dt", { hasText: "Fibre" }).locator("+ dd")).toHaveText("Mancante");
    await expect(page.getByText("Una confezione: 500 g")).toBeVisible();
    await page.getByRole("button", { name: "Modifica", exact: true }).click();
    await expect(page.getByLabel("Energia (kcal)")).toHaveValue("350");
    await expect(page.getByLabel("Fibre (g)")).toHaveValue("");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await expect(page.getByText(`Salvato «${PASTA.name}»`)).toBeVisible();
    await importFromOff(page, SUGO);
    await importFromOff(page, GRANA);
    expect(off.length).toBeGreaterThan(0);
  });
  // ================================================================ 2. Foods: what was imported is there, with the pack and the unknown kept unknown
  await test.step("Foods: the three foods are listed with their numbers, the null stays null and the pack is kept, also after a reload", async () => {
    await page.goto("/foods");
    const food = (name: string) => page.getByRole("listitem").filter({ has: page.getByRole("link", { name: new RegExp(name) }) });
    await expect(food(PASTA.name)).toContainText("350\u00a0kcal");
    await expect(food(PASTA.name)).toContainText("P\u00a012 · C\u00a072 · G\u00a01,5");
    await expect(food(SUGO.name)).toContainText("50\u00a0kcal");
    await expect(food(SUGO.name)).toContainText("P\u00a01,5 · C\u00a08 · G\u00a01,5");
    // The fat of the grana is not known: it says "?", never 0.
    await expect(food(GRANA.name)).toContainText("400\u00a0kcal");
    await expect(food(GRANA.name)).toContainText("P\u00a033 · C\u00a00,5 · G\u00a0?");
    await page.reload();
    await expect(food(GRANA.name)).toContainText("G ?");
    for (const [name, fibre, pack] of [
      [PASTA.name, "", "500"],
      [SUGO.name, "1.5", "400"],
      [GRANA.name, "", "150"],
    ] as const) {
      await page.getByRole("link", { name: new RegExp(name) }).click();
      await expect(page.getByLabel("Una confezione")).toHaveValue(pack);
      await expect(page.getByLabel("Fibre (g)")).toHaveValue(fibre);
      await page.goto("/foods");
    }
    await page.getByRole("link", { name: new RegExp(GRANA.name) }).click();
    await expect(page.getByLabel("Grassi (g)", { exact: true })).toHaveValue("");
    await expect(page.getByLabel("Proteine (g)")).toHaveValue("33");
  });

  // ================================================================ 3. Recipe
  await test.step("Recipe: 160 g pasta and 200 g sauce for 2 servings; the totals are the hand-worked ones", async () => {
    await page.goto("/recipes/new");
    await page.getByLabel("Nome", { exact: true }).fill(RECIPE);
    await page.getByLabel("Porzioni").fill(String(SERVINGS));
    for (const name of [PASTA.name, SUGO.name]) {
      await page.getByLabel("Aggiungi un ingrediente").fill(name);
      await page.getByRole("button", { name: new RegExp(name) }).click();
    }
    const rows = page.locator("li", { has: page.getByLabel("Quantità") });
    await rows.filter({ hasText: PASTA.name }).getByLabel("Quantità").fill("160");
    await rows.filter({ hasText: SUGO.name }).getByLabel("Quantità").fill("200");
    const total = (label: string) => page.locator("dt", { hasText: label }).first().locator("+ dd");
    await expect(total("Energia")).toHaveText("330 kcal");
    await expect(total("Proteine")).toHaveText("11,1 g");
    await expect(total("Carboidrati")).toHaveText("65,6 g");
    await expect(total("Grassi")).toHaveText("2,7 g");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await expect(page.getByText(`Salvato «${RECIPE}»`)).toBeVisible();
    await page.reload();
    const listed = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: new RegExp(RECIPE) }) });
    await expect(listed).toContainText("Porzioni: 2 · ingredienti: 2");
    await expect(listed).toContainText("330 kcal");
  });
  // ================================================================ 4. Meal Plan
  await test.step("Meal Plan: the recipe and the foods are planned for three days; quantities, kcal and macros are the hand-worked ones", async () => {
    await addToPlan(page, { offset: 0, slot: "Pranzo", name: RECIPE, servings: "1" });
    await addToPlan(page, { offset: 0, slot: "Spuntino", name: GRANA.name, grams: "40" });
    await addToPlan(page, { offset: 1, slot: "Pranzo", name: RECIPE, servings: "2" });
    // Pasta is planned for 80 g and then corrected to 100 g from the entry's own sheet.
    await addToPlan(page, { offset: 2, slot: "Cena", name: PASTA.name, grams: "80" });
    await expect(meal(page, "Cena")).toContainText("80 g");
    await meal(page, "Cena").getByRole("link", { name: PASTA.name, exact: true }).click();
    await page.getByLabel("Quantità").fill("100");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await expect(page.getByText(`Aggiornato: ${PASTA.name}.`)).toBeVisible();
    await expect(meal(page, "Cena")).toContainText("100 g");
    await expect(meal(page, "Cena")).toContainText("350 kcal");

    // D+1: two servings of the recipe = 660 kcal.
    await page.goto(`/meals?view=day&date=${dayAt(1)}`);
    await expect(meal(page, "Pranzo")).toContainText("2 porz.");
    await expect(meal(page, "Pranzo")).toContainText("660 kcal");

    // D0: 330 + 160 = 490 kcal, P 11,1 + 13,2 = 24,3, C 65,6 + 0,2 = 65,8, F 2,7 and the grana's fat is unknown: at least 2,7.
    await page.goto("/meals?view=day");
    await expect(meal(page, "Pranzo")).toContainText("1 porz.");
    await expect(meal(page, "Pranzo")).toContainText("330 kcal");
    await expect(meal(page, "Spuntino")).toContainText("40 g");
    await expect(meal(page, "Spuntino")).toContainText("160 kcal");
    await expect(meal(page, "Spuntino")).toContainText("P 13 g");
    await expect(meal(page, "Spuntino")).not.toContainText(/· G \d/);
    // The day view says the planned energy once, under the goal bars; the planned macros and fibre of the day are in the details (SNW-7902).
    await expect(page.getByText("Pianificato 490 kcal")).toBeVisible();
    await expect(meal(page, "Pranzo")).toContainText("P 11 g");
    await page.goto("/meals?view=day&detail=1");
    const planned = page.getByRole("region", { name: "Pianificato" });
    const macro = (label: string) => planned.locator("dl > div").filter({ has: page.locator("dt", { hasText: label }) });
    await expect(macro("Proteine")).toContainText("24 g");
    await expect(macro("Carboidrati")).toContainText("66 g");
    await expect(macro("Grassi")).toContainText("almeno 3 g");
    // Fibre: only the sauce has it (100 g of the lunch x 1,5 % = 1,5 g, shown rounded): a lower bound.
    await expect(macro("Fibre")).toContainText("almeno 2 g");

    // The week: the days of this week that have something planned (the Monday-to-Sunday week of today) show their kcal.
    const weekdayIndex = todayWeekdayIndex();
    const plannedDaysThisWeek = [0, 1, 2].filter((offset) => weekdayIndex + offset <= 6).length;
    await page.goto("/meals?view=week");
    await expect(page.getByRole("article")).toHaveCount(7);
    await expect(page.locator("article:not([data-empty])")).toHaveCount(plannedDaysThisWeek);
    await expect(page.locator("article[data-today]")).toContainText("490");
    await shot(page, "chain-plan-week");

    // Everything is still there after a reload.
    await page.reload();
    await expect(page.locator("article[data-today]")).toContainText("490");
    await page.goto(`/meals?view=day&date=${dayAt(2)}`);
    await expect(meal(page, "Cena")).toContainText("100 g");
  });
  // ================================================================ 5. Pantry: "I counted 100 g of pasta"
  await test.step("Pantry: a count of 100 g of pasta is the stock; the plan reserves it and shows what is missing", async () => {
    await page.goto("/pantry");
    await expect(page.getByRole("heading", { level: 1, name: "Dispensa" })).toBeVisible();
    // Nothing is at home yet, but the plan already asks for pasta: the food is there with what to buy (340 g in 7 days).
    await expect(rowOf(page, PASTA.name)).toContainText("Da comprare: 340 g");
    await rowOf(page, PASTA.name).getByRole("link").click();
    await expect(page.getByText("In casa").locator("+ dd")).toHaveText("0 g");
    await page.getByRole("link", { name: "Ho contato" }).click();
    const count = page.getByRole("dialog");
    await count.getByLabel("Quantità").fill("100");
    await count.getByRole("button", { name: "Aggiorna la scorta" }).click();
    await expect(count).toBeHidden();
    await expect(page.getByText("Scorta corretta.")).toBeVisible();
    await expect(page.getByText("In casa").locator("+ dd")).toHaveText("100 g");
    await page.goto("/pantry");
    // At home 100 g; the plan takes 340 g in the week: 100 g are reserved from the stock, 240 g are missing.
    await expect(rowOf(page, PASTA.name)).toContainText("100 g");
    await expect(rowOf(page, PASTA.name)).toContainText("Riservato dal piano: 100 g");
    await expect(rowOf(page, PASTA.name)).toContainText("Da comprare: 240 g");
    await expect(rowOf(page, SUGO.name)).toContainText("Da comprare: 300 g");
    await expect(rowOf(page, GRANA.name)).toContainText("Da comprare: 40 g");
  });

  // ================================================================ 6. Shopping list
  await test.step("Shopping list: built from the plan minus the pantry, in packs and with the cost; a purchase moves into the pantry, is undone and done again", async () => {
    await page.goto("/shopping");
    await expect(page.getByRole("heading", { level: 1, name: "Lista della spesa" })).toBeVisible();
    await expect(rowOf(page, PASTA.name)).toContainText("1 confezione");
    await expect(rowOf(page, PASTA.name)).toContainText("500 g");
    await expect(rowOf(page, PASTA.name)).toContainText("Servono 340 g, la dispensa ne copre 100 g");
    await expect(rowOf(page, SUGO.name)).toContainText("1 confezione");
    await expect(rowOf(page, SUGO.name)).toContainText("400 g");
    await expect(rowOf(page, SUGO.name)).toContainText("Servono 300 g");
    await expect(rowOf(page, GRANA.name)).toContainText("1 confezione");
    await expect(rowOf(page, GRANA.name)).toContainText("150 g");
    await expect(rowOf(page, GRANA.name)).toContainText("Servono 40 g");
    await expect(page.getByText("Costo non noto: aggiungi i prezzi.")).toBeVisible();

    // A price typed by hand: 1,20 a pack of pasta. The total is that, and says two prices are missing.
    await rowOf(page, PASTA.name).getByRole("link", { name: PASTA.name }).click();
    const priceSheet = page.getByRole("dialog");
    await priceSheet.getByLabel("Prezzo in euro").fill("1,20");
    await priceSheet.getByRole("radio", { name: "a confezione" }).check();
    await priceSheet.getByRole("button", { name: "Salva il prezzo" }).click();
    await expect(priceSheet.getByText("Prezzo salvato.")).toBeVisible();
    await priceSheet.getByRole("button", { name: "Chiudi" }).click();
    await expect(rowOf(page, PASTA.name)).toContainText("1,20");
    await expect(page.getByText("Totale", { exact: true }).locator("..")).toContainText("1,20");
    await expect(page.getByText("Mancano 2 prezzi: il totale è un minimo.")).toBeVisible();
    await shot(page, "chain-shopping");

    // Tick the pasta and undo it at once from the snackbar: the row is back, still 100 g at home.
    await page.getByRole("button", { name: `Comprato: ${PASTA.name}` }).click();
    await expect(page.getByText(`Comprato: ${PASTA.name}. È in dispensa.`)).toBeVisible();
    await expect(page.getByRole("button", { name: `Comprato: ${PASTA.name}` })).toHaveCount(0);
    await page.getByRole("button", { name: "Annulla", exact: true }).click();
    await expect(page.getByRole("button", { name: `Comprato: ${PASTA.name}` })).toBeVisible();
    await expect(rowOf(page, PASTA.name)).toContainText("Servono 340 g, la dispensa ne copre 100 g");
    // Tick it again: it is at home (100 + 500 = 600 g) and leaves the list.
    await page.getByRole("button", { name: `Comprato: ${PASTA.name}` }).click();
    await expect(page.getByRole("button", { name: `Comprato: ${PASTA.name}` })).toHaveCount(0);
    await page.goto("/pantry");
    await expect(rowOf(page, PASTA.name)).toContainText("600 g");
    // Undo (from the history of the food, as a person who left the list would): 100 g again.
    await rowOf(page, PASTA.name).getByRole("link").click();
    await expect(page.getByText("In casa").locator("+ dd")).toHaveText("600 g");
    await page.getByText(/^Storico \(/).click();
    await page.getByRole("button", { name: /^Annulla Acquisto/ }).click();
    await expect(page.getByText("In casa").locator("+ dd")).toHaveText("100 g");
    await page.goto("/shopping");
    await expect(rowOf(page, PASTA.name)).toContainText("1 confezione");
    await expect(rowOf(page, PASTA.name)).toContainText("500 g");
    // And done again.
    await page.getByRole("button", { name: `Comprato: ${PASTA.name}` }).click();
    await expect(page.getByRole("button", { name: `Comprato: ${PASTA.name}` })).toHaveCount(0);
    await page.goto("/pantry");
    await expect(rowOf(page, PASTA.name)).toContainText("600 g");
    // 600 g at home against 340 g planned: all reserved, nothing to buy. The other two are still to buy.
    await expect(rowOf(page, PASTA.name)).toContainText("Riservato dal piano: 340 g");
    await expect(rowOf(page, PASTA.name)).not.toContainText("Da comprare");

    // A reload in the middle of the chain: the purchase is still there.
    await page.reload();
    await expect(rowOf(page, PASTA.name)).toContainText("600 g");
    await page.goto("/shopping");
    await expect(page.getByRole("button", { name: `Comprato: ${PASTA.name}` })).toHaveCount(0);
    await expect(page.getByRole("button", { name: `Comprato: ${SUGO.name}` })).toBeVisible();
    await expect(page.getByRole("button", { name: `Comprato: ${GRANA.name}` })).toBeVisible();
    await expect(page.getByText("Comprati oggi (1)")).toBeVisible();
  });
  // ================================================================ 7. What was actually eaten (written OFFLINE)
  await test.step("Eaten: with no network, yesterday is planned and today and yesterday are marked eaten; the numbers are the hand-worked ones", async () => {
    // Every screen used here has been opened once online, so the installed app can serve it.
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);

    // Yesterday: pasta 100 g for dinner (350 kcal) and grana 40 g as a snack (160 kcal) = 510 kcal.
    await addToPlan(page, { offset: -1, slot: "Cena", name: PASTA.name, grams: "100" });
    await addToPlan(page, { offset: -1, slot: "Spuntino", name: GRANA.name, grams: "40" });
    await meal(page, "Cena").getByRole("button", { name: "Segna mangiato" }).click();
    await meal(page, "Spuntino").getByRole("button", { name: "Segna mangiato" }).click();
    await expect(page.getByRole("button", { name: "Mangiato", exact: true })).toHaveCount(2);
    // The goal bars say what was eaten: the energy once, each macro under its own name (no limits are set here, so just the figures).
    await expect(eatenOf(page, "kcal")).toContainText("510 kcal");
    await expect(eatenOf(page, "fat")).toContainText("almeno 2 g");

    // Today: the recipe's serving and the grana are marked eaten: 330 + 160 = 490 kcal, P 24,3, C 65,8, F at least 2,7.
    await page.goto("/meals?view=day");
    await meal(page, "Pranzo").getByRole("button", { name: "Segna mangiato" }).click();
    await meal(page, "Spuntino").getByRole("button", { name: "Segna mangiato" }).click();
    await expect(page.getByRole("button", { name: "Mangiato", exact: true })).toHaveCount(2);
    await expect(eatenOf(page, "kcal")).toContainText("490 kcal");
    await expect(eatenOf(page, "protein")).toContainText("24 g");
    await expect(eatenOf(page, "carbs")).toContainText("66 g");
    await expect(eatenOf(page, "fat")).toContainText("almeno 3 g");

    // The plan now says what is STILL to eat: the pasta of D+1 (160 g) and D+2 (100 g) = 260 g reserved (the 80 g and the 100 g
    // eaten are no longer planned), and the sauce of D+1 (200 g) is to buy. The grana was eaten, so nothing of it is planned.
    await page.goto("/pantry");
    await expect(rowOf(page, PASTA.name)).toContainText("Riservato dal piano: 260 g");
    await expect(rowOf(page, SUGO.name)).toContainText("Da comprare: 200 g");
    // And what was eaten has left the pantry (the ledger folds by day, so yesterday's 100 g of pasta, eaten before anything was
    // counted or bought, are "eaten beyond the recorded stock"; today's 80 g come out of the stock):
    //   pasta  100 (counted) + 500 (bought) - 80 (today's serving) = 520 g at home, and 100 g (yesterday) beyond the stock;
    //   grana  never in stock: 0 g at home, 40 g (yesterday) + 40 g (today) = 80 g beyond the stock.
    await expect(rowOf(page, PASTA.name)).toContainText("520 g");
    await expect(rowOf(page, PASTA.name)).toContainText("Consumato oltre la scorta registrata: 100 g");
    await expect(rowOf(page, GRANA.name)).toContainText("0 g");
    await expect(rowOf(page, GRANA.name)).toContainText("Consumato oltre la scorta registrata: 80 g");
    await page.goto("/shopping");
    await expect(rowOf(page, SUGO.name)).toContainText("Servono 200 g");
    await expect(page.getByRole("button", { name: `Comprato: ${GRANA.name}` })).toHaveCount(0);
    await expect(page.getByRole("button", { name: `Comprato: ${PASTA.name}` })).toHaveCount(0);

    // Two weigh-ins typed with no network: yesterday 72 and today 72,2.
    await typeWeights(page, [[-1, "72"], [0, "72,2"]]);
    await expect(page.getByRole("region", { name: "Pesate precedenti" })).toContainText("72 kg");

    // Back online: a reload keeps everything that was written while offline.
    await context.setOffline(false);
    await page.goto("/meals?view=day");
    await expect(page.getByRole("button", { name: "Mangiato", exact: true })).toHaveCount(2);
    await expect(eatenOf(page, "kcal")).toContainText("490 kcal");
    await page.goto(`/meals?view=day&date=${dayAt(-1)}`);
    await expect(page.getByRole("button", { name: "Mangiato", exact: true })).toHaveCount(2);
    await expect(eatenOf(page, "kcal")).toContainText("510 kcal");
    await page.goto("/checkin");
    await expect(page.getByRole("region", { name: "Pesate precedenti" })).toContainText("72,2 kg");
  });
  // ================================================================ 8. Check-in
  await test.step("Check-in: the other five weigh-ins are typed; Progress shows the hand-worked trend and the eaten summary", async () => {
    await typeWeights(page, [[-13, "73"], [-10, "72,8"], [-8, "72,6"], [-6, "72,4"], [-3, "72,2"]]);
    await page.goto("/progress");
    await expectProgress(page, { average: "72,2 kg", change: "−0,6 kg", days: "7 su 30" });
    await expectEaten(page);
  });

  // ================================================================ 9. intervals.icu (read only)
  await test.step("intervals.icu: connected with an invented key, only GET requests; an imported weight never replaces a typed one, and the device's kcal are not added to what was eaten", async () => {
    await page.goto("/intervals");
    await expect(page.getByText("Collega intervals.icu")).toBeVisible();
    expect(icu).toEqual([]);
    await page.getByRole("link", { name: "Collega", exact: true }).click();
    await page.getByLabel("ID atleta").fill(ATHLETE);
    await page.getByLabel("Chiave API").fill(KEY);
    await page.getByRole("button", { name: "Salva e collega" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "intervals.icu" })).toBeVisible();
    await expect(page.getByText(/Ultimo aggiornamento/)).toBeVisible();
    await expect(rowOf(page, "Attività")).toContainText("1");
    // One read is three GETs (workouts, activities, wellness). Wait until it is over: leaving the page would stop it.
    await expect.poll(() => icu.length).toBe(3);
    await expect(page.getByRole("button", { name: "Aggiorna ora" })).toBeVisible();

    // Weight import is off by default: no weight came in. Switch it on and read again.
    await page.goto("/intervals/connect");
    await page.getByRole("switch", { name: "Importa il peso da intervals.icu" }).click();
    await page.goto("/intervals");
    await page.getByRole("button", { name: "Aggiorna ora" }).click();
    await expect.poll(() => icu.length).toBe(6);
    await expect(page.getByRole("button", { name: "Aggiorna ora" })).toBeVisible();
    await expect(page.getByText(/^Nuovi o cambiati: \d+\.$/)).toBeVisible();

    // Two weights came in (D-2 and D-4). D-1 had a typed weight: intervals.icu's 71 did not replace the typed 72.
    await page.goto("/intervals/wellness");
    const imported = page.getByRole("list", { name: "Peso", exact: true });
    await expect(imported).toContainText("72,6 kg");
    await expect(imported).toContainText("72,3 kg");
    await expect(imported).not.toContainText("71 kg");
    await expect(page.getByText(/Sinew non li somma al consumo delle attività/)).toBeVisible();
    await page.goto("/intervals/issues");
    await expect(page.getByText("C'è già una pesata di quel giorno: vale quella")).toBeVisible();
    await expect(page.getByText(`Giorno ${dayAt(-1)}`)).toBeVisible();

    // In the Check-in the typed weight of D-1 is the one on the page; the two imported ones are marked as coming from intervals.icu.
    await page.goto("/checkin");
    const history = page.getByRole("region", { name: "Pesate precedenti" });
    const fromIcu = history.getByRole("listitem").filter({ hasText: "intervals.icu" });
    await expect(fromIcu).toHaveCount(2);
    await expect(fromIcu.nth(0)).toContainText("72,6 kg");
    await expect(fromIcu.nth(1)).toContainText("72,3 kg");
    await expect(history.getByRole("listitem").filter({ hasText: "Digitato" }).filter({ hasText: "72 kg" })).toHaveCount(1);
    await expect(history).not.toContainText("71 kg");

    // The trend now counts D-2 (72,6) and D-4 (72,3) from intervals.icu, and the typed 72 of D-1, not intervals.icu's 71:
    // the week is 72,4 + 72,3 + 72,2 + 72,6 + 72 + 72,2 = 433,7 over 6 days = 72,28 (72,2833).
    // The change from the week before (72,8) is 72,2833 - 72,8 = -0,52. Nine days have a weight (7 typed + 2 imported).
    await page.goto("/progress");
    await expectProgress(page, { average: "72,28 kg", change: "−0,52 kg", days: "9 su 30" });
    // The device's 600 kcal of the run and the steps changed nothing of what was eaten.
    await expectEaten(page);
    await page.goto("/meals?view=day");
    await expect(eatenOf(page, "kcal")).toContainText("490 kcal");
    await page.goto("/energy");
    await expect(page.getByRole("heading", { level: 1, name: "Energia" })).toBeVisible();
    await expect(page.locator("main")).not.toContainText("600");

    // A weight typed AFTER the import, for a day intervals.icu already filled (D-4: 72,3), wins: the trend uses 72,1 and the
    // imported one is said to count no more. Week: 72,4 + 72,1 + 72,2 + 72,6 + 72 + 72,2 = 433,5 over 6 days = 72,25;
    // change 72,25 - 72,8 = -0,55; nine days have a weight.
    await typeWeights(page, [[-4, "72,1"]]);
    await expect(history.getByRole("listitem").filter({ hasText: "72,3 kg" })).toContainText("Nel trend questo giorno conta con un'altra pesata.");
    await expect(history.getByRole("listitem").filter({ hasText: "72,6 kg" })).not.toContainText("Nel trend questo giorno conta con un'altra pesata.");
  });

  // ================================================================ 10. Progress, the end of the chain
  await test.step("Progress: the trend and the summary of what was eaten are the hand-worked ones, also after a reload and with no network", async () => {
    await page.goto("/progress");
    await expectProgress(page, { average: "72,25 kg", change: "−0,55 kg", days: "9 su 30" });
    await expectEaten(page);
    const weight = page.getByRole("heading", { name: "Peso", exact: true }).locator("xpath=ancestor::section[1]");
    // Today's row of the daily table: the typed 72,2.
    await openChartTable(weight);
    await expect(weight.getByRole("table", { name: /Peso e media di 7 giorni/ }).locator("tbody tr").last().locator("td").first()).toHaveText("72,2");
    await weight.getByRole("radio", { name: "Settimana", exact: true }).click();
    await openChartTable(weight);
    await expect(weight.getByRole("table", { name: /Variazione del peso settimana per settimana/ }).locator("tbody tr").last().locator("td")).toHaveText("−0,55");
    await weight.getByRole("radio", { name: "Giorno", exact: true }).click();

    // The pantry, the plan and the weights from the whole chain are all still there after a reload.
    await page.reload();
    await expectProgress(page, { average: "72,25 kg", change: "−0,55 kg", days: "9 su 30" });
    await expectEaten(page);

    // No network: the screens open from the installed app with the same numbers, and a new read says it cannot.
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);
    await page.goto("/progress");
    await expectProgress(page, { average: "72,25 kg", change: "−0,55 kg", days: "9 su 30" });
    await page.goto("/pantry");
    await expect(rowOf(page, PASTA.name)).toContainText("520 g");
    await expect(rowOf(page, PASTA.name)).toContainText("Riservato dal piano: 260 g");
    // The rest of the chain read offline too: the foods (the grana's fat still unknown), the recipe, the plan and the list.
    await page.goto("/foods");
    await expect(page.getByRole("listitem").filter({ has: page.getByRole("link", { name: new RegExp(GRANA.name) }) })).toContainText("400\u00a0kcal");
    await expect(page.getByRole("listitem").filter({ has: page.getByRole("link", { name: new RegExp(GRANA.name) }) })).toContainText("P\u00a033 · C\u00a00,5 · G\u00a0?");
    await page.goto("/recipes");
    await expect(page.getByRole("listitem").filter({ has: page.getByRole("link", { name: new RegExp(RECIPE) }) })).toContainText("330 kcal");
    await page.goto(`/meals?view=day&date=${dayAt(1)}`);
    await expect(meal(page, "Pranzo")).toContainText("660 kcal");
    await page.goto("/shopping");
    await expect(rowOf(page, SUGO.name)).toContainText("Servono 200 g");
    await expect(page.getByText("Comprati oggi (1)")).toBeVisible();
    await page.goto("/intervals");
    await page.getByRole("button", { name: "Aggiorna ora" }).click();
    await expect(page.getByText("Sei offline: mostro i dati già salvati.")).toBeVisible();
    await context.setOffline(false);

    await page.goto("/progress");
    await expectProgress(page, { average: "72,25 kg", change: "−0,55 kg", days: "9 su 30" });
    await shot(page, "chain-progress");
    expect(await noSidewaysScroll(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
  });

  // ================================================================ the whole run
  // intervals.icu was only ever READ: every request is a GET, with the key in the header and never in an address.
  expect(icu.length).toBeGreaterThanOrEqual(6);
  for (const request of icu) {
    expect(request.method).toBe("GET");
    expect(request.url).not.toContain(KEY);
    expect(request.url).toContain(`/athlete/${ATHLETE}/`);
    expect(request.authorization).toBe(`Basic ${Buffer.from(`API_KEY:${KEY}`).toString("base64")}`);
  }
  // Open Food Facts too was only read, and nothing went anywhere else.
  expect(off.every((line) => line.startsWith("GET ") || line.startsWith("OPTIONS "))).toBe(true);
  expect(strangers).toEqual([]);
  expect(errors.filter((e) => !/net::ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(e))).toEqual([]);
});

/*
  SNW-460 (found by the chain above, fixed since): «Segna mangiato» must take the food out of the pantry, and taking it back must put
  it back. The kitchen backup has 2 eggs (2 x 60 g = 120 g) at home and 2 eggs planned for breakfast today: after eating them nothing
  is at home (120 - 120 = 0 g); after taking «mangiato» back, 120 g again.
*/
test("what is marked eaten leaves the pantry, and taking it back puts it back", async ({ page }) => {
  await importBackup(page, kitchenBackup());
  await page.goto(`/pantry/${ids.eggs}`);
  await expect(page.getByText("In casa").locator("+ dd")).toHaveText("120 g");
  await page.goto("/meals?view=day");
  await meal(page, "Colazione").getByRole("button", { name: "Segna mangiato" }).click();
  await expect(page.getByRole("button", { name: "Mangiato", exact: true })).toBeVisible();
  await page.goto(`/pantry/${ids.eggs}`);
  await expect(page.getByText("In casa").locator("+ dd")).toHaveText("0 g");
  await page.reload();
  await expect(page.getByText("In casa").locator("+ dd")).toHaveText("0 g");
  await page.goto("/meals?view=day");
  await page.getByRole("button", { name: "Mangiato", exact: true }).click();
  await expect(meal(page, "Colazione").getByRole("button", { name: "Segna mangiato" })).toBeVisible();
  await page.goto(`/pantry/${ids.eggs}`);
  await expect(page.getByText("In casa").locator("+ dd")).toHaveText("120 g");
});

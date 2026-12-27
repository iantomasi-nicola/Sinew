import type { Json } from "@sinew/data";
import { expect, test, type Locator, type Page } from "./support/test";
import { dayAt, today } from "./support/clock";
import { ids, record } from "./support/kitchen-backup";
import { importBackup, watchErrors } from "./support/page-checks";
import { todayBackup } from "./support/today-backup";
import { Walk } from "./support/walk";

/*
  The daily flows of docs/USABILITY.md, walked like a person does and COUNTED (tap, field typed, key pressed = one action), from Today with
  «app just opened, yesterday's data there». Each flow has a maximum: the number goes up only with a reason written in docs/USABILITY.md.
  The other counts (the weight on Today, the meal of the plan, the bar code...) are in ux-flows.spec.ts.
*/

const MAX = {
  "U2a fuori piano: l'alimento di solito": 2,
  "U2b fuori piano: come ieri": 1,
  "U3a spesa: aggiungi un alimento già comprato": 4,
  "U3b spesa: aggiungi un alimento cercandolo": 5,
  "U3c spesa: aggiungi un prodotto non alimentare": 4,
  "U3d spesa: annulla un acquisto": 1,
  "U4 check-in del mattino completo": 5,
  "U5 avviare l'allenamento di oggi": 2,
  "U7a cerca e vai: un alimento da tastiera": 3,
  "U7b cerca e vai: un'azione da tastiera": 3,
  "U7c cerca e vai: ultimo usato": 2,
} as const;

const part = (page: Page, name: string): Locator => page.locator("section", { has: page.getByRole("heading", { level: 2, name, exact: true }) }).last();
const nav = (page: Page, name: string): Locator => page.getByRole("navigation", { name: "Navigazione principale" }).getByRole("link", { name, exact: true });
const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

/** What was bought before: the milk twice (a litre each time), so it is a «usual» purchase. */
const BOUGHT: readonly Json[] = [
  record("stock_movements", uuid(901), { id: uuid(901), foodId: ids.milk, day: dayAt(-1), kind: "purchase", quantity: { amount: 1, unit: "l" } }),
  record("stock_movements", uuid(902), { id: uuid(902), foodId: ids.milk, day: dayAt(-8), kind: "purchase", quantity: { amount: 1, unit: "l" } }),
];

/** The milk at lunch, 250 ml, on three days (a habit) and yesterday: what the app reads as «the usual» of this hour and as «as yesterday». */
const MILK_AT_LUNCH: readonly Json[] = [-1, -3, -5, -7].map((offset, i) =>
  record("meal_log", uuid(910 + i), { id: uuid(910 + i), day: dayAt(offset), slot: "lunch", ref: { kind: "food", foodId: ids.milk, quantity: { amount: 250, unit: "ml" } } }),
);

/** The meal of «this hour» is part of what these flows prove, so the browser's clock stands at noon of the suite's day (lunch) whatever time the test runs. */
async function atNoon(page: Page): Promise<void> {
  const noon = today();
  noon.setHours(12, 0, 0, 0);
  await page.clock.setFixedTime(noon);
}

async function openToday(page: Page, extra: readonly Json[] = BOUGHT): Promise<string[]> {
  const errors = watchErrors(page);
  await importBackup(page, todayBackup({ extra }));
  await page.goto("/");
  await expect(part(page, "Prossimo pasto")).toContainText("Colazione");
  return errors;
}

const dialog = (page: Page): Locator => page.getByRole("dialog");

test("U3a add a food bought before to the list", async ({ page }) => {
  const errors = await openToday(page);
  const walk = new Walk(page, "U3a spesa: aggiungi un alimento già comprato", MAX["U3a spesa: aggiungi un alimento già comprato"]);
  await walk.tap(nav(page, "Spesa"), "Spesa");
  await walk.tap(page.getByRole("link", { name: "Aggiungi alla lista", exact: true }), "Aggiungi");
  // The sheet already offers what was bought before, with the usual quantity: no search, no amount to type.
  await walk.tap(dialog(page).getByRole("button", { name: "Latte di prova" }), "il Latte (comprato di recente)");
  await expect(dialog(page).getByLabel("Quantità")).toHaveValue("1");
  await walk.tap(dialog(page).getByRole("button", { name: /^Aggiungi Latte di prova/ }), "Aggiungi");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByText("Aggiunto: Latte di prova.")).toBeVisible();
  await walk.done();
  expect(errors).toEqual([]);
});

test("U3b add a food found by search", async ({ page }) => {
  await openToday(page);
  const walk = new Walk(page, "U3b spesa: aggiungi un alimento cercandolo", MAX["U3b spesa: aggiungi un alimento cercandolo"]);
  await walk.tap(nav(page, "Spesa"), "Spesa");
  await walk.tap(page.getByRole("link", { name: "Aggiungi alla lista", exact: true }), "Aggiungi");
  await walk.type(dialog(page).getByLabel("Cerca un alimento"), "sug", "la ricerca");
  await walk.tap(dialog(page).getByRole("button", { name: "Sugo di prova" }), "il Sugo");
  // A pack is the natural amount of something that is sold in packs: it comes filled in.
  await expect(dialog(page).getByLabel("Quantità")).toHaveValue("1");
  await walk.tap(dialog(page).getByRole("button", { name: /^Aggiungi Sugo di prova/ }), "Aggiungi");
  await expect(dialog(page)).toHaveCount(0);
  await walk.done();
});

test("U3c add something that is not food", async ({ page }) => {
  await openToday(page);
  const walk = new Walk(page, "U3c spesa: aggiungi un prodotto non alimentare", MAX["U3c spesa: aggiungi un prodotto non alimentare"]);
  await walk.tap(nav(page, "Spesa"), "Spesa");
  await walk.tap(page.getByRole("link", { name: "Aggiungi alla lista", exact: true }), "Aggiungi");
  await walk.type(dialog(page).getByLabel("Cerca un alimento"), "Spugne", "il nome");
  await walk.tap(dialog(page).getByRole("button", { name: /^Aggiungi «Spugne» come prodotto/ }), "Aggiungi come prodotto");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByText("Spugne").first()).toBeVisible();
  await walk.done();
});

test("U3d undo a purchase", async ({ page }) => {
  await openToday(page);
  await page.goto("/shopping/store");
  await page.getByRole("button", { name: "Pasta di prova" }).click();
  await expect(page.getByText("Comprato: Pasta di prova. È in dispensa.")).toBeVisible();
  const walk = new Walk(page, "U3d spesa: annulla un acquisto", MAX["U3d spesa: annulla un acquisto"]);
  await walk.tap(page.getByRole("button", { name: "Annulla", exact: true }), "Annulla");
  await expect(page.getByRole("button", { name: "Pasta di prova" })).toBeVisible();
  await walk.done();
});

test("U4 the whole morning check-in", async ({ page }) => {
  await openToday(page, [
    ...BOUGHT,
    record("daily_wellness", uuid(910), { id: uuid(910), day: dayAt(-1), sleepMinutes: { value: 420, source: "user" }, restingHeartRate: { value: 52, source: "user" } }),
  ]);
  const walk = new Walk(page, "U4 check-in del mattino completo", MAX["U4 check-in del mattino completo"]);
  await walk.tap(nav(page, "Corpo"), "Corpo");
  await walk.type(page.getByLabel("Peso (kg)"), "79,6", "il peso");
  // Yesterday had sleep and heart rate: the section opens by itself, so the two numbers are typed, not looked for.
  await walk.type(page.getByLabel("Sonno (ore)"), "7,5", "il sonno");
  await walk.type(page.getByLabel("FC a riposo (bpm)"), "51", "il battito");
  await walk.press("Enter", "Invio salva", page.getByLabel("FC a riposo (bpm)"));
  await expect(page.getByText("Pesata salvata.")).toBeVisible();
  await walk.done();
});

test("U5 start today's workout", async ({ page }) => {
  await openToday(page);
  const walk = new Walk(page, "U5 avviare l'allenamento di oggi", MAX["U5 avviare l'allenamento di oggi"]);
  await walk.tap(part(page, "Allenamento").getByRole("link", { name: /^Avvia/ }), "Avvia");
  await walk.tap(page.getByRole("button", { name: "Avvia", exact: true }), "Inizia");
  await expect(page).toHaveURL(/\/workout\/live/);
  await walk.done();
});

test("U7 search and go from the keyboard", async ({ page }) => {
  await openToday(page);
  const walk = new Walk(page, "U7a cerca e vai: un alimento da tastiera", MAX["U7a cerca e vai: un alimento da tastiera"]);
  await walk.press("Control+k", "Ctrl K");
  await walk.type(page.getByRole("combobox"), "latte", "il nome");
  await expect(page.getByRole("option", { name: /Latte di prova/ })).toBeVisible();
  await walk.press("Enter", "Invio");
  await expect(page).toHaveURL(new RegExp(`/foods/${ids.milk}`));
  await walk.done();

  await page.goto("/");
  await expect(part(page, "Prossimo pasto")).toContainText("Colazione");
  const action = new Walk(page, "U7b cerca e vai: un'azione da tastiera", MAX["U7b cerca e vai: un'azione da tastiera"]);
  await action.press("Control+k", "Ctrl K");
  await action.type(page.getByRole("combobox"), "aggiungi alla spesa", "l'azione");
  await action.press("Enter", "Invio");
  await expect(page).toHaveURL(/\/shopping\?sheet=add/);
  await expect(dialog(page)).toBeVisible();
  await action.done();

  // The thing opened last time is the first choice the next time: Ctrl K, Enter.
  await page.goto("/");
  await expect(part(page, "Prossimo pasto")).toContainText("Colazione");
  const again = new Walk(page, "U7c cerca e vai: ultimo usato", MAX["U7c cerca e vai: ultimo usato"]);
  await again.press("Control+k", "Ctrl K");
  await expect(page.getByRole("option").first()).toContainText(/aggiungi alla spesa/i);
  await again.press("Enter", "Invio");
  await expect(dialog(page)).toBeVisible();
  await again.done();
});

test("U2a a food eaten off the plan that is the usual of this hour: open the sheet, tap it", async ({ page }) => {
  await atNoon(page);
  const errors = await openToday(page, MILK_AT_LUNCH);
  const walk = new Walk(page, "U2a fuori piano: l'alimento di solito", MAX["U2a fuori piano: l'alimento di solito"]);
  await walk.tap(page.getByRole("link", { name: "Ho mangiato altro" }), "Ho mangiato altro");
  // The first choice is already there, in the usual amount: one tap logs it. Nothing to search, no amount, no «Registra» to find.
  await expect(dialog(page).getByText("4 volte negli ultimi 60 giorni")).toBeVisible();
  await walk.tap(dialog(page).getByRole("button", { name: /^Registra Latte di prova in / }), "Registra il solito");
  await expect(page.getByText(/^Registrato fuori piano/)).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  await walk.done();
  await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByText("Tolto dal mangiato.")).toBeVisible();
  expect(errors).toEqual([]);
});

test("U2b the meal of this hour as yesterday: one tap on Today, with undo", async ({ page }) => {
  await atNoon(page);
  const errors = await openToday(page, MILK_AT_LUNCH);
  const walk = new Walk(page, "U2b fuori piano: come ieri", MAX["U2b fuori piano: come ieri"]);
  await walk.tap(page.getByRole("button", { name: "Pranzo come ieri" }), "Pranzo come ieri");
  await expect(page.getByText("Pranzo: segnato come mangiato.")).toBeVisible();
  // It cannot be done twice by mistake: the meal now has something logged, so the row is gone.
  await expect(page.getByRole("button", { name: "Pranzo come ieri" })).toHaveCount(0);
  await walk.done();
  await page.getByRole("status").getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByRole("button", { name: "Pranzo come ieri" })).toBeVisible();
  expect(errors).toEqual([]);
});

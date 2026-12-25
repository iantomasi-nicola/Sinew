import { expect, test } from "./support/test";
import { axeViolations } from "./support/axe";
import { FAKE_CAMERA_ARGS, FAKE_FRONT_JPEG } from "./support/fake-camera";
import { addKey, installFakeAi } from "./support/fake-capture";
import { ids, kitchenBackup, record } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  V1.9 «Cibo senza fatica» in a real browser at 390, 820 and 1440 px: recurring meals (proposed, confirmed with one tap, never
  written by themselves) and the dish from a photo (the AI is answered by Playwright from invented data; the key is invented).
*/

test.use({ launchOptions: { args: FAKE_CAMERA_ARGS } });

const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

const rules = [
  record("recurring_meals", uuid(700), { id: uuid(700), name: "Cena veloce", slot: "dinner", weekdays: EVERY_DAY, refs: [{ kind: "food", foodId: ids.pasta, quantity: { amount: 80, unit: "g" } }, { kind: "food", foodId: ids.sauce, quantity: { amount: 50, unit: "g" } }] }),
  record("recurring_meals", uuid(701), { id: uuid(701), name: "Spuntino col latte", slot: "snack", weekdays: EVERY_DAY, refs: [{ kind: "food", foodId: ids.milk, quantity: { amount: 200, unit: "ml" } }] }),
];

const DISH = {
  dish: "Pasta al pomodoro",
  items: [
    { name: "Pasta", grams: 180, kcal: 280, protein: 9, carbs: 56, fat: 2 },
    { name: "Sugo di pomodoro", grams: 80, kcal: 50, protein: 1, carbs: 7, fat: 2 },
    { name: "Parmigiano", grams: 10, kcal: 40, protein: 3.5, carbs: null, fat: 2.8 },
  ],
  confidence: "medium",
  reason: "piatto visto dall'alto, porzione difficile da giudicare",
};

async function checkScreen(page: import("@playwright/test").Page, where: string): Promise<void> {
  expect(await noSidewaysScroll(page), `${where}: sideways scroll`).toBe(true);
  expect(await smallTargets(page, { allowInlineLinks: true }), `${where}: targets under 44 px`).toEqual([]);
  expect(await axeViolations(page), `${where}: axe`).toEqual([]);
}

test("recurring meals: proposed on the day, one tap to add, none written by themselves, kept after reload", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, kitchenBackup({ extra: rules }));
  await page.goto("/meals?view=day");
  const section = page.getByRole("region", { name: "Ricorrenti di oggi" });
  await expect(section.getByText("Cena veloce")).toBeVisible();
  await expect(section.getByText("Spuntino col latte")).toBeVisible();
  // Looking at the proposals wrote nothing: the day still has only its own meals after a reload.
  await page.reload();
  await expect(page.getByRole("region", { name: "Ricorrenti di oggi" })).toBeVisible();
  await shot(page, "recurring-proposals");
  await checkScreen(page, "proposals");

  await page.getByRole("button", { name: "Aggiungi al piano: Cena veloce" }).click();
  await expect(page.getByText("Pasta di prova")).toBeVisible();
  await expect(page.getByRole("button", { name: "Aggiungi al piano: Cena veloce" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: "Aggiungi al piano: Cena veloce" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Aggiungi al piano: Spuntino col latte" })).toBeVisible();

  await page.getByRole("button", { name: "Non proporre Spuntino col latte in questo giorno" }).click();
  await expect(page.getByRole("button", { name: "Aggiungi al piano: Spuntino col latte" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("recurring meals: the sheet lists the rules (a route), and a meal can be made recurring from its menu", async ({ page }) => {
  await importBackup(page, kitchenBackup({ extra: rules }));
  await page.goto("/meals?view=day&sheet=recurring");
  await expect(page.getByRole("dialog").getByText("Cena veloce")).toBeVisible();
  await shot(page, "recurring-sheet");
  await checkScreen(page, "recurring sheet");
  await page.goto("/meals?view=day&sheet=recurring&slot=lunch");
  await expect(page.getByRole("button", { name: "Rendi ricorrente" })).toBeVisible();
  await shot(page, "recurring-from-meal");
  await checkScreen(page, "make recurring");
  await page.getByRole("button", { name: "Rendi ricorrente" }).click();
  await expect(page.getByRole("dialog").getByText("Pranzo", { exact: true }).first()).toBeVisible();
  await page.goto("/meals?view=day&sheet=meal&slot=lunch");
  await expect(page.getByRole("link", { name: "Rendi ricorrente" })).toBeVisible();
  await shot(page, "meal-menu");
});

test("dish from a photo: estimate always labelled, grams correctable, saved only on confirm as an estimate", async ({ page, context }) => {
  const errors = watchErrors(page);
  const ai = await installFakeAi(context, DISH);
  await importBackup(page, kitchenBackup());
  await addKey(page);
  await page.goto("/foods/dish");
  await expect(page.getByRole("button", { name: "Stima il piatto" })).toBeDisabled();
  await shot(page, "dish-empty");
  await checkScreen(page, "dish empty");
  await page.getByTestId("dish-photo").setInputFiles([FAKE_FRONT_JPEG]);
  await expect(page.getByRole("img", { name: "La foto del piatto" })).toBeVisible();
  expect(ai.bodies).toHaveLength(0);
  await shot(page, "dish-photo");
  await page.getByRole("button", { name: "Stima il piatto" }).click();
  await expect(page.getByText("Stimato", { exact: true })).toBeVisible();
  await expect(page.getByText(/Totale stimato: 370 kcal/)).toBeVisible();
  await shot(page, "dish-review");
  await checkScreen(page, "dish review");
  const grams = page.getByRole("textbox", { name: "Grammi di Pasta" });
  await grams.fill("90");
  await expect(page.getByText(/Totale stimato: 230 kcal/)).toBeVisible();
  await page.getByRole("button", { name: "Salva come stimato" }).click();
  await expect(page).toHaveURL(/\/meals/);
  await expect(page.getByText("Pasta al pomodoro")).toBeVisible();
  await expect(page.getByText("stima").first()).toBeVisible();
  await page.reload();
  await expect(page.getByText("Pasta al pomodoro")).toBeVisible();
  // The key stays on the device: it never appears in the page.
  expect(await page.content()).not.toContain("test-key-not-real");
  expect(errors).toEqual([]);
});

test("dish from a photo without a key asks for it instead of failing", async ({ page }) => {
  await importBackup(page, kitchenBackup());
  await page.goto("/foods/dish");
  await page.getByTestId("dish-photo").setInputFiles([FAKE_FRONT_JPEG]);
  await expect(page.getByText("Serve una chiave AI")).toBeVisible();
  await shot(page, "dish-nokey");
  await checkScreen(page, "dish no key");
});

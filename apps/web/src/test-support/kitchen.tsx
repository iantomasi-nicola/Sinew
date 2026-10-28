import {
  foodPriceToData,
  foodToData,
  movementToData,
  planItemToData,
  putRecord,
  recipeToData,
  shoppingExtraToData,
  type FoodPrice,
  type Json,
} from "@sinew/data";
import {
  createFood,
  createMoney,
  createPlanItem,
  createPrice,
  createQuantity,
  createRecipe,
  isIsoDate,
  type Food,
  type IsoDate,
  type PlanItem,
  type Quantity,
  type Recipe,
  type Result,
  type StockMovement,
  type Unit,
} from "@sinew/domain";
import { render, screen } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { DataProvider } from "../data/AppData";
import type { AppRuntime } from "../data/types";
import { LocaleProvider } from "../i18n/LocaleProvider";
import { routes } from "../routes";
import { PaletteProvider } from "../theme/PaletteProvider";
import type { TestRuntime } from "./runtime";

/*
  Synthetic data for the Pantry and Shopping screens: every id, name and number is invented. The expected results are
  written beside each use by hand, never taken from the functions under test.
*/

export function must<T, E>(result: Result<T, E>): T {
  if (!result.ok) throw new Error(`unexpected error: ${JSON.stringify(result.error)}`);
  return result.value;
}

export const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
export const qty = (amount: number, unit: Unit): Quantity => must(createQuantity(amount, unit));
export const eur = (cents: number) => must(createMoney(cents, "EUR"));

export function day(text: string): IsoDate {
  if (!isIsoDate(text)) throw new Error(`not a calendar date: ${text}`);
  return text;
}

/** The synthetic Monday the tests live on. */
export const MON = day("2026-11-02");
export const TUE = day("2026-11-03");
export const WED = day("2026-11-04");
/** Local noon of that Monday, so the person's time zone never moves the day. */
export const NOON = new Date(2026, 10, 2, 12, 0, 0).getTime();

export const ID = {
  pasta: uuid(1),
  sauce: uuid(2),
  eggs: uuid(3),
  milk: uuid(4),
  recipe: uuid(20),
  monBreakfast: uuid(30),
  monLunch: uuid(31),
  tueBreakfast: uuid(32),
  tueSnack: uuid(33),
  wedLunch: uuid(34),
  stockPasta: uuid(40),
  stockEggs: uuid(41),
  stockMilk: uuid(42),
} as const;

function food(id: string, name: string, basis: "g" | "ml", extra: { pieceSize?: Quantity; packSize?: Quantity; aisle?: Food["aisle"] }): Food {
  return must(
    createFood({
      id,
      name,
      basis,
      per100: { kcal: 100, protein: 5, carbs: 10, fat: 3 },
      source: "user",
      ...(extra.pieceSize === undefined ? {} : { pieceSize: extra.pieceSize }),
      ...(extra.packSize === undefined ? {} : { packSize: extra.packSize }),
      ...(extra.aisle === undefined ? {} : { aisle: extra.aisle }),
    }),
  );
}

export const FOODS: readonly Food[] = [
  food(ID.pasta, "Pasta di prova", "g", { packSize: qty(500, "g"), aisle: "pantry" }),
  food(ID.sauce, "Sugo di prova", "g", { packSize: qty(400, "g"), aisle: "pantry" }),
  food(ID.eggs, "Uova di prova", "g", { pieceSize: qty(60, "g"), packSize: qty(360, "g"), aisle: "dairy" }),
  food(ID.milk, "Latte di prova", "ml", { packSize: qty(1, "l"), aisle: "dairy" }),
];

/** Pasta al sugo: 160 g of pasta and 200 g of sauce make 2 servings. */
export const RECIPE: Recipe = must(
  createRecipe({ id: ID.recipe, name: "Pasta al sugo di prova", servings: 2, ingredients: [{ foodId: ID.pasta, quantity: qty(160, "g") }, { foodId: ID.sauce, quantity: qty(200, "g") }] }),
);

function item(id: string, dayOf: IsoDate, slot: string, ref: PlanItem["ref"]): PlanItem {
  return must(createPlanItem({ id, day: dayOf, slot, ref }));
}

export const PLAN: readonly PlanItem[] = [
  item(ID.monBreakfast, MON, "breakfast", { kind: "food", foodId: ID.eggs, quantity: qty(2, "piece") }),
  item(ID.monLunch, MON, "lunch", { kind: "recipe", recipeId: ID.recipe, servings: 2 }),
  item(ID.tueBreakfast, TUE, "breakfast", { kind: "food", foodId: ID.eggs, quantity: qty(3, "piece") }),
  item(ID.tueSnack, TUE, "snack", { kind: "food", foodId: ID.milk, quantity: qty(250, "ml") }),
  item(ID.wedLunch, WED, "lunch", { kind: "recipe", recipeId: ID.recipe, servings: 1 }),
];

/** Counted at home the day before: 100 g of pasta, 2 eggs, half a litre of milk. */
export const PANTRY: readonly StockMovement[] = [
  { id: ID.stockPasta, foodId: ID.pasta, day: day("2026-11-01"), kind: "correction-add", quantity: qty(100, "g") },
  { id: ID.stockEggs, foodId: ID.eggs, day: day("2026-11-01"), kind: "correction-add", quantity: qty(2, "piece") },
  { id: ID.stockMilk, foodId: ID.milk, day: day("2026-11-01"), kind: "correction-add", quantity: qty(500, "ml") },
];

function price(id: number, foodId: string, cents: number, per: Quantity): FoodPrice {
  return { id: uuid(id), foodId, price: must(createPrice(eur(cents), per, "user", day("2026-10-30"), true)) };
}

/** Pasta 2,40 €/kg, sauce 1,50 € a pack, eggs 0,30 € a piece, milk 1,20 €/l. */
export const PRICES: readonly FoodPrice[] = [
  price(50, ID.pasta, 240, qty(1, "kg")),
  price(51, ID.sauce, 150, qty(1, "pack")),
  price(52, ID.eggs, 30, qty(1, "piece")),
  price(53, ID.milk, 120, qty(1, "l")),
];

export async function put(test: TestRuntime, collection: string, id: string, data: Json): Promise<void> {
  const written = await putRecord(test.runtime.data.ctx, { collection, id }, data);
  if (!written.ok) throw new Error(`${collection}/${id}: ${JSON.stringify(written.error)}`);
}

export interface Seed {
  readonly foods?: readonly Food[];
  readonly recipes?: readonly Recipe[];
  readonly plan?: readonly PlanItem[];
  readonly movements?: readonly StockMovement[];
  readonly prices?: readonly FoodPrice[];
  readonly extras?: readonly { readonly id: string; readonly name: string; readonly cents?: number }[];
}

/** The whole synthetic week, or any part of it. */
export async function seed(test: TestRuntime, what: Seed = { foods: FOODS, recipes: [RECIPE], plan: PLAN, movements: PANTRY, prices: PRICES }): Promise<void> {
  for (const f of what.foods ?? []) await put(test, "foods", f.id, foodToData(f));
  for (const r of what.recipes ?? []) await put(test, "recipes", r.id, recipeToData(r));
  for (const p of what.plan ?? []) await put(test, "plan_items", p.id, planItemToData(p));
  for (const m of what.movements ?? []) await put(test, "stock_movements", m.id, movementToData(m));
  for (const p of what.prices ?? []) await put(test, "food_prices", p.id, foodPriceToData(p));
  for (const e of what.extras ?? []) await put(test, "shopping_extras", e.id, shoppingExtraToData({ id: e.id, name: e.name, ...(e.cents === undefined ? {} : { expectedPrice: eur(e.cents) }) }));
}

export async function open(path: string, test: TestRuntime, locale: "it" | "en" = "it") {
  const boot = async (): Promise<AppRuntime> => test.runtime;
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <PaletteProvider>
      <LocaleProvider initial={locale}>
        <DataProvider boot={boot}>
          <RouterProvider router={router} />
        </DataProvider>
      </LocaleProvider>
    </PaletteProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
  return router;
}

/** Ledger movements of a food as the store holds them, read back without the screens. */
export async function ledger(test: TestRuntime): Promise<readonly { readonly id: string; readonly data: Record<string, unknown> }[]> {
  const rows = await test.runtime.data.store.list("stock_movements");
  return rows.map((r) => ({ id: r.id, data: r.data as Record<string, unknown> }));
}

import type { Json } from "@sinew/data";
import { backupWith } from "./backup-file";

/*
  A synthetic week for the Pantry and Shopping tests, written as plain JSON on purpose: it does not call the domain, so the
  numbers the tests expect are worked out by hand from this data and nothing else. Every id, name and value is invented.

  Day 0 is today. At home (counted yesterday): 100 g pasta, 2 eggs, 500 ml milk.
  Plan: day 0 two eggs and pasta al sugo for 2; day 1 three eggs and 250 ml milk; day 2 pasta al sugo for 1.
  Pasta al sugo makes 2 servings from 160 g pasta + 200 g sauce.
*/

export const ids = {
  pasta: "00000000-0000-4000-8000-000000000001",
  sauce: "00000000-0000-4000-8000-000000000002",
  eggs: "00000000-0000-4000-8000-000000000003",
  milk: "00000000-0000-4000-8000-000000000004",
} as const;

/** The calendar day `offset` days from today in this machine's time zone, as the app reads it. */
export function dayAt(offset: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

function food(id: string, name: string, basis: "g" | "ml", aisle: string, sizes: Record<string, Json>): Json {
  return { id, name, brand: null, basis, per100: { kcal: 100, protein: 5, carbs: 10, fat: 3 }, barcode: null, source: "user", confirmed: true, aisle, aisleBy: "user", ...sizes };
}

let sequence = 0;
export function record(collection: string, id: string, data: Json): Json {
  sequence += 1;
  const wall = Date.now() - 120_000 + sequence;
  return { collection, id, data, hlc: `${String(wall).padStart(15, "0")}:000000:e2e`, deleted: false };
}

const price = (n: number, foodId: string, minor: number, per: Json): Json =>
  record("food_prices", uuid(n), { id: uuid(n), foodId, money: { minor, currency: "EUR" }, per, source: "user", asOf: dayAt(-2), confirmed: true });

const planItem = (n: number, offset: number, slot: string, ref: Json): Json => record("plan_items", uuid(n), { id: uuid(n), day: dayAt(offset), slot, ref });
const stock = (n: number, foodId: string, quantity: Json): Json => record("stock_movements", uuid(n), { id: uuid(n), foodId, day: dayAt(-1), kind: "correction-add", quantity });

/** The whole week, ready to be imported from Settings › Restore. */
export function kitchenBackup(options: { readonly withPlan?: boolean; readonly withPrices?: boolean; readonly extra?: readonly Json[] } = {}): Buffer {
  const withPlan = options.withPlan ?? true;
  const withPrices = options.withPrices ?? true;
  sequence = 0;
  const records: Json[] = [
    record("foods", ids.pasta, food(ids.pasta, "Pasta di prova", "g", "pantry", { packSize: { amount: 500, unit: "g" } })),
    record("foods", ids.sauce, food(ids.sauce, "Sugo di prova", "g", "pantry", { packSize: { amount: 400, unit: "g" } })),
    record("foods", ids.eggs, food(ids.eggs, "Uova di prova", "g", "dairy", { pieceSize: { amount: 60, unit: "g" }, packSize: { amount: 360, unit: "g" } })),
    record("foods", ids.milk, food(ids.milk, "Latte di prova", "ml", "dairy", { packSize: { amount: 1, unit: "l" } })),
    record("recipes", uuid(20), {
      id: uuid(20),
      name: "Pasta al sugo di prova",
      servings: 2,
      ingredients: [
        { foodId: ids.pasta, quantity: { amount: 160, unit: "g" } },
        { foodId: ids.sauce, quantity: { amount: 200, unit: "g" } },
      ],
    }),
    stock(40, ids.pasta, { amount: 100, unit: "g" }),
    stock(41, ids.eggs, { amount: 2, unit: "piece" }),
    stock(42, ids.milk, { amount: 500, unit: "ml" }),
  ];
  if (withPlan) {
    records.push(
      planItem(30, 0, "breakfast", { kind: "food", foodId: ids.eggs, quantity: { amount: 2, unit: "piece" } }),
      planItem(31, 0, "lunch", { kind: "recipe", recipeId: uuid(20), servings: 2 }),
      planItem(32, 1, "breakfast", { kind: "food", foodId: ids.eggs, quantity: { amount: 3, unit: "piece" } }),
      planItem(33, 1, "snack", { kind: "food", foodId: ids.milk, quantity: { amount: 250, unit: "ml" } }),
      planItem(34, 2, "lunch", { kind: "recipe", recipeId: uuid(20), servings: 1 }),
    );
  }
  if (withPrices) {
    // Pasta 2,40 euro per kg, sauce 1,50 a pack, eggs 0,30 a piece, milk 1,20 per litre.
    records.push(
      price(50, ids.pasta, 240, { amount: 1, unit: "kg" }),
      price(51, ids.sauce, 150, { amount: 1, unit: "pack" }),
      price(52, ids.eggs, 30, { amount: 1, unit: "piece" }),
      price(53, ids.milk, 120, { amount: 1, unit: "l" }),
    );
  }
  records.push(...(options.extra ?? []));
  return backupWith([], records);
}

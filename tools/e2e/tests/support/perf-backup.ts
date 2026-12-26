import type { Json } from "@sinew/data";
import { backupWith } from "./backup-file";
import { dayAt } from "./clock";
import { record } from "./kitchen-backup";

/*
  A big synthetic kitchen for the speed measurements (docs/PERFORMANCE.md): thousands of foods, hundreds of recipes, stock and a
  fortnight of plan. Deterministic (no clock, no randomness: names come from the index), every name and value invented.
*/

const uuid = (kind: number, n: number): string => `${kind.toString(16).padStart(8, "0")}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const KINDS = ["Pasta", "Riso", "Pane", "Latte", "Yogurt", "Formaggio", "Pollo", "Manzo", "Tonno", "Mela", "Pera", "Farina", "Biscotti", "Zuppa", "Insalata", "Uova", "Olio", "Noci", "Tofu", "Lenticchie"];
const MODS = ["integrale", "bio", "light", "fresco", "secco", "cotto", "alla griglia", "ai ceppi", "della casa", "proteico", "senza lattosio", "classico", "piccante", "dolce", "affumicato", "di prova"];
const BRANDS = ["Marca Alfa", "Marca Beta", "Marca Gamma", "Marca Delta", "Marca Omega"];
const AISLES = ["pantry", "dairy", "produce", "meat", "frozen"];

const foodId = (n: number): string => uuid(1, n);
/** Every 11th food is a liquid: quantities of it are in ml, the rest in g. */
const unitOf = (n: number): "g" | "ml" => (n % 11 === 0 ? "ml" : "g");

export function foodName(n: number): string {
  return `${KINDS[n % KINDS.length] as string} ${MODS[Math.floor(n / KINDS.length) % MODS.length] as string} ${String(n)}`;
}

export function perfBackup(options: { readonly foods?: number; readonly recipes?: number } = {}): Buffer {
  const foods = options.foods ?? 5000;
  const recipes = options.recipes ?? 400;
  const records: Json[] = [];
  for (let n = 0; n < foods; n++) {
    const id = foodId(n);
    records.push(
      record("foods", id, {
        id,
        name: foodName(n),
        brand: n % 3 === 0 ? (BRANDS[n % BRANDS.length] as string) : null,
        basis: unitOf(n),
        per100: { kcal: 50 + (n % 300), protein: n % 30, carbs: n % 60, fat: n % 25 },
        barcode: null,
        source: "user",
        confirmed: n % 7 !== 0,
        aisle: AISLES[n % AISLES.length] as string,
        aisleBy: "user",
        packSize: { amount: 500, unit: unitOf(n) },
      }),
    );
  }
  for (let n = 0; n < recipes; n++) {
    const id = uuid(2, n);
    records.push(
      record("recipes", id, {
        id,
        name: `Ricetta ${KINDS[n % KINDS.length] as string} ${String(n)}`,
        servings: 2,
        ingredients: [0, 1, 2].map((k) => {
          const f = (n * 7 + k * 13) % foods;
          return { foodId: foodId(f), quantity: { amount: 100 + k * 20, unit: unitOf(f) } };
        }),
      }),
    );
  }
  // Stock for the first 600 foods, so the pantry has a long list.
  for (let n = 0; n < Math.min(600, foods); n++) {
    const id = uuid(3, n);
    records.push(record("stock_movements", id, { id, foodId: foodId(n), day: dayAt(-1), kind: "correction-add", quantity: { amount: 200 + n, unit: unitOf(n) } }));
  }
  // Four meals a day for two weeks.
  const slots = ["breakfast", "lunch", "snack", "dinner"];
  let item = 0;
  for (let day = 0; day < 14; day++) {
    for (const slot of slots) {
      const id = uuid(4, item);
      const f = (item * 17) % 600;
      const ref = item % 3 === 0 ? { kind: "recipe", recipeId: uuid(2, item % recipes), servings: 1 } : { kind: "food", foodId: foodId(f), quantity: { amount: 100, unit: unitOf(f) } };
      records.push(record("plan_items", id, { id, day: dayAt(day), slot, ref }));
      item++;
    }
  }
  return backupWith([], records);
}

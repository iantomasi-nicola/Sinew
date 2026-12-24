import {
  AISLES,
  createExtraItem,
  createFood,
  createMoney,
  createPrice,
  createMealLogEntry,
  createPlanItem,
  createQuantity,
  createRecipe,
  type Aisle,
  type Food,
  type FoodSource,
  isIsoDate,
  type IsoDate,
  type NutrientKey,
  type PlanRef,
  type Quantity,
  type Result,
  err,
  ok,
} from "@sinew/domain";
import { foodToData, movementToData, planItemToData, recipeToData } from "./domain-records";
import { foodPriceToData, shoppingExtraToData } from "./price-records";
import { canonicalJson, toJson } from "./json";
import { dayOf, entriesOf, field, isLegacyId, isObj, listOf, numberOf, textOf, type Obj } from "./legacy-read";
import type { LegacyPlanBuilder } from "./legacy-plan";
import { mealLogToData } from "./training-records";
import { pathKey } from "./legacy-ids";

/**
 * Foods, recipes, the meal plan (with what was eaten) and the pantry of the old Engine.
 * Every value is made by a domain factory and written by the collection's `*ToData`; nothing is computed
 * here except unit bookkeeping (no nutrition or energy formula).
 */

/** Old nutrient keys (`per`, per 100 g or ml) and their Sinew names. Others (micronutrients) are not imported. */
const NUTRIENTS: readonly (readonly [string, NutrientKey])[] = [
  ["kcal", "kcal"],
  ["p", "protein"],
  ["c", "carbs"],
  ["f", "fat"],
  ["fib", "fibre"],
  ["sug", "sugars"],
  ["sat", "saturated"],
  ["salt", "salt"],
];

/** Old `source` of a food → Sinew `FoodSource`. `ocr` is a label read on the device; `builtin-edit` is a built-in food the user changed. */
const SOURCES: ReadonlyMap<string, FoodSource> = new Map([
  ["custom", "user"],
  ["builtin-edit", "user"],
  ["off", "open-food-facts"],
  ["label", "label"],
  ["ocr", "label"],
  ["ai", "ai-estimate"],
]);

const FOOD_FIELDS = new Set(["id", "name", "brand", "barcode", "unit", "per", "servings", "pack", "source", "est", "countable", "hidden", "cat", "catUser", "stores"]);
const RECIPE_FIELDS = new Set(["id", "name", "servings", "ingredients", "note", "time", "hidden"]);
const ITEM_FIELDS = new Set(["id", "kind", "ref", "qty", "eaten", "snap", "m", "name"]);
const DAY_FIELDS = new Set(["date", "meals", "lock"]);
const PANTRY_FIELDS = new Set(["g"]);
const PRICE_FIELDS = new Set(["eur", "g", "at", "hist", "st"]);
const EXTRA_FIELDS = new Set(["id", "text", "done", "eur", "est"]);
const BARCODE = /^(\d{8}|\d{12}|\d{13}|\d{14})$/;

export interface NutritionOptions {
  /** Sinew source for foods the old Engine marked `builtin`; without it they are quarantined (their origin is not known). */
  readonly builtinFoodSource?: FoodSource;
  /** Day of the opening stock movements (the day the backup was exported). */
  readonly stockDay: IsoDate | null;
}

interface FoodCandidate {
  readonly path: string;
  readonly raw: unknown;
  readonly hidden: boolean;
  readonly origin: "backup" | "reference";
}

type Used<T> = { readonly state: "ok"; readonly value: T } | { readonly state: "failed"; readonly reason: string };

export interface UsedFood {
  readonly id: string;
  readonly basis: "g" | "ml";
  readonly food: Food;
}
export interface UsedRecipe {
  readonly id: string;
  readonly legacy: Obj;
}

function mapFood(id: string, raw: Obj, options: NutritionOptions, warn: (message: string) => void): Result<Food, string> {
  const name = textOf(field(raw, "name"));
  if (name === null) return err("name: missing");
  const unit = field(raw, "unit");
  // The old Engine reads every unit that is not "ml" as grams (`f.unit === "ml" ? "ml" : "g"`); anything else is unexpected.
  if (unit !== undefined && unit !== "g" && unit !== "ml") return err(`unit: "${String(unit).slice(0, 20)}" is neither g nor ml`);
  const basis = unit === "ml" ? "ml" : "g";
  const legacySource = textOf(field(raw, "source"));
  let source: FoodSource | undefined = field(raw, "est") === true ? "ai-estimate" : legacySource === null ? undefined : SOURCES.get(legacySource);
  if (source === undefined && legacySource === "builtin") source = options.builtinFoodSource;
  if (source === undefined) return err(`source: "${String(legacySource).slice(0, 20)}" has no Sinew equivalent`);
  const per = field(raw, "per");
  if (!isObj(per)) return err("per: missing nutrient values");
  const values: Partial<Record<NutrientKey, number | null>> = {};
  for (const [old, key] of NUTRIENTS) {
    const v = field(per, old);
    const n = numberOf(v);
    if (v !== undefined && v !== null && v !== "" && n === null) return err(`per.${old}: not a number`);
    values[key] = n;
  }
  const barcodeText = textOf(field(raw, "barcode"))?.trim() ?? "";
  let barcode: string | null = null;
  if (barcodeText !== "") {
    if (BARCODE.test(barcodeText)) barcode = barcodeText;
    else warn(`barcode "${barcodeText.slice(0, 20)}" is not 8/12/13/14 digits: not imported`);
  }
  const sizeOf = (amount: number | null, what: string): Quantity | null => {
    if (amount === null || amount === 0) return null;
    const q = createQuantity(amount, basis);
    if (q.ok && amount > 0) return q.value;
    warn(`${what} ${amount} ${basis} is not a valid size: not imported`);
    return null;
  };
  const first = listOf(field(raw, "servings"))[0];
  const pieceSize = field(raw, "countable") === true && isObj(first) ? sizeOf(numberOf(field(first, "g")), "piece size") : null;
  const packSize = sizeOf(numberOf(field(raw, "pack")), "pack size");
  const brand = textOf(field(raw, "brand"));
  // The old Engine guessed an aisle for foods nobody had classified; only an aisle the athlete chose (`catUser`) is kept.
  const cat = textOf(field(raw, "cat"));
  const aisle: Aisle | null = field(raw, "catUser") === true ? (AISLES.find((a) => a === cat) ?? null) : null;
  const made = createFood({ id, name, brand, basis, per100: values, barcode, source, pieceSize, packSize, ...(aisle === null ? {} : { aisle, aisleBy: "user" as const }) });
  return made.ok ? made : err(`food: ${made.error}`);
}

interface RecipeIngredient {
  readonly foodId: string;
  readonly quantity: Quantity;
}

/** Reads the whole nutrition side. `referenceFoods` are extra legacy-shaped foods (e.g. the old built-in library), used only when something refers to them. */
export function importNutrition(
  b: LegacyPlanBuilder,
  parts: { readonly foods: unknown; readonly recipes: unknown; readonly days: unknown; readonly shop: unknown; readonly referenceFoods: unknown },
  options: NutritionOptions,
): void {
  // ---------------------------------------------------------------- foods, emitted on first use
  const foodCandidates = new Map<string, FoodCandidate>();
  for (const [key, raw] of entriesOf(parts.referenceFoods)) {
    if (isLegacyId(key)) foodCandidates.set(key, { path: `foods/${key}`, raw, hidden: false, origin: "reference" });
  }
  for (const [key, raw] of entriesOf(parts.foods)) {
    if (!isLegacyId(key)) {
      b.quarantined(`foods/${pathKey(key, 80)}`, "the key is not a valid old Engine id", raw);
      continue;
    }
    foodCandidates.set(key, { path: `foods/${key}`, raw, hidden: isObj(raw) && field(raw, "hidden") === true, origin: "backup" });
  }
  const foods = new Map<string, Used<UsedFood>>();
  const useFood = (legacyId: string): Used<UsedFood> => {
    const known = foods.get(legacyId);
    if (known !== undefined) return known;
    const candidate = foodCandidates.get(legacyId);
    let outcome: Used<UsedFood>;
    if (candidate === undefined) outcome = { state: "failed", reason: `food "${legacyId}" is not in the file (a built-in food of the old Engine?)` };
    else if (!isObj(candidate.raw)) {
      b.quarantined(candidate.path, "not an object", candidate.raw);
      outcome = { state: "failed", reason: `food "${legacyId}" is quarantined` };
    } else {
      const id = b.idFor("foods", candidate.path);
      const made = mapFood(id, candidate.raw, options, (m) => b.warn(candidate.path, m));
      b.unmappedFields("foods", candidate.raw, FOOD_FIELDS);
      if (listOf(field(candidate.raw, "stores")).length > 0) b.discard(`${candidate.path}.stores`, "store where the food is bought: removed by decision (28/10)");
      const per = field(candidate.raw, "per");
      if (isObj(per)) b.unmappedFields("foods.per", per, new Set(NUTRIENTS.map(([k]) => k)));
      if (!made.ok) {
        b.quarantined(candidate.path, made.error, candidate.raw);
        outcome = { state: "failed", reason: `food "${legacyId}" is quarantined (${made.error})` };
      } else if (b.add("foods", candidate.path, foodToData(made.value), candidate.raw)) {
        if (candidate.hidden) b.warn(candidate.path, "in the old Engine's bin, imported because a plan, log, recipe or stock still uses it");
        if (candidate.origin === "reference") b.warn(candidate.path, "not in the file: taken from the reference foods given to the importer");
        outcome = { state: "ok", value: { id, basis: made.value.basis, food: made.value } };
      } else outcome = { state: "failed", reason: `food "${legacyId}" is quarantined` };
    }
    foods.set(legacyId, outcome);
    return outcome;
  };

  // ---------------------------------------------------------------- recipes, emitted on first use
  const recipeCandidates = new Map<string, FoodCandidate>();
  for (const [key, raw] of entriesOf(parts.recipes)) {
    if (!isLegacyId(key)) {
      b.quarantined(`recipes/${pathKey(key, 80)}`, "the key is not a valid old Engine id", raw);
      continue;
    }
    recipeCandidates.set(key, { path: `recipes/${key}`, raw, hidden: isObj(raw) && field(raw, "hidden") === true, origin: "backup" });
  }
  const recipes = new Map<string, Used<UsedRecipe>>();
  const useRecipe = (legacyId: string): Used<UsedRecipe> => {
    const known = recipes.get(legacyId);
    if (known !== undefined) return known;
    const candidate = recipeCandidates.get(legacyId);
    let outcome: Used<UsedRecipe>;
    if (candidate === undefined) outcome = { state: "failed", reason: `recipe "${legacyId}" is not in the file (a built-in recipe of the old Engine?)` };
    else if (!isObj(candidate.raw)) {
      b.quarantined(candidate.path, "not an object", candidate.raw);
      outcome = { state: "failed", reason: `recipe "${legacyId}" is quarantined` };
    } else {
      const raw = candidate.raw;
      b.unmappedFields("recipes", raw, RECIPE_FIELDS);
      const made = mapRecipe(b, candidate.path, b.idFor("recipes", candidate.path), raw, useFood);
      if (!made.ok) {
        b.quarantined(candidate.path, made.error, raw);
        outcome = { state: "failed", reason: `recipe "${legacyId}" is quarantined (${made.error})` };
      } else if (b.add("recipes", candidate.path, made.value, raw)) {
        if (candidate.hidden) b.warn(candidate.path, "in the old Engine's bin, imported because a plan or log still uses it");
        outcome = { state: "ok", value: { id: b.idFor("recipes", candidate.path), legacy: raw } };
      } else outcome = { state: "failed", reason: `recipe "${legacyId}" is quarantined` };
    }
    recipes.set(legacyId, outcome);
    return outcome;
  };

  // Every visible food and recipe is imported; hidden ones (the bin) only when something uses them, see the end.
  for (const [key, c] of foodCandidates) if (c.origin === "backup" && !c.hidden) useFood(key);
  for (const [key, c] of recipeCandidates) if (!c.hidden) useRecipe(key);

  importDays(b, parts.days, useFood, useRecipe);
  importPantry(b, parts.shop, useFood, options.stockDay);
  importPrices(b, parts.shop, useFood);
  importExtras(b, parts.shop);

  for (const [key, c] of foodCandidates) if (c.origin === "backup" && c.hidden && !foods.has(key)) b.skip(c.path, "in the old Engine's bin and used by nothing");
  for (const [key, c] of recipeCandidates) if (c.hidden && !recipes.has(key)) b.skip(c.path, "in the old Engine's bin and used by nothing");
}

function mapRecipe(
  b: LegacyPlanBuilder,
  path: string,
  id: string,
  raw: Obj,
  useFood: (legacyId: string) => Used<UsedFood>,
): Result<ReturnType<typeof recipeToData>, string> {
  const name = textOf(field(raw, "name"));
  if (name === null) return err("name: missing");
  const servings = numberOf(field(raw, "servings"));
  // Sinew counts portions in whole numbers; scaling a 1.5-portion recipe would change every plan that uses it.
  if (servings === null || !Number.isSafeInteger(servings) || servings < 1) return err(`servings: ${String(servings)} is not a whole number of portions`);
  const merged = new Map<string, { foodId: string; basis: "g" | "ml"; amount: number }>();
  for (const [index, ingredient] of listOf(field(raw, "ingredients")).entries()) {
    if (!isObj(ingredient)) return err(`ingredients.${index}: not an object`);
    const ref = field(ingredient, "food");
    const g = numberOf(field(ingredient, "g"));
    if (!isLegacyId(ref)) return err(`ingredients.${index}: no valid food id`);
    if (g === null || g < 0) return err(`ingredients.${index}: amount ${String(field(ingredient, "g")).slice(0, 20)} is not a quantity`);
    if (g === 0) {
      b.warn(path, `ingredient "${ref}" has 0 g: left out (it adds nothing)`);
      continue;
    }
    const food = useFood(ref);
    if (food.state === "failed") return err(`ingredients.${index}: ${food.reason}`);
    const current = merged.get(ref);
    if (current !== undefined) b.warn(path, `ingredient "${ref}" appears twice: the amounts are added (${current.amount} + ${g})`);
    merged.set(ref, { foodId: food.value.id, basis: food.value.basis, amount: (current?.amount ?? 0) + g });
  }
  const ingredients: RecipeIngredient[] = [];
  for (const m of merged.values()) {
    const q = createQuantity(m.amount, m.basis);
    if (!q.ok) return err(`ingredient: ${q.error}`);
    ingredients.push({ foodId: m.foodId, quantity: q.value });
  }
  const method = textOf(field(raw, "note"))?.trim() ?? "";
  const time = numberOf(field(raw, "time"));
  const made = createRecipe({
    id,
    name,
    servings,
    ingredients,
    ...(method === "" ? {} : { method }),
    ...(time !== null && time > 0 ? { timeMinutes: time } : {}),
  });
  return made.ok ? ok(recipeToData(made.value)) : err(`recipe: ${made.error}`);
}

/** Same ingredients and portions as the recipe? (`snap` is the recipe as it was when a planned meal was eaten.) */
function sameAsRecipe(snap: Obj, recipe: Obj): boolean {
  const norm = (servings: unknown, list: unknown): string =>
    canonicalJson(toJson({ servings: numberOf(servings), ing: listOf(list).map((i) => (isObj(i) ? [field(i, "food"), numberOf(field(i, "g"))] : null)) }));
  return norm(field(snap, "sv"), field(snap, "ing")) === norm(field(recipe, "servings"), field(recipe, "ingredients"));
}

function importDays(
  b: LegacyPlanBuilder,
  days: unknown,
  useFood: (legacyId: string) => Used<UsedFood>,
  useRecipe: (legacyId: string) => Used<UsedRecipe>,
): void {
  for (const [date, day] of entriesOf(days)) {
    const dayPath = `days/${pathKey(date, 40)}`;
    const iso = dayOf(date);
    if (iso === null || !isObj(day)) {
      b.quarantined(dayPath, iso === null ? "the key is not a calendar day" : "not an object", day);
      continue;
    }
    const lock = field(day, "lock");
    const extra = entriesOf(day).filter(([k, v]) => !DAY_FIELDS.has(k) && v !== null && v !== undefined);
    if (extra.length > 0) {
      b.quarantined(`${dayPath}#settings`, `day settings without a Sinew field: ${extra.map(([k]) => k).join(", ")}`, Object.fromEntries(extra));
    }
    for (const [meal, items] of entriesOf(field(day, "meals"))) {
      const mealPath = `${dayPath}/${pathKey(meal, 80)}`;
      if (!isLegacyId(meal) || !Array.isArray(items)) {
        b.quarantined(mealPath, !isLegacyId(meal) ? "the meal id is not a valid old Engine id" : "the meal is not a list", items);
        continue;
      }
      const locked = isObj(lock) && Boolean(field(lock, meal));
      const taken = new Set<string>();
      items.forEach((item, index) => {
        const own = isObj(item) && isLegacyId(field(item, "id")) ? (field(item, "id") as string) : `#${index}`;
        let key = own;
        for (let n = 2; taken.has(key); n++) key = `${own}~${n}`;
        taken.add(key);
        importItem(b, `${mealPath}/${key}`, iso, meal, locked, item, useFood, useRecipe);
      });
    }
  }
}

function importItem(
  b: LegacyPlanBuilder,
  path: string,
  day: IsoDate,
  slot: string,
  locked: boolean,
  item: unknown,
  useFood: (legacyId: string) => Used<UsedFood>,
  useRecipe: (legacyId: string) => Used<UsedRecipe>,
): void {
  if (!isObj(item)) {
    b.quarantined(path, "not an object", item);
    return;
  }
  b.unmappedFields("days.item", item, ITEM_FIELDS);
  const kind = field(item, "kind");
  const ref = field(item, "ref");
  const qty = numberOf(field(item, "qty"));
  if (kind === "quick") {
    importQuick(b, path, day, slot, locked, item);
    return;
  }
  if (kind !== "food" && kind !== "recipe") {
    b.quarantined(path, `kind "${String(kind).slice(0, 20)}" is neither food nor recipe`, item);
    return;
  }
  if (!isLegacyId(ref)) {
    b.quarantined(path, "no valid reference to a food or recipe", item);
    return;
  }
  if (qty === null || !(qty > 0)) {
    b.quarantined(path, `quantity ${String(field(item, "qty")).slice(0, 20)} is not greater than 0`, item);
    return;
  }
  let planRef: PlanRef;
  if (kind === "food") {
    const food = useFood(ref);
    if (food.state === "failed") {
      b.quarantined(path, food.reason, item);
      return;
    }
    const quantity = createQuantity(qty, food.value.basis);
    if (!quantity.ok) {
      b.quarantined(path, `quantity: ${quantity.error}`, item);
      return;
    }
    planRef = { kind: "food", foodId: food.value.id, quantity: quantity.value };
  } else {
    const recipe = useRecipe(ref);
    const snap = field(item, "snap");
    if (recipe.state === "failed") {
      b.quarantined(path, isObj(snap) ? `${recipe.reason}; the eaten snapshot of the recipe is kept here` : recipe.reason, item);
      return;
    }
    if (isObj(snap) && !sameAsRecipe(snap, recipe.value.legacy)) {
      b.quarantined(`${path}#snap`, "the recipe changed after this meal was eaten: the log uses the current recipe, the eaten version is kept here", snap);
    }
    planRef = { kind: "recipe", recipeId: recipe.value.id, servings: qty };
  }
  const planId = b.idFor("plan_items", path);
  const planned = createPlanItem({ id: planId, day, slot, ref: planRef, ...(locked ? { locked: true } : {}) });
  if (!planned.ok) {
    b.quarantined(path, `plan item: ${planned.error}`, item);
    return;
  }
  if (!b.add("plan_items", path, planItemToData(planned.value), item)) return;
  // In the old Engine a meal is one item of the plan, ticked when eaten: the tick becomes a log entry linked to it.
  if (field(item, "eaten") === true) {
    const logged = createMealLogEntry({ id: b.idFor("meal_log", path), day, slot, ref: planRef, plannedItemId: planId });
    if (logged.ok) b.add("meal_log", path, mealLogToData(logged.value), item);
    else b.quarantined(`${path}#eaten`, `meal log: ${logged.error}`, item);
  }
}

/**
 * A quick add of the old plan (`{ name, m: { kcal, p, c, f } }`, no food behind it) is free energy: a planned treat in the plan and,
 * when ticked as eaten, a free entry of the meal log linked to it. What the person typed is `declared`; a macro they did not type is
 * unknown (`null`), never 0. Energy that is not above 0 or beyond the domain's bound is not guessed: it is quarantined with the row.
 */
function importQuick(b: LegacyPlanBuilder, path: string, day: IsoDate, slot: string, locked: boolean, item: Obj): void {
  const m = field(item, "m");
  const macro = (k: string): number | null => (isObj(m) ? numberOf(field(m, k)) : null);
  const name = field(item, "name");
  const free = {
    kcal: macro("kcal") ?? Number.NaN,
    protein: macro("p"),
    carbs: macro("c"),
    fat: macro("f"),
    source: "declared" as const,
    ...(typeof name === "string" && name.trim() !== "" ? { label: name.trim().slice(0, 80) } : {}),
  };
  const planned = createPlanItem({ id: b.idFor("plan_items", path), day, slot, ref: { kind: "free", free }, ...(locked ? { locked: true } : {}) });
  if (!planned.ok) {
    b.quarantined(path, "quick add (calories only, no food): the energy is missing, not above 0 or out of range, so it is not guessed", item);
    return;
  }
  if (!b.add("plan_items", path, planItemToData(planned.value), item)) return;
  if (field(item, "eaten") === true && planned.value.ref.kind === "free") {
    const logged = createMealLogEntry({ id: b.idFor("meal_log", path), day, slot, free: planned.value.ref.free, plannedItemId: planned.value.id });
    if (logged.ok) b.add("meal_log", path, mealLogToData(logged.value), item);
    else b.quarantined(`${path}#eaten`, `meal log: ${logged.error}`, item);
  }
}

function importPantry(b: LegacyPlanBuilder, shop: unknown, useFood: (legacyId: string) => Used<UsedFood>, stockDay: IsoDate | null): void {
  if (!isObj(shop)) return;
  for (const [key, entry] of entriesOf(field(shop, "pantry"))) {
    const path = `shop/pantry/${pathKey(key, 80)}`;
    if (!isObj(entry)) {
      b.quarantined(path, "not an object", entry);
      continue;
    }
    b.unmappedFields("shop.pantry", entry, PANTRY_FIELDS);
    const g = numberOf(field(entry, "g"));
    if (g === null || g === 0) {
      b.skip(path, "nothing in stock");
      continue;
    }
    if (g < 0 || !isLegacyId(key)) {
      b.quarantined(path, g < 0 ? "negative stock" : "the key is not a valid old Engine id", entry);
      continue;
    }
    if (stockDay === null) {
      b.quarantined(path, "the file has no export date and no stock day was given: the opening stock has no day", entry);
      continue;
    }
    const food = useFood(key);
    if (food.state === "failed") {
      b.quarantined(path, food.reason, entry);
      continue;
    }
    const quantity = createQuantity(g, food.value.basis);
    if (!quantity.ok) {
      b.quarantined(path, `quantity: ${quantity.error}`, entry);
      continue;
    }
    // The old pantry is a level, not a history: it becomes one opening correction on the export day.
    b.add("stock_movements", path, movementToData({ id: b.idFor("stock_movements", path), foodId: food.value.id, day: stockDay, kind: "correction-add", quantity: quantity.value }), entry);
  }
}

/**
 * The usual price of a food: `eur` for `g` grams (or millilitres) on the day `at`. Only the current price is kept (Sinew has
 * no price history yet: the old `hist` and the per-store prices `st` are reported, not imported). A price the user typed or paid is
 * confirmed by definition. A price without a valid day or amount is quarantined whole.
 */
function importPrices(b: LegacyPlanBuilder, shop: unknown, useFood: (legacyId: string) => Used<UsedFood>): void {
  if (!isObj(shop)) return;
  for (const [key, entry] of entriesOf(field(shop, "prices"))) {
    const path = `shop/prices/${pathKey(key, 80)}`;
    if (!isObj(entry)) {
      b.quarantined(path, "not an object", entry);
      continue;
    }
    b.unmappedFields("shop.prices", entry, PRICE_FIELDS);
    if (isObj(field(entry, "st"))) b.warn(path, "per-store prices are not imported: Sinew keeps one price per food");
    if (listOf(field(entry, "hist")).length > 1) b.warn(path, "price history is not imported: Sinew keeps the current price only");
    const eur = numberOf(field(entry, "eur"));
    const grams = numberOf(field(entry, "g"));
    const at = textOf(field(entry, "at"));
    if (eur === null || eur < 0 || grams === null || grams <= 0) {
      b.quarantined(path, "price: the amount or the reference quantity is missing or not valid", entry);
      continue;
    }
    if (at === null || !isIsoDate(at)) {
      b.quarantined(path, "price: no valid day", entry);
      continue;
    }
    if (!isLegacyId(key)) {
      b.quarantined(path, "the key is not a valid old Engine id", entry);
      continue;
    }
    const food = useFood(key);
    if (food.state === "failed") {
      b.quarantined(path, food.reason, entry);
      continue;
    }
    const money = createMoney(Math.round(eur * 100), "EUR");
    const per = createQuantity(grams, food.value.basis);
    if (!money.ok || !per.ok) {
      b.quarantined(path, `price: ${money.ok ? (per.ok ? "invalid" : per.error) : money.error}`, entry);
      continue;
    }
    const price = createPrice(money.value, per.value, "user", at, true);
    if (!price.ok) {
      b.quarantined(path, `price: ${price.error}`, entry);
      continue;
    }
    b.add("food_prices", path, foodPriceToData({ id: b.idFor("food_prices", path), foodId: food.value.id, price: price.value }), entry);
  }
}

/**
 * Non-food shopping items (`{ id, text, done, eur?, est? }`). The name is kept; the price becomes the expected price only
 * when it was typed (`est` is an old estimate: it is reported, not imported as if it were a price). `done` is the state of the
 * old screen, not data.
 */
function importExtras(b: LegacyPlanBuilder, shop: unknown): void {
  if (!isObj(shop)) return;
  listOf(field(shop, "extras")).forEach((entry, i) => {
    const path = `shop/extras/${i}`;
    if (!isObj(entry)) {
      b.quarantined(path, "not an object", entry);
      return;
    }
    b.unmappedFields("shop.extras", entry, EXTRA_FIELDS);
    const name = textOf(field(entry, "text"));
    if (name === null) {
      b.quarantined(path, "text: missing", entry);
      return;
    }
    const eur = numberOf(field(entry, "eur"));
    const estimated = field(entry, "est") === true;
    if (estimated && eur !== null) b.warn(path, "the price was an estimate: not imported as a price");
    let expectedPrice;
    if (eur !== null && !estimated && eur >= 0) {
      const money = createMoney(Math.round(eur * 100), "EUR");
      if (money.ok) expectedPrice = money.value;
    }
    const made = createExtraItem({ id: b.idFor("shopping_extras", path), name, ...(expectedPrice === undefined ? {} : { expectedPrice }) });
    if (!made.ok) {
      b.quarantined(path, `extra: ${made.error}`, entry);
      return;
    }
    b.add("shopping_extras", path, shoppingExtraToData(made.value), entry);
  });
}

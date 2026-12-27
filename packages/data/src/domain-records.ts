import { z } from "zod";
import {
  createFood,
  createFreeIntake,
  FREE_INTAKE_SOURCES,
  type FreeIntake,
  type FreeIntakeInput,
  createMoney,
  createQuantity,
  err,
  AISLES,
  AISLE_SETTERS,
  FOOD_ROLES,
  FOOD_SOURCES,
  REFERENCE_DATA_TYPES,
  REFERENCE_PROVIDERS,
  NUTRI_SCORE_GRADES,
  NUTRI_SCORE_SOURCES,
  isCurrency,
  isIsoDate,
  ok,
  type Food,
  type FoodPhoto,
  type FoodPhotoInput,
  type FoodPortion,
  type FoodReferenceInput,
  type Money,
  type PlannedConsumption,
  type Quantity,
  type Result,
  type StockMovement,
  isUnit,
  createPlanItem,
  createRecipe,
  type PlanItem,
  type PlanRef,
  type Recipe,
} from "@sinew/domain";
import type { Json } from "./json";
import { describeIssues, type CollectionSchemas } from "./record";

/**
 * The bridge between the `data` JSON of a synced record and the domain types.
 * Reading always goes through the domain factories, so hostile or old JSON can
 * never become an invalid domain value; it becomes an error that fits one line.
 * Writing emits only the fields this version knows. Fields written by a newer
 * app version are ignored on read (the stored original is untouched, see
 * `CollectionSchemas`).
 */

/** Same spelling rule as the record key: one lowercase form per id. */
export const IdSchema = z.uuid().regex(/^[0-9a-f-]+$/);
export const QuantityDataSchema = z.object({ amount: z.number(), unit: z.string() });
export const MoneyDataSchema = z.object({ minor: z.number(), currency: z.string() });

type QuantityData = z.infer<typeof QuantityDataSchema>;
type MoneyData = z.infer<typeof MoneyDataSchema>;

export const fail = (path: string, reason: string): Result<never, string> => err(`${path}: ${reason}`);

export function parseWith<T>(schema: z.ZodType<T>, input: unknown): Result<T, string> {
  const parsed = schema.safeParse(input);
  return parsed.success ? ok(parsed.data) : err(describeIssues(parsed.error));
}

export function quantityFrom(path: string, raw: QuantityData): Result<Quantity, string> {
  if (!isUnit(raw.unit)) return fail(path, "invalid-unit");
  const made = createQuantity(raw.amount, raw.unit);
  return made.ok ? made : fail(path, made.error);
}

export function moneyFrom(path: string, raw: MoneyData): Result<Money, string> {
  if (!isCurrency(raw.currency)) return fail(path, "invalid-currency");
  const made = createMoney(raw.minor, raw.currency);
  return made.ok ? made : fail(path, made.error);
}

export const quantityTo = (q: Quantity): Json => ({ amount: q.amount, unit: q.unit });
export const moneyTo = (m: Money): Json => ({ minor: m.minor, currency: m.currency });

export function dayFrom(raw: string): Result<StockMovement["day"], string> {
  return isIsoDate(raw) ? ok(raw) : fail("day", "not a real calendar date (YYYY-MM-DD)");
}

// ---------------------------------------------------------------- foods

export const FoodDataSchema = z.object({
  id: IdSchema,
  name: z.string(),
  brand: z.string().nullish(),
  basis: z.enum(["g", "ml"]),
  per100: z.record(z.string(), z.number().nullable()),
  barcode: z.string().nullish(),
  source: z.enum(FOOD_SOURCES),
  confirmed: z.boolean().optional(),
  pieceSize: QuantityDataSchema.nullish(),
  packSize: QuantityDataSchema.nullish(),
  description: z.string().nullish(),
  aisle: z.enum(AISLES).nullish(),
  aisleBy: z.enum(AISLE_SETTERS).nullish(),
  nutriScore: z
    .object({
      grade: z.enum(NUTRI_SCORE_GRADES),
      source: z.enum(NUTRI_SCORE_SOURCES),
      readFrom: z.object({ basis: z.enum(["g", "ml"]), per100: z.record(z.string(), z.number().nullable()) }).nullish(),
    })
    .nullish(),
  // `attribution` is accepted and ignored: the domain writes it (a stored one cannot change what the screen credits).
  /** Absent on every food saved before the reference source existed. */
  reference: z.object({ provider: z.enum(REFERENCE_PROVIDERS), id: z.string(), name: z.string(), dataType: z.enum(REFERENCE_DATA_TYPES), accessedAt: z.string() }).nullish(),
  photo: z
    .discriminatedUnion("source", [
      z.object({ source: z.literal("open-food-facts"), url: z.string(), largeUrl: z.string().nullish(), attribution: z.string().optional() }),
      z.object({ source: z.literal("own"), path: z.string(), bytes: z.number(), updatedAt: z.number() }),
    ])
    .nullish(),
  /** Absent on every food saved before the filling towards the limits (SNW-601): no role, no range. */
  role: z.enum(FOOD_ROLES).nullish(),
  portion: z.object({ min: QuantityDataSchema, max: QuantityDataSchema }).nullish(),
});

export function foodToData(food: Food): Json {
  return {
    id: food.id,
    name: food.name,
    brand: food.brand,
    basis: food.basis,
    per100: { ...food.per100 },
    barcode: food.barcode,
    source: food.source,
    confirmed: food.confirmed,
    pieceSize: food.pieceSize === null ? null : quantityTo(food.pieceSize),
    packSize: food.packSize === null ? null : quantityTo(food.packSize),
    ...(food.description === null ? {} : { description: food.description }),
    ...(food.aisle === null ? {} : { aisle: food.aisle, aisleBy: food.aisleBy }),
    ...(food.nutriScore === null
      ? {}
      : { nutriScore: { grade: food.nutriScore.grade, source: food.nutriScore.source, readFrom: { basis: food.nutriScore.readFrom.basis, per100: { ...food.nutriScore.readFrom.per100 } } } }),
    ...(food.photo === null ? {} : { photo: photoToData(food.photo) }),
    ...(food.reference === null ? {} : { reference: { provider: food.reference.provider, id: food.reference.id, name: food.reference.name, dataType: food.reference.dataType, accessedAt: food.reference.accessedAt } }),
    ...(food.role === null ? {} : { role: food.role }),
    ...(food.portion === null ? {} : { portion: { min: quantityTo(food.portion.min), max: quantityTo(food.portion.max) } }),
  };
}

type PhotoData = NonNullable<z.infer<typeof FoodDataSchema>["photo"]>;

function photoFromData(raw: PhotoData | null | undefined): FoodPhotoInput | null {
  if (raw === null || raw === undefined) return null;
  return raw.source === "own"
    ? { source: "own", path: raw.path, bytes: raw.bytes, updatedAt: raw.updatedAt }
    : { source: "open-food-facts", url: raw.url, largeUrl: raw.largeUrl ?? null };
}

function photoToData(photo: FoodPhoto): Json {
  if (photo.source === "own") return { source: "own", path: photo.path, bytes: photo.bytes, updatedAt: photo.updatedAt };
  return { source: "open-food-facts", url: photo.url, ...(photo.largeUrl === null ? {} : { largeUrl: photo.largeUrl }), attribution: photo.attribution };
}

export function foodFromData(data: unknown): Result<Food, string> {
  const parsed = parseWith(FoodDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  let pieceSize: Quantity | null = null;
  if (raw.pieceSize !== null && raw.pieceSize !== undefined) {
    const q = quantityFrom("pieceSize", raw.pieceSize);
    if (!q.ok) return q;
    pieceSize = q.value;
  }
  let packSize: Quantity | null = null;
  if (raw.packSize !== null && raw.packSize !== undefined) {
    const q = quantityFrom("packSize", raw.packSize);
    if (!q.ok) return q;
    packSize = q.value;
  }
  let portion: FoodPortion | null = null;
  if (raw.portion !== null && raw.portion !== undefined) {
    const min = quantityFrom("portion.min", raw.portion.min);
    if (!min.ok) return min;
    const max = quantityFrom("portion.max", raw.portion.max);
    if (!max.ok) return max;
    portion = { min: min.value, max: max.value };
  }
  const made = createFood({
    id: raw.id,
    name: raw.name,
    brand: raw.brand ?? null,
    basis: raw.basis,
    per100: raw.per100,
    barcode: raw.barcode ?? null,
    source: raw.source,
    ...(raw.confirmed === undefined ? {} : { confirmed: raw.confirmed }),
    pieceSize,
    packSize,
    description: raw.description ?? null,
    aisle: raw.aisle ?? null,
    aisleBy: raw.aisleBy ?? null,
    nutriScore: raw.nutriScore === null || raw.nutriScore === undefined ? null : { grade: raw.nutriScore.grade, source: raw.nutriScore.source, readFrom: raw.nutriScore.readFrom ?? null },
    photo: photoFromData(raw.photo),
    reference: raw.reference === null || raw.reference === undefined ? null : (raw.reference as FoodReferenceInput),
    role: raw.role ?? null,
    portion,
  });
  return made.ok ? made : fail("food", made.error);
}

// ---------------------------------------------------------------- stock movements

/** `recordedAt`: epoch ms when the movement was recorded; it orders the movements of one day (see the domain ledger). */
const MovementBaseShape = { id: IdSchema, foodId: IdSchema, day: z.string(), recordedAt: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional() };

export const StockMovementDataSchema = z.discriminatedUnion("kind", [
  z.object({
    ...MovementBaseShape,
    kind: z.enum(["purchase", "consumption", "correction-add", "correction-remove", "waste"]),
    quantity: QuantityDataSchema,
    paid: MoneyDataSchema.optional(),
    /** The day what an addition brought home expires (a lot); refused on removals. */
    expiresOn: z.string().optional(),
  }),
  z.object({ ...MovementBaseShape, kind: z.literal("reversal"), reverses: IdSchema }),
]);

export function movementToData(movement: StockMovement): Json {
  const base = { id: movement.id, foodId: movement.foodId, day: movement.day, ...(movement.recordedAt === undefined ? {} : { recordedAt: movement.recordedAt }) };
  if (movement.kind === "reversal") return { ...base, kind: "reversal", reverses: movement.reverses };
  return {
    ...base,
    kind: movement.kind,
    quantity: quantityTo(movement.quantity),
    ...(movement.paid === undefined ? {} : { paid: moneyTo(movement.paid) }),
    ...(movement.expiresOn === undefined ? {} : { expiresOn: movement.expiresOn }),
  };
}

export function movementFromData(data: unknown): Result<StockMovement, string> {
  const parsed = parseWith(StockMovementDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  const day = dayFrom(raw.day);
  if (!day.ok) return day;
  const base = { id: raw.id, foodId: raw.foodId, day: day.value, ...(raw.recordedAt === undefined ? {} : { recordedAt: raw.recordedAt }) };
  if (raw.kind === "reversal") {
    return raw.reverses === raw.id ? fail("reverses", "a movement cannot reverse itself") : ok({ ...base, kind: "reversal", reverses: raw.reverses });
  }
  const quantity = quantityFrom("quantity", raw.quantity);
  if (!quantity.ok) return quantity;
  // The ledger refuses an empty movement as a whole; refuse it here so only this one record is set aside.
  if (quantity.value.amount <= 0) return fail("quantity", "amount must be greater than 0");
  let expiry: { expiresOn?: StockMovement["day"] } = {};
  if (raw.expiresOn !== undefined) {
    if (raw.kind !== "purchase" && raw.kind !== "correction-add") return fail("expiresOn", "only an addition has a lot expiry");
    const expiresOn = dayFrom(raw.expiresOn);
    if (!expiresOn.ok) return expiresOn;
    expiry = { expiresOn: expiresOn.value };
  }
  if (raw.paid === undefined) return ok({ ...base, kind: raw.kind, quantity: quantity.value, ...expiry });
  const paid = moneyFrom("paid", raw.paid);
  return paid.ok ? ok({ ...base, kind: raw.kind, quantity: quantity.value, paid: paid.value, ...expiry }) : paid;
}

// ---------------------------------------------------------------- planned consumption

export const PlannedConsumptionDataSchema = z.object({
  id: IdSchema,
  foodId: IdSchema,
  day: z.string(),
  quantity: QuantityDataSchema,
  fulfilledBy: IdSchema.optional(),
});

export function plannedToData(planned: PlannedConsumption): Json {
  return {
    id: planned.id,
    foodId: planned.foodId,
    day: planned.day,
    quantity: quantityTo(planned.quantity),
    ...(planned.fulfilledBy === undefined ? {} : { fulfilledBy: planned.fulfilledBy }),
  };
}

export function plannedFromData(data: unknown): Result<PlannedConsumption, string> {
  const parsed = parseWith(PlannedConsumptionDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  const day = dayFrom(raw.day);
  if (!day.ok) return day;
  const quantity = quantityFrom("quantity", raw.quantity);
  if (!quantity.ok) return quantity;
  const base = { id: raw.id, foodId: raw.foodId, day: day.value, quantity: quantity.value };
  return ok(raw.fulfilledBy === undefined ? base : { ...base, fulfilledBy: raw.fulfilledBy });
}

// ---------------------------------------------------------------- recipes

export const RecipeDataSchema = z.object({
  id: IdSchema,
  name: z.string(),
  servings: z.number(),
  ingredients: z.array(z.object({ foodId: IdSchema, quantity: QuantityDataSchema })),
  method: z.string().optional(),
  timeMinutes: z.number().optional(),
  /** Absent on every recipe saved before recipes joined the filling towards the limits (SNW-980): no role, no range. */
  role: z.enum(FOOD_ROLES).nullish(),
  portion: z.object({ min: z.number(), max: z.number() }).nullish(),
});

export function recipeToData(recipe: Recipe): Json {
  return {
    id: recipe.id,
    name: recipe.name,
    servings: recipe.servings,
    ingredients: recipe.ingredients.map((i) => ({ foodId: i.foodId, quantity: { amount: i.quantity.amount, unit: i.quantity.unit } })),
    ...(recipe.method === undefined ? {} : { method: recipe.method }),
    ...(recipe.timeMinutes === undefined ? {} : { timeMinutes: recipe.timeMinutes }),
    ...(recipe.role === undefined ? {} : { role: recipe.role }),
    ...(recipe.portion === undefined ? {} : { portion: { min: recipe.portion.min, max: recipe.portion.max } }),
  };
}

export function recipeFromData(data: unknown): Result<Recipe, string> {
  const parsed = parseWith(RecipeDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  const ingredients = [];
  for (const [index, ingredient] of raw.ingredients.entries()) {
    const quantity = quantityFrom(`ingredients.${index}.quantity`, ingredient.quantity);
    if (!quantity.ok) return quantity;
    ingredients.push({ foodId: ingredient.foodId, quantity: quantity.value });
  }
  const made = createRecipe({
    id: raw.id,
    name: raw.name,
    servings: raw.servings,
    ingredients,
    ...(raw.method === undefined ? {} : { method: raw.method }),
    ...(raw.timeMinutes === undefined ? {} : { timeMinutes: raw.timeMinutes }),
    ...(raw.role == null ? {} : { role: raw.role }),
    ...(raw.portion == null ? {} : { portion: raw.portion }),
  });
  return made.ok ? made : fail("recipe", made.error);
}

// ---------------------------------------------------------------- meal plan items

/**
 * Free energy (a treat, a meal out): kcal always, a macro the person did not give is absent (unknown), never written as 0.
 * Shared by the meal log and by a planned treat.
 */
export const FreeIntakeDataSchema = z.object({
  kcal: z.number(),
  protein: z.number().nullish(),
  carbs: z.number().nullish(),
  fat: z.number().nullish(),
  source: z.enum(FREE_INTAKE_SOURCES),
  label: z.string().optional(),
});

export function freeIntakeToData(f: FreeIntake): Json {
  return {
    kcal: f.kcal,
    ...(f.protein === null ? {} : { protein: f.protein }),
    ...(f.carbs === null ? {} : { carbs: f.carbs }),
    ...(f.fat === null ? {} : { fat: f.fat }),
    source: f.source,
    ...(f.label === undefined ? {} : { label: f.label }),
  };
}

/** Reads free energy into the domain input (the factory that receives it checks the values). */
export function freeIntakeInputFrom(f: z.infer<typeof FreeIntakeDataSchema>): FreeIntakeInput {
  return { kcal: f.kcal, protein: f.protein ?? null, carbs: f.carbs ?? null, fat: f.fat ?? null, source: f.source, ...(f.label === undefined ? {} : { label: f.label }) };
}

export const PlanRefDataSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("food"), foodId: IdSchema, quantity: QuantityDataSchema }),
  z.object({ kind: z.literal("recipe"), recipeId: IdSchema, servings: z.number() }),
  z.object({ kind: z.literal("free"), free: FreeIntakeDataSchema }),
]);

export function planRefToData(ref: PlanRef): Json {
  if (ref.kind === "free") return { kind: "free", free: freeIntakeToData(ref.free) };
  return ref.kind === "food"
    ? { kind: "food", foodId: ref.foodId, quantity: { amount: ref.quantity.amount, unit: ref.quantity.unit } }
    : { kind: "recipe", recipeId: ref.recipeId, servings: ref.servings };
}

/** Reads a reference; its value rules (positive quantity and servings) are checked by the domain factory that receives it. */
export function planRefFromData(path: string, raw: z.infer<typeof PlanRefDataSchema>): Result<PlanRef, string> {
  if (raw.kind === "recipe") return ok({ kind: "recipe", recipeId: raw.recipeId, servings: raw.servings });
  if (raw.kind === "free") {
    const free = createFreeIntake(freeIntakeInputFrom(raw.free));
    return free.ok ? ok({ kind: "free", free: free.value }) : fail(`${path}.free`, free.error);
  }
  const quantity = quantityFrom(`${path}.quantity`, raw.quantity);
  return quantity.ok ? ok({ kind: "food", foodId: raw.foodId, quantity: quantity.value }) : quantity;
}

export const PlanItemDataSchema = z.object({
  id: IdSchema,
  day: z.string(),
  slot: z.string(),
  ref: PlanRefDataSchema,
  locked: z.boolean().optional(),
  /** Planned but not going to be eaten; absent on every record written before it existed. */
  skipped: z.boolean().optional(),
});

export function planItemToData(item: PlanItem): Json {
  return { id: item.id, day: item.day, slot: item.slot, ref: planRefToData(item.ref), ...(item.locked === undefined ? {} : { locked: item.locked }), ...(item.skipped === true ? { skipped: true } : {}) };
}

export function planItemFromData(data: unknown): Result<PlanItem, string> {
  const parsed = parseWith(PlanItemDataSchema, data);
  if (!parsed.ok) return parsed;
  const raw = parsed.value;
  const day = dayFrom(raw.day);
  if (!day.ok) return day;
  const ref = planRefFromData("ref", raw.ref);
  if (!ref.ok) return ref;
  const made = createPlanItem({ id: raw.id, day: day.value, slot: raw.slot, ref: ref.value, ...(raw.locked === undefined ? {} : { locked: raw.locked }), ...(raw.skipped === true ? { skipped: true } : {}) });
  return made.ok ? made : fail("plan item", made.error);
}

// ---------------------------------------------------------------- collection schemas

/** A schema that accepts exactly what `read` accepts, with its message, so the factory rules apply at the gate too. */
export function viaFactory(read: (data: unknown) => Result<unknown, string>): z.ZodType {
  return z.unknown().superRefine((data, ctx) => {
    const result = read(data);
    if (!result.ok) ctx.addIssue({ code: "custom", message: result.error });
  });
}

/** Ready for `validateRecord` and `DataContext.schemas`. */
export const DOMAIN_COLLECTION_SCHEMAS: CollectionSchemas = {
  foods: viaFactory(foodFromData),
  stock_movements: viaFactory(movementFromData),
  planned_consumption: viaFactory(plannedFromData),
  recipes: viaFactory(recipeFromData),
  plan_items: viaFactory(planItemFromData),
};

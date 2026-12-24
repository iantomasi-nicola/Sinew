import { z } from "zod";
import { createFoodMicros, err, MICRO_KEYS, MICRO_SOURCES, MICRO_UNITS, ok, type FoodMicros, type MicroKey, type MicroValue, type Result } from "@sinew/domain";
import { fail, IdSchema, parseWith, viaFactory } from "./domain-records";
import type { Json } from "./json";
import { looseNumber, offHttpError, parseOffJson, type OffError, type OffHttpResponse } from "./off-records";
import type { CollectionSchemas } from "./record";

/**
 * The bridge for the vitamins and minerals of the foods (`food_micros`): one record per food, each value with its own source, in the unit
 * its key fixes (`MICRO_UNITS`) per 100 g or 100 ml. They live apart from the foods, so a food edited by an older app loses nothing.
 */

export const FOOD_MICROS_COLLECTION = "food_micros";

const FoodMicrosDataSchema = z.object({
  foodId: IdSchema,
  per100: z.record(z.string(), z.object({ value: z.number(), source: z.enum(MICRO_SOURCES) })),
});

export function foodMicrosFromData(data: unknown): Result<FoodMicros, string> {
  const parsed = parseWith(FoodMicrosDataSchema, data);
  if (!parsed.ok) return parsed;
  const made = createFoodMicros(parsed.value.foodId, parsed.value.per100);
  return made.ok ? made : fail("per100", made.error);
}

export function foodMicrosToData(micros: FoodMicros): Json {
  const per100: Record<string, Json> = {};
  for (const key of MICRO_KEYS) {
    const entry = micros.per100[key];
    if (entry !== undefined) per100[key] = { value: entry.value, source: entry.source };
  }
  return { foodId: micros.foodId, per100 };
}

export const FOOD_MICROS_COLLECTION_SCHEMAS: CollectionSchemas = { [FOOD_MICROS_COLLECTION]: viaFactory(foodMicrosFromData) };

// ---------------------------------------------------------------- Open Food Facts

/** The names Open Food Facts gives the nutrients; every `*_100g` value is in GRAMS, whatever the label prints (observed on real answers, 24/12/2026). */
const OFF_NAMES: Readonly<Record<MicroKey, string>> = {
  calcium: "calcium",
  iron: "iron",
  magnesium: "magnesium",
  potassium: "potassium",
  zinc: "zinc",
  phosphorus: "phosphorus",
  copper: "copper",
  iodine: "iodine",
  selenium: "selenium",
  vitaminA: "vitamin-a",
  vitaminC: "vitamin-c",
  vitaminD: "vitamin-d",
  vitaminE: "vitamin-e",
  vitaminK: "vitamin-k",
  vitaminB2: "vitamin-b2",
  vitaminB6: "vitamin-b6",
  folate: "vitamin-b9",
  vitaminB12: "vitamin-b12",
};
const PER_GRAM = { mg: 1e3, "µg": 1e6 } as const;

const AnswerSchema = z.object({ product: z.object({ nutriments: z.record(z.string(), z.unknown()) }) });

/**
 * The micronutrients of a product answer of Open Food Facts for the food `foodId`; `null` when the product states none. A value that is
 * not a plausible number is left out (unknown), the rest is kept.
 */
export function readOffMicros(response: OffHttpResponse, foodId: string): Result<FoodMicros | null, OffError> {
  if (response.status < 200 || response.status > 299) return err(offHttpError(response.status, response.retryAfter));
  const body = parseOffJson(response.text);
  if (!body.ok) return body;
  const parsed = AnswerSchema.safeParse(body.value);
  if (!parsed.success) return err({ kind: "invalid-payload", message: "Open Food Facts sent no nutrients" });
  const per100: Partial<Record<MicroKey, MicroValue>> = {};
  for (const key of MICRO_KEYS) {
    const grams = looseNumber(parsed.data.product.nutriments[`${OFF_NAMES[key]}_100g`]);
    if (grams === null || grams < 0 || grams > 100) continue;
    // Six significant digits: enough for any label, and 0.12 g is 120 mg, not 120.00000000000001.
    per100[key] = { value: Number((grams * PER_GRAM[MICRO_UNITS[key]]).toPrecision(6)), source: "open-food-facts" };
  }
  if (Object.keys(per100).length === 0) return ok(null);
  const made = createFoodMicros(foodId, per100);
  return made.ok ? made : err({ kind: "invalid-payload", message: `Open Food Facts nutrients: ${made.error}` });
}

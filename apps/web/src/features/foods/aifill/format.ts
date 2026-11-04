import { NUTRIENT_KEYS, type Aisle, type FoodFillField, type NutrientKey, type Price, type Quantity } from "@sinew/domain";
import { CURRENCY } from "../lib/food-form";
import { formatAmount, formatMoney } from "../lib/numbers";
import type { FoodsKey } from "../messages";
import type { FillKey } from "./messages";

/*
  How a value of the food is said to the person, in the review and in the list of what is sent. The unit of a nutrient is a
  measurement symbol, the same in every language; names come from the catalogs of the screens.
*/

/** The text function of the food screens and of this feature's own catalog, as the callers hold them. */
export interface Words {
  readonly food: (key: FoodsKey) => string;
  readonly fill: (key: FillKey) => string;
}

export type ShownField = FoodFillField | "price" | "brand" | "barcode";

const isNutrient = (field: string): field is NutrientKey => (NUTRIENT_KEYS as readonly string[]).includes(field);
const isPrice = (value: unknown): value is Price => typeof value === "object" && value !== null && "money" in value && "per" in value;
const isQuantity = (value: unknown): value is Quantity => typeof value === "object" && value !== null && "amount" in value && "unit" in value && !("money" in value);

/** The name of a field as the form calls it. */
export function fieldName(field: ShownField, words: Words): string {
  if (field === "price") return words.fill("review.field.price");
  if (isNutrient(field)) return words.food(`short.${field}`);
  switch (field) {
    case "pieceSize":
      return words.food("form.piece");
    case "packSize":
      return words.food("form.pack");
    case "aisle":
      return words.food("form.aisle");
    case "brand":
      return words.food("form.brand");
    default:
      return words.food("form.barcode");
  }
}

/** The unit of a price reference as it reads after a slash: «kg», «l», «pezzo». */
function perUnit(unit: string, words: Words): string {
  if (unit === "piece") return words.fill("review.per.piece");
  if (unit === "pack") return words.fill("review.per.pack");
  return words.food(`unit.${unit as "g" | "kg" | "ml" | "l"}`);
}

/** A value of a field in words: «452 kcal», «7,1 g», «350 g», «Snack», «2,30 € / kg». */
export function valueText(field: ShownField, value: unknown, locale: string, words: Words): string {
  if (isPrice(value)) {
    const amount = value.per.amount === 1 ? "" : `${formatAmount(value.per.amount, locale, 2)} `;
    return `${formatMoney(value.money.minor, CURRENCY, locale)} / ${amount}${perUnit(value.per.unit, words)}`;
  }
  if (typeof value === "number") return `${formatAmount(value, locale, 2)} ${field === "kcal" ? "kcal" : "g"}`;
  if (isQuantity(value)) return `${formatAmount(value.amount, locale, 2)} ${words.food(`unit.${value.unit}`)}`;
  if (typeof value === "string") return field === "aisle" ? words.food(`aisle.${value as Aisle}`) : value;
  return "";
}

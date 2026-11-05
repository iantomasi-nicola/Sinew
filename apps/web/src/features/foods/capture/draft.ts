import { AISLES, NUTRIENT_KEYS, createQuantity, isIsoDate, normalizeBarcode, type FoodInput, type NutrientKey, type PhotoAcceptOutcome, type Quantity } from "@sinew/domain";
import { defaultPricePer, type FoodForm, type SizeValue } from "../lib/food-form";
import { parseDecimal } from "../lib/numbers";

/*
  The editor keeps TEXT (what the person typed); the proposals work on a food. These two functions are the bridge:
  the form as a food draft (what cannot be read is empty, never invented), and the accepted changes written back
  into the form without touching anything else the person typed.
*/

function quantityOf(size: SizeValue | null): Quantity | null {
  if (size === null) return null;
  const made = createQuantity(size.amount, size.unit);
  return made.ok ? made.value : null;
}

/** The form as a draft food. A nutrient that is empty or not a number is unknown (`null`), never 0. */
export function draftFromForm(form: FoodForm, id: string | null): FoodInput {
  const per100: Partial<Record<NutrientKey, number | null>> = {};
  for (const key of NUTRIENT_KEYS) {
    const parsed = parseDecimal(form.per100[key]);
    per100[key] = parsed.kind === "number" ? parsed.value : null;
  }
  const typed = form.barcode.trim();
  const normal = typed === "" ? null : normalizeBarcode(typed);
  return {
    id: id ?? "draft",
    name: form.name,
    brand: form.brand === "" ? null : form.brand,
    basis: form.basis,
    per100,
    // A code that cannot be right stays as typed: the proposals then see a field that is not empty and leave it alone.
    barcode: typed === "" ? null : normal !== null && normal.ok ? normal.value : typed,
    source: form.source,
    confirmed: form.confirmed,
    pieceSize: quantityOf(form.piece),
    packSize: quantityOf(form.pack),
    description: form.description === "" ? null : form.description,
    aisle: form.aisle === "" ? null : form.aisle,
    aisleBy: form.aisle === "" ? null : form.aisleBy,
    reference: form.reference !== null && isIsoDate(form.reference.accessedAt) ? { ...form.reference, accessedAt: form.reference.accessedAt } : null,
  };
}

const isQuantity = (value: unknown): value is Quantity => typeof value === "object" && value !== null && "amount" in value && "unit" in value;
const sizeOf = (q: Quantity): SizeValue => ({ amount: q.amount, unit: q.unit });

/** The form with what the photos gave: only the fields that changed are written; the rest of what was typed stays. */
export function applyPhotoResult(form: FoodForm, result: PhotoAcceptOutcome): FoodForm {
  const after = result.draft;
  let next: FoodForm = form;
  if (after.basis !== form.basis) next = { ...next, basis: after.basis, piece: null, pack: null, pricePer: defaultPricePer(after.basis) };
  const per100 = { ...next.per100 };
  for (const change of result.changes) {
    const field: string = change.field;
    const value: unknown = change.after;
    if (field === "name" || field === "brand" || field === "barcode") {
      if (typeof value === "string") next = { ...next, [field]: value };
    } else if (field === "pieceSize" && isQuantity(value)) next = { ...next, piece: sizeOf(value) };
    else if (field === "packSize" && isQuantity(value)) next = { ...next, pack: sizeOf(value) };
    else if (field === "aisle") {
      const aisle = AISLES.find((a) => a === value);
      if (aisle !== undefined) next = { ...next, aisle, aisleBy: after.aisleBy ?? "ai" };
    } else if (typeof value === "number" && (NUTRIENT_KEYS as readonly string[]).includes(field)) per100[field as NutrientKey] = String(value);
  }
  return { ...next, per100, source: after.source, confirmed: after.confirmed ?? next.confirmed };
}

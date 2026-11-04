import { convertQuantity, conversionFor, createQuantity, err, ok, scaleMoney, type Food, type Money, type Quantity, type Result, type ShoppingRow, type Unit } from "@sinew/domain";
import { toBasis } from "../pantry/actions";
import { CURRENCY } from "../pantry/kitchen";

/*
  What was REALLY bought when a row is ticked: the quantity (several packs, or less than the list said) and the total
  paid. It is pure: it turns what the person typed into the quantity that enters the stock, whether the row is still
  open after it, and the price observation the receipt gives (price of one reference unit, entered by the person).
*/

export type PurchaseError = "not-a-quantity" | "unit-needs-size" | "invalid-price";

export interface ActualPurchase {
  /** What enters the stock, in the food's basis unit. */
  readonly quantity: Quantity;
  /** The total paid, only when the person typed it: an estimate is never written down as money spent. */
  readonly paid: Money | null;
  /** True when it covers all that was missing: the shopping wishes it satisfies are then fulfilled. */
  readonly complete: boolean;
  /** The price of one reference unit that the total implies, or null when no total was typed or it rounds to nothing. */
  readonly observed: { readonly money: Money; readonly per: Quantity } | null;
}

const EPSILON = 1e-9;

/** The unit a price is quoted per when the person bought in `unit`: the unit itself for pieces and packs, kg or l otherwise. */
function referenceUnit(food: Food, unit: Unit): Unit {
  if (unit === "piece" || unit === "pack") return unit;
  return food.basis === "g" ? "kg" : "l";
}

/** Ticking without correcting anything: the list's own quantity, paid what the row costs when that is a real price (never an estimate). */
export function proposedPurchase(row: Pick<ShoppingRow, "purchase" | "cost">): ActualPurchase {
  const paid = row.cost !== null && !row.cost.estimated ? row.cost.money : null;
  return { quantity: row.purchase.quantity, paid, complete: true, observed: null };
}

/**
 * `typed` is null for «as the list says» (`unit` then is the pack when the food has one). `paid` null means no total
 * was typed. Buying at least what was missing is complete; buying less is partial, so the row stays for the rest.
 */
export function actualPurchase(food: Food, row: Pick<ShoppingRow, "purchase" | "toBuy">, typed: Quantity | null, paid: Money | null): Result<ActualPurchase, PurchaseError> {
  const quantity = typed === null ? ok(row.purchase.quantity) : toBasis(food, typed);
  if (!quantity.ok) return err(quantity.error === "unit-needs-size" ? "unit-needs-size" : "not-a-quantity");
  if (!(quantity.value.amount > 0)) return err("not-a-quantity");
  if (paid !== null && paid.currency !== CURRENCY) return err("invalid-price");

  let observed: ActualPurchase["observed"] = null;
  if (paid !== null) {
    const unit = referenceUnit(food, typed === null ? (row.purchase.packs !== null ? "pack" : food.basis) : typed.unit);
    const inReference = convertQuantity(quantity.value, unit, conversionFor(food, unit));
    if (!inReference.ok) return err("unit-needs-size");
    const one = scaleMoney(paid, 1, inReference.value.amount);
    const per = createQuantity(1, unit);
    // A total that rounds to less than a cent per unit says nothing about the price: no observation.
    if (one.ok && per.ok && one.value.minor > 0) observed = { money: one.value, per: per.value };
  }
  return ok({ quantity: quantity.value, paid, complete: quantity.value.amount + EPSILON >= row.toBuy.amount, observed });
}

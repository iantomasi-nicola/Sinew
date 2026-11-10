import { addMoney, type ExtraItem, type Money } from "@sinew/domain";
import { CURRENCY } from "../pantry/kitchen";

/*
  What the shopping trip came to, for «Finisci la spesa». Pure. The total is the money that was really paid (a purchase
  ticked with a recorded price carries it), plus the expected price of the extras, which is a guess and makes the total
  «estimated». What has no price is COUNTED, never turned into zero: «mancano N prezzi», or no total at all when nothing is priced.
*/

export interface ReceiptLine {
  /** The money paid for a food purchase; absent when the price was not known. */
  readonly paid?: Money;
}

export interface Receipt {
  /** The sum of what is priced, or null when nothing is. */
  readonly total: Money | null;
  /** True when an expected price (a guess) is part of the total. */
  readonly estimated: boolean;
  /** How many things bought have no price: the total is a minimum while this is above zero. */
  readonly missing: number;
}

export function receiptOf(purchases: readonly ReceiptLine[], extras: readonly Pick<ExtraItem, "expectedPrice">[]): Receipt {
  let total: Money | null = null;
  let estimated = false;
  let missing = 0;
  const add = (money: Money | undefined, guess: boolean): void => {
    if (money === undefined || money.currency !== CURRENCY) {
      missing += 1;
      return;
    }
    const sum: ReturnType<typeof addMoney> | null = total === null ? null : addMoney(total, money);
    if (sum !== null && !sum.ok) {
      missing += 1;
      return;
    }
    total = sum === null ? money : sum.value;
    if (guess) estimated = true;
  };
  for (const purchase of purchases) add(purchase.paid, false);
  for (const extra of extras) add(extra.expectedPrice, true);
  return { total, estimated, missing };
}

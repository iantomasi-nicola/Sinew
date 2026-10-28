import { createMoney, type Money } from "@sinew/domain";
import { CURRENCY } from "../pantry/kitchen";

const PLAIN_PRICE = /^(\d{1,7})(?:[.,](\d{1,2}))?$/;

/**
 * A price typed in euro («2,40», «2.4», «3») as money in cents. Empty is `null` (no price), never zero; anything else
 * that is not a plain amount with at most two decimals is `"invalid"`.
 */
export function parseEuro(text: string): Money | null | "invalid" {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const match = PLAIN_PRICE.exec(trimmed);
  if (match === null) return "invalid";
  const whole = Number(match[1]);
  const cents = Number((match[2] ?? "").padEnd(2, "0"));
  const made = createMoney(whole * 100 + cents, CURRENCY);
  return made.ok ? made.value : "invalid";
}

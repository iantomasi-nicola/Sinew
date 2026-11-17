import { minorUnitsPerMajor, type Aisle, type Food, type Money, type MovementKind, type Quantity, type Unit } from "@sinew/domain";
import { useMemo } from "react";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { COMMON_MESSAGES, type CommonKey } from "./common-messages";
import type { Problem } from "./kitchen";
import { dateTimeFormat, numberFormat } from "../../i18n/intl";

/** Replaces `{name}` in a text. */
export function fill(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(/\{([a-zA-Z]+)\}/g, (whole, name: string) => values[name] ?? whole);
}

const BCP47 = { it: "it-IT", en: "en-GB" } as const;

/** Mass and volume are shown in the bigger unit from 1000 up; this is only how a number is written, the value does not change. */
function display(quantity: Quantity): { readonly amount: number; readonly unit: Unit } {
  if (quantity.unit === "g" && quantity.amount >= 1000) return { amount: quantity.amount / 1000, unit: "kg" };
  if (quantity.unit === "ml" && quantity.amount >= 1000) return { amount: quantity.amount / 1000, unit: "l" };
  return quantity;
}

export interface Format {
  readonly t: (key: CommonKey) => string;
  readonly number: (value: number, maxFractionDigits?: number) => string;
  readonly unit: (unit: Unit, amount?: number) => string;
  readonly quantity: (quantity: Quantity) => string;
  readonly money: (money: Money) => string;
  readonly day: (day: string) => string;
  readonly aisle: (aisle: Aisle | null) => string;
  readonly kind: (kind: MovementKind | "reversal") => string;
  readonly problem: (problem: Problem, foods: ReadonlyMap<string, Food>) => string;
}

/** How quantities, money, aisles and warnings are written in the chosen language. */
export function useFormat(): Format {
  const { locale } = useLocale();
  const t = useCatalog(COMMON_MESSAGES);
  return useMemo<Format>(() => {
    const tag = BCP47[locale];
    const number = (value: number, maxFractionDigits = 2): string => numberFormat(tag, { maximumFractionDigits: maxFractionDigits }).format(value);
    const unit = (u: Unit, amount = 2): string => {
      if (u === "piece") return t(amount === 1 ? "unit.piece.one" : "unit.piece.other");
      if (u === "pack") return t(amount === 1 ? "unit.pack.one" : "unit.pack.other");
      return t(`unit.${u}`);
    };
    const quantity = (q: Quantity): string => {
      const shown = display(q);
      return `${number(shown.amount, shown.unit === "g" || shown.unit === "ml" ? 1 : 2)} ${unit(shown.unit, shown.amount)}`;
    };
    const money = (m: Money): string => numberFormat(tag, { style: "currency", currency: m.currency }).format(m.minor / minorUnitsPerMajor(m.currency));
    const dayFormat = dateTimeFormat(tag, { day: "numeric", month: "short", timeZone: "UTC" });
    const day = (iso: string): string => {
      const date = new Date(`${iso}T00:00:00Z`);
      return Number.isNaN(date.getTime()) ? iso : dayFormat.format(date);
    };
    const nameOf = (foods: ReadonlyMap<string, Food>, id: string): string => foods.get(id)?.name ?? id;
    const problem = (p: Problem, foods: ReadonlyMap<string, Food>): string => {
      switch (p.kind) {
        case "unreadable":
          return fill(t("problem.unreadable"), { collection: p.row.collection, reason: p.row.reason });
        case "recipe-missing":
          return t("problem.recipe-missing");
        case "food-missing":
          return fill(t("problem.food-missing"), { foodId: p.foodId });
        case "ledger":
          return t(p.reason === "unknown-target" ? "problem.ledger.unknown-target" : "problem.ledger.reversal-of-reversal");
        case "stock":
          return fill(t("problem.stock"), { food: nameOf(foods, p.foodId), reason: p.reason });
        case "price":
          return fill(t("problem.price"), { food: nameOf(foods, p.foodId), reason: p.reason });
        case "total":
          return fill(t("problem.total"), { reason: p.reason });
      }
    };
    return {
      t,
      number,
      unit,
      quantity,
      money,
      day,
      aisle: (a) => t(a === null ? "aisle.none" : `aisle.${a}`),
      kind: (k) => t(`kind.${k}`),
      problem,
    };
  }, [locale, t]);
}

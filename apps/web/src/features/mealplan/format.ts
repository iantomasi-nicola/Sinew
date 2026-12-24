import { type NutritionTargetKey } from "@sinew/data";
import type { IsoDate, PlanRef } from "@sinew/domain";
import type { DayStripFormat } from "@sinew/ui";
import { useMemo } from "react";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, useFormat, type Format } from "../pantry/format";
import { MEALPLAN_MESSAGES, type MealPlanKey } from "./messages";
import type { Action, CostFigure, Figure, ShownDelta, ShownStatus } from "./mealplan";
import { dateTimeFormat } from "../../i18n/intl";

const BCP47 = { it: "it-IT", en: "en-GB" } as const;
const MINUS = "−";

export interface MealFormat {
  readonly t: (key: MealPlanKey) => string;
  readonly fmt: Format;
  readonly slot: (slot: string) => string;
  readonly weekday: (day: IsoDate, style?: "short" | "long") => string;
  readonly dayLabel: (day: IsoDate) => string;
  readonly dayNumber: (day: IsoDate) => string;
  /** What the shared day strip needs to say its days, its week and its arrows. */
  readonly dayStrip: DayStripFormat;
  /** «1.250» or «almeno 1.250» when part of the data is unknown. */
  readonly figure: (figure: Figure | null) => string;
  /** «1,73 €», «almeno 1,73 €» when part has no price, «~1,73 €» when a price is not confirmed; «–» when nothing has a price. */
  readonly cost: (cost: CostFigure | null) => string;
  readonly unit: (key: NutritionTargetKey) => string;
  /** «+230 kcal», «−6 g». */
  readonly signed: (key: NutritionTargetKey, amount: number) => string;
  /** «sopra», «sotto», «nel limite», «dato mancante (noto il 60 %)»; `coverage` (0..1) is said only for a missing verdict. */
  readonly deltaWord: (delta: ShownDelta, coverage?: number) => string;
  /** The one phrase for a day against its limits: «Sopra i limiti», «Nei limiti», «Dato incompleto». */
  readonly verdictWord: (verdict: ShownStatus) => string;
  readonly quantity: (ref: PlanRef) => string;
  /** What to call an entry: its name, the label of a treat, or «Sgarro» / «Alimento sconosciuto» when it has none. */
  readonly entryName: (name: string, ref: PlanRef) => string;
  /** «Cena» on its own, or «Cena lun 2 nov» when the day must be said. */
  readonly meal: (place: { readonly day: IsoDate; readonly slot: string }, withDay: boolean) => string;
  readonly action: (action: Action) => string;
}

/** Whole numbers, except a small one that would round to nothing. */
function rounded(value: number): number {
  const whole = Math.round(value);
  return whole === 0 && value !== 0 ? Math.round(value * 10) / 10 : whole;
}

export function useMealFormat(): MealFormat {
  const t = useCatalog(MEALPLAN_MESSAGES);
  const fmt = useFormat();
  const { locale } = useLocale();
  return useMemo<MealFormat>(() => {
    const tag = BCP47[locale];
    const date = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
    const weekday = (day: IsoDate, style: "short" | "long" = "short"): string => dateTimeFormat(tag, { weekday: style, timeZone: "UTC" }).format(date(day));
    const dayLabel = (day: IsoDate): string => `${weekday(day)} ${fmt.day(day)}`;
    const unit = (key: NutritionTargetKey): string => (key === "kcal" ? "kcal" : "g");
    const figure = (f: Figure | null): string => {
      if (f === null) return "–";
      const text = fmt.number(rounded(f.amount), 1);
      return f.partial ? fill(t("mp.atLeast"), { value: text }) : text;
    };
    const cost = (c: CostFigure | null): string => {
      if (c === null) return "–";
      const text = `${c.estimated ? "~" : ""}${fmt.money(c.money)}`;
      return c.partial ? fill(t("mp.atLeast"), { value: text }) : text;
    };
    const signed = (key: NutritionTargetKey, amount: number): string => `${amount > 0 ? "+" : amount < 0 ? MINUS : ""}${fmt.number(Math.abs(rounded(amount)), 1)} ${unit(key)}`;
    const deltaWord = (delta: ShownDelta, coverage?: number): string => {
      if (delta.status === "unknown" && coverage !== undefined && coverage > 0 && coverage < 1) return fill(t("d.coverage"), { pct: fmt.number(Math.floor(coverage * 100)) });
      return t(delta.status === "over" ? "d.over" : delta.status === "under" ? "d.under" : delta.status === "ok" ? "d.ok" : delta.status === "pending" ? "d.pending" : "d.unknown");
    };
    const verdictWord = (verdict: ShownStatus): string => t(`v.${verdict}`);
    const slot = (name: string): string => {
      const key = `slot.${name}` as MealPlanKey;
      return key in MEALPLAN_MESSAGES.it ? t(key) : name;
    };
    const quantity = (ref: PlanRef): string => {
      if (ref.kind === "free") return t(ref.free.source === "estimated" ? "other.sourceEstimated" : "other.sourceDeclared");
      return ref.kind === "food" ? fmt.quantity(ref.quantity) : fill(t("mp.servings"), { count: fmt.number(ref.servings) });
    };
    const entryName = (name: string, ref: PlanRef): string => (name !== "" ? name : ref.kind === "free" ? t("treat.name") : t("mp.unknownFood"));
    const meal = (place: { readonly day: IsoDate; readonly slot: string }, withDay: boolean): string => (withDay ? `${slot(place.slot)} ${dayLabel(place.day)}` : slot(place.slot));
    const action = (a: Action): string => {
      switch (a.kind) {
        case "move-day":
        case "copy-day":
          return fill(t(`act.${a.kind}`), { from: dayLabel(a.from), to: dayLabel(a.to) });
        case "swap-meals":
          // On the same day the day is understood; across days each meal says where it is.
          return fill(t("act.swap-meals"), { a: meal(a.a, a.a.day !== a.b.day), b: meal(a.b, a.a.day !== a.b.day) });
        case "fill":
          return fill(t("act.fill"), { count: String(a.count) });
        case "lock":
          return fill(t(a.locked ? "act.lock" : "act.unlock"), { name: a.name });
        case "paste":
          return fill(t("act.paste"), { to: meal(a.to, true) });
        case "paste-day":
          return fill(t("act.paste-day"), { to: dayLabel(a.to) });
        case "swap-days":
          return fill(t("act.swap-days"), { a: dayLabel(a.a), b: dayLabel(a.b) });
        case "clear-meal":
          return fill(t("act.clear-meal"), { where: meal(a.where, true) });
        case "clear-day":
          return fill(t("act.clear-day"), { where: dayLabel(a.day) });
        default:
          return fill(t(`act.${a.kind}`), { name: a.name });
      }
    };
    const dayNumber = (day: IsoDate): string => String(Number(day.slice(8)));
    const dayStrip: DayStripFormat = {
      dayLabel,
      weekday,
      dayNumber,
      range: (from, to) => fill(t("dp.range"), { from: fmt.day(from), to: fmt.day(to) }),
      previous: t("dp.prev"),
      next: t("dp.next"),
      here: t("dp.here"),
    };
    return { t, fmt, slot, weekday, dayLabel, dayNumber, dayStrip, figure, cost, unit, signed, deltaWord, verdictWord, quantity, entryName, meal, action };
  }, [t, fmt, locale]);
}

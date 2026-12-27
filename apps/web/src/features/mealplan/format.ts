import { type NutritionTargetKey } from "@sinew/data";
import type { IsoDate, PlanRef } from "@sinew/domain";
import type { DayStripFormat } from "@sinew/ui";
import { useMemo } from "react";
import { useCatalog, type Catalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, useFormat, type Format } from "../pantry/format";
import type { MealPlanCoreKey } from "./messages-core";
import type { Action, CostFigure, Figure, ShownDelta, ShownStatus } from "./mealplan";
import { dateTimeFormat } from "../../i18n/intl";

const BCP47 = { it: "it-IT", en: "en-GB" } as const;
const MINUS = "−";

export interface MealFormat<K extends string = MealPlanCoreKey> {
  readonly t: (key: K) => string;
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

/**
 * `catalog` is the one the caller reads: the screens pass the whole Meal Plan catalog, Today (and the screens that only need the day strip)
 * the short one, so the first visit does not carry the texts of the Meal Plan screen.
 */
export function useMealFormat<K extends string>(catalog: Catalog<K | MealPlanCoreKey>): MealFormat<K | MealPlanCoreKey> {
  const t = useCatalog(catalog);
  const fmt = useFormat();
  const { locale } = useLocale();
  // Every catalog a caller passes holds the core keys this hook itself says.
  const core = t as (key: MealPlanCoreKey) => string;
  return useMemo<MealFormat<K | MealPlanCoreKey>>(() => {
    const tag = BCP47[locale];
    const date = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
    const weekday = (day: IsoDate, style: "short" | "long" = "short"): string => dateTimeFormat(tag, { weekday: style, timeZone: "UTC" }).format(date(day));
    const dayLabel = (day: IsoDate): string => `${weekday(day)} ${fmt.day(day)}`;
    const unit = (key: NutritionTargetKey): string => (key === "kcal" ? "kcal" : "g");
    const figure = (f: Figure | null): string => {
      if (f === null) return "–";
      const text = fmt.number(rounded(f.amount), 1);
      return f.partial ? fill(core("mp.atLeast"), { value: text }) : text;
    };
    const cost = (c: CostFigure | null): string => {
      if (c === null) return "–";
      const text = `${c.estimated ? "~" : ""}${fmt.money(c.money)}`;
      return c.partial ? fill(core("mp.atLeast"), { value: text }) : text;
    };
    const signed = (key: NutritionTargetKey, amount: number): string => `${amount > 0 ? "+" : amount < 0 ? MINUS : ""}${fmt.number(Math.abs(rounded(amount)), 1)} ${unit(key)}`;
    const deltaWord = (delta: ShownDelta, coverage?: number): string => {
      if (delta.status === "unknown" && coverage !== undefined && coverage > 0 && coverage < 1) return fill(core("d.coverage"), { pct: fmt.number(Math.floor(coverage * 100)) });
      return core(delta.status === "over" ? "d.over" : delta.status === "under" ? "d.under" : delta.status === "ok" ? "d.ok" : delta.status === "pending" ? "d.pending" : "d.unknown");
    };
    const verdictWord = (verdict: ShownStatus): string => core(`v.${verdict}`);
    const slot = (name: string): string => {
      const key = `slot.${name}` as MealPlanCoreKey;
      return key in catalog.it ? core(key) : name;
    };
    const quantity = (ref: PlanRef): string => {
      if (ref.kind === "free") return core(ref.free.source === "estimated" ? "other.sourceEstimated" : "other.sourceDeclared");
      return ref.kind === "food" ? fmt.quantity(ref.quantity) : fill(core("mp.servings"), { count: fmt.number(ref.servings) });
    };
    const entryName = (name: string, ref: PlanRef): string => (name !== "" ? name : ref.kind === "free" ? core("treat.name") : core("mp.unknownFood"));
    const meal = (place: { readonly day: IsoDate; readonly slot: string }, withDay: boolean): string => (withDay ? `${slot(place.slot)} ${dayLabel(place.day)}` : slot(place.slot));
    const action = (a: Action): string => {
      switch (a.kind) {
        case "move-day":
        case "copy-day":
          return fill(core(`act.${a.kind}`), { from: dayLabel(a.from), to: dayLabel(a.to) });
        case "swap-meals":
          // On the same day the day is understood; across days each meal says where it is.
          return fill(core("act.swap-meals"), { a: meal(a.a, a.a.day !== a.b.day), b: meal(a.b, a.a.day !== a.b.day) });
        case "fill":
          return fill(core("act.fill"), { count: String(a.count) });
        case "lock":
          return fill(core(a.locked ? "act.lock" : "act.unlock"), { name: a.name });
        case "skip":
          return fill(core(a.skipped ? "act.skip" : "act.unskip"), { name: a.name });
        case "paste":
          return fill(core("act.paste"), { to: meal(a.to, true) });
        case "paste-day":
          return fill(core("act.paste-day"), { to: dayLabel(a.to) });
        case "swap-days":
          return fill(core("act.swap-days"), { a: dayLabel(a.a), b: dayLabel(a.b) });
        case "clear-meal":
          return fill(core("act.clear-meal"), { where: meal(a.where, true) });
        case "clear-day":
          return fill(core("act.clear-day"), { where: dayLabel(a.day) });
        default:
          return fill(core(`act.${a.kind}`), { name: a.name });
      }
    };
    const dayNumber = (day: IsoDate): string => String(Number(day.slice(8)));
    const dayStrip: DayStripFormat = {
      dayLabel,
      weekday,
      dayNumber,
      range: (from, to) => fill(core("dp.range"), { from: fmt.day(from), to: fmt.day(to) }),
      previous: core("dp.prev"),
      next: core("dp.next"),
      here: core("dp.here"),
    };
    return { t, fmt, slot, weekday, dayLabel, dayNumber, dayStrip, figure, cost, unit, signed, deltaWord, verdictWord, quantity, entryName, meal, action };
  }, [t, catalog, fmt, locale]);
}

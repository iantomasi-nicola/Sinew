import { addDays, isIsoDate, monthOf, monthRange, shiftMonth, toDayNumber, type IsoDate } from "@sinew/domain";
import { z } from "zod";
import { PERIODS, YEAR_SHIFT, type Period } from "./model";

/**
 * The longest period chosen by hand: 52 whole weeks, as long as the year shift, so «this year so far» fits until the 30th of December
 * (and the 31st of a year that is not a leap year). The period before it then needs the diary back to 728 days; where it does not reach, that is said.
 */
export const MAX_CUSTOM_DAYS = YEAR_SHIFT;
/** The earliest day taken from an address: nothing in a diary is older, and it keeps a typo from asking for centuries. */
const EARLIEST: IsoDate = "2000-01-01" as IsoDate;

const day = z.string().refine(isIsoDate);
const range = z.object({ from: day, to: day });

/** What the address asks for: a preset number of days ending yesterday, or two dates chosen by hand. */
export interface PeriodChoice {
  /** Length in days, both ends included. */
  readonly days: number;
  /** The last day of the period. */
  readonly to: IsoDate;
  readonly from: IsoDate;
  /** `null` for a period chosen by hand. */
  readonly preset: Period | null;
}

export interface ParsedPeriod {
  readonly choice: PeriodChoice;
  /** The address held dates that cannot be used (not a date, backwards, today or later, too long): the preset is shown instead. */
  readonly rejected: boolean;
}

/** The address of a period, to keep it when moving between the summary and an area. */
export function periodQuery(choice: PeriodChoice): string {
  return choice.preset === null ? `from=${choice.from}&to=${choice.to}` : `days=${choice.preset}`;
}

const presetChoice = (days: Period, yesterday: IsoDate): PeriodChoice => ({ days, to: yesterday, from: addDays(yesterday, -(days - 1)), preset: days });

export type RangeProblem = "date" | "order" | "long" | "future";

/** Why two days cannot be a period, or `null`. The words for each are in the messages; the same rules read the address and the two fields. */
export function rangeProblem(from: string, to: string, yesterday: IsoDate): RangeProblem | null {
  if (!isIsoDate(from) || !isIsoDate(to) || from < EARLIEST) return "date";
  if (from > to) return "order";
  if (to > yesterday) return "future";
  return toDayNumber(to) - toDayNumber(from) + 1 > MAX_CUSTOM_DAYS ? "long" : null;
}

/**
 * `?from=&to=` (two dates) wins over `?days=`. Dates must be real, in order, no later than yesterday (a day still going on would lower every mean),
 * after 2000 and at most `MAX_CUSTOM_DAYS` long; otherwise the preset is used and `rejected` says so, never a blank page.
 */
export function parsePeriod(params: URLSearchParams, yesterday: IsoDate): ParsedPeriod {
  const preset = presetChoice(PERIODS.find((p) => String(p) === params.get("days")) ?? 28, yesterday);
  if (!params.has("from") && !params.has("to")) return { choice: preset, rejected: false };
  const parsed = range.safeParse({ from: params.get("from"), to: params.get("to") });
  if (!parsed.success || rangeProblem(parsed.data.from, parsed.data.to, yesterday) !== null) return { choice: preset, rejected: true };
  const from = parsed.data.from as IsoDate;
  const to = parsed.data.to as IsoDate;
  return { choice: { days: toDayNumber(to) - toDayNumber(from) + 1, to, from, preset: null }, rejected: false };
}

/** Ready-made dates for a period chosen by hand. */
export const SHORTCUTS = ["lastMonth", "monthToDate", "yearToDate"] as const;
export type Shortcut = (typeof SHORTCUTS)[number];

/**
 * The two dates of a shortcut, or `null` when they cannot be a period today: the 1st of a month has no «this month so far» (today is not over),
 * and «this year so far» is longer than `MAX_CUSTOM_DAYS` only on the last day of a leap year, when it is not offered rather than quietly cut.
 */
export function shortcutRange(shortcut: Shortcut, yesterday: IsoDate): { readonly from: IsoDate; readonly to: IsoDate } | null {
  const today = addDays(yesterday, 1);
  const range = ((): { readonly from: IsoDate; readonly to: IsoDate } => {
    switch (shortcut) {
      case "lastMonth":
        return monthRange(shiftMonth(monthOf(today), -1));
      case "monthToDate":
        return { from: monthRange(monthOf(today)).from, to: yesterday };
      case "yearToDate":
        return { from: `${today.slice(0, 4)}-01-01` as IsoDate, to: yesterday };
    }
  })();
  return rangeProblem(range.from, range.to, yesterday) === null ? range : null;
}

const MEMORY_KEY = "sinew.insights.period";

/** The address of the last period chosen on this device, or `null`: nothing saved, or storage blocked. It is read through `parsePeriod`, so a stale or edited value falls back to the preset. */
export function rememberedPeriod(): URLSearchParams | null {
  try {
    const raw = localStorage.getItem(MEMORY_KEY);
    return raw === null ? null : new URLSearchParams(raw);
  } catch {
    return null;
  }
}

export function rememberPeriod(choice: PeriodChoice): void {
  try {
    localStorage.setItem(MEMORY_KEY, periodQuery(choice));
  } catch {
    // Storage blocked: the period is simply not remembered.
  }
}

/** The address when it names a period; otherwise the one remembered on this device (an area or a measure in the address does not name one). */
export function periodParams(params: URLSearchParams): URLSearchParams {
  return params.has("days") || params.has("from") || params.has("to") ? params : (rememberedPeriod() ?? params);
}

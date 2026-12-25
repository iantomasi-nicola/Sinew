import { addDays, isIsoDate, toDayNumber, type IsoDate } from "@sinew/domain";
import { z } from "zod";
import { PERIODS, type Period } from "./model";

/** The longest period chosen by hand: with the one before and the same dates a year earlier it still reads in one pass. */
export const MAX_CUSTOM_DAYS = 180;
/** The same dates a year earlier, in whole weeks so the weekdays line up (52 × 7). */
export const YEAR_SHIFT = 364;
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

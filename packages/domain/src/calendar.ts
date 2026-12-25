/** Calendar days without the clock: the domain never reads the current date, callers pass it in. */
declare const dayBrand: unique symbol;

/** `YYYY-MM-DD`, a real calendar date. Sorts correctly as a string. */
export type IsoDate = string & { readonly [dayBrand]: true };

const SHAPE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeap(year) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== "string") return false;
  const m = SHAPE.exec(value);
  if (m === null) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

function floorDiv(a: number, b: number): number {
  return (a - (((a % b) + b) % b)) / b;
}

/** Days since 1970-01-01 (proleptic Gregorian), after Howard Hinnant's civil-days algorithm. */
export function toDayNumber(day: IsoDate): number {
  const [y, m, d] = [Number(day.slice(0, 4)), Number(day.slice(5, 7)), Number(day.slice(8, 10))] as [number, number, number];
  const year = m <= 2 ? y - 1 : y;
  const era = floorDiv(year, 400);
  const yoe = year - era * 400;
  const doy = floorDiv(153 * (m + (m > 2 ? -3 : 9)) + 2, 5) + d - 1;
  const doe = yoe * 365 + floorDiv(yoe, 4) - floorDiv(yoe, 100) + doy;
  return era * 146097 + doe - 719468;
}

export function fromDayNumber(n: number): IsoDate {
  const z = n + 719468;
  const era = floorDiv(z, 146097);
  const doe = z - era * 146097;
  const yoe = floorDiv(doe - floorDiv(doe, 1460) + floorDiv(doe, 36524) - floorDiv(doe, 146096), 365);
  const doy = doe - (365 * yoe + floorDiv(yoe, 4) - floorDiv(yoe, 100));
  const mp = floorDiv(5 * doy + 2, 153);
  const d = doy - floorDiv(153 * mp + 2, 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` as IsoDate;
}

export function addDays(day: IsoDate, days: number): IsoDate {
  return fromDayNumber(toDayNumber(day) + days);
}

/** The same day of the month `months` later (earlier when negative), or the last day of that month when it has no such day (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(day: IsoDate, months: number): IsoDate {
  const index = Number(day.slice(0, 4)) * 12 + (Number(day.slice(5, 7)) - 1) + months;
  const year = floorDiv(index, 12);
  const month = index - year * 12 + 1;
  const last = daysInMonth(year, month);
  const wanted = Number(day.slice(8, 10));
  const date = wanted < last ? wanted : last;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(date).padStart(2, "0")}` as IsoDate;
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: IsoDate, to: IsoDate): number {
  return toDayNumber(to) - toDayNumber(from);
}

/** Days since the Monday of the week of `day`: 0 on Mondays, 6 on Sundays. 1970-01-01 (day number 0) was a Thursday. */
export function weekdayIndex(day: IsoDate): number {
  return (((toDayNumber(day) + 3) % 7) + 7) % 7;
}

export function isMonday(day: IsoDate): boolean {
  return weekdayIndex(day) === 0;
}

/** The Monday that starts the week of `day` (the day itself on a Monday). */
export function mondayOf(day: IsoDate): IsoDate {
  return addDays(day, -weekdayIndex(day));
}

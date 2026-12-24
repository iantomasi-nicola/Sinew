import { isIsoDate, type IsoDate } from "./calendar";

/**
 * What an hourly forecast says about ONE outdoor session. Pure reading of numbers a forecast provider gave: no model of its own,
 * no advice, no «good/bad for running» verdict. A value the provider did not give stays unknown (`null`), never 0.
 * Rain classes by hourly amount follow the American Meteorological Society Glossary of Meteorology («rain»): light up to 2.5 mm/h,
 * moderate 2.5–7.6 mm/h, heavy above 7.6 mm/h (docs/SCIENTIFIC_METHODS.md SCI-WX-01).
 */
export type ForecastHour = Readonly<{
  /** Local time of the place, `YYYY-MM-DDTHH:00`. */
  time: string;
  temperatureC: number | null;
  apparentC: number | null;
  /** 0..100, or null when the provider gave none. */
  rainProbability: number | null;
  rainMm: number | null;
  windKmh: number | null;
  gustKmh: number | null;
}>;

export const RAIN_LIGHT_MAX_MM_H = 2.5;
export const RAIN_MODERATE_MAX_MM_H = 7.6;
/** Provider resolution: below this an hour counts as dry. */
export const RAIN_DRY_BELOW_MM_H = 0.1;

export type RainClass = "dry" | "light" | "moderate" | "heavy";

export function rainClass(mmPerHour: number): RainClass {
  if (mmPerHour < RAIN_DRY_BELOW_MM_H) return "dry";
  if (mmPerHour <= RAIN_LIGHT_MAX_MM_H) return "light";
  return mmPerHour <= RAIN_MODERATE_MAX_MM_H ? "moderate" : "heavy";
}

export type Range = Readonly<{ min: number; max: number }>;

export type SessionWeather = Readonly<{
  /** Hours of the forecast that overlap the session. */
  hours: number;
  temperatureC: Range | null;
  apparentC: Range | null;
  rainProbabilityMax: number | null;
  rainTotalMm: number | null;
  rainPeakMmPerHour: number | null;
  rain: RainClass | null;
  windMaxKmh: number | null;
  gustMaxKmh: number | null;
}>;

const hourStart = (h: ForecastHour): number | null => {
  const day = h.time.slice(0, 10);
  const hour = Number(h.time.slice(11, 13));
  if (!isIsoDate(day) || !Number.isInteger(hour) || hour < 0 || hour > 23) return null;
  return hour;
};

function range(values: readonly (number | null)[]): Range | null {
  const known = values.filter((v): v is number => v !== null);
  if (known.length === 0) return null;
  return { min: known.reduce((a, b) => (b < a ? b : a)), max: known.reduce((a, b) => (b > a ? b : a)) };
}

const maxOf = (values: readonly (number | null)[]): number | null => range(values)?.max ?? null;

/**
 * The forecast hours that overlap a session starting at `startMinute` of `day` and lasting `durationSeconds` (a session that ends at
 * 07:30 overlaps the 07:00 hour but not the 08:00 one). Sessions past midnight are cut at the end of the day. `null` when no hour covers it.
 */
export function sessionWeather(hours: readonly ForecastHour[], day: IsoDate, startMinute: number, durationSeconds: number): SessionWeather | null {
  if (!Number.isInteger(startMinute) || startMinute < 0 || startMinute > 1439 || !(durationSeconds > 0)) return null;
  const endMinute = startMinute + durationSeconds / 60;
  const covered = hours.filter((h) => {
    if (h.time.slice(0, 10) !== day) return false;
    const hr = hourStart(h);
    return hr !== null && hr * 60 < endMinute && (hr + 1) * 60 > startMinute;
  });
  if (covered.length === 0) return null;
  const rainTotal = covered.some((h) => h.rainMm !== null) ? covered.reduce((s, h) => s + (h.rainMm ?? 0), 0) : null;
  const peak = maxOf(covered.map((h) => h.rainMm));
  return {
    hours: covered.length,
    temperatureC: range(covered.map((h) => h.temperatureC)),
    apparentC: range(covered.map((h) => h.apparentC)),
    rainProbabilityMax: maxOf(covered.map((h) => h.rainProbability)),
    rainTotalMm: rainTotal,
    rainPeakMmPerHour: peak,
    rain: peak === null ? null : rainClass(peak),
    windMaxKmh: maxOf(covered.map((h) => h.windKmh)),
    gustMaxKmh: maxOf(covered.map((h) => h.gustKmh)),
  };
}

/** A place on this device: coordinates are rounded to two decimals (about a kilometre) before they leave it. */
export function roundCoordinate(value: number): number {
  const scaled = value * 100;
  const rest = scaled % 1;
  const base = scaled - rest;
  const rounded = rest >= 0.5 ? base + 1 : rest <= -0.5 ? base - 1 : base;
  return rounded / 100;
}

export const validLatitude = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= -90 && v <= 90;
export const validLongitude = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= -180 && v <= 180;

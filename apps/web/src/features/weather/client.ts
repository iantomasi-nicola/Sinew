import { err, ok, roundCoordinate, validLatitude, validLongitude, type ForecastHour, type Result } from "@sinew/domain";
import { z } from "zod";
import { MEGABYTE, readTextUpTo } from "../../net/read-text";

/*
  Weather from Open-Meteo (open-meteo.com): no key, no account, free for non-commercial use under 10 000 calls a day, data under
  CC BY 4.0 (terms read 24/12/2026: open-meteo.com/en/terms). Only two read-only GET requests exist: the forecast for a point and
  the search of a place name. The forecast request carries the coordinates ROUNDED TO TWO DECIMALS (about a kilometre) and nothing
  else; the search carries only the text the person typed. No cookie, no referrer, nothing is logged. Answers pass through Zod.
*/

export const FORECAST_HOST = "https://api.open-meteo.com";
export const GEOCODING_HOST = "https://geocoding-api.open-meteo.com";
export const WEATHER_HOSTS = [FORECAST_HOST, GEOCODING_HOST] as const;

export type WeatherErrorKind = "network" | "timeout" | "rate-limited" | "server" | "http" | "invalid" | "aborted";
export type WeatherError = Readonly<{ kind: WeatherErrorKind }>;

export type PlaceHit = Readonly<{ name: string; region: string | null; latitude: number; longitude: number }>;

export interface WeatherClient {
  forecast(latitude: number, longitude: number, signal?: AbortSignal): Promise<Result<readonly ForecastHour[], WeatherError>>;
  search(name: string, language: "it" | "en", signal?: AbortSignal): Promise<Result<readonly PlaceHit[], WeatherError>>;
}

const TIMEOUT_MS = 12_000;
const FORECAST_DAYS = 7;
const HOURLY = ["temperature_2m", "apparent_temperature", "precipitation_probability", "precipitation", "wind_speed_10m", "wind_gusts_10m"] as const;

const Series = z.array(z.number().finite().nullable());
const Hourly = z.object({
  time: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)).max(24 * 16),
  temperature_2m: Series,
  apparent_temperature: Series,
  precipitation_probability: Series,
  precipitation: Series,
  wind_speed_10m: Series,
  wind_gusts_10m: Series,
});
const ForecastAnswer = z.object({ hourly: Hourly });

/** The hours of an answer; every series must have one value per hour, otherwise the answer is refused as a whole. */
export function readForecast(input: unknown): Result<readonly ForecastHour[], WeatherError> {
  const parsed = ForecastAnswer.safeParse(input);
  if (!parsed.success) return err({ kind: "invalid" });
  const h = parsed.data.hourly;
  const n = h.time.length;
  if (HOURLY.some((k) => h[k].length !== n)) return err({ kind: "invalid" });
  const at = (series: readonly (number | null)[], i: number): number | null => series[i] ?? null;
  return ok(
    h.time.map((time, i) => ({
      time,
      temperatureC: at(h.temperature_2m, i),
      apparentC: at(h.apparent_temperature, i),
      rainProbability: at(h.precipitation_probability, i),
      rainMm: at(h.precipitation, i),
      windKmh: at(h.wind_speed_10m, i),
      gustKmh: at(h.wind_gusts_10m, i),
    })),
  );
}

const Geocoding = z.object({
  results: z
    .array(z.object({ name: z.string().max(120), latitude: z.number(), longitude: z.number(), admin1: z.string().max(120).nullish(), country: z.string().max(120).nullish() }))
    .max(20)
    .optional(),
});

export function readPlaces(input: unknown): Result<readonly PlaceHit[], WeatherError> {
  const parsed = Geocoding.safeParse(input);
  if (!parsed.success) return err({ kind: "invalid" });
  const hits: PlaceHit[] = [];
  for (const r of parsed.data.results ?? []) {
    if (!validLatitude(r.latitude) || !validLongitude(r.longitude)) continue;
    const region = [r.admin1, r.country].filter((x): x is string => typeof x === "string" && x !== "").join(", ");
    hits.push({ name: r.name, region: region === "" ? null : region, latitude: roundCoordinate(r.latitude), longitude: roundCoordinate(r.longitude) });
  }
  return ok(hits);
}

function statusKind(status: number): WeatherErrorKind {
  if (status === 429) return "rate-limited";
  return status >= 500 ? "server" : "http";
}

export function createFetchWeatherClient(deps: { readonly fetch: typeof fetch; readonly timeoutMs?: number }): WeatherClient {
  async function get(url: string, outer: AbortSignal | undefined): Promise<Result<unknown, WeatherError>> {
    const wasStopped = (): boolean => outer?.aborted === true;
    if (wasStopped()) return err({ kind: "aborted" });
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, deps.timeoutMs ?? TIMEOUT_MS);
    const stop = (): void => controller.abort();
    outer?.addEventListener("abort", stop, { once: true });
    try {
      const response = await deps.fetch(url, { method: "GET", cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal, headers: { Accept: "application/json" } });
      if (!response.ok) return err({ kind: statusKind(response.status) });
      const text = await readTextUpTo(response, MEGABYTE);
      if (text === null) return err({ kind: "invalid" });
      try {
        return ok(JSON.parse(text) as unknown);
      } catch {
        return err({ kind: "invalid" });
      }
    } catch {
      if (wasStopped()) return err({ kind: "aborted" });
      return err({ kind: timedOut ? "timeout" : "network" });
    } finally {
      clearTimeout(timer);
      outer?.removeEventListener("abort", stop);
    }
  }
  return {
    async forecast(latitude, longitude, signal) {
      if (!validLatitude(latitude) || !validLongitude(longitude)) return err({ kind: "invalid" });
      const query = new URLSearchParams({
        latitude: String(roundCoordinate(latitude)),
        longitude: String(roundCoordinate(longitude)),
        hourly: HOURLY.join(","),
        forecast_days: String(FORECAST_DAYS),
        timezone: "auto",
      });
      const answer = await get(`${FORECAST_HOST}/v1/forecast?${query.toString()}`, signal);
      return answer.ok ? readForecast(answer.value) : answer;
    },
    async search(name, language, signal) {
      const text = name.trim();
      if (text.length < 2 || text.length > 80) return ok([]);
      const query = new URLSearchParams({ name: text, count: "6", language, format: "json" });
      const answer = await get(`${GEOCODING_HOST}/v1/search?${query.toString()}`, signal);
      return answer.ok ? readPlaces(answer.value) : answer;
    },
  };
}

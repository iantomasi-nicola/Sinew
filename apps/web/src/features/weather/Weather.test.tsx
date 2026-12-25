import { createPlannedWorkout, type ForecastHour, type IsoDate } from "@sinew/domain";
import { plannedWorkoutToData, putRecord } from "@sinew/data";
import { err, ok } from "@sinew/domain";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DataProvider } from "../../data/AppData";
import { LocaleProvider } from "../../i18n/LocaleProvider";
import { memoryRouter } from "../../test-support/router";
import { createTestRuntime, type TestRuntime } from "../../test-support/runtime";
import { PaletteProvider } from "../../theme/PaletteProvider";
import { createFetchWeatherClient, readForecast, readPlaces, WEATHER_HOSTS, type WeatherClient } from "./client";
import { WEATHER_MESSAGES } from "./messages";
import { readPlace, savePlace } from "./place";
import { WeatherClientProvider } from "./WeatherClientContext";

beforeEach(() => localStorage.clear());

const hour = (time: string, over: Partial<ForecastHour> = {}): ForecastHour => ({ time, temperatureC: 11, apparentC: 9, rainProbability: 20, rainMm: 0, windKmh: 10, gustKmh: 18, ...over });
const HOURS: ForecastHour[] = [
  ...Array.from({ length: 24 }, (_, h) => hour(`2026-11-02T${String(h).padStart(2, "0")}:00`, h === 7 ? { rainMm: 3.2, rainProbability: 70 } : {})),
  ...Array.from({ length: 24 }, (_, h) => hour(`2026-11-03T${String(h).padStart(2, "0")}:00`)),
];

function fakeClient(over: Partial<WeatherClient> = {}): WeatherClient & { readonly forecastCalls: [number, number][] } {
  const forecastCalls: [number, number][] = [];
  return {
    forecastCalls,
    forecast: async (lat, lon) => {
      forecastCalls.push([lat, lon]);
      return ok(HOURS);
    },
    search: async () => ok([{ name: "Milano", region: "Lombardia, Italia", latitude: 45.46, longitude: 9.19 }]),
    ...over,
  };
}

async function open(path: string, test: TestRuntime, client: WeatherClient, locale: "it" | "en" = "it") {
  const { router, routed } = memoryRouter(path);
  render(
    <PaletteProvider>
      <LocaleProvider initial={locale}>
        <DataProvider boot={async () => test.runtime}>
          <WeatherClientProvider client={client}>{routed}</WeatherClientProvider>
        </DataProvider>
      </LocaleProvider>
    </PaletteProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
  return router;
}

describe("catalog", () => {
  it("has the same keys and {placeholders} in both languages", () => {
    const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? "").sort();
    expect(Object.keys(WEATHER_MESSAGES.en).sort()).toEqual(Object.keys(WEATHER_MESSAGES.it).sort());
    for (const key of Object.keys(WEATHER_MESSAGES.it) as (keyof typeof WEATHER_MESSAGES.it)[]) {
      expect(WEATHER_MESSAGES.it[key].trim(), key).not.toBe("");
      expect(placeholders(WEATHER_MESSAGES.en[key]), key).toEqual(placeholders(WEATHER_MESSAGES.it[key]));
    }
  });
});

describe("weather client", () => {
  it("sends only rounded coordinates, GET, no credentials, no referrer, to the declared hosts", async () => {
    const calls: { url: URL; init: RequestInit | undefined }[] = [];
    const body = { hourly: { time: ["2026-11-02T07:00"], temperature_2m: [10], apparent_temperature: [8], precipitation_probability: [null], precipitation: [0.4], wind_speed_10m: [12], wind_gusts_10m: [20] } };
    const fetchFake = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: new URL(String(input)), init });
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch;
    const client = createFetchWeatherClient({ fetch: fetchFake });
    const got = await client.forecast(45.464271, 9.189512);
    expect(got).toMatchObject({ ok: true, value: [{ time: "2026-11-02T07:00", rainMm: 0.4, rainProbability: null }] });
    const call = calls[0];
    expect(call?.url.origin).toBe(WEATHER_HOSTS[0]);
    expect(call?.url.searchParams.get("latitude")).toBe("45.46");
    expect(call?.url.searchParams.get("longitude")).toBe("9.19");
    expect(call?.url.searchParams.get("timezone")).toBe("auto");
    expect([...call!.url.searchParams.keys()].sort()).toEqual(["forecast_days", "hourly", "latitude", "longitude", "timezone"]);
    expect(call?.init).toMatchObject({ method: "GET", credentials: "omit", referrerPolicy: "no-referrer" });
    expect(await client.forecast(95, 0)).toEqual(err({ kind: "invalid" }));
    await client.search("  Mi ", "it");
    expect(calls[1]?.url.origin).toBe(WEATHER_HOSTS[1]);
    expect(calls[1]?.url.searchParams.get("name")).toBe("Mi");
    expect(await client.search("a", "it")).toEqual(ok([]));
    expect(calls).toHaveLength(2);
  });

  it("refuses answers that are not a forecast or whose series disagree; reads places and drops impossible coordinates", () => {
    expect(readForecast({ nope: 1 })).toEqual(err({ kind: "invalid" }));
    expect(readForecast({ hourly: { time: ["2026-11-02T07:00"], temperature_2m: [], apparent_temperature: [1], precipitation_probability: [1], precipitation: [1], wind_speed_10m: [1], wind_gusts_10m: [1] } })).toEqual(err({ kind: "invalid" }));
    expect(readPlaces({ results: [{ name: "A", latitude: 45.123, longitude: 9.987, country: "Italia" }, { name: "B", latitude: 200, longitude: 0 }] })).toEqual(ok([{ name: "A", region: "Italia", latitude: 45.12, longitude: 9.99 }]));
    expect(readPlaces({})).toEqual(ok([]));
  });

  it("an error status is a kind, not text", async () => {
    const client = createFetchWeatherClient({ fetch: (async () => new Response("x", { status: 429 })) as typeof fetch });
    expect(await client.forecast(45, 9)).toEqual(err({ kind: "rate-limited" }));
  });
});

describe("/weather", () => {
  it("without a place invites to choose one and asks nothing", async () => {
    const test = await createTestRuntime();
    const client = fakeClient();
    await open("/weather", test, client);
    expect(await screen.findByText("Scegli un luogo")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Scegli il luogo" }).getAttribute("href")).toBe("/weather/place");
    expect(client.forecastCalls).toHaveLength(0);
  });

  it("with a place shows the day, the hours of rain, and the weather of each outdoor workout at its hour", async () => {
    const test = await createTestRuntime();
    savePlace({ name: "Milano", latitude: 45.464, longitude: 9.19, from: "search" });
    const run = createPlannedWorkout({ id: "5e1f0000-0000-4000-8000-000000000a01", day: "2026-11-02" as IsoDate, startTime: "07:00", title: "Lungo", sport: "running", script: "", durationSeconds: 3600, source: "local", sync: "local-only" });
    const gym = createPlannedWorkout({ id: "5e1f0000-0000-4000-8000-000000000a02", day: "2026-11-02" as IsoDate, title: "Forza", sport: "strength", script: "", source: "local", sync: "local-only" });
    if (!run.ok || !gym.ok) throw new Error("fixture");
    for (const w of [run.value, gym.value]) await putRecord(test.runtime.data.ctx, { collection: "planned_workouts", id: w.id }, plannedWorkoutToData(w));
    const client = fakeClient();
    await open("/weather", test, client);
    const row = (await screen.findByText("Lungo")).closest("li");
    expect(row?.textContent).toContain("pioggia moderata");
    expect(row?.textContent).toContain("3,2 mm");
    expect(screen.queryByText("Forza")).toBeNull();
    expect(client.forecastCalls).toEqual([[45.46, 9.19]]);
    expect(screen.getByText(/Open-Meteo\.com/)).toBeTruthy();
    await userEvent.click(screen.getByRole("link", { name: /dom|lun|mar/i }));
  });

  it("a failed download is told in words with a retry", async () => {
    const test = await createTestRuntime();
    savePlace({ name: "Milano", latitude: 45.46, longitude: 9.19, from: "search" });
    await open("/weather", test, fakeClient({ forecast: async () => err({ kind: "timeout" }) }));
    expect(await screen.findByText("Il servizio meteo ha impiegato troppo.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Riprova" })).toBeTruthy();
  });
});

describe("/weather/place", () => {
  it("searching sends only the typed text; picking a result saves the rounded place on this device only", async () => {
    const test = await createTestRuntime();
    const search = vi.fn(async () => ok([{ name: "Milano", region: "Lombardia, Italia", latitude: 45.46, longitude: 9.19 }]));
    await open("/weather/place", test, fakeClient({ search }));
    await userEvent.type(await screen.findByLabelText("Cerca una città"), "Milano");
    await userEvent.click(screen.getByRole("button", { name: "Cerca" }));
    expect(search).toHaveBeenCalledWith("Milano", "it", expect.anything());
    await userEvent.click(await screen.findByRole("button", { name: "Scegli Milano" }));
    expect(readPlace()).toEqual({ name: "Milano", latitude: 45.46, longitude: 9.19, from: "search" });
    expect(await test.store.allRecords()).toEqual([]);
  });

  it("the device position is asked only on tap, kept rounded, and a refusal is told", async () => {
    const test = await createTestRuntime();
    const getCurrentPosition = vi.fn((ok: PositionCallback) => ok({ coords: { latitude: 45.464271, longitude: 9.189512 } } as GeolocationPosition));
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition } });
    await open("/weather/place", test, fakeClient());
    expect(getCurrentPosition).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole("button", { name: "Usa la posizione del dispositivo" }));
    await waitFor(() => expect(readPlace()).toMatchObject({ latitude: 45.46, longitude: 9.19, from: "device" }));
    getCurrentPosition.mockImplementationOnce((_ok: PositionCallback, bad?: PositionErrorCallback | null) => bad?.({ code: 1 } as GeolocationPositionError));
    await userEvent.click(screen.getByRole("button", { name: "Usa la posizione del dispositivo" }));
    expect(await screen.findByText(/Permesso negato/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Dimentica il luogo" }));
    expect(readPlace()).toBeNull();
  });
});

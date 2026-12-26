import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { ATHLETE, KEY } from "./support/fake-icu";
import { dayAt, kitchenBackup, record } from "./support/kitchen-backup";
import { weekdayIndex } from "./support/clock";
import { layoutProblems, rhythmProblems, unevenRows } from "./support/layout-checks";
import { importBackup, noSidewaysScroll, smallTargets, tallRowTitles } from "./support/page-checks";

/*
  V1.3 «Connected Athlete» on SYNTHETIC data, with intervals.icu and Open-Meteo answered by the test (no real service is ever called):
  gear, weather, session detail and the explicit send, at 390 / 820 / 1440, with the measures of the other area audits.
  Pictures: E2E_SHOTS=<folder>.

    E2E_SHOTS=/path/to/folder E2E_PORT=5290 pnpm --filter @sinew/e2e test design-audit-connected --trace off
*/
const DIR = process.env["E2E_SHOTS"];
const uuid = (n: number): string => `00000000-0000-4000-8000-${(0xc300 + n).toString(16).padStart(12, "0")}`;
const RUN = uuid(1);
const SHOES = uuid(101);
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,accept,content-type", "access-control-allow-methods": "GET,POST,PUT" };

function backup(): Buffer {
  const activity = (n: number, offset: number, sport: string, meters: number | undefined, externalId: string) =>
    record("activities", uuid(n), { id: uuid(n), source: "intervals", sport, day: dayAt(offset), startMinute: 7 * 60, durationSeconds: 3000, ...(meters === undefined ? {} : { distanceMeters: meters }), externalId });
  return kitchenBackup({
    extra: [
      activity(1, -1, "running", 9000, "i1001"),
      activity(2, -3, "running", 12_500, "i1002"),
      // Always on the Sunday before this week: whatever the weekday, the week and the period show different totals, as they would for a person with a week behind them.
      activity(3, -(weekdayIndex() + 1), "cycling", 40_000, "i1003"),
      activity(4, -6, "running", undefined, "i1004"),
      record("gear_items", SHOES, { id: SHOES, name: "Pegasus 41", kind: "shoes", sports: ["running"], startMeters: 410_000, limitMeters: 600_000, since: dayAt(-120) }),
      record("gear_items", uuid(102), { id: uuid(102), name: "Gravel", kind: "bike", sports: ["cycling"], startMeters: 1_200_000 }),
      record("gear_items", uuid(103), { id: uuid(103), name: "Vecchie scarpe da corsa con un nome molto lungo per provare", kind: "shoes", sports: ["running"], startMeters: 700_000, limitMeters: 650_000, retiredOn: dayAt(-30) }),
      record("gear_uses", uuid(111), { id: uuid(111), activityId: uuid(1), gearId: SHOES }),
      record("planned_workouts", uuid(201), { id: uuid(201), day: dayAt(1), startTime: "07:00", title: "Lungo facile", sport: "running", script: "60m Z2\n", durationSeconds: 3600, source: "intervals", externalId: "9001", sync: "needs-send" }),
      record("planned_workouts", uuid(202), { id: uuid(202), day: dayAt(1), title: "Forza", sport: "strength", script: "", durationSeconds: 2400, source: "local", sync: "local-only" }),
    ],
  });
}

const hours = (): Record<string, unknown[]> => {
  const time: string[] = [];
  for (let d = 0; d < 7; d += 1) for (let h = 0; h < 24; h += 1) time.push(`${dayAt(d)}T${String(h).padStart(2, "0")}:00`);
  const at = (f: (d: number, h: number) => number | null): (number | null)[] => time.map((_, i) => f(Math.floor(i / 24), i % 24));
  return {
    time,
    temperature_2m: at((_d, h) => 8 + (h > 6 ? Math.min(h - 6, 8) : 0)),
    apparent_temperature: at((_d, h) => 6 + (h > 6 ? Math.min(h - 6, 8) : 0)),
    precipitation_probability: at((d, h) => (d === 1 && h >= 6 && h <= 9 ? 70 : 10)),
    precipitation: at((d, h) => (d === 1 && h === 7 ? 3.4 : d === 1 && h === 8 ? 0.6 : 0)),
    wind_speed_10m: at((_d, h) => 8 + (h % 5)),
    wind_gusts_10m: at((_d, h) => 15 + (h % 7)),
  };
};

async function fakes(page: Page): Promise<{ readonly sends: string[] }> {
  const sends: string[] = [];
  await page.route("https://api.open-meteo.com/**", (route) => route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ hourly: hours() }) }));
  await page.route("https://geocoding-api.open-meteo.com/**", (route) => route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ results: [{ name: "Milano", latitude: 45.4642, longitude: 9.19, admin1: "Lombardia", country: "Italia" }, { name: "Milano Marittima", latitude: 44.27, longitude: 12.35, admin1: "Emilia-Romagna", country: "Italia" }] }) }));
  await page.route("https://intervals.icu/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (request.method() !== "GET") sends.push(`${request.method()} ${url.pathname} ${request.postData() ?? ""}`);
    const json = (body: unknown) => route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (url.pathname.endsWith("/streams.json")) {
      const time = Array.from({ length: 2701 }, (_, i) => i);
      return json([
        { type: "time", data: time },
        { type: "distance", data: time.map((t) => t * 3.3) },
        { type: "heartrate", data: time.map((t) => 130 + Math.round(20 * Math.sin(t / 300))) },
        { type: "velocity_smooth", data: time.map((t) => 3.3 + 0.4 * Math.sin(t / 200)) },
        { type: "altitude", data: time.map((t) => 120 + 15 * Math.sin(t / 500)) },
      ]);
    }
    if (url.pathname.endsWith("/events/9001")) return json({ id: 9001, category: "WORKOUT", start_date_local: `${dayAt(2)}T07:00:00`, type: "Run", name: "Lungo facile", description: "- 60m Z2", moving_time: 3600 });
    if (request.method() === "PUT") return json({ id: 9001 });
    return json([]);
  });
  return { sends };
}

async function connect(page: Page): Promise<void> {
  await page.goto("/intervals/connect");
  await page.getByLabel("ID atleta").fill(ATHLETE);
  await page.getByLabel("Chiave API").fill(KEY);
  await page.getByRole("button", { name: "Salva e collega" }).click();
  // Saving leads straight to the Intervals home, so the saved key is only on screen for a moment: wait for the arrival, then check the key is kept.
  await expect(page).toHaveURL(/\/intervals$/);
  await page.goto("/intervals/connect");
  await expect(page.getByText("Chiave salvata")).toBeVisible();
}

const SCREENS: readonly (readonly [string, string])[] = [
  ["gear", "/gear"],
  ["gear-new", "/gear/new"],
  ["gear-edit", `/gear/${SHOES}`],
  ["gear-assign", "/gear/assign"],
  ["weather", "/weather"],
  ["weather-tomorrow", `/weather?day=${dayAt(1)}`],
  ["weather-place", "/weather/place"],
  ["icu-hub", "/intervals"],
  ["icu-activity", `/intervals/activities/${RUN}`],
  ["icu-send", "/intervals/send"],
  ["training-log", "/training/log"],
];

const problems: string[] = [];
test.beforeEach(() => {
  problems.length = 0;
});

async function look(page: Page, mode: string, name: string): Promise<void> {
  await page.waitForTimeout(400);
  const project = test.info().project.name;
  const where = `${project} ${mode} ${name}`;
  if (!(await noSidewaysScroll(page))) problems.push(`${where}: scrolls sideways`);
  for (const v of await axeViolations(page)) problems.push(`${where}: axe ${v}`);
  for (const s of await smallTargets(page)) problems.push(`${where}: small target ${s}`);
  for (const s of await tallRowTitles(page)) problems.push(`${where}: row title ${s}`);
  for (const s of await layoutProblems(page, { noNesting: true })) problems.push(`${where}: ${s}`);
  for (const s of await rhythmProblems(page)) problems.push(`${where}: rhythm ${s}`);
  for (const s of await unevenRows(page)) problems.push(`${where}: uneven ${s}`);
  if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${project}-${mode}-${name}.png`, fullPage: true });
}

test("connected screens, rich data", async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await fakes(page);
  await page.addInitScript(() => localStorage.setItem("sinew.weather.place", JSON.stringify({ name: "Milano", latitude: 45.46, longitude: 9.19, from: "search" })));
  await importBackup(page, backup());
  await connect(page);
  for (const [name, path] of SCREENS) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    if (name === "icu-activity") await expect(page.getByText("Parziali al chilometro")).toBeVisible();
    if (name === "icu-send") await expect(page.getByRole("button", { name: /^Invia/ })).toBeVisible();
    if (name === "weather") await expect(page.getByText("Pioggia ora per ora")).toBeVisible();
    await look(page, "rich", name);
  }
  expect(problems).toEqual([]);
});

test("connected screens, empty data", async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await fakes(page);
  for (const [name, path] of SCREENS.filter(([n]) => ["gear", "gear-new", "gear-assign", "weather", "weather-place"].includes(n))) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await look(page, "empty", name);
  }
  expect(problems).toEqual([]);
});

test("sending is explicit: nothing leaves before the tap, then only the changed field", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const seen = await fakes(page);
  await importBackup(page, backup());
  await connect(page);
  await page.goto("/intervals/send");
  await expect(page.getByText(/Cambia: giorno e ora/)).toBeVisible();
  expect(seen.sends).toEqual([]);
  await page.getByRole("button", { name: "Invia 1" }).click();
  await expect(page.getByText(/Inviati 1, non inviati 0/)).toBeVisible();
  expect(seen.sends).toHaveLength(1);
  expect(seen.sends[0]).toContain(`PUT /api/v1/athlete/${ATHLETE}/events/9001`);
  expect(seen.sends[0]).toContain(`"start_date_local":"${dayAt(1)}T07:00:00"`);
  await page.reload();
  await expect(page.getByText("Niente da inviare")).toBeVisible();
});

test("weather: the position is asked only on tap and the place survives a reload", async ({ page, context }) => {
  await fakes(page);
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 45.464271, longitude: 9.189512 });
  await page.goto("/weather");
  await expect(page.getByText("Scegli un luogo")).toBeVisible();
  await page.goto("/weather/place");
  await page.getByRole("button", { name: "Usa la posizione del dispositivo" }).click();
  await expect(page.getByText("Luogo salvato.")).toBeVisible();
  const stored = await page.evaluate(() => localStorage.getItem("sinew.weather.place"));
  expect(JSON.parse(stored ?? "{}")).toMatchObject({ latitude: 45.46, longitude: 9.19, from: "device" });
  await page.goto("/weather");
  await expect(page.getByText("Pioggia ora per ora")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Pioggia ora per ora")).toBeVisible();
});

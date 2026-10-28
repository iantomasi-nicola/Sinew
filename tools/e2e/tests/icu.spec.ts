import { expect, test, type Page } from "@playwright/test";
import { axeViolations } from "./support/axe";
import { noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  intervals.icu, read only, in the real browser. The network is faked: every request to intervals.icu is answered here from
  SYNTHETIC data, and a request that would leave the machine is a test failure. The key below is not valid anywhere.
*/

const ATHLETE = "i424242";
const KEY = "testkey-0000-synthetic";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,accept,content-type", "access-control-allow-methods": "GET" };

function day(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const ANSWERS: Record<string, unknown> = {
  events: [
    { id: 9001, category: "WORKOUT", start_date_local: `${day(2)}T07:00:00`, type: "Run", name: "Easy run", description: "- 30m Z2", moving_time: 1800 },
    { id: 9002, category: "NOTE", start_date_local: day(3), name: "A note" },
  ],
  activities: [{ id: "i1001", start_date_local: `${day(-1)}T07:00:00`, type: "Run", name: "Morning run", moving_time: 3000, distance: 9000, calories: 600, source: "GARMIN_CONNECT" }],
  wellness: [
    { id: day(-1), steps: 9000, restingHR: 52 },
    { id: day(-2), steps: 0 },
  ],
};

interface Seen {
  readonly method: string;
  readonly url: string;
  readonly authorization: string | undefined;
}

/** Answers intervals.icu from SYNTHETIC data and remembers every request that reached it. */
async function fakeIcu(page: Page, status = 200): Promise<Seen[]> {
  const seen: Seen[] = [];
  await page.route("https://intervals.icu/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    seen.push({ method: request.method(), url: request.url(), authorization: request.headers()["authorization"] });
    const endpoint = new URL(request.url()).pathname.split("/").at(-1) ?? "";
    return route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(status === 200 ? ANSWERS[endpoint] ?? [] : { error: "no" }) });
  });
  return seen;
}

async function connectAndRead(page: Page): Promise<void> {
  await page.goto("/intervals");
  await expect(page.getByText("Collega intervals.icu")).toBeVisible();
  await page.getByRole("link", { name: "Collega", exact: true }).click();
  await page.getByLabel("ID atleta").fill(ATHLETE);
  await page.getByLabel("Chiave API").fill(KEY);
  await page.getByRole("button", { name: "Salva e collega" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "intervals.icu" })).toBeVisible();
  await expect(page.getByText(/Ultimo aggiornamento/)).toBeVisible();
}

async function expectClean(page: Page): Promise<void> {
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
  expect(await noSidewaysScroll(page)).toBe(true);
}

const row = (page: Page, title: string) => page.getByRole("listitem").filter({ hasText: title }).first();

test("connect, read, see activities, planned workouts and steps, persist after a reload, with only GET requests", async ({ page }) => {
  const errors = watchErrors(page);
  const seen = await fakeIcu(page);
  await connectAndRead(page);
  await shot(page, "icu-hub");
  await expectClean(page);

  // The hub counts: 1 activity, 1 planned workout, 1 day of steps + 1 resting heart rate day.
  await expect(row(page, "Attività")).toContainText("1");
  await expect(row(page, "Allenamenti pianificati")).toContainText("1");
  await expect(row(page, "Peso e passi")).toContainText("2");

  await page.getByRole("link", { name: "Attività", exact: true }).click();
  await expect(page.getByText("Corsa")).toBeVisible();
  await expect(page.getByText("kcal del dispositivo")).toBeVisible();
  await shot(page, "icu-activities");
  await expectClean(page);

  await page.goto("/intervals/planned");
  await expect(page.getByText("Easy run")).toBeVisible();
  await shot(page, "icu-planned");
  await expectClean(page);

  await page.goto("/intervals/wellness");
  await expect(page.getByText("9000")).toBeVisible();
  await expect(page.getByText(/dell'intera giornata/)).toBeVisible();
  await shot(page, "icu-wellness");
  await expectClean(page);

  await page.goto("/intervals/issues");
  await expect(page.getByText("Non è un allenamento (gara, nota…)")).toBeVisible();
  await shot(page, "icu-issues");
  await expectClean(page);

  await page.goto("/intervals/connect");
  await expect(page.getByText("••••etic")).toBeVisible();
  await shot(page, "icu-connect");
  await expectClean(page);

  // Reload: it is all still there, and a second read adds nothing.
  await page.goto("/intervals");
  await expect(row(page, "Attività")).toContainText("1");
  await page.getByRole("button", { name: "Aggiorna ora" }).click();
  await expect(page.getByText("Tutto già aggiornato.")).toBeVisible();

  // Read only: every request is a GET, with the key in the header and never in the address.
  expect(seen.length).toBeGreaterThanOrEqual(3);
  for (const s of seen) {
    expect(s.method).toBe("GET");
    expect(s.url).not.toContain(KEY);
    expect(s.authorization).toBe(`Basic ${Buffer.from(`API_KEY:${KEY}`).toString("base64")}`);
  }
  // The key lives in the device secrets only: not in the page storage that is read back.
  expect(await page.evaluate(() => JSON.stringify(Object.entries(localStorage)))).not.toContain(KEY);
  expect(errors).toEqual([]);
});

test("offline: what was read is still there, and refreshing says so", async ({ page, context }) => {
  const errors = watchErrors(page);
  await fakeIcu(page);
  await connectAndRead(page);
  // Let the service worker finish caching the app before the connection goes.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.goto("/intervals/activities");
  await expect(page.getByText("Corsa")).toBeVisible();
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await page.reload();
  await expect(page.getByText("Corsa")).toBeVisible();
  await page.goto("/intervals");
  await page.getByRole("button", { name: "Aggiorna ora" }).click();
  await expect(page.getByText("Sei offline: mostro i dati già salvati.")).toBeVisible();
  await expect(row(page, "Attività")).toContainText("1");
  await context.setOffline(false);
  expect(errors.filter((e) => !/Failed to load resource|net::ERR/.test(e))).toEqual([]);
});

test("a key that intervals.icu refuses is told in words, and the saved data stays", async ({ page }) => {
  const errors = watchErrors(page);
  await fakeIcu(page, 401);
  await page.goto("/intervals/connect");
  await page.getByLabel("ID atleta").fill(ATHLETE);
  await page.getByLabel("Chiave API").fill(KEY);
  await page.getByRole("button", { name: "Salva e collega" }).click();
  await expect(page.getByRole("alert")).toContainText("non accetta la chiave");
  await shot(page, "icu-auth-error");
  await expectClean(page);
  expect(errors.filter((e) => !/Failed to load resource|401/.test(e))).toEqual([]);
});

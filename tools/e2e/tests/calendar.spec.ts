import { expect, test, type Page } from "@playwright/test";
import type { Json } from "@sinew/data";
import { axeViolations } from "./support/axe";
import { dayAt, ids, kitchenBackup, record } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  The unified calendar in a real browser. Synthetic data as plain JSON, worked out by hand (day 0 is today):
    meals     day 0: two planned (eggs, pasta al sugo), one of them eaten  -> «1 di 2 pasti mangiati»
              day 1: two planned, none eaten                               -> «2 pasti pianificati»
    workouts  day 1: planned run (in the future)                           -> «allenamento pianificato»
              day -1: planned run + an activity done that day              -> «allenamento fatto»
              day -2: planned run, nothing done, the day is over           -> «allenamento saltato»
    race      day 10 «Sotto Zero»; check-in skipped on day -3 («I record nothing»)
*/

const noise = (errors: string[]): string[] => errors.filter((e) => !e.includes("net::ERR_INTERNET_DISCONNECTED") && !e.includes("Failed to load resource"));
const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const run = (n: number, offset: number): Json => record("planned_workouts", uuid(n), { id: uuid(n), day: dayAt(offset), title: "Corsa di prova", sport: "running", script: "30m Z2\n", durationSeconds: 1800, source: "local", sync: "local-only" });

function calendarBackup(): Buffer {
  return kitchenBackup({
    extra: [
      record("meal_log", uuid(60), { id: uuid(60), day: dayAt(0), slot: "breakfast", ref: { kind: "food", foodId: ids.eggs, quantity: { amount: 2, unit: "piece" } }, plannedItemId: uuid(30) }),
      run(70, 1),
      run(71, -1),
      run(72, -2),
      record("activities", uuid(73), { id: uuid(73), source: "manual", sport: "running", day: dayAt(-1), startMinute: 600, durationSeconds: 1800, distanceMeters: 5000 }),
      record("race_goals", uuid(74), { id: uuid(74), name: "Sotto Zero", day: dayAt(10), distanceMeters: 10000 }),
      record("checkin_skips", uuid(75), { day: dayAt(-3) }),
    ],
  });
}

// The bottom bar slides its marker when a screen opens; axe must not sample a colour mid-slide, so these tests run with reduced motion (which the app honours).
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

async function checks(page: Page): Promise<void> {
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
}

/** Each day is a link named in words: what it holds, so no meaning rests on shape or colour alone. */
const WORDS: readonly (readonly [number, RegExp])[] = [
  [0, /: 1 di 2 pasti mangiati$/],
  [1, /: 2 pasti pianificati, allenamento pianificato$/],
  [-1, /: allenamento fatto$/],
  [-2, /: allenamento saltato$/],
  [-3, /: check-in saltato$/],
  [10, /: gara Sotto Zero$/],
];

test("month: every day says in words what it holds; arrows and Today work; the state is in the URL and survives reload and offline", async ({ page, context }) => {
  const errors = watchErrors(page);
  await importBackup(page, calendarBackup());
  await page.goto("/calendar");
  await expect(page.getByRole("heading", { level: 1, name: "Calendario" })).toBeVisible();
  await expect(page.getByRole("table")).toBeVisible();
  await shot(page, "calendar-month");
  await checks(page);

  for (const [offset, words] of WORDS) {
    await page.goto(`/calendar?date=${dayAt(offset)}`);
    await expect(page.getByRole("table").getByRole("link", { name: words })).toBeVisible();
  }

  // Arrows move the month, «Oggi» comes back; the shown month is in the address.
  await page.goto("/calendar");
  const grid = page.getByRole("table");
  const before = await grid.getAttribute("aria-label");
  await page.getByRole("button", { name: "Mese successivo" }).click();
  await expect(page).toHaveURL(/date=\d{4}-\d{2}-01$/);
  await expect(grid).not.toHaveAttribute("aria-label", before ?? "");
  await page.getByRole("button", { name: "Oggi" }).click();
  await expect(grid).toHaveAttribute("aria-label", before ?? "");
  await expect(page.getByRole("button", { name: "Oggi" })).toBeDisabled();

  // The legend explains the shapes.
  await expect(page.getByRole("list", { name: "Legenda dei simboli" })).toBeVisible();
  await page.getByText("Cosa significano i riempimenti").click();
  await expect(page.getByText(/Triangolo: gara/)).toBeVisible();
  await checks(page);

  // The same after a reload, and offline from the installed app.
  await page.goto(`/calendar?date=${dayAt(10)}`);
  await page.reload();
  await expect(page.getByRole("table").getByRole("link", { name: /: gara Sotto Zero$/ })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto(`/calendar?date=${dayAt(10)}`);
  await expect(page.getByRole("table").getByRole("link", { name: /: gara Sotto Zero$/ })).toBeVisible();
  await context.setOffline(false);
  expect(noise(errors)).toEqual([]);
});

test("a day opens its summary at ?day= (a sheet, or the side panel on a desktop) with the links to the gestures", async ({ page }, info) => {
  const errors = watchErrors(page);
  await importBackup(page, calendarBackup());
  await page.goto(`/calendar?date=${dayAt(1)}`);
  await page.getByRole("table").getByRole("link", { name: /: 2 pasti pianificati, allenamento pianificato$/ }).click();
  await expect(page).toHaveURL(new RegExp(`day=${dayAt(1)}`));
  const desktop = info.project.name === "desktop";
  if (desktop) await expect(page.getByRole("complementary")).toBeVisible();
  else await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("link", { name: "Apri il piano del giorno" })).toBeVisible();
  await shot(page, "calendar-day");
  await checks(page);

  // Back closes the sheet only after a push; the calendar replaces the entry, so the gesture links are checked, then followed.
  await page.getByRole("link", { name: "Apri il piano del giorno" }).click();
  await expect(page).toHaveURL(new RegExp(`/meals\\?date=${dayAt(1)}`));
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`day=${dayAt(1)}`));
  await page.getByRole("link", { name: "Corsa di prova" }).click();
  await expect(page).toHaveURL(new RegExp(`/training\\?date=${dayAt(1)}&sheet=workout&id=`));

  // The done day links to the log entry; the race day to the race preparation.
  await page.goto(`/calendar?day=${dayAt(-1)}`);
  await expect(page.getByRole("link", { name: "Corsa", exact: true })).toBeVisible();
  await page.goto(`/calendar?day=${dayAt(10)}`);
  await page.getByRole("link", { name: "Sotto Zero", exact: true }).click();
  await expect(page).toHaveURL(/\/training\/race\?race=/);
  expect(noise(errors)).toEqual([]);
});

test("week: seven days listed in words; the open day is in the URL", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, calendarBackup());
  await page.goto("/calendar?view=week");
  const list = page.getByRole("list", { name: /Giorni della settimana/ });
  await expect(list.getByRole("link")).toHaveCount(7);
  await expect(page.getByRole("radio", { name: "Settimana" })).toBeChecked();
  await shot(page, "calendar-week");
  await checks(page);
  await page.getByRole("button", { name: "Settimana successiva" }).click();
  await expect(page).toHaveURL(/view=week&date=/);
  await page.getByRole("radio", { name: "Mese" }).click();
  await expect(page.getByRole("table")).toBeVisible();
  expect(noise(errors)).toEqual([]);
});

test("with nothing recorded it says so and still shows the month", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("/calendar");
  await expect(page.getByText("Niente in calendario")).toBeVisible();
  await expect(page.getByRole("table")).toBeVisible();
  await shot(page, "calendar-empty");
  await checks(page);
  expect(noise(errors)).toEqual([]);
});

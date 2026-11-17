import { expect, test, type Page } from "@playwright/test";
import type { Json } from "@sinew/data";
import { axeViolations } from "./support/axe";
import { dayAt, kitchenBackup, record } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets, watchErrors } from "./support/page-checks";

/*
  The actions of the calendar's day sheet, with synthetic data worked out by hand (day 0 is today):
    day -1  two planned runs (07:00 and 19:00) and ONE run done at 18:30  -> paired one by one: the evening run is done, the morning one missed
    day -2  a weigh-in                                                    -> «check-in fatto»
    day  0  two meals planned, no weigh-in                                -> the check-in is due (a reminder, offered on that day)
    day +1  two planned workouts (run 07:00, strength) and two meals      -> moved/copied to another day, with a preview and «Annulla»
*/

const noise = (errors: string[]): string[] => errors.filter((e) => !e.includes("net::ERR_INTERNET_DISCONNECTED") && !e.includes("Failed to load resource"));
const uuid = (n: number): string => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const planned = (n: number, offset: number, title: string, sport: string, startTime?: string): Json =>
  record("planned_workouts", uuid(n), { id: uuid(n), day: dayAt(offset), ...(startTime === undefined ? {} : { startTime }), title, sport, script: "30m Z2\n", durationSeconds: 1800, source: "local", sync: "local-only" });

function backup(): Buffer {
  return kitchenBackup({
    extra: [
      planned(80, -1, "Corsa mattina", "running", "07:00"),
      planned(81, -1, "Corsa sera", "running", "19:00"),
      record("activities", uuid(82), { id: uuid(82), source: "manual", sport: "running", day: dayAt(-1), startMinute: 18 * 60 + 30, durationSeconds: 1800, distanceMeters: 5000 }),
      record("weigh_ins", uuid(83), { id: uuid(83), day: dayAt(-2), weightKg: 80, source: "manual" }),
      planned(84, 1, "Corsa facile", "running", "07:00"),
      planned(85, 1, "Forza", "strength"),
    ],
  });
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
});

async function checks(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await noSidewaysScroll(page)).toBe(true);
  expect(await axeViolations(page)).toEqual([]);
  expect(await smallTargets(page)).toEqual([]);
}

const longDay = (offset: number): RegExp => {
  const [y, m, d] = dayAt(offset).split("-").map(Number);
  const text = new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return new RegExp(text);
};

/** The day sheet (phone, tablet) or the side panel (desktop). */
const surface = (page: Page, desktop: boolean) => (desktop ? page.getByRole("complementary") : page.getByRole("dialog"));

test("per-workout pairing: two runs planned and one done make a partial day; the evening run is done, the morning one missed", async ({ page }, info) => {
  const errors = watchErrors(page);
  await importBackup(page, backup());
  await page.goto(`/calendar?date=${dayAt(-1)}&day=${dayAt(-1)}`);
  await expect(page.getByRole("table").getByRole("link", { name: /: allenamenti fatti in parte$/ })).toBeVisible();
  const sheet = surface(page, info.project.name === "desktop");
  await expect(sheet.getByText(/^Fatto · /).first()).toBeVisible();
  await expect(sheet.getByText(/^Saltato · /)).toBeVisible();
  await expect(sheet.getByText(/^Da fare · /)).toHaveCount(0);
  await shot(page, "calendar-actions-pairing");
  await checks(page);
  expect(noise(errors)).toEqual([]);
});

test("check-in: done is marked on the day, a recent day without one offers to add it on that day", async ({ page }, info) => {
  const errors = watchErrors(page);
  await importBackup(page, backup());
  await page.goto(`/calendar?day=${dayAt(-2)}`);
  await expect(page.getByRole("table").getByRole("link", { name: /: check-in fatto$/ })).toBeVisible();
  await expect(surface(page, info.project.name === "desktop").getByText(/Fatto: c'è una pesata/)).toBeVisible();
  await page.goto(`/calendar?day=${dayAt(0)}`);
  await shot(page, "calendar-actions-checkin");
  await checks(page);
  await surface(page, info.project.name === "desktop").getByRole("link", { name: "Aggiungi il check-in" }).click();
  await expect(page).toHaveURL(new RegExp(`/checkin\\?date=${dayAt(0)}`));
  await expect(page.locator(`input[type="radio"][value="${dayAt(0)}"]`)).toBeChecked();
  await page.goto(`/checkin?date=${dayAt(-1)}`);
  await expect(page.locator(`input[type="radio"][value="${dayAt(-1)}"]`)).toBeChecked();
  expect(noise(errors)).toEqual([]);
});

test("move the day's workouts with a preview, one tap and Annulla; it survives a reload", async ({ page }, info) => {
  const errors = watchErrors(page);
  const desktop = info.project.name === "desktop";
  await importBackup(page, backup());
  await page.goto(`/calendar?date=${dayAt(1)}&day=${dayAt(1)}`);
  await surface(page, desktop).getByRole("link", { name: "Sposta o copia" }).click();
  await expect(page).toHaveURL(/act=shift/);
  const dialog = page.getByRole("dialog", { name: /Sposta o copia/ });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Scegli un giorno" })).toBeDisabled();
  await shot(page, "calendar-actions-shift");
  await checks(page);

  // The target is picked on the strip (the week after the day, when it is not in the first one); the preview says what will happen.
  await expect(dialog.getByRole("radiogroup", { name: "Giorno di arrivo" })).toBeVisible();
  const target = dialog.getByRole("radio", { name: longDay(3) });
  if ((await target.count()) === 0) await dialog.getByRole("button", { name: "Settimana successiva" }).click();
  await target.check({ force: true });
  await expect(dialog.getByText(/Sposta 2 allenamenti da /)).toBeVisible();
  await shot(page, "calendar-actions-preview");
  await checks(page);
  await dialog.getByRole("button", { name: /^Sposta al / }).click();
  await expect(page.getByText(/^Spostato: 2 allenamenti al /)).toBeVisible();
  await expect(page).not.toHaveURL(/act=shift/);

  await page.goto(`/calendar?date=${dayAt(3)}`);
  await expect(page.getByRole("table").getByRole("link", { name: new RegExp(`${longDay(3).source}: allenamento pianificato$`) })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("table").getByRole("link", { name: new RegExp(`${longDay(3).source}: allenamento pianificato$`) })).toBeVisible();

  // Back to the first day, then Annulla takes that back in ONE step: the workouts are on the third day again.
  await page.goto(`/calendar?date=${dayAt(3)}&day=${dayAt(3)}`);
  await surface(page, desktop).getByRole("link", { name: "Sposta o copia" }).click();
  const back = page.getByRole("dialog", { name: /Sposta o copia/ });
  await expect(back.getByRole("radiogroup", { name: "Giorno di arrivo" })).toBeVisible();
  const home = back.getByRole("radio", { name: longDay(1) });
  if ((await home.count()) === 0) await back.getByRole("button", { name: "Settimana precedente" }).click();
  await home.check({ force: true });
  await back.getByRole("button", { name: /^Sposta al / }).click();
  await expect(page.getByText(/^Spostato: 2 allenamenti al /)).toBeVisible();
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByText(/^Annullato/)).toBeVisible();
  await page.goto(`/calendar?date=${dayAt(3)}`);
  await expect(page.getByRole("table").getByRole("link", { name: new RegExp(`${longDay(3).source}: allenamento pianificato$`) })).toBeVisible();
  expect(noise(errors)).toEqual([]);
});

test("copy the meals offline, then Annulla removes only the copy", async ({ page, context }, info) => {
  const errors = watchErrors(page);
  const desktop = info.project.name === "desktop";
  await importBackup(page, backup());
  await page.goto("/calendar");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.goto(`/calendar?date=${dayAt(0)}&day=${dayAt(0)}`);
  await surface(page, desktop).getByRole("link", { name: "Sposta o copia" }).click();
  const dialog = page.getByRole("dialog", { name: /Sposta o copia/ });
  // Today has meals only, so the choice of kind is not shown; copy to a day without meals (3 days on).
  await dialog.getByRole("radio", { name: "Copia" }).check({ force: true });
  await expect(dialog.getByRole("radiogroup", { name: "Giorno di arrivo" })).toBeVisible();
  const target = dialog.getByRole("radio", { name: longDay(3) });
  if ((await target.count()) === 0) await dialog.getByRole("button", { name: "Settimana successiva" }).click();
  await target.check({ force: true });
  await expect(dialog.getByText(/Copia 2 pasti da /)).toBeVisible();
  await dialog.getByRole("button", { name: /^Copia sul / }).click();
  await expect(page.getByText(/^Copiato: 2 pasti sul /)).toBeVisible();
  await page.getByRole("button", { name: "Annulla" }).click();
  await expect(page.getByText(/^Annullato/)).toBeVisible();
  await page.goto(`/calendar?date=${dayAt(3)}`);
  await expect(page.getByRole("table").getByRole("link", { name: new RegExp(`${longDay(3).source}: niente in programma$`) })).toBeVisible();
  await context.setOffline(false);
  expect(noise(errors)).toEqual([]);
});

test("export .ics: a file made on the device with planned workouts and races, no measurements", async ({ page }) => {
  const errors = watchErrors(page);
  await importBackup(page, backup());
  await page.goto("/calendar");
  await page.getByText("Esporta in un file .ics").click();
  await shot(page, "calendar-actions-ics");
  await checks(page);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Scarica il file" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`sinew-${dayAt(0)}.ics`);
  const path = await file.path();
  const { readFile } = await import("node:fs/promises");
  const text = await readFile(path, "utf8");
  expect(text).toContain("BEGIN:VCALENDAR");
  expect(text).toContain("SUMMARY:Corsa facile");
  expect(text).not.toContain("Corsa mattina");
  expect(text).not.toContain("30m Z2");
  await expect(page.getByText(/File creato: \d+ eventi\./)).toBeVisible();
  expect(noise(errors)).toEqual([]);
});

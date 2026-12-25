import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { dayAt, kitchenBackup, record } from "./support/kitchen-backup";
import { layoutProblems, rhythmProblems, unevenRows, type LayoutOptions } from "./support/layout-checks";
import { importBackup, noSidewaysScroll, smallTargets, tallRowTitles } from "./support/page-checks";
import { ids as trainingIds, trainingBackup } from "./support/training-backup";

/*
  The «Body» area (Check-in, Progress, Energy, Report, Calendar, Training, Workout) measured on SYNTHETIC data, rich and empty, at 390 / 820 / 1440.
  Besides the pictures (E2E_SHOTS=<folder>) it checks what a picture cannot show: see support/layout-checks.ts for the list of measures.

    E2E_SHOTS=/path/to/folder E2E_PORT=5440 pnpm --filter @sinew/e2e test design-audit-corpo --trace off

  Without E2E_SHOTS the measures still run (no pictures), so the spec is part of the normal suite.
*/
const DIR = process.env["E2E_SHOTS"];

const uuid = (n: number): string => `00000000-0000-4000-8000-${(0xe400 + n).toString(16).padStart(12, "0")}`;

function richBackup(): Buffer {
  const today = dayAt(0);
  const born = today.replace(/^\d{4}/, String(Number(today.slice(0, 4)) - 30));
  const weighIns = Array.from({ length: 14 }, (_, i) => record("weigh_ins", uuid(10 + i), { id: uuid(10 + i), day: dayAt(-i), weightKg: 72 + ((i * 7) % 5) / 10 + i * 0.05, source: "manual" }));
  return kitchenBackup({
    extra: [
      record("profile", "5e1f0000-0000-4000-8000-000000000001", { sex: "male", birthDate: born.endsWith("-02-29") ? born.replace("-29", "-28") : born, heightCm: 178 }),
      ...weighIns,
      record("nutrition_targets", "5e1f0000-0000-4000-8000-000000000002", { kcal: { min: 1800, max: 2200 }, protein: { min: 120 } }),
      record("meal_log", uuid(30), { id: uuid(30), day: today, slot: "breakfast", ref: { kind: "food", foodId: "00000000-0000-4000-8000-000000000003", quantity: { amount: 2, unit: "piece" } } }),
      record("daily_steps", uuid(40), { id: uuid(40), day: dayAt(-1), steps: 15000, source: "intervals", provenance: "measured", scope: "whole-day" }),
      record("activities", uuid(42), { id: uuid(42), source: "intervals", sport: "running", day: dayAt(-1), startMinute: 420, durationSeconds: 3000, distanceMeters: 10000, energyKcal: 700 }),
      record("activities", uuid(43), { id: uuid(43), source: "intervals", sport: "running", day: dayAt(-15), startMinute: 420, durationSeconds: 2400, distanceMeters: 7500, energyKcal: 520 }),
      record("checkin_skips", uuid(47), { day: dayAt(-4) }),
    ],
  });
}

/** Every screen of the area: [name, path]. */
const SCREENS: readonly (readonly [string, string])[] = [
  ["checkin", "/checkin"],
  ["progress", "/progress"],
  ["photos", "/progress/photos"],
  ["energy", "/energy"],
  ["profile", "/energy/profile"],
  ["report", "/report"],
  ["calendar", "/calendar"],
  ["calendar-day", `/calendar?date=${dayAt(1)}`],
  ["training", "/training"],
  ["training-day", `/training?date=${dayAt(0)}&sheet=day`],
  ["training-workout", `/training?sheet=workout&id=${trainingIds.lungo}`],
  ["training-new", "/training/new"],
  ["training-edit", `/training/${trainingIds.lungo}`],
  ["log", "/training/log"],
  ["log-add", "/training/log?sheet=add"],
  ["log-session", `/training/log/session/${trainingIds.session}`],
  ["log-activity", `/training/log/activity/${trainingIds.manual}`],
  ["records", "/training/records"],
  ["records-add", "/training/records?sheet=add"],
  ["zones", "/training/records?tab=zones"],
  ["goal-add", "/training/records?sheet=goal"],
  ["workout", "/workout"],
];

const problems: string[] = [];
// Every test starts clean: a worker that runs two tests of the file would otherwise carry the first one's problems into the second.
test.beforeEach(() => {
  problems.length = 0;
});

async function look(page: Page, mode: string, name: string, options: LayoutOptions = {}): Promise<void> {
  await page.waitForTimeout(300);
  const project = test.info().project.name;
  const where = `${project} ${mode} ${name}`;
  if (!(await noSidewaysScroll(page))) problems.push(`${where}: scrolls sideways`);
  for (const v of await axeViolations(page)) problems.push(`${where}: axe ${v}`);
  for (const s of await smallTargets(page)) problems.push(`${where}: small target ${s}`);
  for (const s of await tallRowTitles(page)) problems.push(`${where}: row title ${s}`);
  for (const s of await layoutProblems(page, options)) problems.push(`${where}: ${s}`);
  // A card stretched by its grid row must not spread its content apart (Report › Allenamento at 1440 had 90 px holes).
  for (const s of await rhythmProblems(page)) problems.push(`${where}: rhythm ${s}`);
  if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${project}-${mode}-${name}.png`, fullPage: true });
}

/** A wider, different face than the one the app loads (the CI machine measures text differently from a laptop): the app styles live in a cascade layer, so an unlayered rule wins without `!important`. */
const WIDE_FONTS = ["Georgia, 'Times New Roman', serif", "monospace", "sans-serif"].map((face) => `* { font-family: ${face}; letter-spacing: 0.03em; }`);

async function visit(page: Page, mode: string, screens: readonly (readonly [string, string])[]): Promise<void> {
  for (const [name, path] of screens) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await look(page, mode, name, { noNesting: true });
  }
}

test("body area, rich data", async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, richBackup());
  await importBackup(page, trainingBackup({ withRecords: true, withIntervals: true }));
  await visit(page, "rich", SCREENS);
  expect(problems).toEqual([]);
});

test("body area, rich data, a wider fallback font keeps alike rows alike", async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, richBackup());
  await importBackup(page, trainingBackup({ withRecords: true, withIntervals: true }));
  // Only the structural measures: rows of one list must stay equally tall whatever the face (the old Race › efforts differed by 28 px on the CI).
  const wanted = SCREENS.filter(([name]) => /^(records|log|checkin|progress)$/.test(name));
  for (const [name, path] of wanted) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    // Georgia is not installed everywhere (the machine falls back to another serif), so the generic families are tried too: they always exist, and differ from each other.
    // A style tag would be refused by the security policy; a sheet made by script is not inline code.
    for (const [index, content] of WIDE_FONTS.entries()) {
      await page.evaluate((css) => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        (window as unknown as { __wide?: CSSStyleSheet }).__wide = sheet;
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      }, content);
      await page.waitForTimeout(300);
      for (const s of await unevenRows(page)) problems.push(`${test.info().project.name} wide font #${String(index)} ${name}: ${s}`);
      await page.evaluate(() => {
        const sheet = (window as unknown as { __wide?: CSSStyleSheet }).__wide;
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet);
      });
    }
  }
  expect(problems).toEqual([]);
});

test("body area, empty data", async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await visit(page, "empty", SCREENS.filter(([name]) => !/^(training-workout|training-edit|log-session|log-activity)$/.test(name)));
  expect(problems).toEqual([]);
});

import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { dayAt, kitchenBackup, record } from "./support/kitchen-backup";
import { layoutProblems, rhythmProblems, unevenRows } from "./support/layout-checks";
import { importBackup, noSidewaysScroll, smallTargets, tallRowTitles } from "./support/page-checks";

/*
  Measured health (/progress/health: pressure, glucose, blood tests, their forms), its Report card and its reminder, on SYNTHETIC data, rich and
  empty, at 390 / 820 / 1440 and in the three palettes. Pictures: E2E_SHOTS=<folder>.

    E2E_SHOTS=/path/to/folder E2E_PORT=5380 pnpm --filter @sinew/e2e test design-audit-health --trace off
*/
const DIR = process.env["E2E_SHOTS"];
const uuid = (n: number): string => `00000000-0000-4000-8000-${(0xf700 + n).toString(16).padStart(12, "0")}`;
const measure = (n: number, day: string, data: object) => record("health_measurements", uuid(n), { id: uuid(n), day, ...data });

function richBackup(): Buffer {
  const panel = (n: number, ago: number, ferritin: number, tsh: number, more: object[] = []) =>
    measure(n, dayAt(-ago), {
      kind: "labs",
      ...(n === 60 ? { attachment: "Referto sintetico\nPrelievo delle 8:00", note: "Prelievo a digiuno" } : {}),
      results: [
        { name: "Ferritina", value: ferritin, unit: "ng/mL", range: { low: 30, high: 400 } },
        { name: "TSH", value: tsh, unit: "mU/L", range: { low: 0.4, high: 4 } },
        { name: "Proteina C reattiva", value: 0.5, bound: "below", unit: "mg/L", range: { high: 5 } },
        ...more,
      ],
    });
  return kitchenBackup({
    extra: [
      ...Array.from({ length: 24 }, (_, i) => measure(i, dayAt(-i * 3), { kind: "pressure", systolic: 118 + ((i * 5) % 13), diastolic: 74 + ((i * 3) % 9), time: i % 2 === 0 ? "07:15" : "21:30", ...(i % 3 === 0 ? {} : { pulse: 52 + (i % 7) }), ...(i === 1 ? { note: "Seduto da cinque minuti, braccio sinistro" } : {}) })),
      measure(30, dayAt(0), { kind: "pressure", systolic: 125, diastolic: 80, time: "21:00" }),
      ...Array.from({ length: 14 }, (_, i) =>
        measure(40 + i, dayAt(-i * 6), { kind: "glucose", moment: i % 3 === 1 ? "after-meal" : "fasting", ...(i > 9 ? { value: 5 + (i % 3) / 10, unit: "mmol/L" } : { value: (i % 3 === 1 ? 118 : 86) + ((i * 4) % 11), unit: "mg/dL" }), ...(i === 0 ? { range: { low: 70, high: 99 } } : {}) }),
      ),
      panel(60, 2, 88, 1.8, [{ name: "Vitamina D (25-idrossicolecalciferolo)", value: 28.4, unit: "ng/mL", range: { low: 30, high: 100 } }]),
      panel(61, 190, 64, 2.1),
      panel(62, 400, 41, 1.6),
    ],
  });
}

const problems: string[] = [];
test.beforeEach(() => {
  problems.length = 0;
});

async function look(page: Page, mode: string, name: string, fullPage = true): Promise<void> {
  await page.waitForTimeout(300);
  const project = test.info().project.name;
  const where = `${project} ${mode} ${name}`;
  if (!(await noSidewaysScroll(page))) problems.push(`${where}: scrolls sideways`);
  for (const v of await axeViolations(page)) problems.push(`${where}: axe ${v}`);
  for (const s of await smallTargets(page)) problems.push(`${where}: small target ${s}`);
  for (const s of await tallRowTitles(page)) problems.push(`${where}: row title ${s}`);
  for (const s of await layoutProblems(page, { noNesting: true })) problems.push(`${where}: ${s}`);
  for (const s of await rhythmProblems(page)) problems.push(`${where}: rhythm ${s}`);
  for (const s of await unevenRows(page)) problems.push(`${where}: uneven ${s}`);
  if (DIR !== undefined) await page.screenshot({ path: `${DIR}/${project}-${mode}-${name}.png`, fullPage });
}

const SCREENS: readonly (readonly [string, string])[] = [
  ["pressure", "/progress/health"],
  ["glucose", "/progress/health?view=glucose"],
  ["glucose-mmol", "/progress/health?view=glucose&unit=mmol%2FL&days=90"],
  ["labs", "/progress/health?view=labs&days=all"],
  ["report", "/report"],
  ["body", "/progress"],
  ["reminders", "/meals/reminders"],
];
const SHEETS: readonly (readonly [string, string])[] = [
  ["sheet-pressure", "/progress/health?view=pressure&sheet=add"],
  ["sheet-glucose", "/progress/health?view=glucose&sheet=add"],
  ["sheet-labs", "/progress/health?view=labs&sheet=add"],
];

test("measured health, rich data", async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, richBackup());
  for (const [name, path] of SCREENS) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await look(page, "rich", name);
  }
  for (const [name, path] of [...SHEETS, ["sheet-labs-edit", `/progress/health?view=labs&edit=${uuid(60)}`] as const]) {
    await page.goto(path);
    await expect(page.getByRole("dialog")).toBeVisible();
    await look(page, "rich", name, false);
  }
  expect(problems).toEqual([]);
});

test("measured health, in every palette", async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await importBackup(page, richBackup());
  for (const palette of ["forest", "minimal", "vivid"]) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    for (const [name, path] of SCREENS.slice(1, 4)) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      await look(page, palette, name);
    }
  }
  expect(problems).toEqual([]);
});

test("measured health, empty data", async ({ page }) => {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const view of ["pressure", "glucose", "labs"]) {
    await page.goto(`/progress/health?view=${view}`);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await look(page, "empty", view);
  }
  expect(problems).toEqual([]);
});

test("a measure typed in the form survives a reload, also offline, and Back closes the form", async ({ page, context }) => {
  await page.goto("/progress/health");
  await page.getByRole("link", { name: "Aggiungi" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("link", { name: "Aggiungi" }).click();
  await context.setOffline(true);
  await page.getByLabel("Massima (mmHg)").fill("121");
  await page.getByLabel("Minima (mmHg)").fill("78");
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByText("Misura salvata")).toBeVisible();
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByRole("list", { name: "Le tue misure" }).getByText("121/78")).toBeVisible();
});

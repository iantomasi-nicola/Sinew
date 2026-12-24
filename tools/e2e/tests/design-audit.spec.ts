import { openKey } from "./support/scale-key";
import { pickDay } from "./support/pick-day";
import { expect, test, type Page } from "./support/test";
import type { Json } from "@sinew/data";
import { axeViolations } from "./support/axe";
import { advertise, fakeBluetooth, FRAME_250, FRAME_WEIGHT, KEY, MAC } from "./support/fake-bluetooth";
import { dayAt, ids, kitchenBackup, record } from "./support/kitchen-backup";
import { legacyBackupWithSettings } from "./support/legacy-backup";
import { importBackup, noSidewaysScroll, smallTargets, tallRowTitles } from "./support/page-checks";

/*
  The screens of the week, photographed in one pass on SYNTHETIC data (design audit): report, calendar, progress photos, scale,
  import and quarantine, Energy with the factorial need, the Meal Plan (off-plan eating, «Salva come ricetta», fill towards the
  limits), the food editor and the photo sheet. Like design-shots.spec.ts it runs only when E2E_SHOTS names a folder:

    E2E_SHOTS=/path/to/folder E2E_PORT=5380 pnpm --filter @sinew/e2e test design-audit --trace off

  Besides the pictures it checks what a picture cannot show: no sideways scroll, no axe violation, no target under 44 px.
*/
const DIR = process.env["E2E_SHOTS"];

const uuid = (n: number): string => `00000000-0000-4000-8000-${(0xd500 + n).toString(16).padStart(12, "0")}`;
const roled = (n: number, name: string, per100: Json, role: string, portion?: Json): Json => {
  const id = uuid(n);
  return record("foods", id, { id, name, brand: null, basis: "g", per100, barcode: null, source: "user", confirmed: true, role, ...(portion === undefined ? {} : { portion }) });
};
const run = (n: number, offset: number): Json => record("planned_workouts", uuid(n), { id: uuid(n), day: dayAt(offset), title: "Corsa di prova", sport: "running", script: "30m Z2\n", durationSeconds: 1800, source: "local", sync: "local-only" });

function auditBackup(): Buffer {
  const today = dayAt(0);
  const born = today.replace(/^\d{4}/, String(Number(today.slice(0, 4)) - 30));
  const weighIns = [0, -1, -2, -3, -4, -5, -6].map((d, i) => record("weigh_ins", uuid(10 + i), { id: uuid(10 + i), day: dayAt(d), weightKg: 80 - i * 0.1, source: "manual" }));
  return kitchenBackup({
    extra: [
      record("profile", "5e1f0000-0000-4000-8000-000000000001", { sex: "male", birthDate: born.endsWith("-02-29") ? born.replace("-29", "-28") : born, heightCm: 178 }),
      ...weighIns,
      record("meal_log", uuid(30), { id: uuid(30), day: today, slot: "breakfast", ref: { kind: "food", foodId: ids.eggs, quantity: { amount: 2, unit: "piece" } }, plannedItemId: "00000000-0000-4000-8000-000000000030" }),
      record("meal_log", uuid(31), { id: uuid(31), day: dayAt(-1), slot: "lunch", ref: { kind: "food", foodId: ids.pasta, quantity: { amount: 200, unit: "g" } } }),
      record("nutrition_targets", "5e1f0000-0000-4000-8000-000000000002", { kcal: { min: 1800, max: 2200 }, protein: { min: 120 } }),
      record("daily_steps", uuid(40), { id: uuid(40), day: dayAt(-1), steps: 15000, source: "intervals", provenance: "measured", scope: "whole-day" }),
      record("daily_steps", uuid(41), { id: uuid(41), day: dayAt(-2), steps: 8000, source: "intervals", provenance: "measured", scope: "whole-day" }),
      record("activities", uuid(42), { id: uuid(42), source: "intervals", sport: "running", day: dayAt(-1), startMinute: 420, durationSeconds: 3000, distanceMeters: 10000, energyKcal: 700 }),
      record("activities", uuid(43), { id: uuid(43), source: "watch", sport: "strength", day: dayAt(-2), startMinute: 1080, durationSeconds: 3600 }),
      run(44, 1),
      run(45, -3),
      record("race_goals", uuid(46), { id: uuid(46), name: "Sotto Zero", day: dayAt(10), distanceMeters: 10000 }),
      record("checkin_skips", uuid(47), { day: dayAt(-4) }),
      record("stock_movements", uuid(48), { id: uuid(48), foodId: ids.pasta, day: dayAt(0), kind: "purchase", quantity: { amount: 500, unit: "g" }, paid: { minor: 450, currency: "EUR" } }),
      roled(60, "Pollo di prova", { kcal: 165, protein: 31, carbs: 0, fat: 3.6 }, "P", { min: { amount: 100, unit: "g" }, max: { amount: 250, unit: "g" } }),
      roled(61, "Riso di prova", { kcal: 130, protein: 2.7, carbs: 28, fat: 0.3 }, "C"),
      roled(62, "Zucchine di prova", { kcal: 17, protein: 1.2, carbs: 3.1, fat: 0.3 }, "V"),
      roled(63, "Olio di prova", { kcal: 884, protein: 0, carbs: 0, fat: 100 }, "F"),
    ],
  });
}

async function picture(page: Page, colour: string): Promise<Buffer> {
  const base64 = await page.evaluate((fill) => {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 800;
    const context = canvas.getContext("2d");
    if (context === null) return "";
    context.fillStyle = fill;
    context.fillRect(0, 0, 600, 800);
    context.fillStyle = "#ffffff";
    context.fillRect(100, 100, 80, 600);
    return canvas.toDataURL("image/png").split(",")[1] ?? "";
  }, colour);
  return Buffer.from(base64, "base64");
}

const problems: string[] = [];
// Every test starts clean: a worker that runs two tests of the file would otherwise carry the first one's problems into the second.
test.beforeEach(() => {
  problems.length = 0;
});

/** Takes the picture (screen and whole page) and notes what a picture cannot show; the problems are reported together at the end. */
async function look(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(350);
  const project = test.info().project.name;
  if (!(await noSidewaysScroll(page))) problems.push(`${project} ${name}: scrolls sideways`);
  for (const v of await axeViolations(page)) problems.push(`${project} ${name}: axe ${v}`);
  for (const s of await smallTargets(page)) problems.push(`${project} ${name}: small target ${s}`);
  for (const s of await tallRowTitles(page)) problems.push(`${project} ${name}: row title ${s}`);
  await page.screenshot({ path: `${DIR ?? ""}/${project}-${name}.png` });
  await page.screenshot({ path: `${DIR ?? ""}/${project}-${name}-full.png`, fullPage: true });
}

async function go(page: Page, name: string, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await look(page, name);
}

test("design audit screenshots of the screens of the week", async ({ page }) => {
  test.skip(DIR === undefined, "set E2E_SHOTS to take the audit screenshots");
  test.setTimeout(360_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await fakeBluetooth(page, "works");
  await importBackup(page, auditBackup());

  // Report, calendar, energy.
  await go(page, "report", "/report");
  await go(page, "calendar-month", "/calendar");
  await go(page, "calendar-day", `/calendar?date=${dayAt(1)}`);
  await go(page, "energy", "/energy");
  await go(page, "progress", "/progress");

  // Meal plan: off-plan eating, «Salva come ricetta», fill towards the limits.
  await go(page, "meals-day", "/meals?view=day");
  await page.goto("/meals?view=day");
  const meals = page.getByRole("main");
  await meals.getByRole("link", { name: "Ho mangiato altro" }).first().click();
  await page.getByRole("radio", { name: "Kcal libere" }).check();
  await page.getByRole("textbox", { name: "Kcal" }).fill("640");
  await page.getByRole("textbox", { name: "Che cos'era (facoltativo)" }).fill("pizza");
  await look(page, "meals-other-sheet");
  await page.getByRole("button", { name: /^Registra in / }).click();
  await expect(page.getByText("Registrato fuori piano")).toBeVisible();
  await look(page, "meals-day-offplan");
  await page.goto("/meals?view=day");
  await page.getByRole("link", { name: /Pasta al sugo di prova/ }).first().click();
  await expect(page.getByRole("button", { name: "Salva questo pasto come ricetta" })).toBeVisible();
  await look(page, "meals-item-sheet");
  await go(page, "meals-fill-habits", "/meals?view=day&sheet=fill");
  await go(page, "meals-fill-limits", "/meals?view=day&sheet=fill&from=limits");
  await go(page, "meals-week", "/meals?view=week");

  // Food editor (role and portion) and the photo sheet.
  await page.goto(`/foods/${ids.pasta}`);
  await page.getByLabel("Ruolo nel piano").selectOption({ label: "Carboidrati" });
  await look(page, "food-editor");
  await go(page, "foods-list", "/foods");

  // Progress photos, added the way a person does.
  await go(page, "photos-empty", "/progress/photos");
  for (const [view, day, colour] of [["Fronte", dayAt(-40), "#7a3b2e"], ["Lato", dayAt(-12), "#2e7a4a"], ["Fronte", dayAt(-1), "#7a6a2e"]] as const) {
    await page.goto("/progress/photos?sheet=add");
    const dialog = page.getByRole("dialog", { name: "Nuova foto" });
    if (view === "Fronte" && day === dayAt(-40)) await look(page, "photos-add-sheet");
    await dialog.getByRole("radio", { name: view }).check();
    await pickDay(dialog, day);
    await dialog.getByTestId("photo-gallery").setInputFiles({ name: "p.png", mimeType: "image/png", buffer: await picture(page, colour) });
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await go(page, "photos-list", "/progress/photos");
  await page.getByRole("link", { name: /Lato$/ }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await look(page, "photos-detail");

  // Scale.
  await go(page, "scale-no-key", "/settings/scale");
  await page.getByLabel(/Chiave \(32/).fill(KEY);
  await page.getByLabel(/Indirizzo MAC/).fill(MAC);
  await page.getByRole("button", { name: "Salva la chiave" }).click();
  await openKey(page);
  await expect(page.getByText("Salvata (nascosta)")).toBeVisible();
  await look(page, "scale-key");
  await page.getByRole("button", { name: "Cerca la bilancia" }).click();
  await expect(page.getByText(/In ascolto/)).toBeVisible();
  await advertise(page, FRAME_WEIGHT);
  await expect(page.getByText("Misurato (bilancia)")).toBeVisible();
  await look(page, "scale-partial");
  await advertise(page, FRAME_250);
  await expect(page.getByText(/Peso e impedenza a due frequenze ricevuti/)).toBeVisible();
  await look(page, "scale-reading");

  // Import from Engine and the quarantine.
  await go(page, "import-choose", "/import");
  await page.locator('input[type="file"]').setInputFiles({ name: "engine-backup.json", mimeType: "application/json", buffer: legacyBackupWithSettings() });
  await expect(page).toHaveURL(/\/import\/preview$/);
  await look(page, "import-preview");
  await page.getByRole("link", { name: "Continua" }).click();
  await look(page, "import-confirm");
  await page.getByRole("button", { name: /^Importa \d+ record$/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Importazione completata" })).toBeVisible();
  await look(page, "import-report");
  await go(page, "quarantine", "/settings/import/quarantine");

  expect(problems).toEqual([]);
});

import { expect, test, type Page } from "./support/test";
import { axeViolations } from "./support/axe";
import { dayAt, kitchenBackup, record } from "./support/kitchen-backup";
import { importBackup, noSidewaysScroll, shot, smallTargets } from "./support/page-checks";

/*
  The weight card of Today in every state it can be in (nothing yet, one weight, an old weight, a trend, today's weight, just saved),
  measured and photographed in the palettes named by E2E_PALETTES:

    E2E_SHOTS=/path/to/folder E2E_PALETTES=vivid,minimal,forest E2E_PORT=5995 pnpm --filter @sinew/e2e test today-weight-card --trace off --workers 2

  The days come from support/clock.ts, never from the machine's own day.
*/
const uuid = (n: number): string => `00000000-0000-4000-8000-${(0xb000 + n).toString(16).padStart(12, "0")}`;
const weighIns = (rows: readonly (readonly [number, number])[]) =>
  rows.map(([offset, weightKg], n) => record("weigh_ins", uuid(n), { id: uuid(n), day: dayAt(offset), weightKg, source: "manual" }));

/** The rem the first-visit placeholder keeps for the empty card at each width (`.weightRoom` in Today.module.css): the real card must match it, or the page jumps. */
const EMPTY_ROOM_REM: Readonly<Record<number, number>> = { 390: 11.47, 820: 11.47, 1440: 13.97 };

const part = (page: Page) => page.locator("section", { has: page.getByRole("heading", { level: 2, name: "Peso", exact: true }) }).last();

/** Two weeks of readings every other day, 80.4 falling to 79.6: enough for the mean, the change of the week and the trend. */
const TREND = [-13, -11, -9, -7, -5, -3, -1].map((offset, i): readonly [number, number] => [offset, Math.round((80.4 - i * 0.13) * 10) / 10]);

const STATES: readonly (readonly [string, readonly (readonly [number, number])[], string])[] = [
  ["empty", [], "Scrivi la prima pesata"],
  ["one", [[-1, 80]], "Ultima pesata ieri"],
  ["stale", [[-51, 79]], "Ultima pesata 51 giorni fa"],
  ["trend", TREND, "Variazione"],
  ["today", [...TREND, [0, 79.5]], "Pesata di oggi"],
];

async function palettesOf(page: Page, name: string): Promise<void> {
  const ready = name === "trend" || name === "today" ? part(page).getByRole("img", { name: /ultimi 30 giorni/ }) : part(page).getByText(/Ultima pesata|Scrivi la prima/);
  const palettes = (process.env["E2E_PALETTES"] ?? "").split(",").filter((p) => p !== "");
  for (const palette of palettes) {
    await page.evaluate((p) => localStorage.setItem("sinew.palette", p), palette);
    await page.goto("/");
    await expect(ready).toBeVisible();
    await page.waitForTimeout(600);
    await shot(page, `weight-${name}-${palette}`);
  }
  await page.evaluate(() => localStorage.removeItem("sinew.palette"));
  await page.goto("/");
}

for (const [name, rows, text] of STATES) {
  test(`weight card, ${name}: measured, reachable, and nothing drawn twice`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    if (rows.length > 0) await importBackup(page, kitchenBackup({ extra: weighIns(rows) }));
    await page.goto("/");
    const weight = part(page);
    await expect(weight).toContainText(text);
    expect(await noSidewaysScroll(page)).toBe(true);
    expect(await axeViolations(page)).toEqual([]);
    expect(await smallTargets(page)).toEqual([]);
    // One primary action in the card, and the field and its steps are real targets.
    if (name !== "today") {
      await expect(weight.getByRole("button", { name: /^(Conferma|Salva)/ })).toHaveCount(1);
      const [field, less, more] = await Promise.all(["Oggi (kg)", "Togli 0,1 kg", "Aggiungi 0,1 kg"].map((n) => (n === "Oggi (kg)" ? weight.getByLabel(n) : weight.getByRole("button", { name: n })).boundingBox()));
      for (const box of [field, less, more]) expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(less?.width ?? 0).toBeGreaterThanOrEqual(44);
      // The field is the widest thing on its row, the two steps sit level with it.
      expect(Math.abs((less?.y ?? 0) + (less?.height ?? 0) / 2 - ((field?.y ?? 0) + (field?.height ?? 0) / 2))).toBeLessThanOrEqual(2);
    }
    if (name === "trend" || name === "today") {
      await expect(weight.getByRole("img", { name: /ultimi 30 giorni/ })).toBeVisible();
      expect(await weight.locator("table").count()).toBe(1);
    } else {
      await expect(weight.getByRole("img")).toHaveCount(0);
    }
    // The card is what the placeholder of the first visit stands for (`.weightRoom` in Today.module.css): its height is printed for each width.
    const card = (await weight.locator("[class*=_weightCard_]").evaluate((el) => (el.parentElement?.getBoundingClientRect().height ?? 0) / 16)) as number;
    console.log(`weight card ${name} @${page.viewportSize()?.width}: card ${card.toFixed(2)} rem`);
    if (name === "empty") expect(Math.abs(card - EMPTY_ROOM_REM[page.viewportSize()?.width ?? 0]!)).toBeLessThanOrEqual(0.1);
    await shot(page, `weight-${name}`);
    await palettesOf(page, name);
  });
}

test("weight card: a weight is confirmed in one tap, moved with the steps, saved, and taken back", async ({ page }) => {
  test.setTimeout(120_000);
  await importBackup(page, kitchenBackup({ extra: weighIns([[-1, 80]]) }));
  await page.goto("/");
  const weight = part(page);
  await expect(weight.getByLabel("Oggi (kg)")).toHaveValue("80,0");
  await weight.getByRole("button", { name: "Aggiungi 0,1 kg" }).click();
  await weight.getByRole("button", { name: "Aggiungi 0,1 kg" }).click();
  await expect(weight.getByLabel("Oggi (kg)")).toHaveValue("80,2");
  await weight.getByRole("button", { name: "Salva 80,2 kg" }).click();
  await expect(weight).toContainText("Pesata di oggi salvata");
  await shot(page, "weight-saved");
  await page.reload();
  await expect(weight).toContainText("80,2");
  await expect(weight.getByLabel("Oggi (kg)")).toHaveCount(0);
  // The undo is only for the view it was saved in: after a reload the weight stays, and the Check-in is where it is corrected.
  await expect(weight.getByRole("button", { name: "Annulla" })).toHaveCount(0);
});

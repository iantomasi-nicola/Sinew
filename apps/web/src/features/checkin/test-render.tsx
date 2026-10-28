import { foodToData, mealLogToData, putRecord, weighInToData } from "@sinew/data";
import { createFood, createMealLogEntry, createQuantity, createWeighIn, type IsoDate, type WeighInSource } from "@sinew/domain";
import { render, screen } from "@testing-library/react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { DataProvider } from "../../data/AppData";
import type { AppRuntime } from "../../data/types";
import { LocaleProvider } from "../../i18n/LocaleProvider";
import { routes } from "../../routes";
import type { TestRuntime } from "../../test-support/runtime";
import { PaletteProvider } from "../../theme/PaletteProvider";

/** Opens the app at a route over a test runtime, the way the screens tests of the shell do. */
export async function openRoute(path: string, test: TestRuntime, locale: "it" | "en" = "it") {
  const boot = async (): Promise<AppRuntime> => test.runtime;
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <PaletteProvider>
      <LocaleProvider initial={locale}>
        <DataProvider boot={boot}>
          <RouterProvider router={router} />
        </DataProvider>
      </LocaleProvider>
    </PaletteProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
  return { router, ...view };
}

let counter = 0;
const uuid = (): string => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;

/** A synthetic weigh-in written through the real data layer. */
export async function seedWeighIn(
  test: TestRuntime,
  day: IsoDate,
  weightKg: number,
  source: WeighInSource = "manual",
  extra: { readonly bodyFatPercent?: number; readonly note?: string } = {},
): Promise<string> {
  const id = uuid();
  const made = createWeighIn({ id, day, weightKg, source, ...extra });
  if (!made.ok) throw new Error(`bad fixture: ${made.error}`);
  const put = await putRecord(test.runtime.data.ctx, { collection: "weigh_ins", id }, weighInToData(made.value));
  if (!put.ok) throw new Error(`bad fixture: ${put.error.code}`);
  return id;
}

/** A synthetic food (per 100 g) written through the real data layer. */
export async function seedFood(test: TestRuntime, per100: { readonly kcal: number | null; readonly protein?: number; readonly carbs?: number; readonly fat?: number }): Promise<string> {
  const id = uuid();
  const made = createFood({ id, name: "Riso", basis: "g", per100, source: "user" });
  if (!made.ok) throw new Error(`bad fixture: ${made.error}`);
  const put = await putRecord(test.runtime.data.ctx, { collection: "foods", id }, foodToData(made.value));
  if (!put.ok) throw new Error(`bad fixture: ${put.error.code}`);
  return id;
}

/** A meal the person ate, written to the log. */
export async function seedMeal(test: TestRuntime, day: IsoDate, foodId: string, grams: number): Promise<void> {
  const id = uuid();
  const quantity = createQuantity(grams, "g");
  if (!quantity.ok) throw new Error(`bad fixture: ${quantity.error}`);
  const made = createMealLogEntry({ id, day, slot: "lunch", ref: { kind: "food", foodId, quantity: quantity.value } });
  if (!made.ok) throw new Error(`bad fixture: ${made.error}`);
  const put = await putRecord(test.runtime.data.ctx, { collection: "meal_log", id }, mealLogToData(made.value));
  if (!put.ok) throw new Error(`bad fixture: ${put.error.code}`);
}

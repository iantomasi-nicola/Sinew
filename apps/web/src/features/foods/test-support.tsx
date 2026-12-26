import { foodPriceToData, foodToData, putRecord, recipeToData } from "@sinew/data";
import { createFood, createMoney, createPrice, createQuantity, createRecipe, err, isIsoDate, ok, type Food, type FoodInput, type OffProduct, type Price, type Recipe, type RecipeIngredient } from "@sinew/domain";
import { offHttpError, offNetworkError, type OffError } from "@sinew/data";
import { render, screen } from "@testing-library/react";
import type { Location } from "react-router";
import { DataProvider } from "../../data/AppData";
import type { AppRuntime } from "../../data/types";
import { LocaleProvider } from "../../i18n/LocaleProvider";
import type { TestRuntime } from "../../test-support/runtime";
import { PaletteProvider } from "../../theme/PaletteProvider";
import type { OffAnswer, OffClient } from "./off/client";
import { OffClientProvider } from "./off/OffClientContext";
import { ReferenceClientProvider } from "./reference/ReferenceClientContext";
import { fakeReference } from "./reference/test-support";
import type { ReferenceClient } from "./reference/usda";
import { PhotoServiceProvider } from "./photo/PhotoScope";
import type { PhotoService } from "./photo/service";
import { memoryRouter } from "../../test-support/router";

/*
  Shared by the screen tests of this feature. Everything here is synthetic: invented foods, an invented OFF, a memory
  store. No network, no personal data.
*/

export const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export interface FakeOff extends OffClient {
  readonly calls: string[];
  readonly state: { products: Map<string, OffProduct>; results: OffProduct[]; error: OffError | null; stale: boolean };
}

/** An Open Food Facts that answers from memory and records what it was asked. */
export function fakeOff(): FakeOff {
  const state: FakeOff["state"] = { products: new Map(), results: [], error: null, stale: false };
  const calls: string[] = [];
  return {
    calls,
    state,
    async product(code) {
      calls.push(`product:${code}`);
      if (state.error !== null) return err(state.error);
      const product = state.products.get(code);
      return product === undefined ? err(offHttpError(404)) : ok({ data: product, stale: state.stale });
    },
    async search(query): Promise<OffAnswer<{ products: readonly OffProduct[]; skipped: number }>> {
      calls.push(`search:${query}`);
      if (state.error !== null) return err(state.error);
      return ok({ data: { products: state.results, skipped: 0 }, stale: state.stale });
    },
  };
}

export const networkDown = (): OffError => offNetworkError("Failed to fetch");

/** A complete invented product; pass `nutrients` to leave some values out. */
export function offProduct(overrides: Partial<OffProduct> = {}): OffProduct {
  return {
    code: "8001234567897",
    name: "Pasta di semola",
    brand: "Marca Finta",
    basis: "g",
    nutrients: { energyKcal: 350, energyKj: null, protein: 12, carbs: 72, fat: 1.5, fibre: 3, sugars: 3, saturated: 0.3, salt: 0.01, sodium: null },
    servingAmount: 80,
    packAmount: 500,
    ...overrides,
  };
}

let sequence = 100;
export function food(input: Partial<FoodInput> & { name: string }): Food {
  const made = createFood({
    id: id(++sequence),
    basis: "g",
    source: "user",
    per100: { kcal: 100, protein: 10, carbs: 10, fat: 1 },
    ...input,
  });
  if (!made.ok) throw new Error(`bad test food: ${made.error}`);
  return made.value;
}

export async function seedFood(test: TestRuntime, value: Food): Promise<void> {
  const written = await putRecord(test.runtime.data.ctx, { collection: "foods", id: value.id }, foodToData(value));
  if (!written.ok) throw new Error(`seed failed: ${JSON.stringify(written.error)}`);
}

/** A food written with a given moment, so that «recent first» has an order that does not depend on the speed of the test. */
export async function seedFoodAt(test: TestRuntime, value: Food, wallMs: number): Promise<void> {
  await test.store.write([{ collection: "foods", id: value.id, data: foodToData(value), hlc: `${String(wallMs).padStart(15, "0")}:000000:other`, deleted: false }]);
}

export async function seedPrice(test: TestRuntime, foodId: string, minor: number, per: { amount: number; unit: "kg" | "g" | "l" | "ml" | "piece" | "pack" }, n: number): Promise<Price> {
  const money = createMoney(minor, "EUR");
  const reference = createQuantity(per.amount, per.unit);
  if (!money.ok || !reference.ok) throw new Error("bad test price");
  const asOf = "2026-10-01";
  if (!isIsoDate(asOf)) throw new Error("bad test date");
  const price = createPrice(money.value, reference.value, "user", asOf, true);
  if (!price.ok) throw new Error("bad test price");
  await putRecord(test.runtime.data.ctx, { collection: "food_prices", id: id(n) }, foodPriceToData({ id: id(n), foodId, price: price.value }));
  return price.value;
}

export async function seedRecipe(test: TestRuntime, name: string, servings: number, ingredients: readonly RecipeIngredient[], n: number): Promise<Recipe> {
  const made = createRecipe({ id: id(n), name, servings, ingredients });
  if (!made.ok) throw new Error(`bad test recipe: ${made.error}`);
  await putRecord(test.runtime.data.ctx, { collection: "recipes", id: made.value.id }, recipeToData(made.value));
  return made.value;
}

export function quantity(amount: number, unit: "g" | "kg" | "ml" | "l" | "piece" | "pack") {
  const made = createQuantity(amount, unit);
  if (!made.ok) throw new Error("bad test quantity");
  return made.value;
}

export interface OpenOptions {
  readonly off?: OffClient;
  readonly locale?: "it" | "en";
  readonly reference?: ReferenceClient;
  /** The photo storage the screens use; without it they run with the browser one (no account, so nothing is sent). */
  readonly photos?: PhotoService;
}

/** Renders the real route table at a URL, over the test runtime, with a fake Open Food Facts. */
export async function openAt(path: string | Partial<Location>, test: TestRuntime, options: OpenOptions = {}) {
  const boot = async (): Promise<AppRuntime> => test.runtime;
  const { router, routed } = memoryRouter(path);
  const view = render(
    <PaletteProvider>
      <LocaleProvider initial={options.locale ?? "it"}>
        <DataProvider boot={boot}>
          <OffClientProvider client={options.off ?? fakeOff()}>
            <ReferenceClientProvider client={options.reference ?? fakeReference()}>
              {options.photos === undefined ? routed : <PhotoServiceProvider service={options.photos}>{routed}</PhotoServiceProvider>}
            </ReferenceClientProvider>
          </OffClientProvider>
        </DataProvider>
      </LocaleProvider>
    </PaletteProvider>,
  );
  await screen.findByRole("heading", { level: 1 });
  return { router, ...view };
}

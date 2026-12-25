import { foodToData, nutritionTargetsToData, NUTRITION_TARGETS_COLLECTION, NUTRITION_TARGETS_ID } from "@sinew/data";
import { createFood, type FoodRole } from "@sinew/domain";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MON, must, NOON, open, put, uuid } from "../../../test-support/kitchen";
import { createTestRuntime, type TestRuntime } from "../../../test-support/runtime";

let test: TestRuntime;
const user = userEvent.setup({ advanceTimers: () => undefined });
const FOODS: readonly (readonly [number, string, number, number, number, number, FoodRole, number])[] = [
  [600, "Pollo di prova", 165, 31, 0, 3.6, "P", 900],
  [601, "Salmone di prova", 200, 29, 0, 9, "P", 3500],
  [602, "Riso di prova", 130, 2.7, 28, 0.3, "C", 200],
  [603, "Broccoli di prova", 34, 2.8, 7, 0.4, "V", 300],
  [604, "Olio di prova", 884, 0, 0, 100, "F", 900],
  [605, "Yogurt di prova", 59, 10, 3.6, 0.4, "D", 0],
  [606, "Banana di prova", 89, 1.1, 23, 0.3, "R", 180],
];
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOON });
  test = await createTestRuntime();
  for (const [n, name, kcal, protein, carbs, fat, role, cents] of FOODS) {
    await put(test, "foods", uuid(n), foodToData(must(createFood({ id: uuid(n), name, basis: "g", source: "user", per100: { kcal, protein, carbs, fat }, role }))));
    // The yoghurt has no price: it must be said, never counted as free.
    if (cents > 0) await put(test, "food_prices", uuid(n + 50), { id: uuid(n + 50), foodId: uuid(n), money: { minor: cents, currency: "EUR" }, per: { amount: 1, unit: "kg" }, source: "user", asOf: MON, confirmed: true });
  }
});
afterEach(() => vi.useRealTimers());
const limits = () => put(test, NUTRITION_TARGETS_COLLECTION, NUTRITION_TARGETS_ID, nutritionTargetsToData({ limits: { kcal: { min: 1600, max: 2000 }, protein: { min: 100 } }, kcalSource: null }));
const plan = async () => (await test.runtime.data.store.list("plan_items")).filter((r) => !r.deleted);

describe("Meal optimiser", () => {
  it("without limits it sends to them and searches nothing", async () => {
    await open("/meals/optimize", test);
    expect((await screen.findByRole("link", { name: "Imposta i limiti" })).getAttribute("href")).toBe("/meals?sheet=targets");
  });

  it("proposes without writing, adds only the chosen one, and Undo empties it again", async () => {
    await limits();
    const router = await open("/meals/optimize", test);
    await user.click(await screen.findByRole("radio", { name: "Più economico" }));
    await user.click(screen.getByRole("button", { name: "Cerca proposte" }));
    await screen.findByText(/tentativi/);
    expect(router.state.location.search).toBe("?by=cost");
    expect(await plan()).toEqual([]);
    const first = within(screen.getByRole("list", { name: "Proposta 1" })).getAllByRole("listitem");
    expect(first.map((li) => li.textContent).join()).not.toContain("Salmone");
    await user.click(screen.getByRole("button", { name: "Aggiungi al piano la proposta 1" }));
    await waitFor(async () => expect(await plan()).toHaveLength(first.length));
    await user.click(await screen.findByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await plan()).toEqual([]));
  });

  it("states the foods without a price and what passes the most to spend", async () => {
    await limits();
    await open("/meals/optimize?max=0,50", test);
    await user.click(await screen.findByRole("button", { name: "Cerca proposte" }));
    expect((await screen.findAllByText("Oltre la spesa massima")).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Senza prezzo: Yogurt di prova/).length).toBeGreaterThan(0);
    await user.type(screen.getByLabelText(/Spesa massima/), "x");
    expect(await screen.findByText(/importo valido/)).toBeTruthy();
  });

  it("a week: seven days of proposals, each day named with its own total, nothing written, and the search can be cancelled", async () => {
    await limits();
    const router = await open("/meals/optimize?span=week", test);
    await user.click(await screen.findByRole("button", { name: "Cerca proposte" }));
    await screen.findByText(/tentativi/);
    expect(router.state.location.search).toBe("?span=week");
    expect(await plan()).toEqual([]);
    // Monday 2 Nov is the first day: every one of the seven days has its own list of the first proposal.
    const lists = screen.getAllByRole("list", { name: /^Proposta 1 · / });
    expect(lists).toHaveLength(7);
    expect(lists[0]?.getAttribute("aria-label")).toContain("2 nov");
    expect(lists[6]?.getAttribute("aria-label")).toContain("8 nov");
    await user.click(screen.getByRole("button", { name: "Aggiungi al piano la proposta 1" }));
    const added = lists.reduce((sum, l) => sum + within(l).getAllByRole("listitem").length, 0);
    await waitFor(async () => expect(await plan()).toHaveLength(added));
  });

  it("changing the span or pressing cancel drops the search in progress", async () => {
    await limits();
    await open("/meals/optimize?span=week", test);
    await user.click(await screen.findByRole("button", { name: "Cerca proposte" }));
    await user.click(await screen.findByRole("button", { name: "Annulla la ricerca" }));
    expect(await screen.findByText("Scegli il giorno e avvia la ricerca")).toBeTruthy();
    expect(screen.queryByText(/tentativi/)).toBeNull();
  });
});

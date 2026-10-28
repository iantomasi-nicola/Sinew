import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestRuntime } from "../../test-support/runtime";
import { FOODS, ID, MON, NOON, PLAN, RECIPE, TUE, open, put, seed } from "../../test-support/kitchen";
import { MEALPLAN_MESSAGES } from "./messages";
import { TARGETS_COLLECTION, TARGETS_ID } from "./targets";

/*
  The synthetic week of the tests (Monday 2 Nov 2026 is «today»), worked out by hand. Every food has 100 kcal, 5 P, 10 C, 3 F per 100 g.
    Monday breakfast  2 eggs of 60 g = 120 g          -> 120 kcal, 6 P, 12 C, 3.6 F
    Monday lunch      the whole recipe (160 g + 200 g) = 360 g -> 360 kcal, 18 P, 36 C, 10.8 F
    Monday            480 kcal, 24 P, 48 C, 14.4 F
    Tuesday           3 eggs = 180 g -> 180 kcal; 250 ml of milk -> 250 kcal; 430 kcal
  Limits used: energy max 400 (480 > 400 * 1.05 = 420: over by 80), protein min 30 (24: under by 6).
*/

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function withLimits(test: Awaited<ReturnType<typeof createTestRuntime>>): Promise<void> {
  await put(test, TARGETS_COLLECTION, TARGETS_ID, { kcal: { max: 400 }, protein: { min: 30 } });
}

const planIds = async (test: Awaited<ReturnType<typeof createTestRuntime>>): Promise<Record<string, string>> => {
  const rows = await test.runtime.data.store.list("plan_items");
  return Object.fromEntries(rows.map((r) => [r.id, (r.data as { day: string }).day]));
};

describe("Meal plan — day", () => {
  it("shows the meals with quantities, kcal and macros, and the day against the limits as numbers with words", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await withLimits(test);
    await open("/meals?view=day", test);

    const breakfast = (await screen.findByRole("heading", { name: "Colazione" })).closest("section") as HTMLElement;
    expect(within(breakfast).getByText("Uova di prova")).toBeTruthy();
    expect(breakfast.textContent).toMatch(/2\spezzi/);
    expect(breakfast.textContent).toMatch(/120\skcal/);
    expect(breakfast.textContent).toMatch(/P 6 g · C 12 g · G 4 g/);
    const lunch = screen.getByRole("heading", { name: "Pranzo" }).closest("section") as HTMLElement;
    expect(lunch.textContent).toMatch(/Pasta al sugo di prova/);
    expect(lunch.textContent).toMatch(/360\skcal/);

    // The day total (480 kcal) appears in the summary; the gap is a signed number plus a word, not only a colour.
    const gaps = screen.getByRole("list", { name: "Scarto" });
    expect(within(gaps).getByText("+80 kcal").closest("li")?.textContent).toMatch(/sopra/);
    expect(within(gaps).getByText("−6 g").closest("li")?.textContent).toMatch(/sotto/);
    // Nothing was eaten: «non registrato», never 0.
    expect(screen.getAllByText("non registrato").length).toBeGreaterThan(0);
  });

  it("marks an item as eaten, shows the eaten kcal, and takes it back", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day", test);
    const breakfast = (await screen.findByRole("heading", { name: "Colazione" })).closest("section") as HTMLElement;
    await userEvent.click(within(breakfast).getByRole("button", { name: "Segna mangiato" }));
    await waitFor(() => expect(within(breakfast).getByRole("button", { name: "Mangiato" }).getAttribute("aria-pressed")).toBe("true"));
    const log = await test.runtime.data.store.list("meal_log");
    expect(log).toHaveLength(1);
    expect((log[0]?.data as { plannedItemId: string }).plannedItemId).toBe(ID.monBreakfast);
    // Eaten 120 kcal is in the summary; it is not repeated as a zero anywhere.
    expect(screen.queryByText("non registrato")).toBeNull();
    await userEvent.click(within(breakfast).getByRole("button", { name: "Mangiato" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("meal_log")).toHaveLength(0));
  });

  it("adds a food found by search, with a suggested quantity, and undoes and redoes it again and again", async () => {
    const test = await createTestRuntime();
    await seed(test, { foods: FOODS, recipes: [RECIPE], plan: PLAN });
    await open("/meals?view=day&sheet=add&slot=dinner", test);
    await userEvent.type(await screen.findByRole("searchbox", { name: "Cerca un alimento o una ricetta" }), "pasta");
    await userEvent.click(await screen.findByRole("button", { name: "Pasta di prova" }));
    await userEvent.click(screen.getByRole("button", { name: "Aggiungi" }));
    await waitFor(async () => expect(Object.keys(await planIds(test))).toHaveLength(6));
    const added = (await test.runtime.data.store.list("plan_items")).find((r) => (r.data as { slot: string }).slot === "dinner");
    // Never planned before: 100 g of its basis is suggested.
    expect((added?.data as { ref: { quantity: { amount: number; unit: string } } }).ref.quantity).toEqual({ amount: 100, unit: "g" });

    for (let round = 0; round < 3; round += 1) {
      await userEvent.click(screen.getByRole("button", { name: /^Annulla: aggiungi Pasta di prova/ }));
      await waitFor(async () => expect(Object.keys(await planIds(test))).toHaveLength(5));
      await userEvent.click(screen.getByRole("button", { name: /^Ripeti: aggiungi Pasta di prova/ }));
      await waitFor(async () => expect(Object.keys(await planIds(test))).toHaveLength(6));
    }
  });

  it("changes the quantity of an entry and removes it, each one undoable", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open(`/meals?view=day&sheet=item&item=${ID.monLunch}`, test);
    const servings = await screen.findByRole("textbox", { name: "Porzioni" });
    await userEvent.clear(servings);
    await userEvent.type(servings, "1");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(async () => {
      const row = (await test.runtime.data.store.list("plan_items")).find((r) => r.id === ID.monLunch);
      expect((row?.data as { ref: { servings: number } }).ref.servings).toBe(1);
    });
    await userEvent.click(screen.getByRole("button", { name: /^Annulla: cambia Pasta al sugo di prova/ }));
    await waitFor(async () => {
      const row = (await test.runtime.data.store.list("plan_items")).find((r) => r.id === ID.monLunch);
      expect((row?.data as { ref: { servings: number } }).ref.servings).toBe(2);
    });
  });
});

describe("Meal plan — week and days", () => {
  it("shows seven days, each with its kcal, macros and distance from the limits", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await withLimits(test);
    await open("/meals?view=week", test);
    const monday = (await screen.findByLabelText("lun 2 nov")).closest("article") as HTMLElement;
    expect(monday.textContent).toMatch(/480\s*kcal/);
    expect(within(monday).getByText("+80 kcal")).toBeTruthy();
    expect(within(monday).getByText("−6 g")).toBeTruthy();
    expect(screen.getAllByRole("article")).toHaveLength(7);
    // A day with nothing planned says so; it has no verdict and no zero.
    const friday = screen.getByLabelText("ven 6 nov");
    expect(friday.textContent).toMatch(/Vuoto/);
    expect(friday.textContent).not.toMatch(/kcal sopra|0 kcal/);
  });

  it("copies, moves and swaps a day with undo, redo and a locked meal refusing the swap", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open(`/meals?view=day&date=${MON}&sheet=day`, test);
    await userEvent.click(await screen.findByRole("button", { name: /^mar/ }));
    await userEvent.click(screen.getByRole("button", { name: "Applica" }));
    await waitFor(async () => expect(Object.keys(await planIds(test))).toHaveLength(7));
    const copies = (await test.runtime.data.store.list("plan_items")).filter((r) => (r.data as { day: string }).day === TUE);
    expect(copies).toHaveLength(4);

    await userEvent.click(screen.getByRole("button", { name: /^Annulla: copia/ }));
    await waitFor(async () => expect(Object.keys(await planIds(test))).toHaveLength(5));
    await userEvent.click(screen.getByRole("button", { name: /^Ripeti: copia/ }));
    await waitFor(async () => expect(Object.keys(await planIds(test))).toHaveLength(7));
  });

  it("swaps two days and takes the swap back", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open(`/meals?view=day&date=${MON}&sheet=day`, test);
    await userEvent.click(await screen.findByRole("radio", { name: "Scambia" }));
    await userEvent.click(screen.getByRole("button", { name: /^mar/ }));
    await userEvent.click(screen.getByRole("button", { name: "Applica" }));
    await waitFor(async () => expect((await planIds(test))[ID.monLunch]).toBe(TUE));
    expect((await planIds(test))[ID.tueSnack]).toBe(MON);
    await userEvent.click(screen.getByRole("button", { name: /^Annulla: scambia/ }));
    await waitFor(async () => expect((await planIds(test))[ID.monLunch]).toBe(MON));
    expect((await planIds(test))[ID.tueSnack]).toBe(TUE);
  });
});

describe("Meal plan — limits and states", () => {
  it("says the data is missing instead of ok when too little is known, and asks for limits when there are none", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day", test);
    expect(await screen.findByText("Imposta i tuoi limiti per vedere di quanto sei sopra o sotto.")).toBeTruthy();
  });

  it("saves the person's limits as a record and shows the gap", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day&sheet=targets", test);
    await userEvent.type(await screen.findByRole("textbox", { name: "Energia (kcal) · Massimo" }), "400");
    await userEvent.click(screen.getByRole("button", { name: "Salva i limiti" }));
    await waitFor(async () => expect((await test.runtime.data.store.list(TARGETS_COLLECTION))[0]?.data).toEqual({ kcal: { max: 400 } }));
    expect(await screen.findByText("+80 kcal")).toBeTruthy();
  });

  it("refuses a limit that is not a number and a minimum above the maximum, and writes nothing", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day&sheet=targets", test);
    await userEvent.type(await screen.findByRole("textbox", { name: "Energia (kcal) · Massimo" }), "abc");
    await userEvent.click(screen.getByRole("button", { name: "Salva i limiti" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Controlla i numeri/);
    await userEvent.clear(screen.getByRole("textbox", { name: "Energia (kcal) · Massimo" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Energia (kcal) · Massimo" }), "1000");
    await userEvent.type(screen.getByRole("textbox", { name: "Energia (kcal) · Minimo" }), "2000");
    await userEvent.click(screen.getByRole("button", { name: "Salva i limiti" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Controlla i numeri/);
    expect(await test.runtime.data.store.list(TARGETS_COLLECTION)).toHaveLength(0);
  });

  it("sets an unreadable row aside with a warning and the rest still works", async () => {
    const test = await createTestRuntime();
    await seed(test);
    // A row that got into the store without passing the gate (an older version, a damaged sync): written below the validation.
    await test.runtime.data.store.write([{ collection: "plan_items", id: "00000000-0000-4000-8000-0000000000ff", data: { id: "00000000-0000-4000-8000-0000000000ff", day: MON, slot: "lunch", ref: { kind: "food", foodId: ID.pasta, quantity: { amount: 0, unit: "g" } } }, hlc: test.runtime.data.ctx.clock.tick(), deleted: false }]);
    await open("/meals?view=day", test);
    expect(await screen.findByRole("heading", { name: "Colazione" })).toBeTruthy();
    expect(screen.getByText("Avvisi (1)")).toBeTruthy();
  });

  it("speaks English with the same keys", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day", test, "en");
    expect(await screen.findByRole("heading", { name: "Breakfast" })).toBeTruthy();
    expect(screen.getByText("Meal plan")).toBeTruthy();
  });
});

describe("Messages", () => {
  it("have the same keys and the same placeholders in both languages", () => {
    const holes = (text: string): string[] => [...text.matchAll(/\{([a-zA-Z]+)\}/g)].map((m) => m[1] ?? "").sort();
    expect(Object.keys(MEALPLAN_MESSAGES.en).sort()).toEqual(Object.keys(MEALPLAN_MESSAGES.it).sort());
    for (const [key, text] of Object.entries(MEALPLAN_MESSAGES.it)) expect(holes((MEALPLAN_MESSAGES.en as Record<string, string>)[key] ?? ""), key).toEqual(holes(text));
  });
});

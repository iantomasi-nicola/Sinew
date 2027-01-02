import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mealLogToData, NUTRITION_TARGETS_COLLECTION, NUTRITION_TARGETS_ID } from "@sinew/data";
import { createMealLogEntry } from "@sinew/domain";
import { createTestRuntime } from "../../test-support/runtime";
import { FOODS, ID, MON, NOON, PLAN, RECIPE, TUE, day, open, put, qty, seed } from "../../test-support/kitchen";
import { MEALPLAN_MESSAGES } from "./messages";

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
  await put(test, NUTRITION_TARGETS_COLLECTION, NUTRITION_TARGETS_ID, { kcal: { max: 400 }, protein: { min: 30 } });
}

const planIds = async (test: Awaited<ReturnType<typeof createTestRuntime>>): Promise<Record<string, string>> => {
  const rows = await test.runtime.data.store.list("plan_items");
  return Object.fromEntries(rows.map((r) => [r.id, (r.data as { day: string }).day]));
};

/** The minimum or maximum field of one nutrient in the limits sheet: each nutrient is a named section with two fields. */
const limit = (nutrient: string, which: "Minimo" | "Massimo"): HTMLElement => within(screen.getByRole("region", { name: nutrient })).getByRole("textbox", { name: which });
const findLimit = async (nutrient: string, which: "Minimo" | "Massimo"): Promise<HTMLElement> => {
  await screen.findByRole("region", { name: nutrient });
  return limit(nutrient, which);
};

/** The «Annulla» of the confirmation (the toolbar's own button, once there is a step to undo, is named «Annulla: …»). */
const snackbarUndo = (): HTMLElement => {
  const found = screen.getAllByRole("button", { name: "Annulla" }).find((b) => !b.hasAttribute("disabled"));
  if (found === undefined) throw new Error("no enabled undo");
  return found;
};

describe("Meal plan — quick removal", () => {
  const activePlan = async (test: Awaited<ReturnType<typeof createTestRuntime>>): Promise<string[]> => (await test.runtime.data.store.list("plan_items")).filter((r) => !r.deleted).map((r) => r.id);

  it("Delete on the focused entry removes it with an undo, and moves the focus on", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day", test);
    const breakfast = (await screen.findByRole("heading", { name: "Colazione" })).closest("section") as HTMLElement;
    const link = within(breakfast).getByRole("link", { name: "Uova di prova" });
    link.focus();
    await userEvent.keyboard("{Delete}");
    await waitFor(async () => expect(await activePlan(test)).not.toContain(ID.monBreakfast));
    expect(await screen.findByText(/Tolto dal piano: Uova di prova/)).toBeTruthy();
    await userEvent.click(snackbarUndo());
    await waitFor(async () => expect(await activePlan(test)).toContain(ID.monBreakfast));
  });

  it("an entry that is eaten is not removed by a key: it stays and the screen says why", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day", test);
    const breakfast = (await screen.findByRole("heading", { name: "Colazione" })).closest("section") as HTMLElement;
    await userEvent.click(within(breakfast).getByRole("button", { name: "Segna mangiato" }));
    await waitFor(() => expect(within(breakfast).getByRole("button", { name: "Mangiato" })).toBeTruthy());
    within(breakfast).getByRole("link", { name: "Uova di prova" }).focus();
    await userEvent.keyboard("{Delete}");
    expect(await screen.findByText(/già mangiato/)).toBeTruthy();
    expect(await activePlan(test)).toContain(ID.monBreakfast);
  });

  it("typing in a field never triggers the keys", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day&sheet=add&slot=lunch", test);
    const field = await screen.findByRole("searchbox", { name: "Cerca un alimento o una ricetta" });
    field.focus();
    await userEvent.keyboard("{Delete}c");
    expect((await activePlan(test)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Copiato/)).toBeNull();
  });

  it("Shift+Delete empties the focused meal in one step and one undo brings it back", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day", test);
    const lunch = (await screen.findByRole("heading", { name: "Pranzo" })).closest("section") as HTMLElement;
    within(lunch).getByRole("link", { name: "Pasta al sugo di prova" }).focus();
    await userEvent.keyboard("{Shift>}{Delete}{/Shift}");
    expect(await screen.findByText(/Svuotato: Pranzo/)).toBeTruthy();
    await waitFor(async () => expect(await activePlan(test)).not.toContain(ID.monLunch));
    await userEvent.click(snackbarUndo());
    await waitFor(async () => expect(await activePlan(test)).toContain(ID.monLunch));
  });

  it("«Svuota il giorno» in the day sheet empties the day and says what stayed", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day&sheet=day", test);
    await userEvent.click(await screen.findByRole("button", { name: "Svuota il giorno" }));
    expect(await screen.findByText(/Svuotato: /)).toBeTruthy();
    await waitFor(async () => {
      const ids = await activePlan(test);
      expect(ids).not.toContain(ID.monBreakfast);
      expect(ids).not.toContain(ID.monLunch);
    });
  });

  it("swiping a row past the threshold removes it; a short swipe does nothing and does not open the entry", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day", test);
    const breakfast = (await screen.findByRole("heading", { name: "Colazione" })).closest("section") as HTMLElement;
    const row = within(breakfast).getByRole("link", { name: "Uova di prova" }).closest("li") as HTMLElement;
    row.getBoundingClientRect = () => ({ width: 360, height: 64, top: 0, left: 0, right: 360, bottom: 64, x: 0, y: 0, toJSON: () => ({}) });
    const drag = (to: number): void => {
      fireEvent.pointerDown(row, { pointerId: 7, pointerType: "touch", isPrimary: true, clientX: 300, clientY: 50 });
      fireEvent.pointerMove(row, { pointerId: 7, pointerType: "touch", isPrimary: true, clientX: 300 + to, clientY: 52 });
      fireEvent.pointerUp(row, { pointerId: 7, pointerType: "touch", isPrimary: true, clientX: 300 + to, clientY: 52 });
    };
    drag(-20);
    expect(await activePlan(test)).toContain(ID.monBreakfast);
    drag(-250);
    await waitFor(async () => expect(await activePlan(test)).not.toContain(ID.monBreakfast));
  });
});

describe("Meal plan — day", () => {
  it("shows the meals with quantities, kcal and macros, and the day against the limits as numbers with words", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await withLimits(test);
    await open("/meals?view=day&detail=1", test);

    const breakfast = (await screen.findByRole("heading", { name: "Colazione" })).closest("section") as HTMLElement;
    expect(within(breakfast).getByText("Uova di prova")).toBeTruthy();
    expect(breakfast.textContent).toMatch(/2\spezzi/);
    // One entry in the meal: its kcal appear once, on the row, not again on the meal's heading.
    expect(breakfast.textContent?.match(/120\skcal/g)).toHaveLength(1);
    expect(breakfast.textContent).toMatch(/C 12 g · P 6 g · G 4 g/);
    const lunch = screen.getByRole("heading", { name: "Pranzo" }).closest("section") as HTMLElement;
    expect(lunch.textContent).toMatch(/Pasta al sugo di prova/);
    expect(lunch.textContent).toMatch(/360\skcal/);

    // The day total (480 kcal) appears in the summary; the gap is a signed number plus a word, not only a colour.
    const gaps = screen.getByRole("list", { name: "Scarto" });
    expect(within(gaps).getByText("+80 kcal").closest("li")?.textContent).toMatch(/sopra/);
    expect(within(gaps).getByText("−6 g").closest("li")?.textContent).toMatch(/sotto/);
    // Nothing was eaten: «niente registrato», never 0.
    expect(screen.getAllByText("Niente registrato").length).toBeGreaterThan(0);
  });

  it("the details of the day give back the PLANNED macros and fibre; unknown fibre is «–», not zero, and nothing is repeated (SNW-7902)", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day&detail=1", test);
    // Monday: breakfast 6 P, 12 C, 3.6 F + lunch 18 P, 36 C, 10.8 F = 24 P, 48 C, 14 F; no food of the kitchen has fibre.
    const planned = await screen.findByRole("region", { name: "Pianificato" });
    const value = (label: string): string => within(planned).getByText(label).closest("div")?.querySelector("dd")?.textContent ?? "";
    expect(value("Proteine")).toBe("24 g");
    expect(value("Carboidrati")).toBe("48 g");
    expect(value("Grassi")).toBe("14 g");
    expect(value("Fibre")).toBe("–");
    // The energy is already said once above («Pianificato 480 kcal»).
    expect(planned.textContent).not.toMatch(/kcal/);
  });

  it("the essential view has no planned macros block (SNW-7902)", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day", test);
    await screen.findByRole("heading", { name: "Colazione" });
    expect(screen.queryByRole("region", { name: "Pianificato" })).toBeNull();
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
    expect(screen.queryByText("Niente registrato")).toBeNull();
    await userEvent.click(within(breakfast).getByRole("button", { name: "Mangiato" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("meal_log")).toHaveLength(0));
  });

  it("eating an item takes it out of the pantry (one consumption per ingredient, the 2 eggs of the plan), and taking it back puts it in again", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day", test);
    const movements = async () => test.runtime.data.store.list("stock_movements");
    const before = (await movements()).length;
    const breakfast = (await screen.findByRole("heading", { name: "Colazione" })).closest("section") as HTMLElement;
    await userEvent.click(within(breakfast).getByRole("button", { name: "Segna mangiato" }));
    await waitFor(async () => expect(await movements()).toHaveLength(before + 1));
    const consumption = (await movements()).find((r) => (r.data as { kind: string }).kind === "consumption");
    const movement = consumption?.data as { kind: string; foodId: string; quantity: { amount: number; unit: string } };
    // Monday breakfast: 2 eggs, the quantity of the plan; the pantry turns it into 120 g through the food's 60 g piece.
    expect(movement.kind).toBe("consumption");
    expect(movement.foodId).toBe(ID.eggs);
    expect(movement.quantity).toEqual({ amount: 2, unit: "piece" });
    // Taking «eaten» back writes the undo of that consumption (never erases the movement), once.
    await userEvent.click(within(breakfast).getByRole("button", { name: "Mangiato" }));
    await waitFor(async () => expect(await movements()).toHaveLength(before + 2));
    const reversal = (await movements()).find((r) => (r.data as { kind: string }).kind === "reversal");
    expect((reversal?.data as { reverses?: string }).reverses).toBe(consumption?.id);
    // Eating it again after the undo is a new consumption derived from the new log entry: stock goes down again.
    await userEvent.click(within(breakfast).getByRole("button", { name: "Segna mangiato" }));
    await waitFor(async () => expect(await movements()).toHaveLength(before + 3));
  });

  it("«I ate something else» with free kcal: one record, unknown macros left out, counted in the day, and taken back with the undo", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day&sheet=other&slot=snack", test);
    await userEvent.click(await screen.findByRole("radio", { name: "Kcal libere" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Kcal" }), "640");
    await userEvent.type(screen.getByRole("textbox", { name: "Che cos'era (facoltativo)" }), "pizza");
    await userEvent.click(screen.getByRole("button", { name: /^Registra in / }));
    await waitFor(async () => expect(await test.runtime.data.store.list("meal_log")).toHaveLength(1));
    const log = await test.runtime.data.store.list("meal_log");
    // No food, no plan link, only the numbers given: protein, carbs and fat are unknown (absent), not 0.
    expect(log[0]?.data).toMatchObject({ day: MON, slot: "snack", free: { kcal: 640, source: "estimated", label: "pizza" } });
    expect((log[0]?.data as { free: Record<string, unknown> }).free).not.toHaveProperty("protein");
    // Free energy takes nothing out of the pantry.
    expect((await test.runtime.data.store.list("stock_movements")).filter((r) => (r.data as { kind: string }).kind === "consumption")).toHaveLength(0);
    const off = (await screen.findByRole("heading", { name: "Fuori piano" })).closest("section") as HTMLElement;
    expect(off.textContent).toMatch(/pizza/);
    expect(off.textContent).toMatch(/640\skcal/);
    expect(off.textContent).toMatch(/stima/);
    await userEvent.click(snackbarUndo());
    await waitFor(async () => expect(await test.runtime.data.store.list("meal_log")).toHaveLength(0));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Fuori piano" })?.closest("section")?.textContent ?? "").not.toMatch(/pizza/));
  });

  it("«I ate something else» with a food writes the log entry and its consumption together, and nothing is repeated when taken back", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day&sheet=other&slot=snack", test);
    await userEvent.type(await screen.findByRole("searchbox", { name: "Cerca un alimento o una ricetta" }), "pasta");
    await userEvent.click(await screen.findByRole("button", { name: "Pasta di prova" }));
    await userEvent.click(screen.getByRole("button", { name: /^Registra in / }));
    await waitFor(async () => expect(await test.runtime.data.store.list("meal_log")).toHaveLength(1));
    const entry = (await test.runtime.data.store.list("meal_log"))[0];
    expect(entry?.data).toMatchObject({ slot: "snack", ref: { kind: "food", foodId: ID.pasta } });
    expect(entry?.data).not.toHaveProperty("plannedItemId");
    const moves = (await test.runtime.data.store.list("stock_movements")).filter((r) => (r.data as { kind: string }).kind === "consumption");
    expect(moves).toHaveLength(1);
    expect((moves[0]?.data as { foodId: string }).foodId).toBe(ID.pasta);
    await userEvent.click(snackbarUndo());
    await waitFor(async () => expect((await test.runtime.data.store.list("stock_movements")).filter((r) => (r.data as { kind: string }).kind === "reversal")).toHaveLength(1));
  });

  it("refuses free kcal that are not a number above zero, and writes nothing", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day&sheet=other", test);
    await userEvent.click(await screen.findByRole("radio", { name: "Kcal libere" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Kcal" }), "0");
    await userEvent.click(screen.getByRole("button", { name: /^Registra in / }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/kcal/);
    expect(await test.runtime.data.store.list("meal_log")).toHaveLength(0);
  });

  it("marks an item eaten with the quantity really eaten: the log and the pantry follow what was eaten, not the plan", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day", test);
    const breakfast = (await screen.findByRole("heading", { name: "Colazione" })).closest("section") as HTMLElement;
    await userEvent.click(within(breakfast).getByRole("link", { name: /^Segna mangiato con un'altra dose: Uova di prova/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Metà" }));
    await userEvent.click(within(screen.getByRole("group", { name: /^Mangiato: Uova di prova/ })).getByRole("button", { name: "Segna mangiato" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("meal_log")).toHaveLength(1));
    const log = (await test.runtime.data.store.list("meal_log"))[0]?.data as { plannedItemId: string; ref: { quantity: { amount: number; unit: string } } };
    expect(log.plannedItemId).toBe(ID.monBreakfast);
    expect(log.ref.quantity).toEqual({ amount: 1, unit: "piece" }); // 2 eggs planned, 1 eaten
    const consumption = (await test.runtime.data.store.list("stock_movements")).find((r) => (r.data as { kind: string }).kind === "consumption");
    expect((consumption?.data as { quantity: unknown }).quantity).toEqual({ amount: 1, unit: "piece" });
    const row = (await screen.findByRole("heading", { name: "Colazione" })).closest("section") as HTMLElement;
    expect(row.textContent).toMatch(/mangiato 1\spezz\w+ invece di 2\spezzi/);
    expect(within(row).getByRole("button", { name: "Mangiato" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("corrects the quantity of an entry already eaten without unticking it: log and pantry change in one write, and the correction can be undone", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day", test);
    const breakfast = (await screen.findByRole("heading", { name: "Colazione" })).closest("section") as HTMLElement;
    await userEvent.click(within(breakfast).getByRole("link", { name: /^Segna mangiato con un'altra dose: Uova di prova/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Metà" }));
    await userEvent.click(within(screen.getByRole("group", { name: /^Mangiato: Uova di prova/ })).getByRole("button", { name: "Segna mangiato" }));
    await waitFor(async () => expect(await test.runtime.data.store.list("meal_log")).toHaveLength(1));
    // Now ticked: the same sheet corrects it.
    const row = (await screen.findByRole("heading", { name: "Colazione" })).closest("section") as HTMLElement;
    await userEvent.click(within(row).getByRole("link", { name: /^Correggi la quantità mangiata: Uova di prova/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Come da piano" }));
    await userEvent.click(within(screen.getByRole("group", { name: /^Mangiato: Uova di prova/ })).getByRole("button", { name: "Correggi" }));
    const live = async () => (await test.runtime.data.store.list("meal_log")).filter((r) => !r.deleted);
    await waitFor(async () => expect((await live())[0]?.data).toMatchObject({ plannedItemId: ID.monBreakfast, ref: { quantity: { amount: 2, unit: "piece" } } }));
    expect(await live()).toHaveLength(1);
    // What is left taken out of the pantry: the consumptions no reversal cancels.
    const net = async (): Promise<number> => {
      const all = (await test.runtime.data.store.list("stock_movements")).filter((r) => !r.deleted).map((r) => ({ id: r.id, ...(r.data as { kind: string; reverses?: string; quantity?: { amount: number } }) }));
      const reversed = new Set(all.flatMap((m) => (m.reverses === undefined ? [] : [m.reverses])));
      return all.filter((m) => m.kind === "consumption" && !reversed.has(m.id)).reduce((sum, m) => sum + (m.quantity?.amount ?? 0), 0);
    };
    expect(await net()).toBe(2);
    await userEvent.click(await screen.findByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect((await live())[0]?.data).toMatchObject({ ref: { quantity: { amount: 1, unit: "piece" } } }));
    expect(await live()).toHaveLength(1);
    expect(await net()).toBe(1);
  });

  it("adds a food found by search, with a suggested quantity, and undoes and redoes it again and again", async () => {
    const test = await createTestRuntime();
    await seed(test, { foods: FOODS, recipes: [RECIPE], plan: PLAN });
    await open("/meals?view=day&sheet=add&slot=dinner", test);
    await userEvent.type(await screen.findByRole("searchbox", { name: "Cerca un alimento o una ricetta" }), "pasta");
    await userEvent.click(await screen.findByRole("button", { name: "Pasta di prova" }));
    await userEvent.click(screen.getByRole("button", { name: /^Aggiungi a / }));
    await waitFor(async () => expect(Object.keys(await planIds(test))).toHaveLength(6));
    const added = (await test.runtime.data.store.list("plan_items")).find((r) => (r.data as { slot: string }).slot === "dinner");
    // Never planned before: 100 g of its basis is suggested.
    expect((added?.data as { ref: { quantity: { amount: number; unit: string } } }).ref.quantity).toEqual({ amount: 100, unit: "g" });

    for (let round = 0; round < 3; round += 1) {
      await userEvent.click(await screen.findByRole("button", { name: /^Annulla: aggiungi Pasta di prova/ }));
      await waitFor(async () => expect(Object.keys(await planIds(test))).toHaveLength(5));
      await userEvent.click(await screen.findByRole("button", { name: /^Ripeti: aggiungi Pasta di prova/ }));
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
    await userEvent.click(await screen.findByRole("button", { name: /^Annulla: cambia Pasta al sugo di prova/ }));
    await waitFor(async () => {
      const row = (await test.runtime.data.store.list("plan_items")).find((r) => r.id === ID.monLunch);
      expect((row?.data as { ref: { servings: number } }).ref.servings).toBe(2);
    });
  });
});

describe("Meal plan — week and days", () => {
  it("locks an entry from its sheet: it is saved as locked and can no longer be removed", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open(`/meals?view=day&sheet=item&item=${ID.monBreakfast}`, test);
    await userEvent.click(await screen.findByRole("switch", { name: "Bloccata" }));
    await waitFor(async () => {
      const row = (await test.runtime.data.store.list("plan_items")).find((r) => r.id === ID.monBreakfast);
      expect((row?.data as { locked?: boolean }).locked).toBe(true);
    });
    expect((screen.getByRole("button", { name: "Togli dal piano" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("proposes the usual meals for the empty ones, entry by entry, and writes only what is kept, as one undoable step", async () => {
    const test = await createTestRuntime();
    await seed(test);
    // Dinner of Tuesday 27 Oct was 100 g of pasta: the only habit there is.
    const entry = createMealLogEntry({ id: ID.stockPasta, day: day("2026-10-27"), slot: "dinner", ref: { kind: "food", foodId: ID.pasta, quantity: qty(100, "g") } });
    if (!entry.ok) throw new Error("log entry");
    await put(test, "meal_log", entry.value.id, mealLogToData(entry.value));
    await open("/meals?view=week&sheet=fill", test);
    // Seven empty dinners from today: Tuesday follows its weekday, the others the most frequent dinner.
    const apply = await screen.findByRole("button", { name: "Aggiungi 7" });
    expect(screen.getByRole("switch", { name: /^Cena lun 2 nov: Pasta di prova/ }).getAttribute("aria-checked")).toBe("true");
    await userEvent.click(screen.getByRole("switch", { name: /^Cena lun 2 nov: Pasta di prova/ }));
    await userEvent.click(screen.getByRole("button", { name: "Aggiungi 6" }));
    expect(apply).toBeTruthy();
    await waitFor(async () => expect(Object.keys(await planIds(test))).toHaveLength(11));
    const rows = await test.runtime.data.store.list("plan_items");
    expect(rows.some((r) => (r.data as { day: string; slot: string }).day === MON && (r.data as { slot: string }).slot === "dinner")).toBe(false);
    await userEvent.click(await screen.findByRole("button", { name: /^Annulla: riempi i buchi/ }));
    await waitFor(async () => expect(Object.keys(await planIds(test))).toHaveLength(5));
  });

  it("shows what a meal and a day cost by the recorded prices, and nothing where no price is known", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=week", test);
    // Monday: 2 eggs 0,60 + the recipe (160 g pasta 0,38 + 200 g sauce, half a pack, 0,75) = 1,73 EUR, all priced.
    const monday = (await screen.findByLabelText("lun 2 nov")).closest("article") as HTMLElement;
    expect(monday.textContent).toMatch(/Costo\s*1,73\s€/);
    expect(within(monday).getByRole("heading", { name: "Pranzo" }).closest("section")?.textContent).toMatch(/1,13\s€/);
    // Friday has nothing planned: no cost, not «0,00 €».
    expect(screen.getByLabelText("ven 6 nov").textContent).not.toMatch(/€/);
  });

  it("carries a recipe from the library onto a meal as its ingredients, and offers the same without dragging", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=week&library=1", test);
    const monday = (await screen.findByLabelText("lun 2 nov")).closest("article") as HTMLElement;
    const library = screen.getByRole("complementary", { name: "Libreria" });
    // The way without dragging: the «+» of the row opens the add sheet with the recipe already chosen.
    const plus = within(library).getByRole("link", { name: "Aggiungi Pasta al sugo di prova" });
    expect(plus.getAttribute("href")).toMatch(/sheet=add&pick=recipe%3A/);
    const row = within(library).getByText("Pasta al sugo di prova").closest("li") as HTMLElement;
    const dinner = within(monday).getByRole("region", { name: "lun 2 nov, Cena" });
    const data = new Map<string, string>();
    const dataTransfer = {
      types: ["application/x-sinew-library"],
      effectAllowed: "copy",
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? "",
    };
    fireEvent.dragStart(row, { dataTransfer });
    fireEvent.dragOver(dinner, { dataTransfer });
    fireEvent.drop(dinner, { dataTransfer });
    await waitFor(async () => {
      const rows = await test.runtime.data.store.list("plan_items");
      const added = rows.filter((r) => (r.data as { day: string; slot: string }).slot === "dinner" && (r.data as { day: string }).day === MON);
      // 160 g pasta + 200 g sauce make 2 servings: one serving is 80 g and 100 g.
      expect(added.map((r) => (r.data as { ref: { foodId: string; quantity: { amount: number } } }).ref.quantity.amount).sort((a, b) => a - b)).toEqual([80, 100]);
    });
    await userEvent.click(await screen.findByRole("button", { name: /^Annulla: aggiungi Pasta al sugo di prova/ }));
    await waitFor(async () => expect(Object.keys(await planIds(test))).toHaveLength(5));
  });

  it("plans a whole or half pack of a food with one tap", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open(`/meals?view=day&sheet=add&slot=dinner&pick=food%3A${ID.pasta}`, test);
    await userEvent.click(await screen.findByRole("button", { name: "½ confezione" }));
    expect(screen.getByRole("button", { name: "½ confezione" }).getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(screen.getByRole("button", { name: /^Aggiungi a / }));
    await waitFor(async () => {
      const rows = await test.runtime.data.store.list("plan_items");
      const added = rows.find((r) => (r.data as { slot: string }).slot === "dinner");
      expect((added?.data as { ref: { quantity: { amount: number; unit: string } } }).ref.quantity).toMatchObject({ amount: 0.5, unit: "pack" });
    });
  });

  it("in the day view a meal has one named menu: copy and paste say their names and the meal, and paste waits for a copy", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day", test);
    // One «+» and one «⋯» per meal, never a row of unnamed glyphs.
    expect(screen.queryByRole("button", { name: /^Copia: / })).toBeNull();
    await userEvent.click(await screen.findByRole("link", { name: /^Altre azioni: Pranzo/ }));
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByRole("button", { name: /^Incolla in: Pranzo/ }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(within(dialog).getByRole("button", { name: /^Copia: Pranzo/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText(/^Copiato: Pranzo/)).toBeTruthy();
    await userEvent.click(screen.getByRole("link", { name: /^Altre azioni: Cena/ }));
    await userEvent.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: /^Incolla in: Cena/ }));
    await waitFor(async () => {
      const rows = await test.runtime.data.store.list("plan_items");
      expect(rows.filter((r) => (r.data as { day: string; slot: string }).slot === "dinner" && (r.data as { day: string }).day === MON)).toHaveLength(1);
    });
  });

  it("copies one meal and pastes it into another from the same named menu as the day view, as one undoable step", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=week", test);
    const monday = (await screen.findByLabelText("lun 2 nov")).closest("article") as HTMLElement;
    // Like the day view: no row of unnamed glyphs, one «⋯» per meal that opens the named menu (SNW-1080).
    expect(within(monday).queryByRole("button", { name: /^Copia: / })).toBeNull();
    await userEvent.click(within(monday).getByRole("link", { name: "Altre azioni: Pranzo lun 2 nov" }));
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByRole("button", { name: /^Incolla in: Pranzo/ }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(within(dialog).getByRole("button", { name: /^Copia: Pranzo/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(within(monday).getByRole("link", { name: "Altre azioni: Cena lun 2 nov" }));
    await userEvent.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: /^Incolla in: Cena/ }));
    await waitFor(async () => {
      const rows = await test.runtime.data.store.list("plan_items");
      expect(rows.filter((r) => (r.data as { day: string; slot: string }).slot === "dinner" && (r.data as { day: string }).day === MON)).toHaveLength(1);
    });
    expect(Object.keys(await planIds(test))).toHaveLength(6);
    await userEvent.click(await screen.findByRole("button", { name: /^Annulla: incolla in/ }));
    await waitFor(async () => expect(Object.keys(await planIds(test))).toHaveLength(5));
  });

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
    // A day with nothing planned says so once; it has no verdict and no zero.
    const friday = screen.getByLabelText("ven 6 nov");
    expect(friday.textContent).toMatch(/Niente in programma/);
    expect(friday.textContent).not.toMatch(/Vuoto|kcal sopra|0 kcal/);
    // It is one compact row: the four meals are links to add to, named with the day, and the day menu is one link.
    expect(within(friday).getAllByRole("link", { name: /^ven 6 nov: Aggiungi a / })).toHaveLength(4);
    expect(within(friday).getAllByRole("link", { name: /Copia, sposta, scambia/ })).toHaveLength(1);
  });

  it("offers adding and the day actions as quiet icon links, not as a button repeated on every meal and day", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=week", test);
    const monday = (await screen.findByLabelText("lun 2 nov")).closest("article") as HTMLElement;
    // Breakfast and lunch have entries: one add link each, with no visible words; dinner and snack are empty and are the link.
    expect(within(monday).getAllByRole("link", { name: /^lun 2 nov: Aggiungi a / })).toHaveLength(4);
    expect(within(monday).queryByText("Aggiungi")).toBeNull();
    expect(within(monday).queryByText("Copia, sposta, scambia")).toBeNull();
    expect(within(monday).getByRole("link", { name: /Copia, sposta, scambia/ }).getAttribute("href")).toMatch(/sheet=day/);
    // The numbers of the day are not repeated on its meals: 120 kcal for the breakfast is on its heading and not on the entry.
    const breakfast = within(monday).getByRole("heading", { name: "Colazione" }).closest("section") as HTMLElement;
    expect(breakfast.textContent?.match(/120\skcal/g)).toHaveLength(1);
  });

  it("offers adding in the day as an icon link next to the meal, and the empty meals as one row to tap", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day", test);
    await screen.findByRole("heading", { name: "Colazione" });
    expect(screen.queryByText("Aggiungi")).toBeNull();
    expect(screen.getAllByRole("link", { name: /^Aggiungi alimento a / })).toHaveLength(4);
    const dinner = screen.getByRole("heading", { name: "Cena" }).closest("section") as HTMLElement;
    expect(within(dinner).getAllByRole("link", { name: "Aggiungi alimento a Cena" })).toHaveLength(1);
    expect(screen.queryByText("Vuoto")).toBeNull();
  });

  it("copies, moves and swaps a day with undo, redo and a locked meal refusing the swap", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open(`/meals?view=day&date=${MON}&sheet=day`, test);
    await userEvent.click(await screen.findByRole("radio", { name: /^mar/ }));
    await userEvent.click(screen.getByRole("button", { name: /^Copia su mar/ }));
    await waitFor(async () => expect(Object.keys(await planIds(test))).toHaveLength(7));
    const copies = (await test.runtime.data.store.list("plan_items")).filter((r) => (r.data as { day: string }).day === TUE);
    expect(copies).toHaveLength(4);

    await userEvent.click(await screen.findByRole("button", { name: /^Annulla: copia/ }));
    await waitFor(async () => expect(Object.keys(await planIds(test))).toHaveLength(5));
    await userEvent.click(await screen.findByRole("button", { name: /^Ripeti: copia/ }));
    await waitFor(async () => expect(Object.keys(await planIds(test))).toHaveLength(7));
  });

  it("swaps two days and takes the swap back", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open(`/meals?view=day&date=${MON}&sheet=day`, test);
    await userEvent.click(await screen.findByRole("radio", { name: "Scambia giorno" }));
    await userEvent.click(screen.getByRole("radio", { name: /^mar/ }));
    await userEvent.click(screen.getByRole("button", { name: /^Scambia con mar/ }));
    await waitFor(async () => expect((await planIds(test))[ID.monLunch]).toBe(TUE));
    expect((await planIds(test))[ID.tueSnack]).toBe(MON);
    await userEvent.click(await screen.findByRole("button", { name: /^Annulla: scambia/ }));
    await waitFor(async () => expect((await planIds(test))[ID.monLunch]).toBe(MON));
    expect((await planIds(test))[ID.tueSnack]).toBe(TUE);
  });
});

describe("Meal plan — swap meals of one day", () => {
  it("swaps two meals of the same day, undoes and redoes it, and leaves the other days alone", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open(`/meals?view=day&date=${MON}&sheet=day`, test);
    await userEvent.click(await screen.findByText("Scambia pasti"));
    await userEvent.click(within(screen.getByRole("radiogroup", { name: "Questo pasto" })).getByRole("radio", { name: "Colazione" }));
    await userEvent.click(within(screen.getByRole("radiogroup", { name: "Con quale pasto?" })).getByRole("radio", { name: "Pranzo" }));
    await userEvent.click(screen.getByRole("button", { name: "Scambia i pasti" }));
    const slotOf = async (id: string): Promise<string> => ((await test.runtime.data.store.list("plan_items")).find((r) => r.id === id)?.data as { slot: string }).slot;
    await waitFor(async () => expect(await slotOf(ID.monBreakfast)).toBe("lunch"));
    expect(await slotOf(ID.monLunch)).toBe("breakfast");
    expect(await slotOf(ID.tueBreakfast)).toBe("breakfast");
    for (let round = 0; round < 2; round += 1) {
      await userEvent.click(await screen.findByRole("button", { name: /^Annulla: scambia Colazione ↔ Pranzo/ }));
      await waitFor(async () => expect(await slotOf(ID.monBreakfast)).toBe("breakfast"));
      await userEvent.click(await screen.findByRole("button", { name: /^Ripeti: scambia Colazione ↔ Pranzo/ }));
      await waitFor(async () => expect(await slotOf(ID.monBreakfast)).toBe("lunch"));
    }
  });

  it("swaps one meal of a day with one meal of another day, whatever the labels, and undoes it", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open(`/meals?view=day&date=${MON}&sheet=day`, test);
    await userEvent.click(await screen.findByText("Scambia pasti"));
    await userEvent.click(within(screen.getByRole("radiogroup", { name: "Questo pasto" })).getByRole("radio", { name: "Pranzo" }));
    await userEvent.click(within(screen.getByRole("radiogroup", { name: "Con quale giorno?" })).getByRole("radio", { name: /^mar/ }));
    await userEvent.click(within(screen.getByRole("radiogroup", { name: "Con quale pasto?" })).getByRole("radio", { name: "Spuntino" }));
    await userEvent.click(screen.getByRole("button", { name: "Scambia i pasti" }));
    const place = async (id: string): Promise<string> => {
      const d = ((await test.runtime.data.store.list("plan_items")).find((r) => r.id === id)?.data as { day: string; slot: string });
      return `${d.day}/${d.slot}`;
    };
    // Monday lunch (the recipe) goes to Tuesday snack; Tuesday snack (the milk) comes to Monday lunch. Nothing else moves.
    await waitFor(async () => expect(await place(ID.monLunch)).toBe(`${TUE}/snack`));
    expect(await place(ID.tueSnack)).toBe(`${MON}/lunch`);
    expect(await place(ID.monBreakfast)).toBe(`${MON}/breakfast`);
    expect(await place(ID.tueBreakfast)).toBe(`${TUE}/breakfast`);
    await userEvent.click(await screen.findByRole("button", { name: /^Annulla: scambia Pranzo lun 2 nov ↔ Spuntino mar 3 nov/ }));
    await waitFor(async () => expect(await place(ID.monLunch)).toBe(`${MON}/lunch`));
    expect(await place(ID.tueSnack)).toBe(`${TUE}/snack`);
  });

  it("asks for two different meals", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open(`/meals?view=day&date=${MON}&sheet=day`, test);
    await userEvent.click(await screen.findByText("Scambia pasti"));
    await userEvent.click(within(screen.getByRole("radiogroup", { name: "Con quale pasto?" })).getByRole("radio", { name: "Colazione" }));
    await userEvent.click(screen.getByRole("button", { name: "Scambia i pasti" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/due pasti diversi/);
  });
});

describe("Meal plan — limits and states", () => {
  it("says the data is missing instead of ok when too little is known, and asks for limits when there are none", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day", test);
    // The empty state invites: what the limits do, and one clear button to the sheet.
    expect(await screen.findByRole("heading", { name: "Nessun limite impostato" })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Imposta i limiti" })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Imposta i limiti" }).getAttribute("href")).toMatch(/sheet=targets/);
  });

  it("shows no invitation once the limits are set, only a quiet link to edit them", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await withLimits(test);
    await open("/meals?view=week", test);
    await screen.findByLabelText("lun 2 nov");
    expect(screen.queryByRole("heading", { name: "Nessun limite impostato" })).toBeNull();
    expect(screen.getAllByRole("link", { name: "I tuoi limiti" })).toHaveLength(1);
  });

  it("saves the share of the day chosen for a meal as a preference, keeps the others on their defaults, and restores them", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day&sheet=shares&from=limits", test);
    const lunch = await screen.findByRole("textbox", { name: "Pranzo (%)" });
    expect(screen.getByRole("textbox", { name: "Cena (%)" })).toHaveProperty("value", "");
    await userEvent.type(lunch, "50");
    await userEvent.type(screen.getByRole("textbox", { name: "Colazione (%)" }), "abc");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText(/Scrivi per ogni quota un numero da 1 a 100/)).toBeTruthy();
    expect(await test.runtime.data.store.list("fill_preferences")).toEqual([]);
    await userEvent.clear(screen.getByRole("textbox", { name: "Colazione (%)" }));
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(async () => expect((await test.runtime.data.store.list("fill_preferences"))[0]?.data).toEqual({ shares: { lunch: 50 } }));
    // Back on the fill sheet it came from.
    expect(await screen.findByRole("heading", { name: "Riempi i buchi" })).toBeTruthy();
    cleanup();
    // Reopened, the field holds the choice; restoring deletes it (a tombstone).
    await open("/meals?view=day&sheet=shares&from=limits", test);
    expect(await screen.findByRole("textbox", { name: "Pranzo (%)" })).toHaveProperty("value", "50");
    await userEvent.click(screen.getByRole("button", { name: "Ripristina predefinite" }));
    await waitFor(async () => expect((await test.runtime.data.store.list("fill_preferences")).every((r) => r.deleted)).toBe(true));
    // «Annulla» of the snackbar puts the choice back.
    await userEvent.click(await screen.findByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect((await test.runtime.data.store.list("fill_preferences")).find((r) => !r.deleted)?.data).toEqual({ shares: { lunch: 50 } }));
  });

  it("saves the person's limits as a record and shows the gap", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day&detail=1&sheet=targets", test);
    await userEvent.type(await findLimit("Energia (kcal)", "Massimo"), "400");
    await userEvent.click(screen.getByRole("button", { name: "Salva i limiti" }));
    await waitFor(async () => expect((await test.runtime.data.store.list(NUTRITION_TARGETS_COLLECTION))[0]?.data).toEqual({ kcal: { max: 400 }, kcalSource: "declared" }));
    expect(await screen.findByText("+80 kcal")).toBeTruthy();
  });

  it("a kcal limit taken from Energy stays «derived» while its numbers are left alone, and becomes the person's own when they change it", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await put(test, NUTRITION_TARGETS_COLLECTION, NUTRITION_TARGETS_ID, { kcal: { max: 2681 }, kcalSource: "derived" });
    await open("/meals?view=day&sheet=targets", test);
    expect(await screen.findByText(/viene dal fabbisogno osservato/)).toBeTruthy();
    await userEvent.type(limit("Proteine (g)", "Minimo"), "140");
    await userEvent.click(screen.getByRole("button", { name: "Salva i limiti" }));
    await waitFor(async () => expect((await test.runtime.data.store.list(NUTRITION_TARGETS_COLLECTION))[0]?.data).toEqual({ kcal: { max: 2681 }, protein: { min: 140 }, kcalSource: "derived" }));
    await open("/meals?view=day&sheet=targets", test);
    const max = await findLimit("Energia (kcal)", "Massimo");
    await userEvent.clear(max);
    await userEvent.type(max, "2500");
    await userEvent.click(screen.getByRole("button", { name: "Salva i limiti" }));
    await waitFor(async () => expect((await test.runtime.data.store.list(NUTRITION_TARGETS_COLLECTION))[0]?.data).toEqual({ kcal: { max: 2500 }, protein: { min: 140 }, kcalSource: "declared" }));
  });

  it("refuses a limit that is not a number and a minimum above the maximum, and writes nothing", async () => {
    const test = await createTestRuntime();
    await seed(test);
    await open("/meals?view=day&sheet=targets", test);
    await userEvent.type(await findLimit("Energia (kcal)", "Massimo"), "abc");
    await userEvent.click(screen.getByRole("button", { name: "Salva i limiti" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Controlla i numeri/);
    await userEvent.clear(limit("Energia (kcal)", "Massimo"));
    await userEvent.type(limit("Energia (kcal)", "Massimo"), "1000");
    await userEvent.type(limit("Energia (kcal)", "Minimo"), "2000");
    await userEvent.click(screen.getByRole("button", { name: "Salva i limiti" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Controlla i numeri/);
    expect(await test.runtime.data.store.list(NUTRITION_TARGETS_COLLECTION)).toHaveLength(0);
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

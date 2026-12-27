import { foodFromData, foodToData, putRecord } from "@sinew/data";
import { isIsoDate, type CarbsOfRecord, type Food, type FoodInput } from "@sinew/domain";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestRuntime, type TestRuntime } from "../../../test-support/runtime";
import { fakeOff, food, networkDown, offProduct, openAt, seedFood, seedFoodAt } from "../test-support";
import { fakeReference } from "./test-support";

// The day «today» is for these tests: after the last day with fibre counted in carbohydrates (24/12/2026), whatever the real day is.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2027, 0, 5, 12, 0, 0));
});
afterEach(() => vi.useRealTimers());

/* Invented foods with the values of two real reference records (lentils, chickpeas); the database is a fake. */

const RECORDS: ReadonlyMap<string, CarbsOfRecord> = new Map([
  ["172420", { total: 63.4, fibre: 10.7 }],
  ["173756", { total: 62.95, fibre: 12.2 }],
  ["999001", { total: 20, fibre: null }],
]);

function usda(name: string, id: string, carbs: number, over: Partial<FoodInput> = {}): Food {
  const day = "2026-11-05";
  if (!isIsoDate(day)) throw new Error("bad test date");
  return food({ name, source: "reference", per100: { kcal: 352, protein: 24.6, carbs, fat: 1.1, fibre: 10.7 }, reference: { provider: "usda-fdc", id, name: `${name}, raw`, dataType: "SR Legacy", accessedAt: day }, ...over });
}

async function read(test: TestRuntime, id: string): Promise<Food> {
  const made = foodFromData((await test.store.get({ collection: "foods", id }))?.data);
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

const withRecords = () => Object.assign(fakeReference(), { records: RECORDS });

describe("carbohydrates of foods saved from USDA before the correction", () => {
  const lentils = usda("Lenticchie", "172420", 63.4);
  const chickpeas = usda("Ceci", "173756", 62.95);
  const edited = usda("Fagioli", "172420", 58);
  const noFibre = usda("Salsa", "999001", 20);
  const gone = usda("Vecchia scheda", "999002", 30);

  async function seeded(...foods: readonly Food[]): Promise<TestRuntime> {
    const test = await createTestRuntime();
    for (const one of foods) await seedFood(test, one);
    return test;
  }

  it("the list of foods proposes the check and nothing is read or written until it is opened", async () => {
    const test = await seeded(lentils, chickpeas, food({ name: "Pane" }));
    const reference = withRecords();
    const { router } = await openAt("/foods", test, { reference });
    await userEvent.setup().click(await screen.findByRole("link", { name: "Controlla i carboidrati di 2 alimenti da controllare" }));
    expect(router.state.location.pathname).toBe("/foods/usda");
    await screen.findByText("52,7 g");
    expect(reference.rereads).toEqual([["172420", "173756"]]);
    expect(await read(test, lentils.id)).toEqual(lentils);
  });

  it("without such foods there is no proposal, and the page has nothing to ask", async () => {
    const reference = withRecords();
    await openAt("/foods", await seeded(food({ name: "Pane" })), { reference });
    await screen.findByRole("link", { name: "Pane" });
    expect(screen.queryByRole("link", { name: /carboidrati/ })).toBeNull();
    cleanup();
    await openAt("/foods/usda", await seeded(food({ name: "Pane" })), { reference });
    expect(await screen.findByText("Niente da controllare")).toBeTruthy();
    expect(reference.rereads).toEqual([]);
  });

  it("shows before and after, writes only the chosen foods, says why the others stay, and undo gives back the exact records", async () => {
    const test = await seeded(lentils, chickpeas, edited, noFibre, gone);
    const user = userEvent.setup();
    const { router } = await openAt("/foods/usda", test, { reference: withRecords() });
    // By hand: 63.4 − 10.7 = 52.7; 62.95 − 12.2 = 50.75.
    const row = await screen.findByRole("checkbox", { name: /Ceci/ });
    expect(row.closest("label")?.textContent).toContain("62,95 g→50,75 g");
    expect(screen.getByRole("checkbox", { name: /Lenticchie/ }).closest("label")?.textContent).toContain("63,4 g→52,7 g");
    expect(screen.getByText(/Le kcal non cambiano/)).toBeTruthy();
    const kept = screen.getByText("3 alimenti restano come sono").closest("details");
    expect(kept?.textContent).toContain("Fagioli: valore diverso dalla scheda");
    expect(kept?.textContent).toContain("Salsa: la scheda non dà la fibra");
    expect(kept?.textContent).toContain("Vecchia scheda: la scheda non c'è più");

    await user.click(row);
    await user.click(screen.getByRole("button", { name: "Aggiorna" }));
    expect(await screen.findByText("Carboidrati aggiornati in 1 alimento")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/foods");
    const after = await read(test, lentils.id);
    expect(after.per100).toEqual({ ...lentils.per100, carbs: 52.7 });
    expect(after.reference?.accessedAt).not.toBe("2026-11-05");
    expect(await read(test, chickpeas.id)).toEqual(chickpeas);
    expect((await read(test, edited.id)).per100).toEqual(edited.per100);
    expect(await read(test, gone.id)).toEqual(gone);
    // What was not chosen and what could not be read is still proposed.
    expect(await screen.findByRole("link", { name: "Controlla i carboidrati di 2 alimenti da controllare" })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await read(test, lentils.id)).toEqual(lentils));
    expect(await read(test, edited.id)).toEqual(edited);
  });

  it("undo does not overwrite what was changed after the update", async () => {
    const test = await seeded(lentils);
    const user = userEvent.setup();
    await openAt("/foods/usda", test, { reference: withRecords() });
    await user.click(await screen.findByRole("button", { name: "Aggiorna" }));
    const undo = await screen.findByRole("button", { name: "Annulla" });
    const now = await read(test, lentils.id);
    await putRecord(test.runtime.data.ctx, { collection: "foods", id: lentils.id }, foodToData({ ...now, per100: { ...now.per100, carbs: 51 } }));
    await user.click(undo);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Annulla" })).toBeNull());
    expect((await read(test, lentils.id)).per100.carbs).toBe(51);
  });

  it("with nothing to change, one tap stops proposing the foods that were read", async () => {
    const test = await seeded(edited);
    await openAt("/foods/usda", test, { reference: withRecords() });
    await userEvent.setup().click(await screen.findByRole("button", { name: "Ho visto" }));
    expect(await screen.findByText("Schede segnate come rilette")).toBeTruthy();
    expect((await read(test, edited.id)).per100).toEqual(edited.per100);
    await screen.findByRole("link", { name: "Fagioli" });
    expect(screen.queryByRole("link", { name: /Controlla i carboidrati/ })).toBeNull();
  });

  it("a failure is said, writes nothing and can be tried again", async () => {
    const test = await seeded(lentils);
    const reference = Object.assign(fakeReference(), { records: { kind: "rate-limited", demoKey: true } as const });
    await openAt("/foods/usda", test, { reference });
    expect(await screen.findByText(/Il limite della chiave condivisa di prova/)).toBeTruthy();
    expect(await read(test, lentils.id)).toEqual(lentils);
    Object.assign(reference, { records: RECORDS });
    await userEvent.setup().click(screen.getByRole("button", { name: "Riprova" }));
    expect(await screen.findByText("52,7 g")).toBeTruthy();
  });
});

describe("carbohydrates of foods saved from Open Food Facts before the correction (SNW-6204)", () => {
  const old = Date.UTC(2026, 10, 5);
  const cereal = food({ name: "Cereali USA", source: "open-food-facts", barcode: "8001234567897", per100: { kcal: 370, protein: 8, carbs: 75, fat: 3, fibre: 9 } });
  const typed = food({ name: "Cereali miei", source: "open-food-facts", barcode: "8001234567910", per100: { kcal: 370, protein: 8, carbs: 70, fat: 3, fibre: 9 } });
  const fresh = (carbsTotal: number | null = 75) => ({ energyKcal: 370, energyKj: null, protein: 8, carbs: 75, carbsTotal, fat: 3, fibre: 9, sugars: 10, saturated: 0.5, salt: 0.5, sodium: null });

  function off() {
    const fake = fakeOff();
    fake.state.products.set("8001234567897", offProduct({ code: "8001234567897", nutrients: fresh() }));
    fake.state.products.set("8001234567910", offProduct({ code: "8001234567910", nutrients: fresh() }));
    return fake;
  }

  async function seeded(...foods: readonly Food[]): Promise<TestRuntime> {
    const test = await createTestRuntime();
    for (const one of foods) await seedFoodAt(test, one, old);
    return test;
  }

  it("proposes it, reads each product once, shows before and after and writes only on confirm; undo gives it back", async () => {
    const test = await seeded(cereal, typed);
    const fake = off();
    const user = userEvent.setup();
    const { router } = await openAt("/foods", test, { off: fake });
    await user.click(await screen.findByRole("link", { name: "Controlla i carboidrati di 2 alimenti da controllare" }));
    expect(router.state.location.pathname).toBe("/foods/usda");
    // By hand: 75 − 9 = 66.
    expect((await screen.findByRole("checkbox", { name: /Cereali USA/ })).closest("label")?.textContent).toContain("75 g→66 g");
    expect(fake.calls.filter((c) => c.startsWith("product:"))).toHaveLength(2);
    expect((await read(test, cereal.id)).per100.carbs).toBe(75);
    await user.click(screen.getByRole("button", { name: "Aggiorna" }));
    expect(await screen.findByText("Carboidrati aggiornati in 1 alimento")).toBeTruthy();
    const after = await read(test, cereal.id);
    expect(after.per100).toEqual({ ...cereal.per100, carbs: 66 });
    expect(after.reference).toBeNull();
    expect((await read(test, typed.id)).per100.carbs).toBe(70);
    // Written once, it is no longer proposed; the typed value was seen too.
    expect(screen.queryByRole("link", { name: /Controlla i carboidrati/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect((await read(test, cereal.id)).per100.carbs).toBe(75));
  });

  it("a food saved after the correction, or a product with no total, is not a reason to ask", async () => {
    const test = await createTestRuntime();
    await seedFood(test, cereal);
    const fake = off();
    await openAt("/foods", test, { off: fake });
    await screen.findByRole("link", { name: "Cereali USA" });
    expect(screen.queryByRole("link", { name: /Controlla i carboidrati/ })).toBeNull();
    cleanup();
    const test2 = await seeded(cereal);
    fake.state.products.set(cereal.barcode ?? "", offProduct({ nutrients: fresh(null) }));
    await openAt("/foods/usda", test2, { off: fake });
    expect(await screen.findByText(/Cereali USA: già senza fibra/)).toBeTruthy();
    expect((await read(test2, cereal.id)).per100.carbs).toBe(75);
  });

  it("reads at most 25 products in one pass, says how far it is, and says how many wait for the next one (SNW-6701)", async () => {
    const ean = (n: number): string => {
      const base = `800123${String(n).padStart(6, "0")}`;
      const sum = [...base].reduce((acc, digit, i) => acc + Number(digit) * (i % 2 === 0 ? 1 : 3), 0);
      return `${base}${String((10 - (sum % 10)) % 10)}`;
    };
    const many = Array.from({ length: 30 }, (_, i) => food({ name: `Cereali ${String(100 + i)}`, source: "open-food-facts", barcode: ean(i), per100: { kcal: 370, protein: 8, carbs: 75, fat: 3, fibre: 9 } }));
    const test = await seeded(...many);
    const fake = fakeOff();
    for (const one of many) fake.state.products.set(one.barcode ?? "", offProduct({ code: one.barcode ?? "", nutrients: fresh() }));
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slow = {
      ...fake,
      async product(code: string, locale: "it" | "en") {
        if (fake.calls.length === 3) await gate;
        return fake.product(code, locale);
      },
    };
    await openAt("/foods/usda", test, { off: slow });
    expect(await screen.findByText("Rileggo i prodotti: 3 di 25")).toBeTruthy();
    release();
    expect(await screen.findByText(/Altri 5 alimenti restano da controllare/)).toBeTruthy();
    expect(fake.calls.filter((c) => c.startsWith("product:"))).toHaveLength(25);
    expect(screen.getAllByRole("checkbox").length).toBe(25);
  });

  it("a product Open Food Facts no longer has is said, and a failure writes nothing and can be tried again", async () => {
    const test = await seeded(cereal);
    const fake = off();
    fake.state.products.delete("8001234567897");
    await openAt("/foods/usda", test, { off: fake });
    expect(await screen.findByText(/Open Food Facts non ha più il prodotto/)).toBeTruthy();
    cleanup();
    const fake2 = off();
    fake2.state.error = networkDown();
    await openAt("/foods/usda", test, { off: fake2 });
    expect(await screen.findByText("Non ho potuto rileggere le schede")).toBeTruthy();
    expect((await read(test, cereal.id)).per100.carbs).toBe(75);
    fake2.state.error = null;
    await userEvent.setup().click(screen.getByRole("button", { name: "Riprova" }));
    expect((await screen.findByRole("checkbox", { name: /Cereali USA/ })).closest("label")?.textContent).toContain("75 g→66 g");
  });
});

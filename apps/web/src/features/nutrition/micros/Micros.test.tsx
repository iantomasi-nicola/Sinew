import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FOODS, ID, NOON, open, put, RECIPE, seed, uuid } from "../../../test-support/kitchen";
import { createTestRuntime, type TestRuntime } from "../../../test-support/runtime";

/*
  Worked by hand, today Monday 2/11/2026. Every food has 100 kcal per 100.
    2/11  milk 500 ml (500 kcal)          calcium 120 mg/100 ml, vitamin D 0
    1/11  milk 500 ml, eggs 100 g         eggs: vitamin D 2 µg/100 g, calcium unknown
    calcium: 1200 mg / 2 days = 600 mg a day; coverage 1000/1100 = 91 %  -> below 950
    vitamin D: 2 µg / 2 = 1 µg; coverage 100 %                            -> below 15 (exact, not «at least»)
    iron: nobody has it                                                    -> not enough data
*/
let test: TestRuntime;
const user = userEvent.setup({ advanceTimers: () => undefined });
const body = (): string => (document.body.textContent ?? "").replace(/\u00a0/g, " ");
const meal = (n: number, day: string, foodId: string, amount: number, unit: string) => put(test, "meal_log", uuid(n), { id: uuid(n), day, slot: "lunch", ref: { kind: "food", foodId, quantity: { amount, unit } }, provenance: "logged" } as never);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOON });
  test = await createTestRuntime();
  await seed(test, { foods: FOODS, recipes: [RECIPE] });
  await meal(300, "2026-11-02", ID.milk, 500, "ml");
  await meal(301, "2026-11-01", ID.milk, 500, "ml");
  await meal(302, "2026-11-01", ID.eggs, 100, "g");
  await put(test, "food_micros", uuid(310), { foodId: ID.milk, per100: { calcium: { value: 120, source: "label" }, vitaminD: { value: 0, source: "reference" } } });
  await put(test, "food_micros", uuid(311), { foodId: ID.eggs, per100: { vitaminD: { value: 2, source: "reference" } } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const profile = (birthDate: string) => put(test, "profile", "5e1f0000-0000-4000-8000-000000000001", { sex: "male", birthDate, heightCm: 178 });
const group = (name: string) => within(screen.getByRole("list", { name })).getAllByRole("listitem").map((li) => (li.textContent ?? "").replace(/\u00a0/g, " "));

describe("Vitamins and minerals", () => {
  it("averages the logged days and judges only what has enough data", async () => {
    await profile("1990-05-01");
    await open("/meals/micros", test);
    await screen.findByRole("list", { name: "Sotto il riferimento" });
    expect(group("Sotto il riferimento")).toEqual(["Calcioalmeno 600 mgsu 950 mg", "Vitamina D1 µgsu 15 µg"]);
    expect(group("Dati insufficienti")).toHaveLength(16);
    expect(group("Dati insufficienti")[0]).toBe("Ferron.d.su 11 mg");
    // The food with the most energy first.
    expect(group("Alimenti da completare")[0]).toContain("Latte di prova2 valori su 18");
  });

  it("the sheet of a nutrient names the kind, the source and the foods", async () => {
    await profile("1990-05-01");
    await open("/meals/micros?sheet=calcium", test);
    const sheet = await screen.findByRole("dialog");
    expect(sheet.textContent?.replace(/\u00a0/g, " ")).toMatch(/assunzione raccomandata.*950 mg.*Livello massimo tollerabile.*2\.?500 mg/);
    expect(within(sheet).getByText("Latte di prova")).toBeTruthy();
    expect(within(sheet).getByRole("link", { name: "Fonte: EFSA" }).getAttribute("href")).toBe("https://doi.org/10.2903/j.efsa.2015.4101");
  });

  it("without a profile, or under 18, it shows the intake and no comparison", async () => {
    await open("/meals/micros", test);
    expect(await screen.findByText(/servono sesso e data di nascita/)).toBeTruthy();
    expect(group("Assunzione")).toHaveLength(18);
    await profile("2010-05-01");
    expect(await screen.findByText(/solo per adulti/)).toBeTruthy();
    expect(body()).not.toContain("su 950 mg");
  });

  it("a food: types a value, keeps the source of the others, empties one, refuses a wrong one", async () => {
    await open(`/meals/micros/${ID.milk}`, test);
    const iron = await screen.findByLabelText("Ferro (mg)");
    await user.type(iron, "-1");
    await user.click(screen.getByRole("button", { name: "Salva" }));
    expect(await screen.findByText("Scrivi un numero da zero in su.")).toBeTruthy();
    await user.clear(iron);
    await user.type(iron, "0,5");
    await user.clear(screen.getByLabelText("Calcio (mg)"));
    await user.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByRole("heading", { level: 1, name: "Vitamine e minerali" });
    const rows = (await test.runtime.data.store.list("food_micros")).filter((r) => (r.data as { foodId: string }).foodId === ID.milk && r.id !== uuid(310));
    expect(rows.map((r) => r.data)).toEqual([{ foodId: ID.milk, per100: { iron: { value: 0.5, source: "label" }, vitaminD: { value: 0, source: "reference" } } }]);
  });

  it("reads Open Food Facts into the empty fields only, and saves nothing by itself", async () => {
    const eggs = (await test.runtime.data.store.list("foods")).find((r) => r.id === ID.eggs);
    await put(test, "foods", ID.eggs, { ...(eggs?.data as object), barcode: "8076800195057" } as never);
    await put(test, "food_micros", uuid(311), { foodId: ID.eggs, per100: { calcium: { value: 50, source: "label" } } });
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ product: { nutriments: { calcium_100g: 0.1, iron_100g: 0.002 } } })));
    await open(`/meals/micros/${ID.eggs}`, test);
    await user.click(await screen.findByRole("button", { name: "Leggi da Open Food Facts" }));
    await screen.findByText("Valori inseriti: 1. Controlla e salva.");
    expect(screen.getByLabelText<HTMLInputElement>("Ferro (mg)").value).toBe("2");
    expect(screen.getByLabelText<HTMLInputElement>("Calcio (mg)").value).toBe("50");
    await waitFor(async () => expect(JSON.stringify(await test.runtime.data.store.list("food_micros"))).not.toContain("iron"));
  });

  /*
    Worked by hand: record «Milk, whole» has calcium 113 mg per 100 g and a portion of 244 g per cup (236.5882 ml):
    density 244 / 236.5882365 = 1.0313 g/ml  ->  calcium per 100 ml = 113 x 1.031 = 116.5 mg (rounded to three decimals: 116.537).
  */
  const usdaStub = (portions: readonly object[]) => async (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input);
    if (url.includes("/foods/search")) {
      return new Response(JSON.stringify({ foods: [{ fdcId: 171265, description: "Milk, whole", dataType: "SR Legacy", foodNutrients: [{ nutrientNumber: "208", unitName: "KCAL", value: 61 }, { nutrientNumber: "301", unitName: "MG", value: 113 }] }] }));
    }
    return new Response(JSON.stringify({ foodPortions: portions }));
  };

  it("a food in ml: USDA values per 100 g are converted with the density of the same record", async () => {
    vi.stubGlobal("fetch", usdaStub([{ amount: 1, modifier: "cup", gramWeight: 244 }, { amount: 1, modifier: "fl oz", gramWeight: 30.5 }]));
    await open(`/meals/micros/${ID.milk}`, test);
    await user.type(await screen.findByLabelText(/Cerca nelle tabelle USDA/), "milk whole");
    await user.click(screen.getByRole("button", { name: "Cerca" }));
    await user.click(await screen.findByRole("button", { name: "Usa i valori di Milk, whole" }));
    await screen.findByText(/convertiti per 100 ml con densità 1,031 g\/ml/);
    // The value the person typed from the label (120) stays; only empty fields are filled.
    expect(screen.getByLabelText<HTMLInputElement>("Calcio (mg)").value).toBe("120");
  });

  it("a food in ml: without a reliable density nothing is filled and the reason is said", async () => {
    vi.stubGlobal("fetch", usdaStub([{ amount: 1, modifier: "slice", gramWeight: 30 }]));
    await open(`/meals/micros/${ID.milk}`, test);
    await user.type(await screen.findByLabelText(/Cerca nelle tabelle USDA/), "milk");
    await user.click(screen.getByRole("button", { name: "Cerca" }));
    await user.click(await screen.findByRole("button", { name: "Usa i valori di Milk, whole" }));
    await screen.findByText(/non dà una densità affidabile/);
    expect(screen.getByLabelText<HTMLInputElement>("Calcio (mg)").value).toBe("120");
    expect(screen.getByLabelText<HTMLInputElement>("Ferro (mg)").value).toBe("");
  });
});

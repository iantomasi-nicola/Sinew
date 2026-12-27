import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createTestRuntime } from "../../../test-support/runtime";
import { fakeAi, openCapture, type FakeAi } from "../capture/test-support";
import { fakeOff, offProduct } from "../test-support";
import { fakeReference, GREEK_YOGURT, GREEK_YOGURT_CHOBANI, type FakeReference } from "../reference/test-support";

/*
  The two ways of «Fill in with AI» in the real route table, with the AI and the reference database invented. «Generate from
  USDA»: the AI finds the record, the numbers are the record's. «Generate with Gemini AI»: two models, compared, checked.
  Expected values are written by hand.
*/

const QUERIES = '{"queries":["yogurt, Greek, plain, nonfat"]}';
const field = (label: string): HTMLInputElement => screen.getByLabelText(label, { exact: true }) as HTMLInputElement;
const checkbox = (name: RegExp): HTMLInputElement => screen.getByRole("checkbox", { name }) as HTMLInputElement;

async function openSheet(options: { ai?: FakeAi; reference?: FakeReference; name?: string; ml?: boolean; off?: ReturnType<typeof fakeOff> } = {}) {
  const test = await createTestRuntime();
  const ai = options.ai ?? fakeAi();
  const reference = options.reference ?? fakeReference([GREEK_YOGURT, GREEK_YOGURT_CHOBANI]);
  const opened = await openCapture("/foods/new", test, { ai, reference, ...(options.off === undefined ? {} : { off: options.off }) });
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("Nome", { exact: true }), options.name ?? "Yogurt greco 0%");
  if (options.ml === true) await user.click(screen.getByRole("radio", { name: "100 ml" }));
  await user.click(screen.getByRole("button", { name: "Compila con AI" }));
  await screen.findByRole("dialog", { name: "Compila con AI" });
  return { ...opened, ai, reference, user };
}

describe("Generate from USDA", () => {
  it("shows the record as the source, takes every number from it, and the AI sent none", async () => {
    const ai = fakeAi();
    ai.script = [QUERIES, '{"fdcId":330137,"reason":"yogurt greco bianco senza grassi"}'];
    const { user, reference } = await openSheet({ ai });
    await user.click(screen.getByRole("button", { name: "Genera da USDA (dati di laboratorio)" }));
    await screen.findByText(/Scheda cercata e scelta da gemini-test-001 in /);

    expect(reference.searches).toEqual(["yogurt, Greek, plain, nonfat"]);
    // The question to choose carries the names of the records and no nutrient value.
    const choose = ai.requests[1]?.text ?? "";
    expect(choose).toContain("Yogurt, Greek, plain, nonfat");
    expect(choose).not.toContain("10.3");

    // Seven rows: energy, protein, carbohydrate, fat, sugars, saturated fat, salt (fibre is not in the record: it stays empty). Each is marked as from a reference source.
    expect(screen.getAllByRole("checkbox")).toHaveLength(7);
    expect(screen.getAllByText("da fonte di riferimento")).toHaveLength(7);
    expect(screen.queryByText("stimato dall'AI")).toBeNull();
    expect(screen.getByText(/USDA FoodData Central · analisi di laboratorio · «Yogurt, Greek, plain, nonfat» · fdcId 330137/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Apri la scheda su FoodData Central" }).getAttribute("href")).toContain("/330137/");
    expect(screen.getByText(/valori generici per 100 g di questo tipo di alimento/i)).toBeTruthy();
    expect(screen.getByText(/Scheda scelta dall'AI: yogurt greco bianco senza grassi/)).toBeTruthy();
    // Sodium 36 mg x 2.5 / 1000 = 0.09 g of salt: said so.
    expect(screen.getByText(/Il sale è calcolato dal sodio/)).toBeTruthy();
    expect(within(checkbox(/Sale/).closest("li") as HTMLElement).getByText("0,09 g")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Applica" }));
    await screen.findByText(/Applicate 7 modifiche/);
    expect(field("Energia (kcal)").value).toBe("61");
    expect(field("Proteine (g)").value).toBe("10.3");
    expect(field("Carboidrati (g)").value).toBe("3.64");
    expect(field("Grassi (g)").value).toBe("0.37");
    expect(field("Sale (g)").value).toBe("0.09");
    expect(field("Fibre (g)").value).toBe("");
    // The source is the reference, never «verified» by itself, and it is shown with its record.
    expect(screen.getByText("Valori da fonte di riferimento")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Valori verificati" }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText(/fdcId 330137/)).toBeTruthy();
  });

  it("works for a food measured in ml: the record's values per 100 g become per 100 ml with the density of that same record (SNW-725)", async () => {
    const ai = fakeAi();
    ai.script = [QUERIES, '{"fdcId":330137,"reason":"yogurt greco"}'];
    const reference = fakeReference([GREEK_YOGURT]);
    reference.density_answer = 1.03;
    const { user } = await openSheet({ ai, reference, ml: true });
    expect((screen.getByRole("button", { name: "Genera da USDA (dati di laboratorio)" }) as HTMLButtonElement).disabled).toBe(false);
    await user.click(screen.getByRole("button", { name: "Genera da USDA (dati di laboratorio)" }));
    await screen.findByText(/Scheda cercata e scelta da gemini-test-001 in /);
    expect(reference.densities).toEqual(["330137"]);
    expect(screen.getByText(/Convertiti per 100 ml con la densità 1,03 g\/ml della stessa scheda/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Applica" }));
    await screen.findByText(/Applicate 7 modifiche/);
    // 61 kcal x 1.03 = 62.83 ; 10.3 g x 1.03 = 10.609 ; 0.09 g salt x 1.03 = 0.0927
    expect(field("Energia (kcal)").value).toBe("62.83");
    expect(field("Proteine (g)").value).toBe("10.609");
    expect(field("Sale (g)").value).toBe("0.093");
  });

  it("without a reliable density in the record, converts nothing and says so (SNW-725)", async () => {
    const ai = fakeAi();
    ai.script = [QUERIES, '{"fdcId":330137,"reason":"yogurt greco"}'];
    const reference = fakeReference([GREEK_YOGURT]);
    reference.density_answer = null;
    const { user } = await openSheet({ ai, reference, ml: true });
    await user.click(screen.getByRole("button", { name: "Genera da USDA (dati di laboratorio)" }));
    expect(await screen.findByText(/La scheda USDA non dà una densità affidabile/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Applica" })).toBeNull();
  });

  it("without a Gemini key searches USDA directly and lets the person pick the record; no AI is asked (SNW-727)", async () => {
    const ai = fakeAi({ key: false });
    const { user, reference } = await openSheet({ ai });
    expect(await screen.findByText("Serve una chiave AI")).toBeTruthy();
    const box = screen.getByLabelText("Cerca nella banca dati USDA (in inglese)") as HTMLInputElement;
    await user.clear(box);
    await user.type(box, "yogurt, Greek");
    await user.click(screen.getByRole("button", { name: "Cerca su USDA" }));
    const list = await screen.findByRole("list", { name: "Schede trovate" });
    expect(reference.searches).toEqual(["yogurt, Greek"]);
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    await user.click(within(within(list).getByText("Yogurt, Greek, plain, nonfat").closest("li") as HTMLElement).getByRole("button", { name: "Usa questa scheda" }));
    await screen.findByText(/Scheda scelta da te/);
    expect(screen.getAllByRole("checkbox")).toHaveLength(7);
    expect(ai.requests).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Applica" }));
    await screen.findByText(/Applicate 7 modifiche/);
    expect(field("Energia (kcal)").value).toBe("61");
  });

  it("sets the record beside the mean of similar Open Food Facts products and flags a large gap, only when asked (SNW-722)", async () => {
    const ai = fakeAi();
    ai.script = [QUERIES, '{"fdcId":330137,"reason":"yogurt greco"}'];
    const off = fakeOff();
    const code = (n: number): string => {
      const base = `800777${String(n).padStart(6, "0")}`;
      const sum = [...base].reduce((acc, digit, i) => acc + Number(digit) * (i % 2 === 0 ? 1 : 3), 0);
      return `${base}${String((10 - (sum % 10)) % 10)}`;
    };
    off.state.results = [[60, 5], [66, 6], [63, 4]].map(([kcal, protein], i) =>
      offProduct({ code: code(i), name: `Yogurt ${String(i)}`, nutrients: { energyKcal: kcal ?? null, energyKj: null, protein: protein ?? null, carbs: 4, carbsTotal: null, fat: 0.2, fibre: null, sugars: null, saturated: null, salt: null, sodium: null } }),
    );
    const { user } = await openSheet({ ai, off });
    await user.click(screen.getByRole("button", { name: "Genera da USDA (dati di laboratorio)" }));
    await screen.findByText(/Scheda cercata e scelta da gemini-test-001 in /);
    // Nothing is asked of Open Food Facts until the person opens the comparison.
    expect(off.calls).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Confronta con Open Food Facts" }));
    const table = await screen.findByRole("list", { name: "Confronto con Open Food Facts" });
    expect(off.calls).toEqual(["search:Yogurt greco 0%"]);
    const kcal = within(within(table).getByText("Energia (kcal)").closest("li") as HTMLElement);
    expect(kcal.getByText(/USDA 61 · Open Food Facts 63 · 3 prodotti/)).toBeTruthy();
    const protein = within(within(table).getByText("Proteine (g)").closest("li") as HTMLElement);
    expect(protein.getByText(/USDA 10,3 · Open Food Facts 5 · 3 prodotti/)).toBeTruthy();
    expect(protein.getByText("Scarto grande: guarda la confezione.")).toBeTruthy();
    expect(kcal.queryByText("Scarto grande: guarda la confezione.")).toBeNull();
  });

  it("says so when no record is the same food, and offers the Gemini estimate instead", async () => {
    const ai = fakeAi();
    ai.script = [QUERIES, '{"fdcId":null,"reason":"sono tutti aromatizzati"}'];
    const { user } = await openSheet({ ai });
    await user.click(screen.getByRole("button", { name: "Genera da USDA (dati di laboratorio)" }));
    expect(await screen.findByText("Nessuna scheda adatta")).toBeTruthy();
    expect(screen.getByText(/Fra le schede trovate nessuna è lo stesso alimento\. Motivo: sono tutti aromatizzati/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stima con Gemini" })).toBeTruthy();
  });

  it("says so when the database has nothing for it", async () => {
    const ai = fakeAi();
    ai.script = [QUERIES];
    const { user } = await openSheet({ ai, reference: fakeReference([]) });
    await user.click(screen.getByRole("button", { name: "Genera da USDA (dati di laboratorio)" }));
    expect(await screen.findByText(/USDA non ha schede per questo alimento/)).toBeTruthy();
  });

  it("explains the limit of the shared trial key when USDA answers 429, and applies nothing", async () => {
    const ai = fakeAi();
    ai.script = [QUERIES];
    const reference = fakeReference({ kind: "rate-limited", demoKey: true });
    reference.demo = true;
    const { user } = await openSheet({ ai, reference });
    expect(await screen.findByText(/Stai usando la chiave di prova condivisa di USDA \(30 richieste all'ora, 50 al giorno\)/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Genera da USDA (dati di laboratorio)" }));
    expect(await screen.findByText(/Il limite della chiave condivisa di prova \(DEMO_KEY: 30 richieste all'ora, 50 al giorno\) è finito/)).toBeTruthy();
    expect(screen.getByText("Non sono riuscito a compilare")).toBeTruthy();
  });

  it("explains a database that cannot be reached", async () => {
    const ai = fakeAi();
    ai.script = [QUERIES];
    const { user } = await openSheet({ ai, reference: fakeReference({ kind: "network", demoKey: false, detail: "TypeError" }) });
    await user.click(screen.getByRole("button", { name: "Genera da USDA (dati di laboratorio)" }));
    expect(await screen.findByText(/La richiesta a USDA è stata bloccata o non è arrivata/)).toBeTruthy();
  });

  it("does not offer it when every nutrient is already filled", async () => {
    const { user } = await openSheet();
    await user.click(screen.getByRole("button", { name: "Chiudi" }));
    for (const [label, value] of [["Energia (kcal)", "60"], ["Proteine (g)", "5"], ["Carboidrati (g)", "5"], ["Grassi (g)", "1"], ["Fibre (g)", "1"], ["Zuccheri (g)", "1"], ["Grassi saturi (g)", "0.5"], ["Sale (g)", "0.1"]] as const) {
      await user.type(field(label), value);
    }
    await user.click(screen.getByRole("button", { name: "Compila con AI" }));
    await screen.findByRole("dialog", { name: "Compila con AI" });
    expect((screen.getByRole("button", { name: "Genera da USDA (dati di laboratorio)" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("I valori nutrizionali ci sono già tutti.")).toBeTruthy();
  });
});

describe("Generate with Gemini AI: two models compared and checked", () => {
  it("flags a value the two models disagree on, shows both, and does not select it", async () => {
    const ai = fakeAi();
    // kcal 60 and 80 differ by 20 (above 10 and above 15 % of 80 = 12); protein 6 and 6.4 agree (middle 6.2).
    ai.script = [JSON.stringify({ kcal: 60, protein: 6, carbs: 5, fat: 1, corrections: {}, confidence: "high" }), JSON.stringify({ kcal: 80, protein: 6.4, carbs: 5, fat: 1, corrections: {}, confidence: "high" })];
    const { user } = await openSheet({ ai });
    await user.click(screen.getByRole("button", { name: "Genera con IA Gemini (stima)" }));
    await screen.findByText(/Risposta di gemini-test-001 in /);
    const kcal = checkbox(/Energia/);
    expect(kcal.checked).toBe(false);
    expect(screen.getByText("Stime discordanti: 60 kcal contro 80 kcal. Confidenza bassa.")).toBeTruthy();
    expect(within(kcal.closest("li") as HTMLElement).getByText("70 kcal")).toBeTruthy();
    // Where they agree, the middle value, selected.
    expect(checkbox(/Proteine/).checked).toBe(true);
    expect(within(checkbox(/Proteine/).closest("li") as HTMLElement).getByText("6,2 g")).toBeTruthy();
    expect(screen.getByText("Confronto fra due modelli: dove concordano uso il valore intermedio.")).toBeTruthy();
  });

  it("flags energy that does not add up with the macros (250 kcal against 4 x 6.5 + 4 x 20 + 9 x 1.2 = 116.8)", async () => {
    const ai = fakeAi();
    ai.script = [JSON.stringify({ kcal: 250, protein: 6.5, carbs: 20, fat: 1.2, corrections: {}, confidence: "high" })];
    const { user } = await openSheet({ ai });
    await user.click(screen.getByRole("button", { name: "Genera con IA Gemini (stima)" }));
    await screen.findByText(/Risposta di gemini-test-001 in /);
    expect(checkbox(/Energia/).checked).toBe(false);
    expect(screen.getAllByText("Incoerente: le kcal non tornano con proteine, carboidrati, grassi e fibre.").length).toBeGreaterThan(0);
  });

  it("with only one model answering, says that nothing was compared", async () => {
    const ai = fakeAi();
    ai.script = [{ kind: "server", status: 503, message: "x" }, JSON.stringify({ kcal: 120, protein: 6.5, carbs: 20, fat: 1.2, corrections: {}, confidence: "medium" })];
    const { user } = await openSheet({ ai });
    await user.click(screen.getByRole("button", { name: "Genera con IA Gemini (stima)" }));
    await screen.findByText(/Risposta di gemini-test-001 in /);
    expect(screen.getByText("Ha risposto un solo modello: nessun confronto.")).toBeTruthy();
    expect(checkbox(/Energia/).checked).toBe(true);
  });
});

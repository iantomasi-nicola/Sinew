import type { Json } from "@sinew/data";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOON, open, put, uuid } from "../../test-support/kitchen";
import { createTestRuntime, type TestRuntime } from "../../test-support/runtime";
import { parseNumber, parseResult } from "./format";

// Synthetic Monday 2 Nov 2026, 12:00. Every number is invented.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const HEALTH = "health_measurements";
const list = async (test: TestRuntime): Promise<Record<string, unknown>[]> => (await test.runtime.data.store.list(HEALTH)).map((r) => r.data as Record<string, unknown>);
const pressure = (test: TestRuntime, n: number, day: string, systolic: number, diastolic: number, more: Record<string, Json> = {}) => put(test, HEALTH, uuid(n), { id: uuid(n), day, kind: "pressure", systolic, diastolic, ...more });
const glucose = (test: TestRuntime, n: number, day: string, value: number, unit: string, more: Record<string, Json> = {}) => put(test, HEALTH, uuid(n), { id: uuid(n), day, kind: "glucose", value, unit, moment: "fasting", ...more });
const labs = (test: TestRuntime, n: number, day: string, results: Json[], more: Record<string, Json> = {}) => put(test, HEALTH, uuid(n), { id: uuid(n), day, kind: "labs", results, ...more });
const field = (name: string): HTMLElement => screen.getByRole("textbox", { name });

describe("what a person types", () => {
  it("numbers with comma or dot; anything else is not a number", () => {
    expect([parseNumber("5,1"), parseNumber(" 5.1 "), parseNumber("-1,5"), parseNumber("0")]).toEqual([5.1, 5.1, -1.5, 0]);
    expect(parseNumber("")).toBeUndefined();
    expect([parseNumber("1.234,5"), parseNumber("abc"), parseNumber("1e3")]).toEqual([null, null, null]);
  });
  it("results beyond the limit of the laboratory", () => {
    expect(parseResult("< 0,5")).toEqual({ value: 0.5, bound: "below" });
    expect(parseResult(">60")).toEqual({ value: 60, bound: "above" });
    expect(parseResult("12")).toEqual({ value: 12 });
    expect(parseResult("  ")).toBeUndefined();
    expect([parseResult("<"), parseResult("assente")]).toEqual([null, null]);
  });
});

describe("Health: pressure", () => {
  it("is empty until something is typed, then keeps the numbers as measured", async () => {
    const test = await createTestRuntime();
    await open("/progress/health", test);
    await screen.findByText("Nessuna pressione registrata");
    await userEvent.click(screen.getByRole("link", { name: "Aggiungi" }));
    await userEvent.type(field("Massima (mmHg)"), "121");
    await userEvent.type(field("Minima (mmHg)"), "78");
    await userEvent.type(field("Battito (bpm)"), "58");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Misura salvata");
    expect(await list(test)).toEqual([expect.objectContaining({ day: "2026-11-02", kind: "pressure", systolic: 121, diastolic: 78, pulse: 58 })]);
    expect(screen.getAllByText("121/78").length).toBeGreaterThan(0);
    expect(screen.getByText("misurato")).toBeTruthy();
    expect(screen.getByText(/non sostituisce il medico/)).toBeTruthy();
  });
  it("compares each number with the range the person wrote, in words, and keeps it when saved (SNW-4001)", async () => {
    const test = await createTestRuntime();
    await open("/progress/health?view=pressure&sheet=add", test);
    await screen.findByRole("dialog");
    await userEvent.type(field("Massima (mmHg)"), "135");
    await userEvent.type(field("Minima (mmHg)"), "72");
    await userEvent.click(screen.getByText("Intervallo indicato da te o dal medico"));
    await userEvent.type(field("Massima, valore massimo"), "130");
    await userEvent.type(field("Minima, valore minimo"), "60");
    await userEvent.type(field("Minima, valore massimo"), "80");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Misura salvata");
    expect(await list(test)).toEqual([expect.objectContaining({ systolicRange: { high: 130 }, diastolicRange: { low: 60, high: 80 } })]);
    expect(screen.getAllByText(/Massima: Fuori dall'intervallo che hai indicato: sopra/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Minima: Dentro l'intervallo che hai indicato/).length).toBeGreaterThan(0);
  });
  it("says on the field what is wrong and writes nothing", async () => {
    const test = await createTestRuntime();
    await open("/progress/health?view=pressure&sheet=add", test);
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    expect(screen.getAllByText("Scrivi un numero.")).toHaveLength(2);
    await userEvent.type(field("Massima (mmHg)"), "78");
    await userEvent.type(field("Minima (mmHg)"), "121");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("La minima deve essere più bassa della massima.");
    expect(await list(test)).toEqual([]);
  });
  it("two readings of one day are one point, their mean, and the screen says so", async () => {
    const test = await createTestRuntime();
    await pressure(test, 1, "2026-10-30", 130, 84);
    await pressure(test, 2, "2026-11-01", 118, 76, { time: "07:00" });
    await pressure(test, 3, "2026-11-01", 124, 80, { time: "21:00" });
    await open("/progress/health", test);
    const table = await screen.findByRole("table", { hidden: true });
    // By hand: (118 + 124) / 2 = 121, (76 + 80) / 2 = 78.
    expect([...table.querySelectorAll("tbody tr")].map((r) => [...r.children].map((c) => c.textContent))).toEqual([["30 ott", "130", "84"], ["1 nov", "121", "78"]]);
    expect(screen.getByText(/mostra la loro media/)).toBeTruthy();
  });
  it("edits in place, deletes in two steps and can be undone", async () => {
    const test = await createTestRuntime();
    await pressure(test, 1, "2026-11-01", 121, 78, { note: "seduto" });
    await open(`/progress/health?edit=${uuid(1)}`, test);
    const systolic = await screen.findByRole("textbox", { name: "Massima (mmHg)" });
    await userEvent.clear(systolic);
    await userEvent.type(systolic, "119");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(async () => expect(await list(test)).toEqual([expect.objectContaining({ id: uuid(1), systolic: 119, note: "seduto" })]));
    await userEvent.click(await screen.findByRole("link", { name: "1 nov 2026" }));
    await userEvent.click(await screen.findByRole("button", { name: "Elimina" }));
    await userEvent.click(within(screen.getByRole("group", { name: "Eliminare questa misura?" })).getByRole("button", { name: "Elimina" }));
    await screen.findByText("Misura eliminata");
    expect(await list(test)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Annulla" }));
    await waitFor(async () => expect(await list(test)).toEqual([expect.objectContaining({ id: uuid(1), systolic: 119, note: "seduto" })]));
  });
});

describe("Health: glucose", () => {
  it("draws both units in one, and the list keeps them as typed", async () => {
    const test = await createTestRuntime();
    await glucose(test, 1, "2026-10-30", 5, "mmol/L");
    await glucose(test, 2, "2026-11-01", 91, "mg/dL", { range: { low: 70, high: 99 } });
    await open("/progress/health?view=glucose", test);
    const cells = async (): Promise<(string | null)[][]> => [...(await screen.findByRole("table", { hidden: true })).querySelectorAll("tbody tr")].map((r) => [...r.children].map((c) => c.textContent));
    // By hand: 5 x 18.016 = 90.08; 91 / 18.016 = 5.05.
    expect(await cells()).toEqual([["30 ott", "90"], ["1 nov", "91"]]);
    expect(screen.getByText("Dentro l'intervallo che hai indicato (70–99)")).toBeTruthy();
    await userEvent.click(screen.getByRole("radio", { name: "mmol/L" }));
    await waitFor(async () => expect(await cells()).toEqual([["30 ott", "5"], ["1 nov", "5,1"]]));
    const rows = within(screen.getByRole("list", { name: "Le tue misure" }));
    expect(rows.getByText("mmol/L").closest("li")?.textContent).toContain("5");
    expect(rows.getByText("mg/dL").closest("li")?.textContent).toContain("91");
  });
  it("a number that belongs to the other unit is refused", async () => {
    const test = await createTestRuntime();
    await open("/progress/health?view=glucose&sheet=add", test);
    await userEvent.type(await screen.findByRole("textbox", { name: "Valore" }), "5,2");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Controlla valore e unità: questo numero non torna in mg/dL.");
    expect(await list(test)).toEqual([]);
  });
});

describe("Health: blood tests", () => {
  it("compares only with the range the person typed, and does not guess", async () => {
    const test = await createTestRuntime();
    await labs(test, 1, "2026-11-01", [
      { name: "Ferritina", value: 420, unit: "ng/mL", range: { low: 30, high: 400 } },
      { name: "PCR", value: 0.5, bound: "below", unit: "mg/L", range: { high: 5 } },
      { name: "TSH", value: 1.8, unit: "mU/L" },
      { name: "eGFR", value: 90, bound: "above", unit: "mL/min", range: { low: 60, high: 120 } },
    ]);
    await open("/progress/health?view=labs", test);
    const tests = within(await screen.findByRole("list", { name: "Esami seguiti" }));
    const row = (name: string): string => tests.getByRole("link", { name }).closest("li")?.textContent ?? "";
    await userEvent.click(tests.getByRole("link", { name: "Ferritina" }));
    await waitFor(() => expect(tests.getByRole("link", { name: "Ferritina" }).getAttribute("aria-current")).toBe("true"));
    // The one in the chart: its comparison is by the chart, not said twice.
    expect(row("Ferritina")).toBe("Ferritina1 nov 2026Mostrato nel graficong/mL");
    expect(screen.getByText("Fuori dall'intervallo che hai indicato: sopra (30–400)")).toBeTruthy();
    expect(row("PCR")).toContain("Dentro l'intervallo che hai indicato (fino a 5)");
    expect(row("PCR")).toContain("< 0,5");
    expect(row("TSH")).toContain("Nessun intervallo indicato");
    expect(row("eGFR")).toContain("Confronto non possibile");
  });
  it("starts from the tests of the latest report: only the rows with a result are written", async () => {
    const test = await createTestRuntime();
    await labs(test, 1, "2026-05-01", [{ name: "Ferritina", value: 1234.5, unit: "ng/mL", range: { low: 30, high: 400 } }, { name: "TSH", value: 1.8, unit: "mU/L" }]);
    await open("/progress/health?view=labs&sheet=add", test);
    await userEvent.click(await screen.findByRole("button", { name: "Riprendi gli esami dell'ultimo referto" }));
    const first = within(screen.getByRole("group", { name: "Esame 1" }));
    expect((first.getByRole("textbox", { name: "A" }) as HTMLInputElement).value).toBe("400");
    await userEvent.type(first.getByRole("textbox", { name: "Risultato" }), "88");
    await userEvent.click(screen.getByRole("button", { name: "Salva" }));
    await screen.findByText("Misura salvata");
    expect((await list(test)).find((m) => m["day"] === "2026-11-02")).toMatchObject({ results: [{ name: "Ferritina", value: 88, unit: "ng/mL", range: { low: 30, high: 400 } }] });
  });
  it("opening and saving a report changes nothing, big and tiny numbers included", async () => {
    const test = await createTestRuntime();
    const results = [{ name: "Piastrine", value: 1234567.5, unit: "" }, { name: "Traccia", value: 0.0000123, bound: "below", unit: "g/L", range: { high: 2000 } }];
    await labs(test, 1, "2026-05-01", results, { attachment: "Referto\nsintetico" });
    await open(`/progress/health?view=labs&edit=${uuid(1)}`, test);
    await userEvent.click(await screen.findByRole("button", { name: "Salva" }));
    await screen.findByText("Misura salvata");
    expect(await list(test)).toEqual([{ id: uuid(1), day: "2026-05-01", attachment: "Referto\nsintetico", kind: "labs", results }]);
  });
});

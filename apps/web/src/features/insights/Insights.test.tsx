import { activityToData, putRecord } from "@sinew/data";
import { createActivity } from "@sinew/domain";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOON, open, put, uuid } from "../../test-support/kitchen";
import { createTestRuntime, type TestRuntime } from "../../test-support/runtime";

// Synthetic Monday 2 Nov 2026, 12:00: the last complete day is Sunday 1 November. Expected values are worked out by hand.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
});

const dayBefore = (n: number): string => new Date(Date.UTC(2026, 10, 2 - n)).toISOString().slice(0, 10);
async function weigh(test: TestRuntime, n: number, weightKg: number): Promise<void> {
  await put(test, "weigh_ins", uuid(500 + n), { id: uuid(500 + n), day: dayBefore(n), weightKg, source: "manual" });
}
async function sleep(test: TestRuntime, n: number, minutes: number): Promise<void> {
  await put(test, "daily_wellness", uuid(600 + n), { id: uuid(600 + n), day: dayBefore(n), sleepMinutes: { value: minutes, source: "user" } });
}

/** The name of the day chosen on a week strip («lun 26 ott»). */
const chosenDay = (strip: string): string => within(screen.getByRole("radiogroup", { name: strip })).getAllByRole("radio").find((r) => (r as HTMLInputElement).checked)?.getAttribute("aria-label") ?? "";

describe("Insights", () => {
  it("compares the last complete week with the one before and leaves today out", async () => {
    const test = await createTestRuntime();
    // Today 90 kg is not counted. This week: 70, 71, 72 → 71. Week before: 73, 74, 75 → 74.
    await weigh(test, 0, 90);
    for (const [n, kg] of [[1, 70], [3, 71], [5, 72], [8, 73], [9, 74], [10, 75]] as const) await weigh(test, n, kg);
    await open("/progress/insights?days=7", test);
    const list = await screen.findByRole("list", { name: "Peso e composizione" });
    const row = within(list).getByRole("listitem").textContent;
    expect(row).toContain("71,0 kg");
    expect(row).toContain("−3 kg");
    expect(row).toContain("Media, giorni registrati 3 su 7");
    expect(row).toContain("Prima 74,0 kg, registrati 3 su 7");
    expect(screen.getByText(/^26 ott – 1 nov, a confronto con 19 ott – 25 ott/)).toBeTruthy();
  });

  it("says «few days» instead of a difference, and lists what has no data with where to fill it", async () => {
    const test = await createTestRuntime();
    await weigh(test, 1, 70);
    await open("/progress/insights?days=7", test);
    const list = await screen.findByRole("list", { name: "Peso e composizione" });
    expect(list.textContent).toContain("pochi giorni per confrontare");
    expect(screen.getByRole("link", { name: "Dolori muscolari" }).getAttribute("href")).toBe("/progress/soreness");
    expect(screen.queryByText("0 min")).toBeNull();
  });

  it("counts short nights over recorded nights and shows the chart's table on request", async () => {
    const test = await createTestRuntime();
    for (const [n, m] of [[1, 400], [2, 420], [3, 480]] as const) await sleep(test, n, m);
    await open("/progress/insights?area=rest&days=7", test);
    const short = (await screen.findByText("Notti sotto 7 ore")).closest("li");
    expect(short?.textContent).toContain("1 su 3");
    // 1300 / 3 = 433.3 min.
    expect(screen.getByText("7 h 13")).toBeTruthy();
    await userEvent.click(screen.getByText("Dati in tabella"));
    const table = screen.getByRole("table");
    expect(within(table).getByRole("row", { name: /^1 nov/ }).textContent).toContain("6,7");
    expect(within(table).getByRole("row", { name: /^26 ott/ }).textContent).toContain("non registrato");
  });

  it("writes the change between the two figures as they read, so it adds up", async () => {
    const test = await createTestRuntime();
    // 71.6499… and 72.05 read 71,6 and 72,1 (exact change −0.4): the change on screen is −0,5.
    for (const n of [1, 2, 3]) await weigh(test, n, 71.64999999999999);
    for (const n of [8, 9, 10]) await weigh(test, n, 72.05);
    await open("/progress/insights?days=7", test);
    const row = (await screen.findByRole("list", { name: "Peso e composizione" })).textContent;
    expect(row).toContain("71,6 kg");
    expect(row).toContain("Prima 72,1 kg");
    expect(row).toContain("−0,5 kg");
  });

  it("keeps period and measure in the address", async () => {
    const test = await createTestRuntime();
    for (const n of [1, 2, 3]) await put(test, "daily_wellness", uuid(700 + n), { id: uuid(700 + n), day: dayBefore(n), mood: { value: n, source: "user" }, stress: { value: 5, source: "user" } });
    await open("/progress/insights?area=feelings&days=7&measure=stress", test);
    const chart = await screen.findByRole("radiogroup", { name: "Grafico" });
    expect((within(chart).getByLabelText("Stress") as HTMLInputElement).checked).toBe(true);
    await userEvent.click(within(chart).getByLabelText("Umore"));
    expect(await screen.findByRole("img", { name: /^Umore \(da 1 a 5\)/ })).toBeTruthy();
  });

  it("compares dates chosen by hand with the same number of days before and with the same dates a year earlier", async () => {
    const test = await createTestRuntime();
    // 23 Oct – 1 Nov (10 days): five weigh-ins at 70. The 10 days before: five at 74. The same dates 52 weeks earlier (ending 2 Nov 2025): five at 75.
    for (const n of [1, 2, 3, 4, 5]) await weigh(test, n, 70);
    for (const n of [11, 12, 13, 14, 15]) await weigh(test, n, 74);
    for (const n of [365, 366, 367, 368, 369]) await weigh(test, n, 75);
    await open("/progress/insights?from=2026-10-23&to=2026-11-01", test);
    const row = (await screen.findByRole("list", { name: "Peso e composizione" })).textContent;
    expect(row).toContain("70,0 kg");
    expect(row).toContain("−4 kg");
    expect(row).toContain("Media, giorni registrati 5 su 10");
    expect(row).toContain("Prima 74,0 kg, registrati 5 su 10");
    expect(row).toContain("Un anno prima 75,0 kg (−5 kg), registrati 5 su 10");
    expect(screen.getByText(/^23 ott – 1 nov, a confronto con 13 ott – 22 ott e con 24 ott 2025 – 2 nov 2025 un anno prima/)).toBeTruthy();
    // A date is not broken over two lines: its spaces are non-breaking.
    expect(screen.getByText(/^23 ott – 1 nov, a confronto/).textContent).toContain("24\u00a0ott\u00a02025");
    expect((screen.getByRole("radio", { name: "Date" }) as HTMLInputElement).checked).toBe(true);
    expect(chosenDay("Dal")).toContain("23 ott");
    expect(chosenDay("Al")).toContain("1 nov");
    // No native date field: the days are on the app's own strips, in the app's language.
    expect(document.querySelector('input[type="date"]')).toBeNull();
  });

  it("says nothing about a year earlier where the diary does not reach back", async () => {
    const test = await createTestRuntime();
    for (const n of [1, 2, 3, 4, 5]) await weigh(test, n, 70);
    await open("/progress/insights?days=7", test);
    expect((await screen.findByRole("list", { name: "Peso e composizione" })).textContent).not.toContain("Un anno prima");
  });

  it("moves the other end along when one end passes it, and explains a period that is too long without touching the address", async () => {
    const test = await createTestRuntime();
    for (const n of [1, 2, 3, 4, 5]) await weigh(test, n, 70);
    await open("/progress/insights?from=2026-10-23&to=2026-11-01", test);
    await screen.findByRole("radiogroup", { name: "Dal" });
    // «Al» moved before «Dal»: «Dal» follows, the order is never wrong.
    // The second strip is «Al»: back one week to reach 22 Oct.
    await userEvent.click(screen.getAllByRole("button", { name: "Settimana precedente" })[1] as HTMLElement);
    await userEvent.click(within(screen.getByRole("radiogroup", { name: "Al" })).getByRole("radio", { name: /22 ott/ }));
    expect(await screen.findByText(/^22 ott – 22 ott, a confronto/)).toBeTruthy();
    expect(chosenDay("Dal")).toContain("22 ott");
    cleanup();
    // 3 Nov 2025 – 1 Nov 2026 is 364 days, the longest. One day more is explained and the period stays.
    await open("/progress/insights?from=2025-11-03&to=2026-11-01", test);
    await screen.findByRole("radiogroup", { name: "Dal" });
    expect(screen.getByText(/^3 nov 2025 – 1 nov 2026, a confronto con le stesse date di un anno prima, 4 nov 2024 – 2 nov 2025\./)).toBeTruthy();
    expect(screen.queryByText(/^Un anno prima \d/)).toBeNull();
    await userEvent.click(screen.getAllByRole("button", { name: "Settimana precedente" })[0] as HTMLElement);
    await userEvent.click(within(screen.getByRole("radiogroup", { name: "Dal" })).getByRole("radio", { name: /2 nov/ }));
    expect(screen.getByRole("alert").textContent).toContain("Al massimo 364 giorni (52 settimane)");
    expect(screen.getByText(/^3 nov 2025 – 1 nov 2026, a confronto/)).toBeTruthy();
  });

  it("shows 28 days and says why when the address holds dates that cannot be used", async () => {
    const test = await createTestRuntime();
    await weigh(test, 1, 70);
    await open("/progress/insights?from=2026-11-05&to=2026-11-01", test);
    expect(await screen.findByText("Le date nell’indirizzo non si possono usare")).toBeTruthy();
    expect(screen.getByText(/^5 ott – 1 nov, a confronto/)).toBeTruthy();
    expect((screen.getByRole("radio", { name: "28 giorni" }) as HTMLInputElement).checked).toBe(true);
  });

  it("for a period over 182 days says the comparison is the same dates a year earlier, and that the log does not cover them", async () => {
    const test = await createTestRuntime();
    for (const n of [1, 2, 3]) await weigh(test, n, 70);
    await open("/progress/insights?area=body&from=2026-04-15&to=2026-11-01", test);
    expect(await screen.findByText(/a confronto con le stesse date di un anno prima, /)).toBeTruthy();
    expect(screen.getAllByText("Un anno prima: il registro non copre quel periodo").length).toBeGreaterThan(0);
    expect(screen.queryByText(/^Prima/)).toBeNull();
  });

  it("reads a value of the chart from the keyboard, as text", async () => {
    const test = await createTestRuntime();
    for (const [n, kg] of [[1, 70], [2, 71], [3, 72]] as const) await weigh(test, n, kg);
    await open("/progress/insights?area=body&days=7", test);
    const chart = await screen.findByRole("img", { name: /^Peso/ });
    expect(chart.getAttribute("tabindex")).toBe("0");
    fireEvent.keyDown(chart, { key: "ArrowLeft" });
    expect(document.getElementById(chart.getAttribute("aria-describedby") ?? "")?.textContent).toContain("1 nov");
  });

  it("says once that the log does not cover the period before, not on every row", async () => {
    const test = await createTestRuntime();
    for (const [n, sport] of [[1, "running"], [2, "strength"]] as const) {
      const made = createActivity({ id: uuid(800 + n), source: "watch", sport, day: dayBefore(n) as never, startMinute: 600, durationSeconds: 1800 });
      if (!made.ok) throw new Error("fixture");
      const put = await putRecord(test.runtime.data.ctx, { collection: "activities", id: uuid(800 + n) }, activityToData(made.value));
      if (!put.ok) throw new Error(put.error.code);
    }
    await open("/progress/insights?area=training&days=7", test);
    await screen.findByRole("list", { name: "Totali" });
    expect(screen.getAllByText("Il registro non copre tutto il periodo prima")).toHaveLength(1);
    // Two sessions of 30 minutes: 1 h.
    expect(within(screen.getByRole("list", { name: "Totali" })).getAllByRole("listitem")[0]?.textContent).toContain("1 h");
  });

  it("offers ready-made periods and remembers the last period for the next visit", async () => {
    const test = await createTestRuntime();
    await weigh(test, 1, 70);
    await open("/progress/insights?from=2026-10-23&to=2026-11-01", test);
    // Today is 2 Nov 2026: last month is October, this year so far is 1 Jan – 1 Nov (305 days, within the 364 of a period).
    await userEvent.click(await screen.findByRole("button", { name: "Mese scorso" }));
    expect(await screen.findByText(/^1 ott – 31 ott, a confronto/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Quest’anno" })).toBeTruthy();
    expect(localStorage.getItem("sinew.insights.period")).toBe("from=2026-10-01&to=2026-10-31");
    cleanup();
    await open("/progress/insights", test);
    expect(((await screen.findByRole("radio", { name: "Date" })) as HTMLInputElement).checked).toBe(true);
    expect(chosenDay("Dal")).toContain("1 ott");
    await userEvent.click(screen.getByRole("button", { name: "Quest’anno" }));
    // Longer than 182 days: the only comparison is the same dates a year earlier, said in words, and the dates carry their year.
    expect(await screen.findByText(/^1 gen 2026 – 1 nov 2026, a confronto con le stesse date di un anno prima, .* 2025\./)).toBeTruthy();
    expect(localStorage.getItem("sinew.insights.period")).toBe("from=2026-01-01&to=2026-11-01");
  });

  it("prints the same numbers as Insights on one sheet, with where they come from and the non-medical notice, and nothing personal in free text", async () => {
    const test = await createTestRuntime();
    for (const [n, kg] of [[1, 70], [3, 71], [5, 72], [8, 73], [9, 74], [10, 75]] as const) await weigh(test, n, kg);
    await open("/progress/insights/recap?days=7", test);
    const list = await screen.findByRole("list", { name: "Peso e composizione" });
    const row = within(list).getByRole("listitem").textContent;
    // The same hand-worked figures as the summary: 70, 71, 72 → 71; 73, 74, 75 → 74.
    expect(row).toContain("71,0 kg");
    expect(row).toContain("−3 kg");
    expect(row).toContain("Prima 74,0 kg");
    expect(screen.getByRole("button", { name: "Stampa / Salva PDF" })).toBeTruthy();
    expect(screen.getByText(/Non è una valutazione medica/)).toBeTruthy();
    expect(screen.getByText(/Contiene solo numeri: nessuna foto e nessuna nota/)).toBeTruthy();
    expect(screen.getByText("Da dove vengono i numeri")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("gives the sheet on paper its running header: the title, the period and the date with their years, in the language in use, and takes it away on leaving", async () => {
    const test = await createTestRuntime();
    await weigh(test, 1, 70);
    await open("/progress/insights/recap?from=2026-10-23&to=2026-11-01", test);
    await screen.findByRole("list", { name: "Peso e composizione" });
    const root = document.documentElement.style;
    expect(root.getPropertyValue("--print-title")).toBe('"Riepilogo del periodo"');
    expect(root.getPropertyValue("--print-period")).toBe('"23 ott 2026 – 1 nov 2026"');
    expect(root.getPropertyValue("--print-made")).toBe('"Generato il 2 nov 2026"');
    cleanup();
    expect(root.getPropertyValue("--print-title")).toBe("");
  });

  it("keeps every other second part of a Body address «not found»", async () => {
    const test = await createTestRuntime();
    await open("/progress/photos/recap", test);
    expect(await screen.findByRole("heading", { name: "Pagina non trovata" })).toBeTruthy();
  });
});

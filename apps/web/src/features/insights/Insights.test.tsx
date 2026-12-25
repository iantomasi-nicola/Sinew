import { cleanup, screen, within } from "@testing-library/react";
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
  vi.useRealTimers();
});

const dayBefore = (n: number): string => new Date(Date.UTC(2026, 10, 2 - n)).toISOString().slice(0, 10);
async function weigh(test: TestRuntime, n: number, weightKg: number): Promise<void> {
  await put(test, "weigh_ins", uuid(500 + n), { id: uuid(500 + n), day: dayBefore(n), weightKg, source: "manual" });
}
async function sleep(test: TestRuntime, n: number, minutes: number): Promise<void> {
  await put(test, "daily_wellness", uuid(600 + n), { id: uuid(600 + n), day: dayBefore(n), sleepMinutes: { value: minutes, source: "user" } });
}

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
    expect(list.textContent).toContain("pochi giorni");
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
});
